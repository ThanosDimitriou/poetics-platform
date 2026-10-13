/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createPairingHandler } from './handler.ts';
import { provisionPairingSession } from './provision-session.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(createPairingHandler(admin, claim => provisionPairingSession(admin.auth.admin, () => {
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client.auth;
}, claim)));
