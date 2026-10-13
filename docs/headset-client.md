# Headset client

The headset is a durable device client with two delivery paths.

- Pairing starts with a server-generated, eight-character uppercase hexadecimal
  code and device metadata. Codes expire after ten minutes and are atomically
  claimed; the public endpoint enforces an attempt budget.
- `pair-device` returns `device_id`, `organization_id`, nullable `pod_id`, a long-lived `device_token`, and nullable Realtime session data.
- `device_token` is the durable machine credential for heartbeat and command ack.
- Realtime session tokens are optional. If they are unavailable, the headset still works through heartbeat polling.

## Heartbeat

- The headset sends `device-heartbeat` on a steady loop.
- Heartbeat upserts durable telemetry into `pod_device_telemetry` and updates `pod_devices.last_seen_at`.
- The response returns `pending_commands`, `kiosk`, `realtime_topic`, and `realtime_enabled`.
- Heartbeat fallback must never stop because Realtime is unavailable.

## Command ack

- Commands are durable rows in `pod_device_commands`.
- Realtime broadcasts are polling hints, never executable payloads. The headset
  executes only device/organization-scoped commands returned by its authenticated
  heartbeat. Multiple notifications can refer to the same durable command.
- The headset must dedupe by `command_id` before executing.
- `device-ack-command` accepts either `status` or legacy `result`, but only `ack` and `failed` are valid values.
- Ack updates are tenant-scoped and compare-and-set; a duplicate cannot overwrite
  a prior terminal failure with success.

## Kiosk and expiry

- Kiosk config is declarative and returned by heartbeat.
- The headset can auto-play from kiosk config when no explicit launch command is pending.
- Normal command expiry should be around 45 seconds.
- File transfer or file-push commands need a longer TTL.

## Reliability expectations

- Durable DB state is the source of truth.
- Realtime is a fast path, not a correctness dependency.
- Playback must not be blocked by missing Realtime or missing telemetry broadcasts.
