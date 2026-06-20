import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PoeticsPodsSvg } from '@/components/PoeticsPodsSvg';
import { Loader2, AlertCircle, Mailbox, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';

interface InviteInfo {
  email: string;
  role: string;
  display_name: string | null;
  organization_name: string | null;
  already_claimed?: boolean;
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 mr-2" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A10.99 10.99 0 0 0 12 23z"/>
      <path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.07H2.18A10.99 10.99 0 0 0 1 12c0 1.78.43 3.46 1.18 4.93l3.66-2.83z"/>
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A10.99 10.99 0 0 0 2.18 7.07l3.66 2.83C6.71 7.31 9.14 5.38 12 5.38z"/>
    </svg>
  );
}

interface FunctionErrorContext {
  error?: string;
}

// supabase.functions.invoke throws a FunctionsHttpError whose `context` is an
// unparsed Response. Read the JSON body to surface the real error message
// instead of the SDK's generic "Edge Function returned a non-2xx status code".
function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  // Handle Supabase PostgrestError and other plain objects with a message property
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as Record<string, unknown>).message;
    if (typeof msg === 'string' && msg) return msg;
  }

  return fallback;
}

async function extractFnError(err: unknown, fallback: string): Promise<string> {
  try {
    const ctx = typeof err === 'object' && err !== null && 'context' in err
      ? (err as { context?: Response | FunctionErrorContext }).context
      : undefined;

    if (ctx instanceof Response) {
      const body = await ctx.clone().json().catch(() => null);
      if (body?.error) return String(body.error);
    } else if (typeof ctx?.error === 'string') {
      return ctx.error;
    }
  } catch {
    // ignore parse failures
  }
  return getErrorMessage(err, fallback);
}

