import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { useOrganizationId } from '@/app/organization-context';

export function SettingsPanel() {
  const {
    allowedRole,
    displayName,
    isAuthenticated,
    isLoading,
    memberships,
    operatorMode,
    organizationId,
    selectedOrganizationName,
    signIn,
    signOut,
    setManualOrganizationId,
    selectOrganization,
    userEmail
  } = useOrganizationId();
  const [nextOrganizationId, setNextOrganizationId] = useState(organizationId);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setNextOrganizationId(organizationId);
  }, [organizationId]);

  async function handleSignIn() {
    setIsSubmitting(true);
    setAuthError(null);

    try {
      await signIn(email.trim(), password);
      setPassword('');
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignOut() {
    setIsSubmitting(true);
    setAuthError(null);

    try {
      await signOut();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to sign out.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
      <Card className="max-w-2xl">
        <p className="text-xs uppercase tracking-[0.3em] text-amber-300/70">Owned auth</p>
        <h2 className="mt-2 text-xl font-semibold">Supabase session</h2>
        <p className="mt-2 text-sm text-stone-300">
          Sign in with an owned Supabase user to load organization memberships and authorize private Realtime topics.
        </p>

        {isAuthenticated ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-100">
              <p className="font-medium">Signed in</p>
              <p className="mt-1 text-emerald-100/80">{userEmail ?? 'Unknown user'}</p>
              <p className="mt-1 text-emerald-100/80">{displayName ?? 'No display name'} · {allowedRole ?? 'No role'}{operatorMode ? ` · ${operatorMode}` : ''}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={isSubmitting}
              className="rounded-full border border-white/10 bg-white/5 px-5 py-2 text-sm font-medium text-stone-100 disabled:opacity-50"
            >
              Sign out
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <label className="block text-sm text-stone-200">
              Email
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none"
                placeholder="operator@poetics.example"
                autoComplete="email"
              />
            </label>
            <label className="block text-sm text-stone-200">
              Password
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none"
                type="password"
                autoComplete="current-password"
              />
            </label>
            {authError ? <p className="text-sm text-rose-300">{authError}</p> : null}
            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={isSubmitting}
              className="rounded-full bg-amber-400 px-5 py-2 text-sm font-medium text-stone-950 disabled:opacity-50"
            >
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </button>
          </div>
        )}
      </Card>

      <Card>
        <p className="text-xs uppercase tracking-[0.3em] text-amber-300/70">Organization context</p>
        <h2 className="mt-2 text-xl font-semibold">Membership-backed selection</h2>
        <p className="mt-2 text-sm text-stone-300">
          {selectedOrganizationName
            ? `Active organization: ${selectedOrganizationName}`
            : 'No membership-selected organization is active yet.'}
        </p>

        {isLoading ? <p className="mt-4 text-sm text-stone-400">Loading memberships...</p> : null}

        {memberships.length > 0 ? (
          <div className="mt-6 space-y-3">
            {memberships.map((membership) => {
              const isActive = membership.organizationId === organizationId;
              return (
                <button
                  key={membership.organizationId}
                  type="button"
                  onClick={() => selectOrganization(membership.organizationId)}
                  className={[
                    'w-full rounded-2xl border px-4 py-3 text-left transition',
                    isActive
                      ? 'border-amber-400/60 bg-amber-400/10 text-amber-100'
                      : 'border-white/10 bg-white/5 text-stone-200 hover:border-white/20'
                  ].join(' ')}
                >
                  <p className="font-medium">{membership.organizationName}</p>
                  <p className="mt-1 text-xs uppercase tracking-[0.24em] text-stone-400">{membership.role}</p>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 text-sm text-stone-400">
            No memberships loaded. Manual organization override remains available while the owned backend schema is still being ported.
          </p>
        )}

        <label className="mt-6 block text-sm text-stone-200">
          Manual organization ID override
          <input
            value={nextOrganizationId}
            onChange={(event) => setNextOrganizationId(event.target.value)}
            className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none ring-0"
            placeholder="00000000-0000-0000-0000-000000000000"
          />
        </label>
        <button
          type="button"
          onClick={() => setManualOrganizationId(nextOrganizationId.trim())}
          className="mt-4 rounded-full border border-white/10 bg-white/5 px-5 py-2 text-sm font-medium text-stone-100"
        >
          Save manual organization
        </button>
      </Card>
    </div>
  );
}