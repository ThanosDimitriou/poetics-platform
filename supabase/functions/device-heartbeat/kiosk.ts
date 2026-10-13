type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null };
interface Query extends PromiseLike<Result> {
  select(columns: string): Query;
  eq(column: string, value: unknown): Query;
  in(column: string, values: unknown[]): Query;
  maybeSingle(): PromiseLike<Result>;
}
export interface KioskDatabase {
  from(table: string): { select(columns: string): Query };
}

export type KioskConfig = { enabled: false } | {
  enabled: true;
  source: 'timeslot' | 'staged';
  experience_id: string;
  experience_name: string;
  video_file_name: string;
  duration_seconds: number;
  intro_video_file_names: string[];
  subtitles: { enabled: boolean; language: string | null };
};

function rows(result: Result): Row[] {
  if (result.error || !Array.isArray(result.data)) throw new Error('Kiosk lookup failed');
  return result.data as Row[];
}

function row(result: Result, organizationId: string): Row | null {
  if (result.error) throw new Error('Kiosk lookup failed');
  const value = result.data as Row | null;
  if (!value) return null;
  if (value.organization_id !== organizationId) throw new Error('Kiosk tenant mismatch');
  return value;
}

function clock(value: unknown): number {
  if (typeof value !== 'string') throw new Error('Invalid kiosk schedule');
  const match = /^(\d{1,2}):(\d{2})(?::00)?$/.exec(value.trim());
  if (!match) throw new Error('Invalid kiosk schedule');
  const hour = Number(match[1]), minute = Number(match[2]);
  if (hour > 24 || minute > 59 || (hour === 24 && minute !== 0)) throw new Error('Invalid kiosk schedule');
  return hour * 60 + minute;
}

function localTimestamp(instant: number, formatter: Intl.DateTimeFormat): number {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
}

/** Match booking_slot_instant: reject DST gaps and ambiguous repeated wall times. */
function zonedInstant(local: number, formatter: Intl.DateTimeFormat): number {
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 12) {
    const probe = local + hours * 3_600_000;
    offsets.add(localTimestamp(probe, formatter) - probe);
  }
  const matches = [...offsets].map(offset => local - offset)
    .filter(instant => localTimestamp(instant, formatter) === local);
  if (matches.length !== 1) throw new Error('Ambiguous or nonexistent kiosk slot');
  return matches[0];
}

function slotWindow(event: Row, label: unknown): [number, number] {
  const zone = event.time_zone;
  if (typeof zone !== 'string' || !zone || (zone !== 'UTC' && !zone.includes('/'))
    || zone.startsWith('posix/') || zone.startsWith('right/')) throw new Error('Event time zone is not configured');
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  if (typeof event.event_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(event.event_date)) throw new Error('Invalid event date');
  const date = Date.parse(`${event.event_date}T00:00:00Z`);
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== event.event_date) throw new Error('Invalid event date');
  if (typeof label !== 'string') throw new Error('Invalid kiosk slot');
  const parts = label.split('-');
  if (parts.length !== 2) throw new Error('Invalid kiosk slot');
  const eventStart = clock(event.start_time);
  let eventEnd = clock(event.end_time);
  if (eventEnd <= eventStart) eventEnd += 1440;
  let start = clock(parts[0]);
  if (eventEnd > 1440 && start < eventStart) start += 1440;
  let end = clock(parts[1]) + (start >= 1440 ? 1440 : 0);
  if (end <= start) end += 1440;
  if (start < eventStart || end > eventEnd || start >= end) throw new Error('Kiosk slot outside event');
  return [zonedInstant(date + start * 60_000, formatter), zonedInstant(date + end * 60_000, formatter)];
}