export default function InviteAcceptPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user, isAuthenticated, isValidating, membershipsLoaded } = useAuth();

  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loadingLookup, setLoadingLookup] = useState(true);

  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const acceptAttempted = useRef(false);

  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('accept-invite', {
          body: { token, action: 'lookup' },
        });
        if (error) throw error;
        setInvite(data as InviteInfo);
        setDisplayName(data?.display_name || '');
      } catch (error: unknown) {
        setLookupError(await extractFnError(error, 'Invitation invalid or expired.'));
      } finally {
        setLoadingLookup(false);
      }
    })();
  }, [token]);

  // Once authenticated AND invite known, accept it. Guard with a ref so this
  // only ever attempts once per page load — otherwise a failed accept would
  // flip `accepting` back to false and re-trigger this effect in a loop.
  // Also wait for membershipsLoaded so claim-invitation (which runs in
  // parallel via useAuth) has completed — avoids racing two invite-claim
  // paths that can cause a stuck loading skeleton on the dashboard.
  useEffect(() => {
    if (!isAuthenticated || !invite || !token) return;
    if (!membershipsLoaded) return;
    if (acceptAttempted.current) return;
    if ((user?.email || '').toLowerCase().trim() !== invite.email.toLowerCase().trim()) return;

    // The invitation was already claimed (e.g. account auto-added on signup via
    // DB trigger, or the link opened twice). The user already has access — skip
    // the accept call entirely and send them straight to the app.
    if (invite.already_claimed) {
      acceptAttempted.current = true;
      localStorage.removeItem('poetics_active_org');
      navigate('/app', { replace: true });
      return;
    }

    acceptAttempted.current = true;
    setAccepting(true);
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('accept-invite', {
          body: { token, action: 'accept' },
        });
        // "Already used" means the membership already exists — treat as success.
        if (error) {
          const msg = await extractFnError(error, 'Could not accept invitation.');
          if (!/already used|already claimed/i.test(msg)) throw new Error(msg);
        }
        // Store the newly-joined org so the dashboard loads directly into it
        // instead of showing the org picker when the user has multiple orgs.
        const acceptedOrgId = (data as { organization_id?: string } | null)?.organization_id;
        if (acceptedOrgId) {
          localStorage.setItem('poetics_active_org', acceptedOrgId);
        } else {
          localStorage.removeItem('poetics_active_org');
        }
        navigate('/app', { replace: true });
      } catch (error: unknown) {
        setAuthError(await extractFnError(error, 'Could not accept invitation.'));
        setAccepting(false);
      }
    })();
  }, [isAuthenticated, invite, token, user, membershipsLoaded, navigate]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite) return;
    setAuthError(null);
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        if (!displayName.trim()) {
          setAuthError('Please enter your name');
          setSubmitting(false);
          return;
        }
        const { error } = await supabase.auth.signUp({
          email: invite.email,
          password,
          options: {
            data: { display_name: displayName.trim() },
            emailRedirectTo: window.location.href,
          },
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: invite.email,
          password,
        });
        if (error) throw error;
      }
    } catch (error: unknown) {
      setAuthError(getErrorMessage(error, 'Authentication failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  // Inline sign-in on the "already have access" screen. The membership already
  // exists, so once the session is set the accept effect routes to /app.
  const handleClaimedLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite) return;
    setAuthError(null);
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: invite.email,
        password,
      });
      if (error) throw error;
    } catch (error: unknown) {
      setAuthError(getErrorMessage(error, 'Sign in failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.href,
          queryParams: { prompt: 'select_account' },
        },
      });

      if (error) {
        setAuthError(error.message || 'Google sign-in failed. Please try again.');
        setSubmitting(false);
        return;
      }

      if (data.url) {
        return;
      }

      setSubmitting(false);
    } catch (error: unknown) {
      setAuthError(
        getErrorMessage(error, 
          'Could not start Google sign-in.',
        )
      );
      setSubmitting(false);
    }
  };

  if (loadingLookup || isValidating) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (lookupError || !invite) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="w-full max-w-sm text-center space-y-4">
          <PoeticsPodsSvg className="h-5 mx-auto" />
          <div className="w-12 h-12 mx-auto rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertCircle className="w-6 h-6 text-destructive" />
          </div>
          <h1 className="text-lg font-medium text-foreground">Invitation unavailable</h1>
          <p className="text-sm text-muted-foreground">{lookupError}</p>
          <Button asChild variant="outline"><Link to="/">Back to home</Link></Button>
        </div>
      </div>
    );
  }

  if (accepting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground mx-auto" />
          <p className="text-sm text-muted-foreground">Joining {invite.organization_name}…</p>
        </div>
      </div>
    );
  }

  // Authenticated but the accept attempt failed with a real error (not the
  // already-claimed case, which is handled as success). Give a recovery path
  // instead of a dead-end so the user is never stranded.
  if (isAuthenticated && authError && !accepting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
        <div className="w-full max-w-sm text-center space-y-5">
          <PoeticsPodsSvg className="h-5 mx-auto" />
          <div className="w-12 h-12 mx-auto rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertCircle className="w-6 h-6 text-destructive" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-medium text-foreground">Something went wrong</h1>
            <p className="text-sm text-muted-foreground">{authError}</p>
          </div>
          <div className="space-y-3">
            <Button asChild className="w-full"><Link to="/app">Go to dashboard</Link></Button>
            <Button variant="outline" className="w-full" onClick={() => window.location.reload()}>
              Try again
            </Button>
          </div>
        </div>
      </div>
    );
  }


  // Invitation was already accepted (e.g. the account already existed and was
  // auto-added, or the link was opened twice). Show a friendly state instead of
  // a scary error — the user just needs to sign in.
  if (invite.already_claimed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
        <div className="w-full max-w-sm text-center space-y-5">
          <PoeticsPodsSvg className="h-5 mx-auto" />
          <div className="w-12 h-12 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-primary" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-medium text-foreground">You already have access</h1>
            <p className="text-sm text-muted-foreground">
              Your account is already part of{' '}
              <strong>{invite.organization_name || 'the team'}</strong>. Just sign in to continue.
            </p>
          </div>

          {authError && (
            <div className="flex items-center gap-2 p-3 bg-destructive/10 text-destructive rounded-md text-sm text-left">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {isAuthenticated ? (
            <Button asChild className="w-full"><Link to="/app">Go to dashboard</Link></Button>
          ) : (
            <div className="space-y-4">
              <Button variant="outline" className="w-full" onClick={handleGoogleSignIn} disabled={submitting}>
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (<><GoogleIcon />Sign in with Google</>)}
              </Button>
              <div className="relative">
                <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-border" /></div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-background px-2 text-muted-foreground">Or with email</span>
                </div>
              </div>
              <form onSubmit={handleClaimedLogin} className="space-y-4 text-left">
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input value={invite.email} disabled />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="claimed-password">Password</Label>
                  <Input
                    id="claimed-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    autoComplete="current-password"
                  />
                </div>
                <Button type="submit" disabled={submitting || !password} className="w-full">
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sign in'}
                </Button>
              </form>
            </div>
          )}
        </div>
      </div>
    );
  }

  const wrongEmail =
    isAuthenticated && (user?.email || '').toLowerCase().trim() !== invite.email.toLowerCase().trim();

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center space-y-2">
          <PoeticsPodsSvg className="h-5 mx-auto" />
          <h1 className="text-lg font-medium text-foreground">
            Join {invite.organization_name || 'the team'}
          </h1>
          <p className="text-sm text-muted-foreground">
            You've been invited as <strong>{invite.role.replace('_', ' ')}</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2 p-3 bg-primary/10 text-primary rounded-md text-sm">
          <Mailbox className="w-4 h-4 flex-shrink-0" />
          <span>This invitation is for <strong>{invite.email}</strong></span>
        </div>

        {wrongEmail && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 p-3 bg-destructive/10 text-destructive rounded-md text-sm">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>You're signed in as {user?.email}. Sign out to accept this invitation.</span>
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={async () => { await supabase.auth.signOut(); }}
            >
              Sign out
            </Button>
          </div>
        )}

        {!isAuthenticated && (
          <>
            {authError && (
              <div className="flex items-center gap-2 p-3 bg-destructive/10 text-destructive rounded-md text-sm">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{authError}</span>
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={handleGoogleSignIn}
              disabled={submitting}
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (<><GoogleIcon />Continue with Google</>)}
            </Button>
            <div className="relative">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-border" /></div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">Or with email</span>
              </div>
            </div>
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div className="space-y-2">
                  <Label htmlFor="name">Your name</Label>
                  <Input id="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={100} />
                </div>
              )}
              <div className="space-y-2">
                <Label>Email</Label>
                <Input value={invite.email} disabled />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'Min. 6 characters' : 'Enter your password'}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                />
              </div>
              <Button type="submit" disabled={submitting || !password} className="w-full">
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (mode === 'signup' ? 'Create account & join' : 'Sign in & join')}
              </Button>
            </form>
            <div className="text-center">
              <button
                type="button"
                onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setAuthError(null); }}
                className="text-sm text-muted-foreground hover:text-foreground"
              >
                {mode === 'signup' ? 'Already have an account? Sign in' : 'New here? Create an account'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
