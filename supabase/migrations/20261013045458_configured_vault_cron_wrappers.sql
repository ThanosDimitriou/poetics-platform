-- Replace environment-bound cron commands without changing historical migrations.
-- REQUIRED operator-managed Vault values:
--   cron_supabase_url       project origin (HTTPS; HTTP only for explicit loopback)
--   cron_service_role_key   this project's service-role JWT
-- No defaults, placeholder inserts, app.settings fallback, or embedded project URL.

create or replace function public.cron_post_edge_function(p_function_name text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_url text;
  v_key text;
  v_url_count integer;
  v_key_count integer;
  v_port text;
begin
  if p_function_name is null or p_function_name not in ('process-email-queue', 'device-presence-sweep') then
    raise exception 'Unsupported scheduled Edge function' using errcode = '22023';
  end if;

  -- One snapshot binds destination and authorization. Duplicate names also fail
  -- closed rather than choosing an arbitrary secret from an unexpected Vault state.
  select count(*) filter (where name = 'cron_supabase_url'),
         count(*) filter (where name = 'cron_service_role_key'),
         max(decrypted_secret) filter (where name = 'cron_supabase_url'),
         max(decrypted_secret) filter (where name = 'cron_service_role_key')
    into v_url_count, v_key_count, v_url, v_key
    from vault.decrypted_secrets
    where name in ('cron_supabase_url', 'cron_service_role_key');

  v_url := rtrim(btrim(v_url), '/');
  v_key := btrim(v_key);
  if v_url_count <> 1 or v_key_count <> 1 or v_url is null or v_key is null
    or v_url = '' or v_key = ''
    or position('placeholder' in lower(v_url)) > 0 or position('placeholder' in lower(v_key)) > 0
    or v_url ~ '[[:space:][:cntrl:]]' or v_key ~ '[[:space:][:cntrl:]]' then
    return;
  end if;

  -- Accept only origins: no userinfo, path, query, fragment, or redirects encoded
  -- into configuration. Cleartext service credentials are restricted to loopback.
  if v_url !~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'
    and v_url !~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?$' then
    return;
  end if;
  v_port := substring(v_url from ':([0-9]+)$');
  if v_port is not null and (v_port::integer < 1 or v_port::integer > 65535) then return; end if;

  perform net.http_post(
    url := v_url || '/functions/v1/' || p_function_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb
  );
exception when others then
  -- Neither Vault values nor downstream errors (which may echo HTTP headers)
  -- belong in cron.job_run_details/Postgres logs. Deliberately discard SQLERRM.
  raise exception 'Scheduled Edge request could not be queued' using errcode = '55000';
end;
$$;

create or replace function public.trigger_process_email_queue()
returns void language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform public.cron_post_edge_function('process-email-queue');
end;
$$;

create or replace function public.trigger_device_presence_sweep()
returns void language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform public.cron_post_edge_function('device-presence-sweep');
end;
$$;

-- cron.schedule registers the invoking maintenance role. Keep every wrapper and
-- its helper owned by that same internal role, and preserve the RLS hardening's
-- denial of browser and service-role RPC execution. No API grants are needed.
alter function public.cron_post_edge_function(text) owner to current_user;
alter function public.trigger_process_email_queue() owner to current_user;
alter function public.trigger_device_presence_sweep() owner to current_user;
revoke all on function public.cron_post_edge_function(text) from public, anon, authenticated, service_role;
revoke all on function public.trigger_process_email_queue() from public, anon, authenticated, service_role;
revoke all on function public.trigger_device_presence_sweep() from public, anon, authenticated, service_role;

select cron.unschedule(jobname) from cron.job
where jobname in ('process-email-queue', 'device_presence_sweep');
select cron.schedule('process-email-queue', '5 seconds', $$ select public.trigger_process_email_queue(); $$);
select cron.schedule('device_presence_sweep', '*/1 * * * *', $$ select public.trigger_device_presence_sweep(); $$);
