-- Helper RPC so we can set the cron_service_role_key vault secret
-- via the REST API after deployment.

CREATE OR REPLACE FUNCTION public.set_cron_service_role_key(secret_value TEXT)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_secret_id UUID;
BEGIN
  SELECT id INTO v_secret_id FROM vault.secrets WHERE name = 'cron_service_role_key';

  IF v_secret_id IS NOT NULL THEN
    -- Update existing secret's value
    PERFORM vault.update_secret(v_secret_id, secret_value);
  ELSE
    -- Create new secret with name
    PERFORM vault.create_secret(secret_value, 'cron_service_role_key', 'Service role key for pg_cron email queue processor');
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_cron_service_role_key(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_cron_service_role_key(TEXT) TO service_role;
