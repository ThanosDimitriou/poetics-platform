import { supabase } from '@/integrations/supabase/client';

export async function issueDevicePairCode(organizationId: string | null, podId: string | null, model: string, deviceId: string | null = null) {
  if (!organizationId) throw new Error('Select an organization before pairing.');
  if (!navigator.onLine) throw new Error('Pairing requires a connection.');
  const { data, error } = await supabase.rpc('issue_device_pair_code', {
    p_organization_id: organizationId, p_pod_id: podId, p_model: model, p_device_id: deviceId,
  });
  if (error) throw new Error(error.message);
  const result = data as { status?: string; pair_code?: string; expires_at?: string } | null;
  if (result?.status === 'throttled') throw new Error('Too many pairing codes requested. Retry in one minute.');
  if (result?.status === 'busy') throw new Error('This headset is currently pairing. Wait and try again.');
  if (result?.status !== 'issued' || !result.pair_code || !/^[0-9A-F]{8}$/.test(result.pair_code)
    || !result.expires_at || !Number.isFinite(Date.parse(result.expires_at))) throw new Error('Pair code could not be issued.');
  return { code: result.pair_code, expiresAt: result.expires_at };
}
