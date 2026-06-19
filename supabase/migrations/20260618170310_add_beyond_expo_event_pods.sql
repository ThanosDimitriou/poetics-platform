-- Add missing event_pods for Beyond EXPO 2026 (all 3 days, all 4 pods)
-- These were missing from the import dump, causing empty timeslot views.

INSERT INTO public.event_pods (id, event_id, pod_id, created_at, organization_id)
VALUES 
  -- Day 1 (Jun 17)
  (gen_random_uuid(), 'f5408c86-27ce-4858-be72-9e3d02051338', '4419dcd1-f24c-4501-ac6f-8a2ad1ff4896', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), 'f5408c86-27ce-4858-be72-9e3d02051338', 'ee655942-84bb-4f11-a1dd-b5cd8a9c7e30', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), 'f5408c86-27ce-4858-be72-9e3d02051338', '1801a8cc-3f84-4fa4-bc2b-46caf6ae4f27', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), 'f5408c86-27ce-4858-be72-9e3d02051338', '17ee0320-376b-41d3-a256-f59c8a8ef506', now(), '00000000-0000-0000-0000-000000000001'),
  -- Day 2 (Jun 18)
  (gen_random_uuid(), '139200a2-011b-4f3a-9e86-a0034458119b', '4419dcd1-f24c-4501-ac6f-8a2ad1ff4896', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), '139200a2-011b-4f3a-9e86-a0034458119b', 'ee655942-84bb-4f11-a1dd-b5cd8a9c7e30', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), '139200a2-011b-4f3a-9e86-a0034458119b', '1801a8cc-3f84-4fa4-bc2b-46caf6ae4f27', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), '139200a2-011b-4f3a-9e86-a0034458119b', '17ee0320-376b-41d3-a256-f59c8a8ef506', now(), '00000000-0000-0000-0000-000000000001'),
  -- Day 3 (Jun 19)
  (gen_random_uuid(), 'fbc4b906-f41c-476d-ba85-92150a92f8ca', '4419dcd1-f24c-4501-ac6f-8a2ad1ff4896', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), 'fbc4b906-f41c-476d-ba85-92150a92f8ca', 'ee655942-84bb-4f11-a1dd-b5cd8a9c7e30', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), 'fbc4b906-f41c-476d-ba85-92150a92f8ca', '1801a8cc-3f84-4fa4-bc2b-46caf6ae4f27', now(), '00000000-0000-0000-0000-000000000001'),
  (gen_random_uuid(), 'fbc4b906-f41c-476d-ba85-92150a92f8ca', '17ee0320-376b-41d3-a256-f59c8a8ef506', now(), '00000000-0000-0000-0000-000000000001')
ON CONFLICT DO NOTHING;
