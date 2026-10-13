/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { authenticateDevice } from '../_shared/device-auth.ts';
import { createAckHandler } from './handler.ts';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
Deno.serve(createAckHandler(request => authenticateDevice(request, supabase), {
  async find(id, device) {
    const { data, error } = await supabase.from('pod_device_commands').select('id, status')
      .eq('id', id).eq('device_id', device.id).eq('organization_id', device.organization_id).maybeSingle();
    if (error) throw error;
    return data;
  },
  async complete(id, device, expectedStatus, patch) {
    const { data, error } = await supabase.from('pod_device_commands').update(patch)
      .eq('id', id).eq('device_id', device.id).eq('organization_id', device.organization_id)
      .eq('status', expectedStatus).select('id').maybeSingle();
    if (error) throw error;
    return !!data;
  },
}));
