-- Fix: the vault RPC uses UUID IDs, not name strings.
-- Replace the broken RPC from 000015.

CREATE OR REPLACE FUNCTION public.set_cron_service_role_key(secret_value TEXT)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_secret_id UUID;
BEGIN
  SELECT id INTO v_secret_id FROM vault.secrets WHERE name = 'cron_service_role_key';

  IF v_secret_id IS NOT NULL THEN
    PERFORM vault.update_secret(v_secret_id, secret_value);
  ELSE
    PERFORM vault.create_secret(secret_value, 'cron_service_role_key', 'Service role key for pg_cron email queue processor');
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_cron_service_role_key(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_cron_service_role_key(TEXT) TO service_role;
