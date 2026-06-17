create extension if not exists pg_cron;

select cron.unschedule(jobname)
from cron.job
where jobname in ('device_presence_sweep');

select cron.schedule(
  'device_presence_sweep',
  '*/1 * * * *',
  $$
  select net.http_post(
    url := current_setting('app.settings.supabase_url', true) || '/functions/v1/device-presence-sweep',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true)
    ),
    body := '{}'::jsonb
  );
  $$
);

-- TODO: set app.settings.supabase_url and app.settings.service_role_key per
-- environment before enabling this schedule outside local development.