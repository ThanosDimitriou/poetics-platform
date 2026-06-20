-- Enforce lowercase emails in pending_invitations to ensure the unique index
-- on (email, organization_id) behaves as case-insensitive.
--
-- Background: migration 20260619070000 dropped the expression-based unique index
-- on lower(email) because PostgREST can't resolve it for onConflict upserts.
-- The replacement index on raw (email, organization_id) is case-sensitive,
-- which can allow duplicate invitations for User@Example.com vs user@example.com.
--
-- Fix: lowercase all existing rows, then add a column-level CHECK constraint
-- so the database refuses any insert/update with mixed-case email.

begin;

-- 1. Normalize all existing emails to lowercase
update public.pending_invitations
set email = lower(email)
where email <> lower(email);

-- 2. Add CHECK constraint to enforce lowercase on future inserts/updates
alter table public.pending_invitations
  add constraint pending_invitations_email_lowercase_check
  check (email = lower(email));

commit;
