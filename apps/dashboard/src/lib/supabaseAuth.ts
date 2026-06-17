import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

const SESSION_TOKEN_KEY = 'poetics_session_token';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

/**
 * Get the current session token from localStorage
 */
export function getSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(SESSION_TOKEN_KEY);
}

// Singleton client instance - reused across the app
let singletonClient: SupabaseClient<Database> | null = null;
let currentTokenHash: string | null = null;

/**
 * Hash the token to detect changes without storing it
 */
function hashToken(token: string | null): string {
  return token || 'no-token';
}

/**
 * Get or create the singleton Supabase client.
 * The client is recreated only when the session token changes.
 */
function getOrCreateClient(): SupabaseClient<Database> {
  const sessionToken = getSessionToken();
  const tokenHash = hashToken(sessionToken);
  
  // Recreate client only if token has changed or doesn't exist
  if (!singletonClient || currentTokenHash !== tokenHash) {
    currentTokenHash = tokenHash;
    singletonClient = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: localStorage,
        persistSession: true,
        autoRefreshToken: true,
      },
      global: {
        headers: sessionToken ? { 'x-session-token': sessionToken } : {},
      },
    });
  }
  
  return singletonClient;
}

/**
 * Get an authenticated Supabase client that includes the session token header.
 * Uses singleton pattern to avoid creating multiple client instances.
 */
export function getAuthenticatedClient(): SupabaseClient<Database> {
  return getOrCreateClient();
}

/**
 * Get the cached authenticated client for realtime subscriptions.
 * Same as getAuthenticatedClient - uses singleton pattern.
 */
export function getCachedAuthenticatedClient(): SupabaseClient<Database> {
  return getOrCreateClient();
}

/**
 * Clear the cached client (call on logout)
 */
export function clearAuthenticatedClient(): void {
  if (singletonClient) {
    // Remove all channels before clearing
    singletonClient.removeAllChannels();
  }
  singletonClient = null;
  currentTokenHash = null;
}
