# Dashboard Realtime expectations

- The dashboard listens on the exact private topic `pods:{organization_id}`.
- Required broadcast event names are `telemetry` and `command`.
- Presence payloads must include `device_id`.
- Telemetry payloads must include `device_id`.
- Device commands should be inserted durably before best-effort broadcast.
- Dashboard presence and telemetry are the fast path only.
- Dashboard must fall back to DB heartbeat telemetry and DB-backed device status when the live channel is unavailable.