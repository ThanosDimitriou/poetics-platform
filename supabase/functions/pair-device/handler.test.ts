import { createPairingHandler, type PairingClaim, type PairingDatabase } from './handler.ts';
import { provisionPairingSession } from './provision-session.ts';

function assert(value: unknown, message = 'Assertion failed'): asserts value { if (!value) throw new Error(message); }
const claim: PairingClaim = { device_id: 'device', organization_id: 'org', pod_id: 'pod', auth_user_id: 'stable-auth' };
const session = { access_token: 'access', refresh_token: 'refresh', expires_at: 1_800_000_000, expires_in: 3600 };
function fixture(initial = 'available') {
  let state = initial, owner: unknown, minted = 0, failMint = false;
  const calls: string[] = [];
  const database: PairingDatabase = { rpc(name, args) {
    calls.push(name);
    let data: unknown;
    if (name === 'begin_device_pairing') {
      if (state === 'available') { state = 'busy'; owner = args.p_claim_id; data = { status: 'claimed', ...claim }; }
      else data = { status: state };
    } else if (name === 'release_device_pairing') {
      if (owner === args.p_claim_id && state === 'busy') state = 'available';
      data = null;
    } else {
      assert(name === 'finish_device_pairing');
      assert(typeof args.p_token_hash === 'string' && /^[a-f0-9]{64}$/.test(args.p_token_hash));
      if (owner === args.p_claim_id && state === 'busy') { state = 'used'; data = { status: 'paired', ...claim }; }
      else data = { status: 'used' };
    }
    return Promise.resolve({ data, error: null });
  } };
  const handler = createPairingHandler(database, received => {
    assert(received.auth_user_id === claim.auth_user_id); minted++;
    if (failMint) return Promise.reject(new Error('Auth temporarily unavailable'));
    return Promise.resolve(session);
  });
  return { calls, set failMint(value: boolean) { failMint = value; }, get minted() { return minted; },
    run: (code = 'A1B2C3D4', headers: Record<string, string> = {}) => handler(new Request('http://localhost/pair-device', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ pair_code: code }),
    })) };
}

Deno.test('expired code returns 410 and global throttle returns 429 even with forged client-IP headers', async () => {
  assert((await fixture('expired').run()).status === 410);
  const f = fixture('throttled');
  const result = await f.run('A1B2C3D4', { 'x-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '9.9.9.9' });
  assert(result.status === 429 && result.headers.get('Retry-After') === '60');
  assert(f.minted === 0);
});

Deno.test('legacy six-digit codes are rejected before minting credentials', async () => {
  const f = fixture();
  assert((await f.run('123456')).status === 400);
  assert(f.calls.length === 0);
});

Deno.test('status-only code lookups never mint sessions or finalize a device', async () => {
  for (const [status, expected] of [['not_found', 404], ['used', 409], ['busy', 409], ['expired', 410], ['throttled', 429]] as const) {
    const f = fixture(status);
    assert((await f.run()).status === expected);
    assert(f.minted === 0);
    assert(f.calls.length === 1 && f.calls[0] === 'begin_device_pairing');
  }
});

Deno.test('simultaneous handler claims have one credential winner', async () => {
  const f = fixture();
  const results = await Promise.all([f.run(), f.run()]);
  assert(results.filter(result => result.status === 200).length === 1);
  assert(results.filter(result => result.status === 409).length === 1);
  assert(f.minted === 1);
  const body = await results.find(result => result.status === 200)!.json();
  assert(/^[0-9a-f]{64}$/.test(body.device_token));
  assert(body.realtime.topic === 'pods:org');
  assert((await f.run()).status === 409);
});

Deno.test('Auth session mint failure releases claim and same code can recover', async () => {
  const f = fixture(); f.failMint = true;
  assert((await f.run()).status === 503);
  assert(f.calls.includes('release_device_pairing'));
  assert(!f.calls.includes('finish_device_pairing'));
  f.failMint = false;
  assert((await f.run()).status === 200);
});

Deno.test('Auth provisioning recovers a created user after sign-in failure using preallocated ID', async () => {
  let user: { id: string } | null = null, creations = 0, updates = 0, failSignIn = true;
  const admin = {
    getUserById: () => Promise.resolve({ data: { user }, error: user ? null : { status: 404, message: 'Not found' } }),
    createUser: (attributes: Record<string, unknown>) => { assert(attributes.id === claim.auth_user_id); creations++; user = { id: String(attributes.id) }; return Promise.resolve({ data: { user }, error: null }); },
    updateUserById: (id: string) => { assert(id === claim.auth_user_id); updates++; return Promise.resolve({ data: { user }, error: null }); },
  };
  const auth = () => ({ signInWithPassword: () => Promise.resolve({
    data: { session: failSignIn ? null : { ...session, user: { id: claim.auth_user_id } } },
    error: failSignIn ? { message: 'Unavailable' } : null,
  }) });
  let failed = false;
  try { await provisionPairingSession(admin, auth, claim); } catch { failed = true; }
  assert(failed);
  failSignIn = false;
  const result = await provisionPairingSession(admin, auth, claim);
  assert(result.access_token === 'access' && creations === 1 && updates === 1);
});