async function introFiles(database: KioskDatabase, organizationId: string): Promise<string[]> {
  // Intro failure is additive and must not suppress an otherwise valid target.
  try {
    const settings = rows(await database.from('app_settings').select('organization_id, key, value')
      .eq('organization_id', organizationId).in('key', ['intro_videos_enabled', 'intro_video_file_names']));
    if (settings.some(setting => setting.organization_id !== organizationId)) return [];
    if (settings.find(setting => setting.key === 'intro_videos_enabled')?.value !== 'true') return [];
    const value = settings.find(setting => setting.key === 'intro_video_file_names')?.value;
    if (typeof value !== 'string') return [];
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((name): name is string => typeof name === 'string' && !!name.trim()).map(name => name.trim()).slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

/** Token-derived organization is required: this client uses service-role access. */
export async function resolveKiosk(
  database: KioskDatabase,
  podId: string | null,
  organizationId: string,
  now = new Date(),
): Promise<KioskConfig> {
  if (!podId || !organizationId || !Number.isFinite(now.getTime())) return { enabled: false };
  try {
    const pod = row(await database.from('pods')
      .select('id, organization_id, kiosk_mode, staged_experience_id, subtitle_enabled, subtitle_language')
      .eq('id', podId).eq('organization_id', organizationId).maybeSingle(), organizationId);
    if (!pod || pod.id !== podId || pod.kiosk_mode !== true) return { enabled: false };

    // SELECT * tolerates pre-migration events without time_zone. Such assigned
    // schedules fail closed below; they never inherit the Edge server's UTC zone.
    const events = rows(await database.from('timeslot_events').select('*')
      .eq('organization_id', organizationId).eq('is_active', true));
    if (events.some(event => event.organization_id !== organizationId)) return { enabled: false };
    const activeEvents = events.filter(event => event.is_active === true && !['archived', 'completed'].includes(String(event.status)));
    const eventById = new Map(activeEvents.map(event => [event.id, event]));
    const assignments = activeEvents.length ? rows(await database.from('timeslot_assignments')
      .select('id, organization_id, pod_id, event_id, reservation_id, timeslot')
      .eq('organization_id', organizationId).eq('pod_id', podId).in('event_id', [...eventById.keys()])) : [];
    const current: Row[] = [];
    for (const assignment of assignments) {
      const event = eventById.get(assignment.event_id);
      if (assignment.organization_id !== organizationId || assignment.pod_id !== podId || !event) return { enabled: false };
      const [start, end] = slotWindow(event, assignment.timeslot);
      if (now.getTime() >= start && now.getTime() < end) current.push(assignment);
    }
    // Overlaps are operational ambiguity, not permission to choose an arbitrary film.
    if (current.length > 1) return { enabled: false };

    let experience: Row | null;
    let source: 'timeslot' | 'staged';
    if (current.length === 1) {
      const assignment = current[0];
      const reservation = row(await database.from('timeslot_reservations')
        .select('id, organization_id, event_id, film').eq('organization_id', organizationId)
        .eq('id', assignment.reservation_id).eq('event_id', assignment.event_id).maybeSingle(), organizationId);
      if (!reservation || reservation.id !== assignment.reservation_id || reservation.event_id !== assignment.event_id
        || typeof reservation.film !== 'string' || !reservation.film.trim()) return { enabled: false };
      experience = row(await database.from('experiences')
        .select('id, organization_id, name, status, video_file_name, duration_minutes, duration_seconds')
        .eq('organization_id', organizationId).eq('name', reservation.film).eq('status', 'active').maybeSingle(), organizationId);
      if (experience?.name !== reservation.film) return { enabled: false };
      source = 'timeslot';
    } else {
      if (typeof pod.staged_experience_id !== 'string' || !pod.staged_experience_id) return { enabled: false };
      experience = row(await database.from('experiences')
        .select('id, organization_id, name, status, video_file_name, duration_minutes, duration_seconds')
        .eq('organization_id', organizationId).eq('id', pod.staged_experience_id).eq('status', 'active').maybeSingle(), organizationId);
      if (experience?.id !== pod.staged_experience_id) return { enabled: false };
      source = 'staged';
    }
    if (!experience || experience.status !== 'active' || typeof experience.id !== 'string' || !experience.id
      || typeof experience.name !== 'string' || !experience.name.trim()
      || typeof experience.video_file_name !== 'string' || !experience.video_file_name.trim()) return { enabled: false };

    const duration = Number(experience.duration_minutes) * 60 + Number(experience.duration_seconds);
    const subtitlesEnabled = pod.subtitle_enabled === true;
    const language = typeof pod.subtitle_language === 'string' ? pod.subtitle_language.trim() : '';
    return {
      enabled: true,
      source,
      experience_id: experience.id,
      experience_name: experience.name,
      video_file_name: experience.video_file_name.trim(),
      duration_seconds: Number.isSafeInteger(duration) && duration >= 0 && duration <= 2_147_483_647 ? duration : 0,
      intro_video_file_names: await introFiles(database, organizationId),
      subtitles: { enabled: subtitlesEnabled, language: subtitlesEnabled && language && language.toLowerCase() !== 'auto' ? language : null },
    };
  } catch {
    // Kiosk lookup failure must not break telemetry or durable command polling.
    return { enabled: false };
  }
}
