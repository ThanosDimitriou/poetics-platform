import { createContext, createElement, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { usePodLiveChannel, reconnectPodLiveChannel } from '@/hooks/usePodLiveChannel';
import { useRealtimeRecovery } from '@/hooks/useRealtimeRecovery';
import { useOrganizationId } from '@/hooks/useOrganization';
import { hasRecentDeviceSignal } from '@/lib/deviceFreshness';

export interface PodDeviceRow {
  id: string;
  organization_id: string;
  pod_id: string | null;
  model: string;
  status: string;
  last_seen_at: string | null;
  paired_at: string | null;
  retired_at?: string | null;
}

export interface PodDeviceTelemetryRow {
  device_id: string;
  battery_percent: number | null;
  temperature_celsius: number | null;
  is_charging: boolean;
  current_experience_id: string | null;
  playback_state: string;
  playback_position_seconds: number;
  playback_duration_seconds: number;
  /** Subtitle languages/tracks the headset reports it currently has available. */
  subtitle_tracks: string[] | null;
  heartbeat_at: string;
}

export interface PodDeviceInfo {
  device: PodDeviceRow;
  telemetry: PodDeviceTelemetryRow | null;
  isOnline: boolean;
  /** Milliseconds since the last telemetry heartbeat (Infinity if none). */
  telemetryStaleMs: number;
  /**
   * Playback state reported via the live *presence* channel (sub-200ms,
   * re-tracked by the headset on every state change — see realtime spec §4).
   * This is our fastest transition signal even when broadcast `telemetry`
   * isn't landing and the DB heartbeat is still ~10s behind. `null` when the
   * device isn't present on the live channel.
   */
  livePlaybackState: string | null;
}

const DB_FALLBACK_POLL_MS = 5_000;
const LIVE_TELEMETRY_ONLINE_MS = 12_000;

async function fetchDevices(organizationId: string) {
  const [d, t] = await Promise.all([
    supabase.from('pod_devices').select('id, organization_id, pod_id, model, status, last_seen_at, paired_at, retired_at').is('retired_at', null).eq('organization_id', organizationId),
    supabase.from('pod_device_telemetry').select('*').eq('organization_id', organizationId),
  ]);
  return {
    devices: (d.data ?? []) as PodDeviceRow[],
    telemetry: (t.data ?? []) as PodDeviceTelemetryRow[],
  };
}

function upsertByKey<T>(rows: T[], nextRow: T, key: keyof T): T[] {
  const index = rows.findIndex((row) => row[key] === nextRow[key]);
  if (index === -1) return [...rows, nextRow];
  const next = [...rows];
  next[index] = { ...next[index], ...nextRow };
  return next;
}

/**
 * Heavy implementation — runs the device/telemetry query, two realtime
 * subscriptions, the live presence/broadcast channel, and a single shared
 * "now" ticker. This must run EXACTLY ONCE per app (see {@link PodDevicesProvider}),
 * otherwise every pod card that reads device state would spin up its own copy of
 * all of the above, turning the dashboard into O(N²) work with N timers.
 */
function usePodDevicesData(): { byPodId: Map<string, PodDeviceInfo> } {
  const qc = useQueryClient();
  const organizationId = useOrganizationId();
  const [now, setNow] = useState(Date.now());
  const queryKey = ['pod_devices_all', organizationId] as const;

  const { data } = useQuery({
    queryKey,
    queryFn: () => fetchDevices(organizationId!),
    enabled: !!organizationId,
    staleTime: DB_FALLBACK_POLL_MS,
    // Realtime (postgres_changes + live broadcast) is the primary freshness path;
    // this poll is the fallback path when a device skips presence or a realtime
    // event is missed, so keep it reasonably tight.
    refetchInterval: DB_FALLBACK_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });

  useSharedRealtimeChannel([
    {
      table: 'pod_devices',
      callback: (payload) => {
        if (!payload) {
          qc.invalidateQueries({ queryKey: ['pod_devices_all'] });
          return;
        }

        if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') && payload.new) {
          const row = payload.new as unknown as PodDeviceRow;
          qc.setQueryData(queryKey, (old: Awaited<ReturnType<typeof fetchDevices>> | undefined) => {
            if (!old) {
              queueMicrotask(() => qc.invalidateQueries({ queryKey: ['pod_devices_all'] }));
              return old;
            }
            return {
              ...old,
              devices: row.retired_at
                ? old.devices.filter(device => device.id !== row.id)
                : upsertByKey(old.devices, row, 'id'),
            };
          });
          return;
        }

        if (payload.eventType === 'DELETE' && payload.old) {
          const row = payload.old as unknown as PodDeviceRow;
          qc.setQueryData(queryKey, (old: Awaited<ReturnType<typeof fetchDevices>> | undefined) => {
            if (!old) return old;
            return {
              ...old,
              devices: old.devices.filter((device) => device.id !== row.id),
            };
          });
          return;
        }

        qc.invalidateQueries({ queryKey: ['pod_devices_all'] });
      },
    },
    {
      table: 'pod_device_telemetry',
      callback: (payload) => {
        if (!payload) {
          qc.invalidateQueries({ queryKey: ['pod_devices_all'] });
          return;
        }

        if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') && payload.new) {
          const row = payload.new as unknown as PodDeviceTelemetryRow;
          qc.setQueryData(queryKey, (old: Awaited<ReturnType<typeof fetchDevices>> | undefined) => {
            if (!old) {
              queueMicrotask(() => qc.invalidateQueries({ queryKey: ['pod_devices_all'] }));
              return old;
            }
            return {
              ...old,
              telemetry: upsertByKey(old.telemetry, row, 'device_id'),
            };
          });
          return;
        }

        if (payload.eventType === 'DELETE' && payload.old) {
          const row = payload.old as unknown as PodDeviceTelemetryRow;
          qc.setQueryData(queryKey, (old: Awaited<ReturnType<typeof fetchDevices>> | undefined) => {
            if (!old) return old;
            return {
              ...old,
              telemetry: old.telemetry.filter((telemetry) => telemetry.device_id !== row.device_id),
            };
          });
          return;
        }

        qc.invalidateQueries({ queryKey: ['pod_devices_all'] });
      },
    },
  ]);

  const hasPairedDevices = (data?.devices ?? []).some((device) => !!device.paired_at);

  // Live channel (presence + broadcast telemetry). Empty until a headset joins,
  // in which case everything below transparently falls back to the DB path.
  const live = usePodLiveChannel(hasPairedDevices);

  // Drives online/offline + telemetry-staleness recomputation (and the
  // heartbeat-age fallback). Live broadcast telemetry already re-renders this
  // hook on arrival (sub-200ms), so this ticker only needs to be fast enough
  // that a pod that stops broadcasting (finished/stopped/asleep) is detected as
  // stale/offline promptly instead of lingering as "playing". 3s keeps that
  // tight without meaningful render cost.
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 3_000);
    return () => clearInterval(i);
  }, []);

  // Memoize so the map identity is stable between renders that don't change the
  // underlying data. This keeps memoized pod cards from re-rendering needlessly.
  const byPodId = useMemo(() => {
    const map = new Map<string, PodDeviceInfo>();
    for (const device of data?.devices ?? []) {
      if (!device.pod_id || !device.paired_at) continue;
      const dbTelemetry = (data?.telemetry ?? []).find(t => t.device_id === device.id) ?? null;

      // Prefer live broadcast telemetry (sub-200ms) over the DB heartbeat upsert,
      // merging so DB-only fields (e.g. temperature) survive — BUT only while the
      // live entry is actually recent. The live map never expires its entries, so
      // a stale last broadcast (e.g. a terminal `finished` at the end of an intro,
      // or a `playing` from a headset that stopped broadcasting) would otherwise
      // keep overriding the fresher DB heartbeat indefinitely, freezing the
      // dashboard on a stale state until a full page reload cleared the map.
      const liveCandidate = live.telemetry.get(device.id);
      const liveRecvMs = liveCandidate?.received_at ?? 0;
      const liveFresh = !!liveCandidate && now - liveRecvMs < LIVE_TELEMETRY_ONLINE_MS;
      const liveTelemetry = liveFresh ? liveCandidate : undefined;
      const telemetry: PodDeviceTelemetryRow | null = liveTelemetry
        ? {
            device_id: device.id,
            battery_percent: liveTelemetry.battery_percent ?? dbTelemetry?.battery_percent ?? null,
            temperature_celsius: liveTelemetry.temperature_celsius ?? dbTelemetry?.temperature_celsius ?? null,
            is_charging: liveTelemetry.is_charging ?? dbTelemetry?.is_charging ?? false,
            current_experience_id: liveTelemetry.current_experience_id ?? dbTelemetry?.current_experience_id ?? null,
            playback_state: liveTelemetry.playback_state,
            playback_position_seconds: liveTelemetry.playback_position_seconds,
            playback_duration_seconds: liveTelemetry.playback_duration_seconds,
            // Track list is reported only via the DB heartbeat, so keep it from there.
            subtitle_tracks: dbTelemetry?.subtitle_tracks ?? [],
            heartbeat_at: liveTelemetry.heartbeat_at ?? new Date(liveRecvMs || now).toISOString(),
          }
        : dbTelemetry;

      // Presence is the ideal online signal, but some headset builds may emit live
      // telemetry before (or without) successful presence tracking. Treat a fresh
      // heartbeat/broadcast as proof-of-life too so playback becomes verified as
      // soon as telemetry lands instead of waiting for the next DB status update.
      const isPresent = live.presence.has(device.id);
      const lastSeenMs = device.last_seen_at ? Date.parse(device.last_seen_at) : 0;
      const heartbeatMs = telemetry?.heartbeat_at ? Date.parse(telemetry.heartbeat_at) : 0;
      const telemetryStaleMs = telemetry && heartbeatMs > 0 ? now - heartbeatMs : Infinity;
      const isOnline = hasRecentDeviceSignal(now, lastSeenMs, heartbeatMs, isPresent, LIVE_TELEMETRY_ONLINE_MS);
      const livePlaybackState = live.presence.get(device.id)?.playback_state ?? null;
      map.set(device.pod_id, { device, telemetry, isOnline, telemetryStaleMs, livePlaybackState });
    }
    return map;
  }, [data, live, now]);

  // ---- Live-channel presence self-heal -------------------------------------
  // Symptom: a headset shows up on the live channel, then silently disappears
  // from the dashboard's presence view and only comes back after a manual page
  // refresh. That happens when the dashboard's `pods:{org}` channel misses a
  // presence `sync`/`join` (transient `leave`, or a "zombie" socket that still
  // reports SUBSCRIBED but no longer receives presence updates). A fresh page
  // load re-joins the channel and gets the full presence state, which is why a
  // refresh "fixes" it.
  //
  // Detect that mismatch — channel says connected, presence is empty, yet the
  // DB heartbeat says at least one device is online — and force the live channel
  // to re-join so presence repopulates without any manual refresh. Capped at a
  // few attempts so a headset that legitimately runs DB-heartbeat-only (never
  // joins the live channel) doesn't trigger an endless reconnect loop.
  const onlineDbCount = useMemo(
    () => Array.from(byPodId.values()).filter((i) => i.isOnline).length,
    [byPodId],
  );
  const healAttempts = useRef(0);
  useEffect(() => {
    // Presence is healthy again — reset the attempt budget.
    if (live.presence.size > 0) {
      healAttempts.current = 0;
      return;
    }
    if (live.status !== 'connected') return;
    if (onlineDbCount === 0) return;
    if (healAttempts.current >= 3) return;
    const t = setTimeout(() => {
      healAttempts.current += 1;
      reconnectPodLiveChannel();
    }, 8_000);
    return () => clearTimeout(t);
  }, [live.status, live.presence, onlineDbCount]);

  return { byPodId };
}

// ---- Shared context so the heavy hook runs once for the whole app -----------

const EMPTY_MAP = new Map<string, PodDeviceInfo>();
const PodDevicesContext = createContext<{ byPodId: Map<string, PodDeviceInfo> }>({ byPodId: EMPTY_MAP });

/**
 * Provides device + telemetry state to the whole dashboard from a single
 * subscription. Mount once near the top of the authenticated tree.
 */
export function PodDevicesProvider({ children }: { children: ReactNode }) {
  const value = usePodDevicesData();
  // Re-establish realtime after sleep/network changes so the dashboard never
  // sits silently stale on a zombie websocket.
  useRealtimeRecovery();
  return createElement(PodDevicesContext.Provider, { value }, children);
}

export function usePodDevices() {
  return useContext(PodDevicesContext);
}

export function usePodDevice(podId: string): PodDeviceInfo | null {
  const { byPodId } = useContext(PodDevicesContext);
  return byPodId.get(podId) ?? null;
}
