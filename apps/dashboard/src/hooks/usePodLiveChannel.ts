import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { DeviceCommand, PresenceState, TelemetryPayload } from '@poetics/contracts';
import { supabase } from '@/lib/supabase';

export type PodLiveStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface PodLiveSnapshot {
  presence: Map<string, PresenceState>;
  telemetry: Map<string, TelemetryPayload>;
  status: PodLiveStatus;
  reconnect: () => void;
}

let activeChannel: RealtimeChannel | null = null;

export async function broadcastDeviceCommand(
  deviceId: string,
  commandId: string,
  command: DeviceCommand['command'],
  payload: DeviceCommand['payload']
): Promise<boolean> {
  if (!activeChannel) {
    return false;
  }

  try {
    await activeChannel.send({
      type: 'broadcast',
      event: 'command',
      payload: {
        id: commandId,
        device_id: deviceId,
        command,
        payload
      }
    });
    return true;
  } catch {
    return false;
  }
}

export function usePodLiveChannel(organizationId: string): PodLiveSnapshot {
  const [presence, setPresence] = useState<Map<string, PresenceState>>(new Map());
  const [telemetry, setTelemetry] = useState<Map<string, TelemetryPayload>>(new Map());
  const [status, setStatus] = useState<PodLiveStatus>('idle');
  const [version, setVersion] = useState(0);

  const reconnect = useCallback(() => {
    setVersion((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!organizationId) {
      setPresence(new Map());
      setTelemetry(new Map());
      setStatus('idle');
      return;
    }

    let cancelled = false;
    const channel = supabase.channel(`pods:${organizationId}`, {
      config: {
        private: true,
        broadcast: { self: false },
        presence: { key: `dashboard:${organizationId}` }
      }
    });
    activeChannel = channel;

    const rebuildPresence = () => {
      const next = new Map<string, PresenceState>();
      const state = channel.presenceState<PresenceState>();
      Object.values(state).forEach((entries) => {
        const latest = entries.at(-1);
        if (latest?.device_id) {
          next.set(latest.device_id, latest);
        }
      });
      if (!cancelled) {
        setPresence(next);
      }
    };

    channel
      .on('presence', { event: 'sync' }, rebuildPresence)
      .on('presence', { event: 'join' }, rebuildPresence)
      .on('presence', { event: 'leave' }, rebuildPresence)
      .on('broadcast', { event: 'telemetry' }, ({ payload }) => {
        const typedPayload = payload as TelemetryPayload;
        if (!typedPayload?.device_id || cancelled) {
          return;
        }

        setTelemetry((current) => {
          const next = new Map(current);
          next.set(typedPayload.device_id, typedPayload);
          return next;
        });
      });

    setStatus('connecting');
    void supabase.auth.getSession().then(async ({ data }) => {
      const accessToken = data.session?.access_token;
      if (accessToken) {
        await supabase.realtime.setAuth(accessToken);
      }
      channel.subscribe((subscriptionStatus) => {
        if (cancelled) {
          return;
        }

        if (subscriptionStatus === 'SUBSCRIBED') {
          setStatus('connected');
          return;
        }

        if (subscriptionStatus === 'CHANNEL_ERROR' || subscriptionStatus === 'TIMED_OUT' || subscriptionStatus === 'CLOSED') {
          setStatus('error');
          return;
        }

        setStatus('connecting');
      });
    });

    return () => {
      cancelled = true;
      if (activeChannel === channel) {
        activeChannel = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [organizationId, version]);

  return useMemo(
    () => ({
      presence,
      telemetry,
      status,
      reconnect
    }),
    [presence, telemetry, status, reconnect]
  );
}