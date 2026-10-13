import type { PairingClaim, PairingSession } from './handler.ts';

type AuthError = { status?: number; message: string } | null;
interface UserResult { data: { user: { id: string } | null }; error: AuthError }
interface AdminAuth {
  getUserById(id: string): Promise<UserResult>;
  updateUserById(id: string, attributes: Record<string, unknown>): Promise<UserResult>;
  createUser(attributes: Record<string, unknown>): Promise<UserResult>;
}
interface PasswordAuth {
  signInWithPassword(credentials: { email: string; password: string }): Promise<{
    data: { session: (PairingSession & { user: { id: string } }) | null }; error: AuthError;
  }>;
}

/** Stable private enrollment identity survives a previous session-mint failure. */
export async function provisionPairingSession(admin: AdminAuth, passwordAuth: () => PasswordAuth, claim: PairingClaim): Promise<PairingSession> {
  const email = `device-${claim.auth_user_id}@devices.poetics.local`;
  const password = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  const attributes = { email, password, email_confirm: true,
    app_metadata: { organization_id: claim.organization_id, device_id: claim.device_id, is_device: true } };
  const existing = await admin.getUserById(claim.auth_user_id);
  if (existing.error && existing.error.status !== 404) throw new Error('Device identity lookup failed');
  const provisioned = existing.data.user
    ? await admin.updateUserById(claim.auth_user_id, attributes)
    : await admin.createUser({ ...attributes, id: claim.auth_user_id });
  if (provisioned.error || provisioned.data.user?.id !== claim.auth_user_id) throw new Error('Device identity provisioning failed');
  const signedIn = await passwordAuth().signInWithPassword({ email, password });
  const session = signedIn.data.session;
  if (signedIn.error || !session || session.user.id !== claim.auth_user_id) throw new Error('Device session mint failed');
  return { access_token: session.access_token, refresh_token: session.refresh_token,
    expires_at: session.expires_at ?? null, expires_in: session.expires_in ?? null };
}
