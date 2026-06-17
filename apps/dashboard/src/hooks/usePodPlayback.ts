import { useState, useEffect, useRef } from 'react';
import { Pod } from '@/types/pod';
import { usePodDevice } from '@/hooks/usePodDevices';
import { useExperiences } from '@/hooks/useExperiences';
import { useIntroVideos } from '@/hooks/useIntroVideos';

/**
 * Authoritative, device-first playback state for a pod.
 *
 * The headset telemetry (`pod_device_telemetry`) is the source of truth for what
 * is *actually* playing. The `pods` row (`launch_state` / `selected_experience` /
 * `eta_end_at`) is treated only as a command/fallback layer:
 *   - it lets us show a brief "launching" state while a command is in flight, and
 *   - it lets us show an "unverified" countdown when the headset is unreachable.
 *
 * When the headset is online and reporting, what it says wins — even if it
 * contradicts the operator-intent fields on the pod row.
 */
export type PlaybackPhase =
  | 'idle'
  | 'launching'
  | 'intro'
  | 'playing'
  | 'paused'
  | 'finished'
  | 'error'
  | 'unverified';

export interface PodPlaybackState {
  phase: PlaybackPhase;
  /** True for any non-idle phase that should render as "occupied". */
  isActive: boolean;
  experienceName: string | null;
  position: number;
  duration: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  totalSeconds: number;
  progress: number;
  isOvertime: boolean;
  isWarning: boolean;
  formattedRemaining: string;
  /** Whether the countdown is driven by live device data or operator intent. */
  source: 'device' | 'intent';
  /** True only when the headset itself confirms the playback. */
  verified: boolean;
  /** Whether a meaningful countdown is available (a known duration). */
  hasCountdown: boolean;
  /** True while the headset is playing an unskippable intro clip (pre-roll). */
  isIntro: boolean;
}

// Telemetry older than this is considered stale and falls back to intent.
// Kept tight so a headset that stops/sleeps without sending a terminal state
// drops off "live truth" quickly instead of lingering as "playing".
const FRESH_MS = 10_000;
// Grace window after a launch command before we trust the device's "idle".
const LAUNCH_GRACE_MS = 12_000;
// If live presence briefly confirms playback, keep that confirmation latched for
// one slow-heartbeat cycle so a transient presence drop doesn't snap the UI back
// to idle before the first DB telemetry "playing" heartbeat lands.
const PRESENCE_BRIDGE_MS = 20_000;
// If the headset keeps heartbeating "playing" but its reported position never
// advances for this long, the device is actually stalled/asleep — not playing.
const STALL_MS = 12_000;
// How far past a scheduled end (`eta_end_at`) we keep showing an offline,
// unverified session before giving up on it — the headset clearly never
// confirmed the run, so beyond this it's a phantom, not "now playing".
const UNVERIFIED_OVERRUN_MS = 120_000;
// For an unverified session with NO scheduled end (count-up launch) we can't
// reason about overrun, so we only trust the operator intent for a bounded
// window after launch while the headset is offline. After that it's stale.
const UNVERIFIED_NO_ETA_MAX_MS = 300_000;
// ExoPlayer may briefly report a terminal/loading transition between playlist
// items. Keep the same local session through that gap so intro → main doesn't
// become two separate dashboard timers.
const PLAYLIST_TRANSITION_BRIDGE_MS = 5_000;

function formatCountdown(seconds: number): string {
  const abs = Math.abs(seconds);
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  const prefix = seconds < 0 ? '+' : '';
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remainMins = mins % 60;
    return `${prefix}${hrs}h ${remainMins.toString().padStart(2, '0')}m`;
  }
  return `${prefix}${mins}:${secs.toString().padStart(2, '0')}`;
}

