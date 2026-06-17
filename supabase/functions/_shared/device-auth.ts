/// <reference path="./edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';

export async function sha256(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map((value) => value.toString(16).padStart(2, '0')).join('');
}

export async function authenticateDevice(request: Request, supabase: ReturnType<typeof createClient>) {
  const authorization = request.headers.get('Authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {
    return null;
  }

  const deviceToken = authorization.slice(7).trim();
  if (!deviceToken) {
    return null;
  }

  const deviceTokenHash = await sha256(deviceToken);
  const { data } = await supabase
    .from('pod_devices')
    .select('id, organization_id, pod_id, realtime_topic, realtime_enabled, auth_user_id')
    .eq('device_token_hash', deviceTokenHash)
    .maybeSingle();

  return data;
}