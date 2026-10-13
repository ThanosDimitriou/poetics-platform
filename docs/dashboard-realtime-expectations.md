# Dashboard Realtime expectations

- The dashboard listens on the exact private topic `pods:{organization_id}`.
- The control notification event is `command_hint`. Legacy `command` broadcasts
  are never emitted by the dashboard; old firmware ignores the new event and
  continues through durable polling during a mixed-version rollout.
  SQL authorization is cached by
  topic/extension, so event names alone cannot authorize different senders.
- Only organization admins/owners may publish broadcasts on the control topic.
  Members and correctly bound devices may read and publish presence.
- A headset treats a command broadcast as a polling hint. Only authenticated,
  tenant/device-scoped durable heartbeat commands may execute.
- Presence payloads must include `device_id`.
- Device telemetry uses authenticated HTTP heartbeats in this hardened release.
  Device broadcasts on the shared control topic are disabled; restoring the 1 Hz
  fast path requires a separately authorized telemetry topic.
- Device commands should be inserted durably before best-effort broadcast.
- Dashboard presence and telemetry are the fast path only.
- Dashboard must fall back to DB heartbeat telemetry and DB-backed device status when the live channel is unavailable.
- Stored `online`/`charging` labels alone are not liveness evidence. The dashboard
  requires fresh heartbeat/presence signals even if a maintenance sweep is delayed.
- Operators can see queued, acknowledged, failed and expired command outcomes.
  A command that expires while a headset sleeps must be explicitly retried after
  waking/reconnecting it; it must not start a later guest session unexpectedly.
