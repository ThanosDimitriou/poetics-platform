# Vault-configured email and presence cron

## Required configuration before rollout

Migration `20261013045458_configured_vault_cron_wrappers.sql` replaces both cron
commands with internal-owner wrappers. It does **not** insert secrets, infer a
project, or fall back to `app.settings.*`. Configure these values explicitly in
the **target environment's Vault**, using the project's administrative Vault UI
or an approved secret-management workflow:

| Vault name | Required value |
| --- | --- |
| `cron_supabase_url` | The Supabase project **origin for this environment**, without `/functions/v1`, a query, fragment, or embedded credentials. Use HTTPS for hosted/staging projects. |
| `cron_service_role_key` | That same project's **service-role JWT**, matching the Edge Functions' `SUPABASE_SERVICE_ROLE_KEY`. Reuse/rotate the existing Vault entry; do not create a second entry. |

The existing email key is retained by the migration, but **a key alone no longer
selects a project**. Existing production scheduling becomes effective only after
an operator explicitly supplies the correct destination as well. Configure staging
with staging values; never copy another environment's destination/key pair.

No project URL or credential is embedded in the new migration or scheduled SQL.
Do not put actual key values in Git, shell history, migration files, issue reports,
or copied query output. The older service-key setter is not needed for this
rollout; use Vault administration.

HTTP is accepted only for explicit `localhost`, `127.0.0.1`, or `[::1]` origins,
with an optional valid port. For example, `http://127.0.0.1:54321` is a permitted
local origin. Addresses are resolved **from the database/pg_net runtime**; in a
containerized local stack its loopback is not the host's loopback. The hermetic
tests validate URL selection without proving local container routing.

`device-presence-sweep` now explicitly has `verify_jwt = true` in
`supabase/config.toml`: the gateway validates the JWT, and its handler additionally
compares the bearer token with its configured service key. `process-email-queue`
keeps its existing internal service-role JWT contract and configuration. An anon,
publishable, or `sb_secret_...` key is not a substitute for this JWT contract.

## Scheduling and permissions

| Job | Cadence retained | Scheduled command |
| --- | --- | --- |
| `process-email-queue` | Every 5 seconds | `select public.trigger_process_email_queue();` |
| `device_presence_sweep` | Every minute | `select public.trigger_device_presence_sweep();` |

Apply the migration as the same trusted database maintenance owner used for cron
migrations. It recreates these named jobs and assigns all three functions to the
invoking internal owner. The wrappers delegate to
`public.cron_post_edge_function(text)`, whose endpoint allowlist contains only
the email processor and presence sweep.

All functions are `SECURITY DEFINER` with fixed `search_path = pg_catalog` and
schema-qualified Vault/net references. EXECUTE is revoked from PUBLIC, anon,
authenticated, and service_role; only the internal owner/superuser has authority.
This preserves the tenant-schema migration's owner-only email-trigger hardening.
Neither a tenant role nor the hidden application platform-owner role grants
database cron authority. No RLS/table policy changes are introduced here.

Cadence is intentionally unchanged. Review the five-second email interval against
operational load in staging before changing it through a separately reviewed
scheduling change.

## Failure behavior and operational checks

- Missing, NULL, blank, or PLACEHOLDER URL/key values cause a **quiet no-op with
  zero HTTP requests**. Duplicate secret names also fail closed.
- Invalid origins, non-loopback HTTP, invalid ports, URL credentials/paths/query
  strings/fragments, and whitespace/control characters in URL/key are rejected.
- Each invocation reads the URL and key together from Vault. Rotation takes effect
  on the next invocation; there is no compiled-in destination or cached key.
- Vault/HTTP-queue exceptions are replaced with the generic SQLSTATE `55000`
  message `Scheduled Edge request could not be queued`. Downstream exception text
  is deliberately discarded because it may contain authorization headers.
- `pg_net` queues requests asynchronously. Successful SQL enqueue is **not proof
  that an Edge Function authenticated, ran successfully, or completed delivery**.
- A successful cron execution can also be an intentional unconfigured no-op.
  Confirm configuration and staging endpoint effects before considering the jobs
  operational. Dashboard device freshness remains independently time-based.

The following owner-only diagnostic shows names and boolean presence, not values:

```sql
select name,
       nullif(btrim(decrypted_secret), '') is not null
       and position('placeholder' in lower(decrypted_secret)) = 0
         as has_non_placeholder_value
from vault.decrypted_secrets
where name in ('cron_supabase_url', 'cron_service_role_key');

select jobname, schedule, command
from cron.job
where jobname in ('process-email-queue', 'device_presence_sweep');
```

This presence query does not validate the JWT, destination ownership, or routing.
Inspect those through the administrative configuration workflow. For staging
verification, correlate sanitized cron status with Edge Function execution and
expected presence/email side effects. Do not dump Vault secrets or HTTP headers
into logs. Avoid treating job-run success alone as delivery confirmation.

## Hermetic proof and limitations

```sh
node --test supabase/tests/schema-cron.test.mjs
```

The test uses the existing complete schema harness with production data imports
excluded. The new migration is registered in its explicit reviewed allowlist.
The harness's **default network-rejection stub is unchanged**. Only this test's
isolated database replaces `net.http_post` with an SQL recording function that
cannot perform network I/O.

Tests cover missing/placeholder configuration, zero calls despite legacy
`app.settings`, explicit loopback/staging destination selection, runtime rotation,
both job definitions/cadences, owner-only function execution, fixed search paths,
endpoint allowlisting, and redaction of simulated downstream URL/key errors.

No scheduled jobs, Edge Functions, email deliveries, or presence mutations were
executed against a cloud project during implementation. Actual pg_cron scheduling,
pg_net delivery, Vault encryption, gateway authentication, and end-to-end staging
effects still require operator-configured staging verification.
