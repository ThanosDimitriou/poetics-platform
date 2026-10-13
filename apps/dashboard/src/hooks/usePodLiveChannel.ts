import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';
import { commandHint } from '@/lib/commandHint';
import type { RealtimeChannel } from '@supabase/supabase-js';

/**
 * Dashboard-side consumer of the private `pods:{organization_id}` Realtime channel
 * defined in docs/headset-realtime-spec.md.
 *
 * This is the control fast path only. Presence provides prompt online/offline
 * hints and command notifications trigger an authenticated durable poll. The
 * telemetry listener is retained for compatibility; hardened devices use HTTP
 * telemetry because device broadcasts on this shared topic are prohibited.
 *
 * The DB heartbeat + postgres_changes path (usePodDevices) stays authoritative —
 * if no device has joined the channel yet, everything here is simply empty and
 * the dashboard transparently falls back to the DB-backed data.
 */

export interface LivePresence {
  device_id: string;
  pod_id: string | null;
  playback_state: string;
  battery_percent?: number | null;
  updated_at?: string;
}

export interface LiveTelemetry {
  device_id: string;
  playback_state: string;
  playback_position_seconds: number;
  playback_duration_seconds: number;
  current_experience_id: string | null;
  battery_percent?: number | null;
  is_charging?: boolean;
  temperature_celsius?: number | null;
  heartbeat_at?: string;
  /** Epoch ms when the dashboard received this broadcast (locally stamped). */
  received_at?: number;
}

export type PodLiveStatus = 'idle' | 'connecting' | 'connected' | 'error';

/** Whether a valid auth token was present at the last session check. */
export type PodLiveAuthState = 'unknown' | 'present' | 'absent';

export interface PodLiveSnapshot {
  /** presence keyed by device_id — a device is "live" if it's present here */
  presence: Map<string, LivePresence>;
  /** latest broadcast telemetry keyed by device_id */
  telemetry: Map<string, LiveTelemetry>;
  /** current subscription status of the live `pods:{org}` channel */
  status: PodLiveStatus;
  /** epoch ms of the last received telemetry broadcast (null if none yet) */
  lastTelemetryAt: number | null;
  /** result of the most recent auth-token check */
  authState: PodLiveAuthState;
  /** epoch ms of the most recent auth-token check (null if never checked) */
  lastTokenCheckAt: number | null;
}

// ---- Debug logging ---------------------------------------------------------
// Diagnostics for the headset⇄dashboard realtime handshake. Off by default;
// flip on from the dashboard console with:  localStorage.podsLiveDebug = '1'
// then reload. Logs subscribe status, presence joins, and every telemetry
// broadcast (including malformed ones) so we can confirm the companion app's
// sends are actually landing.
function liveDebugEnabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('podsLiveDebug') === '1';
  } catch {
    return false;
  }
}
function liveLog(...args: unknown[]) {
  if (liveDebugEnabled()) console.log('%c[pods-live]', 'color:#6EA8FE;font-weight:600', ...args);
}

// ---- Singleton channel manager (ref-counted, org-scoped) -------------------

let channel: RealtimeChannel | null = null;
let currentOrgId: string | null = null;
let refCount = 0;
let subscribedChannel: RealtimeChannel | null = null;

let presence = new Map<string, LivePresence>();
let telemetry = new Map<string, LiveTelemetry>();
let status: PodLiveStatus = 'idle';
let lastTelemetryAt: number | null = null;
let authState: PodLiveAuthState = 'unknown';
let lastTokenCheckAt: number | null = null;
let snapshot: PodLiveSnapshot = { presence, telemetry, status, lastTelemetryAt, authState, lastTokenCheckAt };

/** Stamp the result of an auth-token check so the diagnostics panel can show it. */
function recordTokenCheck(token: string | null) {
  authState = token ? 'present' : 'absent';
  lastTokenCheckAt = Date.now();
  emit();
}

