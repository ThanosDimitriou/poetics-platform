import { resolveKiosk, type KioskDatabase } from './kiosk.ts';

type Row = Record<string, unknown>;
const ORG = 'org-1', FOREIGN = 'org-2', POD = 'pod-1';
const NOW = new Date('2026-10-13T09:10:00Z'); // 12:10 in Athens
function assert(condition: unknown, message = 'Assertion failed'): asserts condition {
  if (!condition) throw new Error(message);
}
function equal(actual: unknown, expected: unknown) {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function fixture() {
  const tables: Record<string, Row[]> = {
    pods: [{ id: POD, organization_id: ORG, kiosk_mode: true, staged_experience_id: 'staged', selected_experience: 'Stale cached selection', subtitle_enabled: true, subtitle_language: ' el ' }],
    experiences: [
      { id: 'staged', organization_id: ORG, name: 'Staged film', status: 'active', video_file_name: 'Staged.mp4', duration_minutes: 4, duration_seconds: 12 },
      { id: 'scheduled', organization_id: ORG, name: 'Scheduled film', status: 'active', video_file_name: 'Scheduled.mp4', duration_minutes: 5, duration_seconds: 9 },
      { id: 'foreign', organization_id: FOREIGN, name: 'Foreign film', status: 'active', video_file_name: 'Foreign.mp4' },
    ],
    timeslot_events: [], timeslot_assignments: [], timeslot_reservations: [],
    app_settings: [
      { organization_id: ORG, key: 'intro_videos_enabled', value: 'true' },
      { organization_id: ORG, key: 'intro_video_file_names', value: '[" Intro.mp4 ", "", 7]' },
    ],
  };
  const calls: { table: string; filters: { column: string; value: unknown; kind: string }[] }[] = [];
  const errors = new Set<string>();
  const throws = new Set<string>();
  const db: KioskDatabase = {
    from(table) {
      const filters: { column: string; value: unknown; kind: string }[] = [];
      calls.push({ table, filters });
      const result = (single: boolean) => {
        if (throws.has(table)) throw new Error('Network unavailable');
        // The fixture executes filters, rather than merely asserting that a mock
        // method was called; a missing scope predicate leaks the hostile rows.
        const data = tables[table].filter(row => filters.every(filter => filter.kind === 'in'
          ? (filter.value as unknown[]).includes(row[filter.column]) : row[filter.column] === filter.value));
        if (errors.has(table) || (single && data.length > 1)) return { data: null, error: { message: 'Lookup failed' } };
        return { data: single ? data[0] ?? null : data, error: null };
      };
      const query = {
        select(_columns: string) { return query; },
        eq(column: string, value: unknown) { filters.push({ column, value, kind: 'eq' }); return query; },
        in(column: string, value: unknown[]) { filters.push({ column, value, kind: 'in' }); return query; },
        maybeSingle() { return Promise.resolve().then(() => result(true)); },
        then: (resolve: (value: ReturnType<typeof result>) => unknown, reject?: (error: unknown) => unknown) => Promise.resolve().then(() => result(false)).then(resolve, reject),
      };
      return query;
    },
  } as KioskDatabase;
  function schedule() {
    tables.timeslot_events.push({ id: 'event', organization_id: ORG, is_active: true, status: 'active', event_date: '2026-10-13', time_zone: 'Europe/Athens', start_time: '12:00:00', end_time: '14:00:00' });
    tables.timeslot_assignments.push({ id: 'assignment', organization_id: ORG, pod_id: POD, event_id: 'event', reservation_id: 'reservation', timeslot: '12:00-12:20' });
    tables.timeslot_reservations.push({ id: 'reservation', organization_id: ORG, event_id: 'event', film: 'Scheduled film' });
  }
  return { tables, calls, errors, throws, schedule, run: (now = NOW, podId: string | null = POD, organizationId = ORG) => resolveKiosk(db, podId, organizationId, now) };
}

Deno.test('staged kiosk returns the complete Android wire contract', async () => {
  const f = fixture();
  equal(await f.run(), {
    enabled: true, source: 'staged', experience_id: 'staged', experience_name: 'Staged film', video_file_name: 'Staged.mp4',
    duration_seconds: 252, intro_video_file_names: ['Intro.mp4'], subtitles: { enabled: true, language: 'el' },
  });
  for (const call of f.calls) assert(call.filters.some(filter => filter.column === 'organization_id' && filter.value === ORG), `Unscoped ${call.table}`);
});

Deno.test('missing scope, missing pod, kiosk disabled, and unconfigured target never autoplay', async () => {
  const f = fixture();
  equal(await f.run(NOW, null), { enabled: false });
  equal(await f.run(NOW, POD, ''), { enabled: false });
  assert(f.calls.length === 0);
  equal(await f.run(NOW, 'missing'), { enabled: false });
  f.tables.pods[0].kiosk_mode = false;
  equal(await f.run(), { enabled: false });
  f.tables.pods[0].kiosk_mode = true;
  f.tables.pods[0].staged_experience_id = null;
  // A cached selected_experience does not prove a scheduled slot is live.
  equal(await f.run(), { enabled: false });
});

Deno.test('foreign pod or staged experience cannot cross the device organization boundary', async () => {
  const f = fixture();
  f.tables.pods[0].organization_id = FOREIGN;
  equal(await f.run(), { enabled: false });
  f.tables.pods[0].organization_id = ORG;
  f.tables.pods[0].staged_experience_id = 'foreign';
  equal(await f.run(), { enabled: false });
});

Deno.test('missing, inactive, or media-less experiences are disabled', async () => {
  for (const patch of [{ id: 'missing' }, { status: 'inactive' }, { video_file_name: null }, { video_file_name: '  ' }]) {
    const f = fixture();
    Object.assign(f.tables.experiences[0], patch);
    equal(await f.run(), { enabled: false });
  }
});

Deno.test('current scheduled reservation takes precedence over staged fallback using event time zone', async () => {
  const f = fixture();
  f.schedule();
  const result = await f.run();
  assert(result.enabled && result.experience_id === 'scheduled' && result.source === 'timeslot');
  equal(result.video_file_name, 'Scheduled.mp4');
  equal(result.duration_seconds, 309);
  for (const call of f.calls) assert(call.filters.some(filter => filter.column === 'organization_id' && filter.value === ORG), `Unscoped ${call.table}`);
});

Deno.test('outside the current slot and on inactive/other-date events only the staged target is eligible', async () => {
  for (const now of [new Date('2026-10-13T08:59:59Z'), new Date('2026-10-13T09:20:00Z'), new Date('2026-10-14T09:10:00Z')]) {
    const f = fixture(); f.schedule();
    const result = await f.run(now);
    assert(result.enabled && result.source === 'staged');
  }
  for (const patch of [{ is_active: false }, { status: 'archived' }, { status: 'completed' }]) {
    const f = fixture(); f.schedule(); Object.assign(f.tables.timeslot_events[0], patch);
    const result = await f.run();
    assert(result.enabled && result.source === 'staged');
  }
});

Deno.test('current schedule with unavailable or foreign reservation/film never substitutes another film', async () => {
  for (const failure of ['foreign-reservation', 'wrong-event', 'foreign-film', 'missing-film', 'inactive-film', 'missing-media']) {
    const f = fixture(); f.schedule();
    if (failure === 'foreign-reservation') f.tables.timeslot_reservations[0].organization_id = FOREIGN;
    if (failure === 'wrong-event') f.tables.timeslot_reservations[0].event_id = 'another-event';
    if (failure === 'foreign-film') f.tables.timeslot_reservations[0].film = 'Foreign film';
    if (failure === 'missing-film') f.tables.timeslot_reservations[0].film = 'Unknown';
    if (failure === 'inactive-film') f.tables.experiences[1].status = 'inactive';
    if (failure === 'missing-media') f.tables.experiences[1].video_file_name = null;
    equal(await f.run(), { enabled: false });
  }
});

Deno.test('foreign event/assignment cannot authorize a scheduled selection', async () => {
  for (const table of ['timeslot_events', 'timeslot_assignments']) {
    const f = fixture(); f.schedule();
    f.tables[table][0].organization_id = FOREIGN;
    const result = await f.run();
    assert(result.enabled && result.source === 'staged' && result.experience_id === 'staged');
  }
});

Deno.test('unconfigured or invalid zones and overlapping schedule assignments fail closed', async () => {
  for (const zone of [undefined, null, '', 'not-a-zone', 'Europe/Missing', 'posix/Europe/Athens']) {
    const f = fixture(); f.schedule(); f.tables.timeslot_events[0].time_zone = zone;
    equal(await f.run(), { enabled: false });
  }
  const f = fixture(); f.schedule();
  f.tables.timeslot_assignments.push({ ...f.tables.timeslot_assignments[0], id: 'duplicate' });
  equal(await f.run(), { enabled: false });
});

Deno.test('duplicate same-organization film names fail closed instead of choosing arbitrarily', async () => {
  const f = fixture(); f.schedule();
  f.tables.experiences.push({ ...f.tables.experiences[1], id: 'ambiguous' });
  equal(await f.run(), { enabled: false });
});

Deno.test('overnight assignments belong to the next date in the configured venue zone', async () => {
  const f = fixture(); f.schedule();
  Object.assign(f.tables.timeslot_events[0], { start_time: '23:00:00', end_time: '02:00:00' });
  f.tables.timeslot_assignments[0].timeslot = '00:00-00:20';
  const result = await f.run(new Date('2026-10-13T21:10:00Z'));
  assert(result.enabled && result.source === 'timeslot');
  const previous = await f.run(new Date('2026-10-12T21:10:00Z'));
  assert(previous.enabled && previous.source === 'staged');
});

Deno.test('DST gaps and repeated-hour schedules do not select an arbitrary instant', async () => {
  for (const [date, now] of [['2026-03-08', '2026-03-08T07:10:00Z'], ['2026-11-01', '2026-11-01T05:10:00Z']]) {
    const f = fixture(); f.schedule();
    Object.assign(f.tables.timeslot_events[0], { time_zone: 'America/New_York', event_date: date, start_time: '00:00:00', end_time: '04:00:00' });
    f.tables.timeslot_assignments[0].timeslot = date.includes('03-08') ? '02:00-02:20' : '01:00-01:20';
    equal(await f.run(new Date(now)), { enabled: false });
  }
});

Deno.test('required query failures disable kiosk rather than rejecting heartbeat delivery', async () => {
  for (const table of ['pods', 'timeslot_events', 'timeslot_assignments', 'timeslot_reservations', 'experiences']) {
    for (const reject of [false, true]) {
      const f = fixture(); f.schedule();
      (reject ? f.throws : f.errors).add(table);
      equal(await f.run(), { enabled: false });
    }
  }
});

Deno.test('intro toggle, malformed settings, and disabled subtitles are respected', async () => {
  for (const failure of ['disabled', 'malformed', 'query-error']) {
    const f = fixture();
    if (failure === 'disabled') f.tables.app_settings[0].value = 'false';
    if (failure === 'malformed') f.tables.app_settings[1].value = 'not-json';
    if (failure === 'query-error') f.errors.add('app_settings');
    f.tables.pods[0].subtitle_enabled = false;
    const result = await f.run();
    assert(result.enabled);
    equal(result.intro_video_file_names, []);
    equal(result.subtitles, { enabled: false, language: null });
  }
});

Deno.test('resolver is declarative and stable across polls, not a command or playback-state writer', async () => {
  const f = fixture(); f.schedule();
  const first = await f.run();
  const second = await f.run(new Date(NOW.getTime() + 1000));
  equal(first, second);
  assert(f.calls.every(call => call.table !== 'pod_device_commands'));
  // The database boundary exposes only SELECT; there is no write capability.
});
