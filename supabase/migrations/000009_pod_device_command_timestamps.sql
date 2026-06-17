alter table public.pod_device_commands
  add column if not exists created_at timestamptz not null default timezone('utc', now()),
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

drop trigger if exists pod_device_commands_set_updated_at on public.pod_device_commands;
create trigger pod_device_commands_set_updated_at
before update on public.pod_device_commands
for each row execute function public.set_updated_at();