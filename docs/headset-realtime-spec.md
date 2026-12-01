# Headset Realtime spec

## Channel

- Private topic: `pods:{organization_id}`
- Dashboard users join with a user JWT authorized by org membership.
- Device machine users join with a Supabase JWT whose `app_metadata.organization_id` matches the topic.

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

- Telemetry event name: `telemetry`
- Command event name: `command`
- Devices should broadcast telemetry every 1 second while playing and on major state changes.
- Dashboard should broadcast commands only after inserting a durable command row.

## Fallback behavior

- Heartbeat DB writes remain authoritative.
- Devices keep polling heartbeat even when Realtime is healthy.
- Dashboard falls back to DB heartbeat telemetry if presence or telemetry broadcasts are absent.
- Playback must never block on Realtime subscribe success.