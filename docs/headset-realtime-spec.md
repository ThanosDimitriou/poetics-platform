# Headset Realtime spec

## Channel

- Private topic: `pods:{organization_id}`
- Dashboard users join with a user JWT authorized by org membership.
- Device machine users join with a Supabase JWT whose device/organization metadata
  and Auth identity match the current device binding in the database.

## Device session

- `pair-device` can mint a dedicated Supabase Auth machine session for the headset.
- The headset stores the `access_token`, `refresh_token`, `expires_at`, and `topic`.
- Before subscribing, the headset must restore the session and call `realtime.setAuth(accessToken)`.
- The headset should join the stored `realtime.topic`, falling back to `pods:{organization_id}` if needed.

## Presence

- Presence is keyed by `device_id`.
- Presence payload should include at least `device_id`, `pod_id`, and `playback_state`.
- Presence is used for fast online and offline transitions, not durable truth.

## Broadcasts

- Notification event name: `command_hint`. The dashboard must not emit the legacy
  executable `command` event; old firmware then safely ignores hints and polls.
- Only organization admins/owners may broadcast on this shared control topic.
  Supabase authorization is cached by topic/extension; filtering event names in
  policy code does not provide per-message authorization.
- Devices publish presence and receive command hints, but do not broadcast
  telemetry on the shared control topic. Telemetry uses authenticated HTTP
  heartbeats in this hardened release. A future 1 Hz channel requires separate
  topic authorization.
- Dashboard should broadcast commands only after inserting a durable command row.
- Headsets coalesce command hints and fetch authoritative pending commands; a
  forged broadcast ID/payload must never cause playback or acknowledgement.

## Fallback behavior

- Heartbeat DB writes remain authoritative.
- Devices keep polling heartbeat even when Realtime is healthy.
- Dashboard falls back to DB heartbeat telemetry if presence or telemetry broadcasts are absent.
- Playback must never block on Realtime subscribe success.