const listeners = new Set<() => void>();

// ---- Auto-retry / self-healing --------------------------------------------
// When the channel errors out (CHANNEL_ERROR / TIMED_OUT / CLOSED), the socket
// won't come back on its own. Previously the dashboard stayed "Disconnected"
// until a full page reload. Now we automatically rebuild with capped backoff so
// the live channel re-joins without any user action — even while the tab is
// foreground and "online" (where the visibility/focus watchdog never fires).
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 30_000;

// ---- Auth-token polling fallback --------------------------------------------
// Complements onAuthStateChange for the rare case where the INITIAL_SESSION
// event fires before our listener is installed, or never fires at all.
let tokenPollTimer: ReturnType<typeof setTimeout> | null = null;
let tokenPollCount = 0;
const TOKEN_POLL_MAX = 20;

function clearRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function clearTokenPoll() {
  if (tokenPollTimer) {
    clearTimeout(tokenPollTimer);
    tokenPollTimer = null;
  }
  tokenPollCount = 0;
}

function scheduleReconnect() {
  if (retryTimer || !currentOrgId || refCount <= 0) return;
  const delay = Math.min(RETRY_BASE_MS * 2 ** retryAttempt, RETRY_MAX_MS);
  retryAttempt++;
  liveLog(`scheduling reconnect attempt ${retryAttempt} in ${delay}ms`);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!currentOrgId || refCount <= 0) return;
    const orgId = currentOrgId;
    if (channel) {
      const previousChannel = channel;
      channel = null;
      if (subscribedChannel === previousChannel) subscribedChannel = null;
      void supabase.removeChannel(previousChannel);
    }
    presence = new Map();
    telemetry = new Map();
    status = 'connecting';
    emit();
    buildChannel(orgId);
  }, delay);
}

function startTokenPoll() {
  if (tokenPollTimer || status === 'connected') return;
  tokenPollCount = 0;

  const poll = async () => {
    if (status === 'connected' || !currentOrgId || refCount <= 0) {
      clearTokenPoll();
      return;
    }
    tokenPollCount++;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token ?? null;
      recordTokenCheck(token);
      if (token) {
        liveLog(`auth token found via poll (attempt ${tokenPollCount}) — rebuilding live channel`);
        clearTokenPoll();
        await supabase.realtime.setAuth(token);
        reconnectPodLiveChannel();
        return;
      }
    } catch (e) {
      liveLog('token poll error', e);
    }
    if (tokenPollCount >= TOKEN_POLL_MAX) {
      liveLog(`auth token poll exhausted after ${TOKEN_POLL_MAX} attempts`);
      clearTokenPoll();
      return;
    }
    tokenPollTimer = setTimeout(poll, 500);
  };

  tokenPollTimer = setTimeout(poll, 500);
}

function emit() {
  // New top-level object each time so useSyncExternalStore detects the change.
  snapshot = { presence, telemetry, status, lastTelemetryAt, authState, lastTokenCheckAt };
  listeners.forEach((l) => l());
}

function rebuildPresence() {
  if (!channel) return;
  const state = channel.presenceState<LivePresence>();
  const next = new Map<string, LivePresence>();
  for (const key of Object.keys(state)) {
    const entries = state[key];
    const latest = entries[entries.length - 1];
    if (latest?.device_id) next.set(latest.device_id, latest);
  }
  presence = next;
  liveLog(
    `presence sync — keys=${Object.keys(state).length}, devices=${next.size}`,
    Array.from(next.values()).map((p) => ({ device_id: p.device_id, state: p.playback_state })),
  );
  emit();
}

