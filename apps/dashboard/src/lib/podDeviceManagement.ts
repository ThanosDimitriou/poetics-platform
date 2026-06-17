import { supabase } from '@/lib/supabase';

function generatePairCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function nextAvailablePairCode() {
  let attempt = 0;
  let pairCode = generatePairCode();

  while (attempt < 5) {
    const { data, error } = await supabase.from('pod_devices').select('id').eq('pair_code', pairCode).maybeSingle();
    if (error) {
      throw error;
    }
    if (!data) {
      return pairCode;
    }
    pairCode = generatePairCode();
    attempt += 1;
  }

  return pairCode;
}

export async function createOrRefreshPairingForPod(organizationId: string, podId: string, model = 'quest_3') {
  const pairCode = await nextAvailablePairCode();
  const { data: existing, error: lookupError } = await supabase
    .from('pod_devices')
    .select('id')
    .eq('pod_id', podId)
    .maybeSingle();

  if (lookupError) {
    throw lookupError;
  }

  if (existing) {
    const { error } = await supabase
      .from('pod_devices')
      .update({
        pair_code: pairCode,
        paired_at: null,
        auth_user_id: null,
        device_token_hash: null,
        last_seen_at: null,
        status: 'offline',
        model
      })
      .eq('id', existing.id);

    if (error) {
      throw error;
    }

    return pairCode;
  }

  const { error } = await supabase.from('pod_devices').insert({
    organization_id: organizationId,
    pod_id: podId,
    pair_code: pairCode,
    model,
    status: 'offline'
  });

  if (error) {
    throw error;
  }

  return pairCode;
}

export async function unassignDeviceFromPod(deviceId: string) {
  const { error } = await supabase
    .from('pod_devices')
    .update({ pod_id: null })
    .eq('id', deviceId);

  if (error) {
    throw error;
  }
}

export async function deleteDeviceRecord(deviceId: string) {
  const { error } = await supabase.from('pod_devices').delete().eq('id', deviceId);
  if (error) {
    throw error;
  }
}