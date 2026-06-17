import { useEffect } from 'react';
import { reconnectSharedRealtime } from '@/hooks/useSharedRealtimeChannel';
import { reconnectPodLiveChannel } from '@/hooks/usePodLiveChannel';

/**
 * Realtime recovery watchdog.
 *
 * The Supabase Realtime websocket can silently die — laptop sleep, network
 * hand-off (wifi ⇄ cellular), VPN flaps, or a long-backgrounded tab. In those
 * cases the socket is often a "zombie": its readyState still looks OPEN, so the
 * client never emits CHANNEL_ERROR / TIMED_OUT and our channel managers never
 * rebuild. The dashboard then sits stale until a manual full refresh.
 *
 * This watchdog uses tab/network heuristics (`visibilitychange` / `online`) to
 * re-subscribe the dashboard's org channels without forcibly disconnecting the
 * shared Supabase socket. That avoids SDK close-path churn while still refreshing
 * presence after long sleeps and network hand-offs.
 *
 * React Query's cached data stays on screen during the brief re-subscribe, so
 * there's no flash.
 */

// Only force a channel re-subscribe if the tab was hidden longer than this — avoids
// thrashing the socket on quick tab flicks where the connection is still fine.
const HIDDEN_RECONNECT_THRESHOLD_MS = 10_000;
// Don't run the (relatively heavy) reconnect more than once per this window.
const RECOVER_THROTTLE_MS = 5_000;

// Re-subscribe both org channels and re-fetch presence.
let lastRecoverAt = 0;

function rejoinAllChannels(reason: string) {
  const now = Date.now();
  if (now - lastRecoverAt < RECOVER_THROTTLE_MS) return;
  lastRecoverAt = now;

  // Rebuild both org channels. For the pod channel this re-runs the presence
  // sync, so the live device list is re-fetched after the drop.
  reconnectSharedRealtime();
  reconnectPodLiveChannel();

  if (typeof console !== 'undefined') {
    console.info(`[realtime-recovery] re-subscribed channels (${reason})`);
  }
}

export function useRealtimeRecovery() {
  useEffect(() => {
    let hiddenSince: number | null = null;

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenSince = Date.now();
        return;
      }
      const hiddenFor = hiddenSince ? Date.now() - hiddenSince : 0;
      hiddenSince = null;
      if (hiddenFor >= HIDDEN_RECONNECT_THRESHOLD_MS) {
        rejoinAllChannels('visibility');
      }
    };

    const onOnline = () => rejoinAllChannels('online');

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);
}
