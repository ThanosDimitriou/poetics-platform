-- Fable round 2 C2: settings readers already have SELECT, but dashboard writes
-- require both table privileges and tenant/role policies. Keep members read-only
-- unless they are admins or virtual platform-owner super_admins.
alter table public.app_settings enable row level security;
grant insert, update, delete on public.app_settings to authenticated;

drop policy if exists "Organization admins can insert app settings" on public.app_settings;
create policy "Organization admins can insert app settings"
on public.app_settings for insert to authenticated
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization admins can update app settings" on public.app_settings;
create policy "Organization admins can update app settings"
on public.app_settings for update to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization admins can delete app settings" on public.app_settings;
create policy "Organization admins can delete app settings"
on public.app_settings for delete to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id));

-- C5: postgres_changes subscriptions require publication membership in addition
-- to SELECT grants/RLS. Preserve existing members and add only missing tables.
-- supabase_realtime is supplied by Supabase (or the hermetic test bootstrap).
-- An absent publication raises rather than silently deploying without updates.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'pods', 'pod_devices', 'pod_device_telemetry', 'pod_device_commands', 'setup_requests'
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_publication_tables published
      where published.pubname = 'supabase_realtime'
        and published.schemaname = 'public' and published.tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;
