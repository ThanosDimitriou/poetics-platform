-- Drop the expression-based unique index that PostgREST can't resolve
-- for onConflict upserts. The onConflict: 'email,organization_id' parameter
-- needs a real column-based index, not one on lower(email).
drop index if exists public.pending_invitations_email_organization_key;

-- Recreate on raw email column so upsert with onConflict: 'email,organization_id' works
create unique index if not exists pending_invitations_email_organization_key
  on public.pending_invitations (email, organization_id);
