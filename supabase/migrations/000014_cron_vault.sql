-- Replace the cron job from 000013 with a vault-based approach.
-- The cron job calls a wrapper function that reads the service_role_key
-- from supabase_vault instead of relying on app.settings.

-- 1. Drop the old cron job (created in 000013) — it can't work without app.settings
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-email-queue') THEN
    PERFORM cron.unschedule('process-email-queue');
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 2. Store the service_role_key in vault.
--    This is done via a DO block that reads from an env-like source.
--    The actual secret will be upserted via the REST API after migration.
--    For now, we create a placeholder that will be updated post-deploy.
DO $$ BEGIN
  -- Try to create a placeholder; the real value will be set via REST API.
  -- If the secret already exists, this is a no-op.
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'cron_service_role_key') THEN
    PERFORM vault.create_secret('PLACEHOLDER', 'cron_service_role_key', 'Service role key for pg_cron email queue processor');
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 3. Create a wrapper function that reads the key from vault and calls the edge function.
--    This function is owned by a superuser (migration runner) and runs with SECURITY DEFINER,
--    so it can access vault.decrypted_secrets.
CREATE OR REPLACE FUNCTION public.trigger_process_email_queue()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_key TEXT;
  v_url TEXT := 'https://dwgifesmojknuwjgdxgc.supabase.co/functions/v1/process-email-queue';
BEGIN
  SELECT decrypted_secret INTO v_key
    FROM vault.decrypted_secrets
    WHERE name = 'cron_service_role_key';

  IF v_key IS NULL OR v_key = 'PLACEHOLDER' THEN
    RAISE WARNING 'cron_service_role_key not set in vault; skipping email queue processing';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body := '{}'::jsonb
  );
END;
$$;

-- 4. Schedule the wrapper via pg_cron (every 5 seconds)
SELECT cron.schedule(
  'process-email-queue',
  '5 seconds',
  $$ SELECT public.trigger_process_email_queue(); $$
);
