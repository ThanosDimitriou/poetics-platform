-- Local development seed intentionally minimal.
-- Add non-production organizations, pods, and pairing records here when the
-- owned migration flow is ready for realistic local scenarios.

insert into public.organizations (id, name)
values ('22222222-2222-2222-2222-222222222222', 'Local Poetics Org')
on conflict (id) do nothing;

insert into public.pods (id, organization_id, name, launch_state)
values (
  '33333333-3333-3333-3333-333333333333',
  '22222222-2222-2222-2222-222222222222',
  'Pod A',
  'idle'
)
on conflict (id) do nothing;