export function usePodPlayback(pod: Pod): PodPlaybackState | null {
  const [now, setNow] = useState(Date.now());
  const device = usePodDevice(pod.id);
  const { experiences } = useExperiences();
  const introVideos = useIntroVideos();

  const tel = device?.telemetry ?? null;
  const deviceOnline = !!device?.isOnline;
  const telFresh = !!tel && Date.now() - new Date(tel.heartbeat_at).getTime() < FRESH_MS;
  const deviceState = tel?.playback_state ?? 'idle';
  const deviceTrusted = deviceOnline && telFresh && !!tel;

  const launchedAtMs = pod.launched_at ? new Date(pod.launched_at).getTime() : 0;
  const recentlyLaunched = launchedAtMs > 0 && Date.now() - launchedAtMs < LAUNCH_GRACE_MS;
  const intentLaunched = pod.launch_state === 'launched' && launchedAtMs > 0;
  const launchKey = intentLaunched ? `${pod.id}:${launchedAtMs}` : null;

  // Live presence playback_state (sub-200ms, re-tracked on every state change).
  // This is the fastest transition signal we get — it lands the instant the
  // headset starts a film, well before the ~10s DB heartbeat writes "playing"
  // and even when broadcast `telemetry` isn't arriving. We use it only to flip
  // an operator-launched pod out of "launching" into a live countdown sooner;
  // the device's own telemetry still takes over the moment it's fresh.
  const presenceState = device?.livePlaybackState ?? null;
  const presenceBridgeRef = useRef<{
    launchKey: string | null;
    confirmedAt: number;
    phase: 'playing' | 'paused' | null;
  }>({
    launchKey: null,
    confirmedAt: 0,
    phase: null,
  });
  const presenceBridge = presenceBridgeRef.current ?? {
    launchKey: null,
    confirmedAt: 0,
    phase: null,
  };
  if (presenceBridgeRef.current == null) {
    presenceBridgeRef.current = presenceBridge;
  }
  if (!launchKey) {
    presenceBridge.launchKey = null;
    presenceBridge.confirmedAt = 0;
    presenceBridge.phase = null;
  } else {
    if (presenceBridge.launchKey !== launchKey) {
      presenceBridge.launchKey = launchKey;
      presenceBridge.confirmedAt = 0;
      presenceBridge.phase = null;
    }
    if (presenceState === 'playing' || presenceState === 'paused') {
      presenceBridge.confirmedAt = Date.now();
      presenceBridge.phase = presenceState;
    }
  }
  const latchedPresencePhase =
    launchKey &&
    presenceBridge.launchKey === launchKey &&
    presenceBridge.phase &&
    now - presenceBridge.confirmedAt < PRESENCE_BRIDGE_MS
      ? presenceBridge.phase
      : null;
  const presenceConfirmedPhase =
    presenceState === 'playing' || presenceState === 'paused'
      ? presenceState
      : latchedPresencePhase;
  const presencePlaying = presenceConfirmedPhase === 'playing' || presenceConfirmedPhase === 'paused';

  // Local playback-session clock used only for intro detection. Headsets report
  // each playlist item as its own media timer, so the main video can restart at
  // 0 after the intro. If we keyed intro detection off the current media position
  // alone, the beginning of the main video would be mislabeled as "Intro". This
  // ref latches the first observed active timer and survives the intro→main item
  // transition, including a very short finished/loading gap.
  const introSessionRef = useRef<{
    podId: string | null;
    launchKey: string | null;
    startedAtMs: number;
    terminalAtMs: number | null;
  }>({
    podId: null,
    launchKey: null,
    startedAtMs: 0,
    terminalAtMs: null,
  });
  const introSession = introSessionRef.current;
  if (launchKey && introSession.launchKey !== launchKey) {
    introSession.podId = null;
    introSession.launchKey = launchKey;
    introSession.startedAtMs = 0;
    introSession.terminalAtMs = null;
  }
  if (deviceTrusted && tel && introSession.podId === pod.id) {
    const activeState = deviceState === 'playing' || deviceState === 'paused' || deviceState === 'loading';
    if (!activeState && (deviceState === 'idle' || deviceState === 'finished' || deviceState === 'error')) {
      introSession.terminalAtMs = introSession.terminalAtMs ?? now;
      if (now - introSession.terminalAtMs > PLAYLIST_TRANSITION_BRIDGE_MS) {
        introSession.podId = null;
        introSession.launchKey = null;
        introSession.startedAtMs = 0;
        introSession.terminalAtMs = null;
      }
    }
  }

  // ---- Stall detection ----
  // A genuinely playing headset advances its reported position. If new heartbeats
  // keep arriving while the position stays frozen, the device is asleep/stalled and
  // is sending a stale "playing" state — don't render it as active playback.
  const stallRef = useRef<{ hbMs: number; pos: number; stalledSince: number | null; motionConfirmed: boolean }>({
    hbMs: 0, pos: -1, stalledSince: null, motionConfirmed: false,
  });
  useEffect(() => {
    if (!tel) {
      stallRef.current = { hbMs: 0, pos: -1, stalledSince: null, motionConfirmed: false };
      return;
    }
    const hbMs = new Date(tel.heartbeat_at).getTime();
    const ref = stallRef.current;
    if (hbMs !== ref.hbMs) {
      const advancing = ref.pos >= 0 && tel.playback_position_seconds > ref.pos;
      if (advancing) ref.motionConfirmed = true;
      if (tel.playback_state === 'playing' && ref.pos >= 0 && !advancing) {
        ref.stalledSince = ref.stalledSince ?? Date.now();
      } else {
        ref.stalledSince = null;
        if (tel.playback_state !== 'playing') {
          ref.motionConfirmed = false;
        }
      }
      ref.hbMs = hbMs;
      ref.pos = tel.playback_position_seconds;
    }
  }, [tel]);

  const observedStall =
    !!stallRef.current &&
    stallRef.current.stalledSince != null &&
    Date.now() - stallRef.current.stalledSince > STALL_MS;

  // ---- Immediate (single-snapshot) stall detection ----
  // Observed stall detection needs ~STALL_MS of accumulated heartbeats, so after a
  // full page reload it has no history and briefly shows a stale "playing". To avoid
  // that flash, cross-check the reported position against wall-clock time since launch:
  // a genuinely playing headset's position tracks elapsed time, so if it lags far
  // behind, the device froze (asleep) even though it keeps heartbeating "playing".
  let snapshotStall = false;
  let snapshotMotionConfirmed = false;
  if (tel && deviceState === 'playing' && !recentlyLaunched) {
    if (launchedAtMs > 0) {
      const hbMs = new Date(tel.heartbeat_at).getTime();
      const expectedPos = (hbMs - launchedAtMs) / 1000;
      snapshotMotionConfirmed = tel.playback_position_seconds >= Math.max(0, expectedPos - STALL_MS / 1000);
      snapshotStall = tel.playback_position_seconds < expectedPos - STALL_MS / 1000;
    } else {
      // Device-driven playback (e.g. kiosk mode auto-play) has no operator launch to
      // reference, so we can't reconstruct an expected position from wall-clock time.
      // A fresh "playing" heartbeat with a positive position is trusted immediately;
      // the observed-stall detection still catches a frozen device over STALL_MS.
      snapshotMotionConfirmed = tel.playback_position_seconds > 0;
    }
  }

  const playbackStalled = observedStall || snapshotStall;

  // Should we keep a 1s ticker running? Only when something is animating.
  const deviceActive = deviceTrusted && (
    (deviceState === 'playing' && !playbackStalled)
    || deviceState === 'paused'
    || deviceState === 'loading'
  );
  const shouldTick = deviceActive || recentlyLaunched || (intentLaunched && (!deviceTrusted || presencePlaying));

  useEffect(() => {
    if (!shouldTick) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [shouldTick]);

  const resolveExperienceName = (): string | null => {
    if (tel?.current_experience_id) {
      const match = experiences.find(e => e.id === tel.current_experience_id);
      if (match) return match.name;
    }
    return pod.selected_experience || null;
  };

  // Expected length (seconds) of the assigned experience's MAIN film, from the
  // operator estimate. Used to tell an intro pre-roll apart from the main video.
  const resolveExpectedSeconds = (): number => {
    let match = tel?.current_experience_id
      ? experiences.find(e => e.id === tel.current_experience_id)
      : undefined;
    if (!match && pod.selected_experience) {
      match = experiences.find(e => e.name === pod.selected_experience);
    }
    if (!match) return 0;
    return (match.duration_minutes ?? 0) * 60 + (match.duration_seconds ?? 0);
  };

  const resolveIntroWindow = (reportedDuration: number): number => {
    if (!introVideos.enabled || introVideos.count === 0) return 0;

    let introWindow = introVideos.durationSeconds;
    if (introWindow <= 0) {
      const expected = resolveExpectedSeconds();
      if (expected <= 0) return 0;
      introWindow = reportedDuration - expected;
    }

    // Need a meaningful head (intros add real length) before we call it an intro.
    return introWindow >= 2 ? introWindow : 0;
  };

  const resolveIntroSessionStart = (position: number): number => {
    const ref = introSessionRef.current;
    if (!deviceTrusted || !tel) return ref.startedAtMs;

    const activeState = deviceState === 'playing' || deviceState === 'paused' || deviceState === 'loading';
    if (!activeState) {
      if (deviceState === 'idle' || deviceState === 'finished' || deviceState === 'error') {
        ref.terminalAtMs = ref.terminalAtMs ?? now;
        if (now - ref.terminalAtMs > PLAYLIST_TRANSITION_BRIDGE_MS) {
          ref.podId = null;
          ref.startedAtMs = 0;
          ref.terminalAtMs = null;
        }
      }
      return ref.startedAtMs;
    }

    const continuingSession =
      ref.podId === pod.id &&
      ref.startedAtMs > 0 &&
      (ref.terminalAtMs == null || now - ref.terminalAtMs <= PLAYLIST_TRANSITION_BRIDGE_MS);

    if (!continuingSession) {
      const hbMs = new Date(tel.heartbeat_at).getTime();
      ref.podId = pod.id;
      ref.launchKey = launchKey ?? null;
      ref.startedAtMs = Math.max(0, hbMs - Math.max(0, position) * 1000);
    }
    ref.terminalAtMs = null;
    return ref.startedAtMs;
  };

  // Intro detection is based on elapsed wall-clock time from the first observed
  // playlist item, not on the current media item's position. This correctly marks
  // the first timer as "Intro Playing" and prevents the main video's reset-to-0
  // timer from being mislabeled as a second intro.
  const detectIntro = (position: number, reportedDuration: number): boolean => {
    const introWindow = resolveIntroWindow(reportedDuration);
    if (introWindow <= 0) return false;

    const hasLatchedSession = introSessionRef.current.podId === pod.id && introSessionRef.current.startedAtMs > 0;
    if (!hasLatchedSession && intentLaunched && launchedAtMs > 0 && now - launchedAtMs > (introWindow + 2) * 1000) {
      return false;
    }

    const sessionStartMs = resolveIntroSessionStart(position);
    if (sessionStartMs <= 0) return false;

    const sessionElapsed = (now - sessionStartMs) / 1000;
    return sessionElapsed >= 0 && sessionElapsed < introWindow;
  };


  // Build a countdown from operator intent (launched_at / eta_end_at). Used both
  // as the offline "unverified" fallback AND as the instant bridge while the live
  // presence channel already confirms playback but the device's own telemetry
  // numbers (position/duration) haven't landed yet. When `presenceConfirmed` is
  // true we render it as a real, verified "Now Playing" — not "launching" /
  // "unverified" — so the dashboard flips the moment the headset starts the film.
  const buildIntentPlayback = (presenceConfirmed: boolean): PodPlaybackState => {
    const launchedAt = launchedAtMs;
    const elapsedSeconds = Math.floor((now - launchedAt) / 1000);
    const hasEta = !!pod.eta_end_at;
    const etaTime = hasEta ? new Date(pod.eta_end_at!).getTime() : 0;
    const totalSeconds = hasEta ? Math.floor((etaTime - launchedAt) / 1000) : 0;
    const remainingSeconds = hasEta ? Math.floor((etaTime - now) / 1000) : 0;
    const progress = hasEta && totalSeconds > 0 ? Math.min(100, (elapsedSeconds / totalSeconds) * 100) : 0;
    const intentIntroWindow = introVideos.enabled && introVideos.count > 0 ? introVideos.durationSeconds : 0;
    const isIntro = presenceConfirmed && intentIntroWindow >= 2 && elapsedSeconds < intentIntroWindow;
    const isOvertime = !isIntro && hasEta && remainingSeconds <= 0;
    const isWarning = !isIntro && hasEta && remainingSeconds > 0 && remainingSeconds <= 120;
    return {
      phase: isIntro ? 'intro' : presenceConfirmed ? (presenceConfirmedPhase === 'paused' ? 'paused' : 'playing') : 'unverified',
      isActive: true,
      experienceName: resolveExperienceName(),
      position: elapsedSeconds,
      duration: totalSeconds,
      elapsedSeconds,
      remainingSeconds,
      totalSeconds,
      progress,
      isOvertime,
      isWarning,
      formattedRemaining: hasEta ? formatCountdown(remainingSeconds) : formatCountdown(-elapsedSeconds),
      source: presenceConfirmed ? 'device' : 'intent',
      verified: presenceConfirmed,
      hasCountdown: hasEta,
      isIntro,
    };
  };

  // ---- Device is the source of truth when it's online and reporting ----
  if (deviceTrusted && tel) {
    // Headset reports "playing" but its position is frozen → it's actually
    // stalled/asleep. Treat it as not playing (unless we just launched).
    if (playbackStalled && !recentlyLaunched) {
      return null;
    }

    if (deviceState === 'playing' || deviceState === 'paused') {
      const duration = tel.playback_duration_seconds;
      const heartbeatAgeSec = Math.max(0, (now - new Date(tel.heartbeat_at).getTime()) / 1000);
      // Drift forward only while actively playing — pause holds the position.
      const drifted = deviceState === 'playing'
        ? tel.playback_position_seconds + heartbeatAgeSec
        : tel.playback_position_seconds;
      const hasCountdown = duration > 0;
      const elapsedSeconds = hasCountdown ? Math.min(duration, Math.floor(drifted)) : Math.floor(drifted);
      const remainingSeconds = hasCountdown ? Math.floor(duration - drifted) : 0;
      const progress = hasCountdown ? Math.min(100, (drifted / duration) * 100) : 0;
      const isOvertime = hasCountdown && remainingSeconds <= 0;
      const isWarning = hasCountdown && remainingSeconds > 0 && remainingSeconds <= 120;
      const isIntro = deviceState === 'playing' && detectIntro(drifted, duration);
      return {
        phase: isIntro ? 'intro' : deviceState,
        isActive: true,
        experienceName: resolveExperienceName(),
        position: drifted,
        duration,
        elapsedSeconds,
        remainingSeconds,
        totalSeconds: duration,
        progress,
        isOvertime: isIntro ? false : isOvertime,
        isWarning: isIntro ? false : isWarning,
        formattedRemaining: hasCountdown ? formatCountdown(remainingSeconds) : formatCountdown(-elapsedSeconds),
        source: 'device',
        verified: true,
        hasCountdown,
        isIntro,
      };
    }

    if (deviceState === 'loading') {
      return {
        phase: 'launching',
        isActive: true,
        experienceName: resolveExperienceName(),
        position: 0, duration: 0, elapsedSeconds: 0, remainingSeconds: 0, totalSeconds: 0,
        progress: 0, isOvertime: false, isWarning: false,
        formattedRemaining: '…',
        source: 'device',
        verified: true,
        hasCountdown: false,
        isIntro: false,
      };
    }

    if (deviceState === 'error') {
      const duration = tel.playback_duration_seconds;
      const position = tel.playback_position_seconds;
      const hasCountdown = duration > 0;
      return {
        phase: 'error',
        isActive: false,
        experienceName: resolveExperienceName(),
        position,
        duration,
        elapsedSeconds: Math.floor(position),
        remainingSeconds: hasCountdown ? Math.max(0, Math.floor(duration - position)) : 0,
        totalSeconds: duration,
        progress: hasCountdown ? Math.min(100, (position / duration) * 100) : 0,
        isOvertime: false,
        isWarning: false,
        formattedRemaining: hasCountdown ? formatCountdown(Math.floor(duration - position)) : '—',
        source: 'device',
        verified: true,
        hasCountdown,
        isIntro: false,
      };
    }

    // Device's DB telemetry says idle/finished, but the live presence channel —
    // which the headset re-tracks the instant it changes state — already says
    // "playing". Presence is newer than a fresh-but-pre-launch heartbeat, so it
    // wins: flip straight to a live countdown instead of waiting ~10s for the
    // next heartbeat to write "playing".
    if (presencePlaying && intentLaunched) {
      return buildIntentPlayback(true);
    }

    // Device says idle/finished. It wins over stale operator intent — UNLESS we
    // just issued a launch and the headset hasn't picked it up yet.
    if (recentlyLaunched) {
      return {
        phase: 'launching',
        isActive: true,
        experienceName: pod.selected_experience || null,
        position: 0, duration: 0, elapsedSeconds: 0, remainingSeconds: 0, totalSeconds: 0,
        progress: 0, isOvertime: false, isWarning: false,
        formattedRemaining: '…',
        source: 'intent',
        verified: false,
        hasCountdown: false,
        isIntro: false,
      };
    }
    return null; // truly idle — the device confirms nothing is playing
  }

  // ---- Headset offline / stale: fall back to operator intent ----
  // Only resurrect operator intent when the device is genuinely offline. If the
  // device is still online (recent presence) but its telemetry just went a few
  // seconds stale — and the last thing it reported was idle/finished — it's alive
  // and merely had a heartbeat hiccup. Trust that idle instead of flashing a
  // phantom "unverified playing" from a leftover `launch_state = 'launched'`.
  // EXCEPTION: if the live presence channel says "playing", that's real proof the
  // session is running — it overrides both the idle hiccup and the phantom guard.
  const deviceAliveButIdle =
    deviceOnline && !!tel && (deviceState === 'idle' || deviceState === 'finished');
  if (intentLaunched && (presencePlaying || !deviceAliveButIdle)) {
    const launchedAt = launchedAtMs;
    const hasEta = !!pod.eta_end_at;
    const etaTime = hasEta ? new Date(pod.eta_end_at!).getTime() : 0;

    // Don't keep an offline, never-confirmed session on screen forever. Once a
    // scheduled session is well past its end (or a count-up session has run for
    // longer than we'd ever plausibly trust an unconfirmed launch), treat it as
    // a stale phantom and report idle — UNLESS presence still confirms playback.
    const isStalePhantom = hasEta
      ? now > etaTime + UNVERIFIED_OVERRUN_MS
      : now - launchedAt > UNVERIFIED_NO_ETA_MAX_MS;
    if (isStalePhantom && !presencePlaying) return null;

    return buildIntentPlayback(presencePlaying);
  }

  return null;
}
