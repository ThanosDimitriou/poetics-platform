alter table public.pod_device_commands
  alter column requested_by type text
  using requested_by::text;