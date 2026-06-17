import { Pod } from '@/types/pod';
import { usePodPlayback } from '@/hooks/usePodPlayback';

export interface CountdownState {
  isLaunched: boolean;
  isIntro: boolean;
  remainingSeconds: number;
  elapsedSeconds: number;
  totalSeconds: number;
  progress: number;
  isOvertime: boolean;
  isWarning: boolean;
  formattedRemaining: string;
  source: 'device' | 'eta';
}

/**
 * Thin adapter over {@link usePodPlayback} that preserves the legacy
 * `CountdownState` shape consumed by `PodCountdownBadge`. The headset telemetry
 * is the source of truth — see `usePodPlayback` for the resolution rules.
 */
export function usePodCountdown(pod: Pod): CountdownState | null {
  const playback = usePodPlayback(pod);

  // Nothing playing, or only a transient "launching" state with no real timer.
  if (!playback || playback.phase === 'launching') return null;

  return {
    isLaunched: true,
    isIntro: playback.isIntro,
    remainingSeconds: playback.remainingSeconds,
    elapsedSeconds: playback.elapsedSeconds,
    totalSeconds: playback.totalSeconds,
    progress: playback.progress,
    isOvertime: playback.isOvertime,
    isWarning: playback.isWarning,
    formattedRemaining: playback.formattedRemaining,
    source: playback.source === 'device' ? 'device' : 'eta',
  };
}
