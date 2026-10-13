import { corsHeaders } from '../_shared/cors.ts';

type Row = Record<string, unknown>;
export interface PairingDatabase {
  rpc(name: string, args: Row): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
export interface PairingClaim {
  device_id: string;
  organization_id: string;
  pod_id: string | null;
  auth_user_id: string;
}
export interface PairingSession {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
  expires_in: number | null;
}

function response(status: number, body: Row, retryAfter?: number) {
  return new Response(JSON.stringify(body), { status, headers: {
    ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}),
  } });
}
function rejected(status: unknown) {
  if (status === 'expired') return response(410, { error: 'Pair code expired. Ask an administrator for a new code.' });
  if (status === 'throttled') return response(429, { error: 'Pairing attempt limit reached. Retry in one minute.' }, 60);
  if (status === 'not_found') return response(404, { error: 'Pair code not found.' });
  if (status === 'busy' || status === 'used') return response(409, { error: 'Pair code is being claimed or has already been used.' });
  return response(400, { error: 'Invalid pair code.' });
}
function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function createPairingHandler(database: PairingDatabase, issueSession: (claim: PairingClaim) => Promise<PairingSession>) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (request.method !== 'POST') return response(405, { error: 'Method not allowed' });
    const input = await request.json().catch(() => null);
    const code = typeof input?.pair_code === 'string' ? input.pair_code.trim().toUpperCase() : '';
    if (!/^[0-9A-F]{8}$/.test(code)) return response(400, { error: 'Enter an 8-character hexadecimal pair code.' });
    const claimId = crypto.randomUUID();
    let claim: PairingClaim | null = null;
    const release = async () => {
      if (claim) {
        try { await database.rpc('release_device_pairing', { p_device_id: claim.device_id, p_claim_id: claimId }); }
        catch { /* A crashed request's lease expires after two minutes. */ }
      }
    };
    try {
      // No caller-controlled IP/header is used as an authorization or budget key.
      const started = await database.rpc('begin_device_pairing', { p_code: code, p_claim_id: claimId });
      if (started.error) throw new Error('Pairing claim unavailable');
      const result = started.data as Row | null;
      if (result?.status !== 'claimed') return rejected(result?.status);
      if (typeof result.device_id !== 'string' || typeof result.organization_id !== 'string' || typeof result.auth_user_id !== 'string') throw new Error('Invalid claim result');
      claim = result as unknown as PairingClaim;
      const session = await issueSession(claim);
      if (!session.access_token || !session.refresh_token) throw new Error('Session mint failed');
      const token = randomToken();
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const completed = await database.rpc('finish_device_pairing', {
        p_device_id: claim.device_id, p_claim_id: claimId, p_token_hash: tokenHash,
        p_serial: typeof input.serial === 'string' ? input.serial.slice(0, 200) : null,
        p_firmware: typeof input.firmware_version === 'string' ? input.firmware_version.slice(0, 100) : null,
        p_model: typeof input.model === 'string' ? input.model.slice(0, 80) : null,
      });
      if (completed.error) throw new Error('Pairing finalization unavailable');
      const paired = completed.data as Row | null;
      if (paired?.status !== 'paired') { await release(); return rejected(paired?.status); }
      if (paired.device_id !== claim.device_id || paired.organization_id !== claim.organization_id) throw new Error('Pairing scope mismatch');
      return response(200, {
        device_id: claim.device_id, organization_id: claim.organization_id, pod_id: paired.pod_id ?? null,
        device_token: token, realtime: { ...session, topic: `pods:${claim.organization_id}` },
      });
    } catch {
      await release();
      return response(503, { error: 'Pairing is temporarily unavailable. Retry the same unexpired code.' });
    }
  };
}
