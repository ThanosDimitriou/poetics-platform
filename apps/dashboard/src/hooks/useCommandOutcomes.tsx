/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from './useOrganization';
import { useSharedRealtimeChannel } from './useSharedRealtimeChannel';

export interface CommandOutcome {
  id: string; device_id: string; command: string; status: string; error: string | null;
  requested_at: string; expires_at: string | null;
}
export function commandOutcomeLabel(command: CommandOutcome, now: number): { label: string; failed: boolean } {
  if (command.status === 'failed') return { label: `${command.command} failed: ${command.error || 'Headset rejected command'}`, failed: true };
  if (command.status === 'expired') {
    return { label: `${command.command} expired — check headset state before retrying`, failed: true };
  }
  if (command.status === 'queued' && command.expires_at && Date.parse(command.expires_at) <= now) {
    return { label: `${command.command} delivery unconfirmed — deadline passed; reconnect and check headset state`, failed: true };
  }
  if (command.status === 'ack') return { label: `${command.command} acknowledged by headset`, failed: false };
  return { label: `${command.command} queued — awaiting headset acknowledgement`, failed: false };
}
const Context = createContext<{ byDevice: Map<string, CommandOutcome>; now: number; unavailable: boolean } | null>(null);

export function CommandOutcomesProvider({ children }: { children: ReactNode }) {
  const organizationId = useOrganizationId();
  const client = useQueryClient();
  const [now, setNow] = useState(Date.now());
  const { data, isError } = useQuery({
    queryKey: ['device-command-outcomes', organizationId],
    enabled: !!organizationId,
    queryFn: async () => {
      const { data, error } = await supabase.from('pod_device_commands')
        .select('id, device_id, command, status, error, requested_at, expires_at')
        .eq('organization_id', organizationId!)
        .gte('requested_at', new Date(Date.now() - 24 * 3600_000).toISOString())
        .order('requested_at', { ascending: false }).limit(500);
      if (error) throw error;
      return data as CommandOutcome[];
    },
    staleTime: 2000,
    // New local commands and realtime changes invalidate immediately. Poll
    // quickly only while an actual delivery is pending; idle dashboards back off.
    refetchInterval: query => query.state.data?.some(command => command.status === 'queued'
      && (!command.expires_at || Date.parse(command.expires_at) > Date.now())) ? 5000 : 30_000,
    refetchIntervalInBackground: false,
  });
  useSharedRealtimeChannel([{ table: 'pod_device_commands', callback: () => { void client.invalidateQueries({ queryKey: ['device-command-outcomes', organizationId] }); } }]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const refresh = () => { void client.invalidateQueries({ queryKey: ['device-command-outcomes', organizationId] }); };
    window.addEventListener('poetics:command_queued', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('poetics:command_queued', refresh); };
  }, [client, organizationId]);
  const byDevice = useMemo(() => {
    const map = new Map<string, CommandOutcome>();
    for (const command of data || []) if (!map.has(command.device_id)) map.set(command.device_id, command);
    return map;
  }, [data]);
  return <Context.Provider value={{ byDevice, now, unavailable: isError }}>{children}</Context.Provider>;
}

export function useCommandOutcome(deviceId: string | null | undefined) {
  const value = useContext(Context);
  if (!value || !deviceId) return null;
  if (value.unavailable) return { label: 'Command status unavailable — reconnect to confirm delivery', failed: true };
  const command = value.byDevice.get(deviceId);
  return command ? commandOutcomeLabel(command, value.now) : null;
}