async function applyRealtimeAuth(): Promise<string | null> {
  // Private channels authorize against `realtime.messages` RLS using the
  // logged-in user's JWT. supabase-js only attaches that token to the realtime
  // socket if `setAuth` has run with a fresh access token. Without it the
  // private `pods:{org}` channel's join handshake never completes and the
  // dashboard sits on "Connecting" forever (falling back to the DB heartbeat).
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token ?? null;
    recordTokenCheck(token);
    if (token) {
      await supabase.realtime.setAuth(token);
      liveLog('realtime auth token applied');
    } else {
      liveLog('realtime auth token not available yet');
    }
    return token;
  } catch (e) {
    recordTokenCheck(null);
    liveLog('⚠️ failed to apply realtime auth token', e);
    return null;
  }
}

// ---- Auth-token readiness watchdog ----------------------------------------
// On a cold load, buildChannel() runs before supabase-js has finished restoring
// / refreshing the session from localStorage, so applyRealtimeAuth() reads a
// null token and the private-channel join is rejected — the dashboard sits on
// "Connecting" until a manual page refresh (where the token is already present).
// This listener fires the moment a valid token arrives (SIGNED_IN /
// TOKEN_REFRESHED / INITIAL_SESSION). It re-applies the token to the socket and,
// if the live channel isn't connected yet, rebuilds it so the handshake can
// finally complete — no refresh needed.
let authWatchdogInstalled = false;

function installAuthWatchdog() {
  if (authWatchdogInstalled) return;
  authWatchdogInstalled = true;

  // Defensive: check current session immediately in case INITIAL_SESSION already
  // fired before our listener was registered (common on fast cold loads).
  void supabase.auth.getSession().then(({ data }) => {
    const token = data.session?.access_token ?? null;
    recordTokenCheck(token);
    if (token && currentOrgId && refCount > 0 && status !== 'connected') {
      void supabase.realtime.setAuth(token);
      liveLog('auth token found on watchdog install — rebuilding live channel');
      reconnectPodLiveChannel();
    }
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    const token = session?.access_token ?? null;
    if (!token) return;
    // Keep the realtime socket's token fresh on every refresh.
    void supabase.realtime.setAuth(token);
    // If we have consumers and the channel hasn't completed its handshake,
    // the previous build likely subscribed without a token — rebuild now.
    if (currentOrgId && refCount > 0 && status !== 'connected') {
      liveLog(`auth token arrived (${_event}) — rebuilding live channel`);
      reconnectPodLiveChannel();
    }
  });
}

function buildChannel(orgId: string) {
  liveLog(`opening channel pods:${orgId} (private)`);
  const ch = supabase.channel(`pods:${orgId}`, {
    config: { private: true, broadcast: { self: false } },
  });

  ch.on('presence', { event: 'sync' }, rebuildPresence)
    .on('presence', { event: 'join' }, rebuildPresence)
    .on('presence', { event: 'leave' }, rebuildPresence)
    .on('broadcast', { event: 'telemetry' }, ({ payload }) => {
      const t = payload as LiveTelemetry;
      if (!t?.device_id) {
        liveLog('⚠️ telemetry broadcast received WITHOUT device_id — dropping', payload);
        return;
      }
      const recvMs = Date.now();
      const next = new Map(telemetry);
      next.set(t.device_id, { ...t, received_at: recvMs });
      telemetry = next;
      lastTelemetryAt = recvMs;
      liveLog(
        `telemetry ← ${t.device_id} state=${t.playback_state} pos=${t.playback_position_seconds}/${t.playback_duration_seconds}`,
      );
      emit();
    });

  status = 'connecting';
  emit();
  channel = ch;
  // Attach the auth token to the realtime socket *before* subscribing so the
  // private-channel RLS authorization can complete the join handshake.
  void applyRealtimeAuth().then((token) => {
    if (channel !== ch) return;
    if (!token) {
      liveLog('no auth token available, deferring subscribe and polling for auth');
      startTokenPoll();
      return;
    }
    if (subscribedChannel === ch) return;
    subscribedChannel = ch;
    ch.subscribe((s) => {
      if (channel !== ch) return;
      liveLog(`subscribe status: ${s}`);
      if (s === 'SUBSCRIBED') {
        status = 'connected';
        clearTokenPoll();
        // Healthy again — reset backoff and cancel any pending retry.
        retryAttempt = 0;
        clearRetry();
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
        status = 'error';
        // Self-heal: rebuild the channel after a backoff instead of staying dead.
        scheduleReconnect();
      } else {
        status = 'connecting';
      }
      emit();
    });
  });
}

