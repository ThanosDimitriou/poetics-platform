-- ============================================================
-- Poetics Platform — Local Development Seed
-- ============================================================
-- Creates a fully working local environment with:
--   • Dev user:  dev@poetics.local / localdev123
--   • Organization: Local Poetics Org
--   • Pod: Pod A (with a device slot ready for pairing)
--   • Experience: Genesis (video_file_name = Genesis_360.mp4)
--   • A pre-generated pair code (123456) for quick headset pairing
-- ============================================================

-- ── 1. Organization ──────────────────────────────────────────
insert into public.organizations (id, name, slug)
values (
  '22222222-2222-2222-2222-222222222222',
  'Local Poetics Org',
  'local-poetics-org'
)
on conflict (id) do update set name = excluded.name, slug = excluded.slug;

-- ── 2. Dev user (auth.users) ─────────────────────────────────
-- Supabase local uses gotrue; we insert a confirmed user directly.
-- The password hash is bcrypt of 'localdev123'.
insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  confirmation_token,
  recovery_token,
  email_change,
  email_change_token_new,
  phone
)
values (
  '11111111-1111-1111-1111-111111111111',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'dev@poetics.local',
  -- bcrypt hash of 'localdev123'
  '$2b$10$lw3TOWyiUVwsa2cpfgtVEu6lDPxzDfnYyq3k/Gbc.XQo3expVXo/.',
  now(),
  '{"provider": "email", "providers": ["email"]}',
  '{"full_name": "Local Dev"}',
  now(),
  now(),
  '',
  '',
  '',
  '',
  ''
)
on conflict (id) do update set
  email = excluded.email,
  encrypted_password = excluded.encrypted_password,
  email_confirmed_at = excluded.email_confirmed_at,
  raw_app_meta_data = excluded.raw_app_meta_data,
  raw_user_meta_data = excluded.raw_user_meta_data,
  email_change = excluded.email_change,
  email_change_token_new = excluded.email_change_token_new,
  phone = excluded.phone,
  updated_at = now();

-- auth.identities row required by Supabase auth for email login
insert into auth.identities (
  id,
  user_id,
  provider_id,
  provider,
  identity_data,
  last_sign_in_at,
  created_at,
  updated_at
)
values (
  '11111111-1111-1111-1111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  'dev@poetics.local',
  'email',
  '{"sub": "11111111-1111-1111-1111-111111111111", "email": "dev@poetics.local"}',
  now(),
  now(),
  now()
)
on conflict (provider, provider_id) do nothing;

-- ── 3. Profile ───────────────────────────────────────────────
insert into public.profiles (id, email, display_name)
values (
  '11111111-1111-1111-1111-111111111111',
  'dev@poetics.local',
  'Local Dev'
)
on conflict (id) do update set email = excluded.email, display_name = excluded.display_name;

-- ── 4. Organization membership ───────────────────────────────
insert into public.organization_members (user_id, organization_id, role)
values (
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222',
  'super_admin'
)
on conflict (organization_id, user_id) do update set role = excluded.role;

-- ── 5. Pod ───────────────────────────────────────────────────
insert into public.pods (id, organization_id, name, launch_state)
values (
  '33333333-3333-3333-3333-333333333333',
  '22222222-2222-2222-2222-222222222222',
  'Pod A',
  'idle'
)
on conflict (id) do update set name = excluded.name;

-- Second pod for testing multi-pod scenarios
insert into public.pods (id, organization_id, name, launch_state)
values (
  '33333333-3333-3333-3333-333333333334',
  '22222222-2222-2222-2222-222222222222',
  'Pod B',
  'idle'
)
on conflict (id) do nothing;

-- ── 6. Experiences ───────────────────────────────────────────
insert into public.experiences (id, organization_id, name, video_file_name, duration_minutes)
values
  (
    '44444444-4444-4444-4444-444444444444',
    '22222222-2222-2222-2222-222222222222',
    'Genesis',
    'Genesis_360.mp4',
    10
  ),
  (
    '44444444-4444-4444-4444-444444444445',
    '22222222-2222-2222-2222-222222222222',
    'Feather',
    'Feather_360.mp4',
    8
  )
on conflict (id) do update set
  name = excluded.name,
  video_file_name = excluded.video_file_name,
  duration_minutes = excluded.duration_minutes;

-- ── 7. Pod device (ready for pairing) ────────────────────────
-- pair_code = 123456, not yet paired (paired_at is null)
insert into public.pod_devices (
  id, organization_id, pod_id, pair_code, status, model
)
values (
  '55555555-5555-5555-5555-555555555555',
  '22222222-2222-2222-2222-222222222222',
  '33333333-3333-3333-3333-333333333333',
  '123456',
  'offline',
  'quest_3'
)
on conflict (id) do update set
  pair_code = '123456',
  paired_at = null,
  device_token_hash = null,
  status = 'offline';

-- Second device slot for Pod B
insert into public.pod_devices (
  id, organization_id, pod_id, pair_code, status, model
)
values (
  '55555555-5555-5555-5555-555555555556',
  '22222222-2222-2222-2222-222222222222',
  '33333333-3333-3333-3333-333333333334',
  '654321',
  'offline',
  'quest_3'
)
on conflict (id) do update set
  pair_code = '654321',
  paired_at = null,
  device_token_hash = null,
  status = 'offline';

-- ── 8. App settings (kiosk config) ───────────────────────────
insert into public.app_settings (organization_id, key, value)
values (
  '22222222-2222-2222-2222-222222222222',
  'intro_video_file_names',
  '[]'
)
on conflict (organization_id, key) do nothing;