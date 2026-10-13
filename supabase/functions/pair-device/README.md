# Pairing limits and device replacement

Pair codes remain eight uppercase hexadecimal characters, database-generated and
valid for ten minutes. Pairing is a one-time claim; Auth provisioning errors
release the two-minute claim lease so the same unexpired code can be retried.

## Bounded application limits

`begin_device_pairing` validates format before touching any attempt budget:

1. At most eight lookups per minute for each two-hex-character prefix. There are
   exactly 256 possible anonymous bucket keys. Prefix rejection cannot consume
   organization or global budgets.
2. Unknown, expired, consumed and currently claimed codes return their status
   without consuming an organization/global mint budget.
3. Eligible known enrollments allow five claim starts per minute per enrollment
   and twenty per minute per organization. Per-code state lives on the existing
   enrollment row; organization keys come only from existing device records.
4. A final platform-wide sixty-per-minute cap bounds Auth provisioning work.

These limits reduce cross-tenant impact from repeated guesses. They do **not**
provide denial-of-service immunity: an attacker can rotate all 256 prefixes,
collide with a legitimate code's prefix, or flood the HTTP/function layer before
SQL executes. Deployment requires a trusted edge/WAF request limit (and verified
source identification there). The handler deliberately does not trust caller-set
`X-Forwarded-For` or similar headers as limiter identities.

## Replacement history

Issuance/reissue reuses an eligible pending enrollment, including explicitly
re-paired spare headsets. An active claim blocks regeneration until it finishes
or its lease expires. Existing paired tokens remain valid until finalization.

Successful replacement sets the former row's `retired_at` and
`replaced_by_device_id`, revokes its token/realtime access, and clears its pod
binding. It retains the row, timestamps, commands and telemetry for audit.
Operational device queries filter `retired_at IS NULL`; historical rows remain
available to authorized audit queries. Retired device IDs cannot issue new codes.

The SQL tests use PGlite, which serializes queries on one connection. Passing
claim-CAS tests is not evidence of native multi-connection lock contention.