function ensureChannel(orgId: string | null) {
  if (orgId === currentOrgId && channel) return;
  clearRetry();
  clearTokenPoll();
  retryAttempt = 0;
  if (channel) {
    const previousChannel = channel;
    channel = null;
    if (subscribedChannel === previousChannel) subscribedChannel = null;
    void supabase.removeChannel(previousChannel);
  }
  currentOrgId = orgId;
  presence = new Map();
  telemetry = new Map();
  status = orgId ? 'connecting' : 'idle';
  emit();
  if (orgId) buildChannel(orgId);
}

function acquire(orgId: string | null) {
  installAuthWatchdog();
  refCount++;
  ensureChannel(orgId);
}

function release() {
  refCount--;
  if (refCount <= 0) {
    refCount = 0;
    clearRetry();
    clearTokenPoll();
    retryAttempt = 0;
    if (channel) {
      const previousChannel = channel;
      channel = null;
      if (subscribedChannel === previousChannel) subscribedChannel = null;
      void supabase.removeChannel(previousChannel);
    }
    currentOrgId = null;
    presence = new Map();
    telemetry = new Map();
    status = 'idle';
    lastTelemetryAt = null;
    authState = 'unknown';
    lastTokenCheckAt = null;
    snapshot = { presence, telemetry, status, lastTelemetryAt, authState, lastTokenCheckAt };
  }
}

/**
 * Notify a headset that a durable command is ready to poll.
 * Returns true if the broadcast was emitted (channel joined). The durable
 * `pod_device_commands` row remains the only executable payload. Shared-topic
 * readers receive no guest names, filenames or other private command data.
 */
export async function broadcastDeviceCommand(
  deviceId: string,
  commandId: string,
  command: string,
  _payload: Record<string, unknown>,
): Promise<boolean> {
  if (!channel) return false;
  try {
    const result = await channel.send({
      type: 'broadcast',
      event: 'command_hint',
      payload: commandHint(deviceId, commandId, command),
    });
    return result === 'ok';
  } catch {
    return false;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Force the live `pods:{org}` channel to tear down and re-join. Used by the
 * realtime recovery watchdog after the tab wakes / the network returns, where
 * the socket can be a silently-dead "zombie" that never reports an error.
 */
export function reconnectPodLiveChannel() {
  if (!currentOrgId) return;
  const orgId = currentOrgId;
  clearRetry();
  retryAttempt = 0;
  if (channel) {
    const previousChannel = channel;
    channel = null;
    if (subscribedChannel === previousChannel) subscribedChannel = null;
    void supabase.removeChannel(previousChannel);
  }
  presence = new Map();
  telemetry = new Map();
  status = 'connecting';
  emit();
  buildChannel(orgId);
}

function getSnapshot(): PodLiveSnapshot {
  return snapshot;
}

/**
 * Subscribe to the live pod channel for the active org. Ref-counted: the channel
 * is opened on first mount and torn down when the last consumer unmounts.
 */
export function usePodLiveChannel(enabled = true): PodLiveSnapshot {
  const orgId = useOrganizationId();

  // Stable store subscription (listener registration only) — never re-subscribes
  // on org change, so React doesn't churn it every render.
  const store = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Channel lifecycle is tied to the org: acquire on mount / org change, release
  // on unmount. ensureChannel() rebuilds the socket when the org id changes.
  useEffect(() => {
    if (!enabled) return;
    acquire(orgId);
    return () => release();
  }, [enabled, orgId]);

  return store;
}
