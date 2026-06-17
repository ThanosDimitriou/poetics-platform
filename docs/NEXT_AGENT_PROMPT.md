# Next Agent Prompt

You are continuing work inside `poetics-platform`.

Read `docs/AGENT_HANDOFF.md` first and treat it as the source of truth for the current state, constraints, migrations, deployed functions, imported data, and live headset status.

## Objective

Task B from the user: make the connection between `apps/dashboard` and `apps/headset-android` absolutely robust and reliable.

The user is explicitly OK with stripping or simplifying VR player functionality if it disrupts the core flow. Prioritize a boring, dependable ops loop over feature richness.

## Current Verified State

- New production Supabase project: `dwgifesmojknuwjgdxgc`.
- Poetics production export is imported.
- Thanos is `platform_owner` and visible `super_admin` only in `Poetics`.
- Platform-owner org creation/switching is fixed via `000012_platform_owner_virtual_org_access.sql`.
- Test org created for sandboxing:
  - `Poetics Test Lab`
  - id `97bf3031-86c1-411b-87e1-ae1ea31243f5`
  - slug `poetics-test-lab-53r5`
- Connected Quest 3S was re-paired after device Edge Functions were redeployed with `--no-verify-jwt`.
- Latest headset logs verified:
  - `[RT] subscribe status: SUBSCRIBED`
  - presence track `ok`
  - telemetry send `ok`
  - `realtimeActive=true`
- Dashboard shows Test Pod online and realtime live.
- `Genesis` and `Feather` production filenames were corrected to `Genesis_360.mp4` and `Feather_360.mp4` to match HMD storage.

## Primary Reliability Flow

Make this flow bulletproof before anything else:

1. Dashboard creates/assigns pod/device and pair code.
2. Headset pairs against `pair-device`.
3. Headset stores device token and realtime session reliably.
4. Heartbeat works with opaque device token.
5. Realtime joins private `pods:{organization_id}` channel.
6. Presence and telemetry reach dashboard quickly.
7. Dashboard launch/stop command reaches headset via realtime and/or heartbeat fallback.
8. Headset acknowledges command durably.
9. Dashboard reflects true device/playback state.
10. If realtime drops, heartbeat remains authoritative and reconnect is calm, bounded, and visible.

## Known Fragility To Investigate

- Heartbeat/ack Edge Functions must remain deployed with `--no-verify-jwt`; they use opaque device tokens, not Supabase JWTs.
- Android command ack can still show `StandaloneCoroutine was cancelled` on the first attempt when service jobs churn, although retry/re-ack succeeded in the latest logs. Stabilize this.
- The app has both heartbeat polling and realtime. Ensure these paths are complementary and do not trigger duplicate command execution, duplicate subscribe, stale queued commands, or false offline/online state.
- Pairing storage must never be silently cleared by transient gateway/config issues. Only clear credentials on confirmed device-token revocation.
- Imported content can have file-name mismatches; dashboard launch should ideally validate available headset assets or fail visibly before sending a bad command.

## What You May Simplify

You may simplify or remove headset features that make the core flow brittle, provided dashboard/player operations remain usable:

- Kiosk edge behavior
- complex wake/sleep heuristics
- aggressive realtime reconnect loops
- duplicate immediate heartbeats
- nonessential telemetry fields
- fragile intro/video chaining behavior

Do not remove basic 360 playback, pair/heartbeat/realtime command path, or the dashboard's core operational views.

## Do Not Do

- Do not reintroduce Lovable auth/tooling.
- Do not point headset/dashboard back to old Supabase refs.
- Do not hardcode service-role secrets into tracked files.
- Do not delete production data without explicit approval.
- Do not treat heartbeat fallback as failure; it is the safety net. The failure is being stuck there when realtime credentials/session are valid.

## Minimum Validation

```bash
pnpm --filter @poetics/dashboard build
pnpm --filter @poetics/dashboard test
pnpm --filter @poetics/dashboard lint
pnpm --filter @poetics/dashboard typecheck
pnpm --filter @poetics/contracts test

cd apps/headset-android
JAVA_HOME="$(/usr/libexec/java_home -v 17 2>/dev/null || echo "$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home")" PATH="$JAVA_HOME/bin:$PATH" ./gradlew :app:testDebugUnitTest
JAVA_HOME="$(/usr/libexec/java_home -v 17 2>/dev/null || echo "$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home")" PATH="$JAVA_HOME/bin:$PATH" ./gradlew :app:assembleDebug
```

If headset code changes, flash the debug APK to the connected HMD before closing the task:

```bash
cd apps/headset-android
ADB=/Users/thanosdimitriou/Library/Android/sdk/platform-tools/adb
PACKAGE=com.poetics.player.lobby
APK=app/build/outputs/apk/debug/app-debug.apk
$ADB install -r "$APK"
$ADB shell appops set "$PACKAGE" MANAGE_EXTERNAL_STORAGE allow || true
$ADB shell pm grant "$PACKAGE" android.permission.READ_EXTERNAL_STORAGE || true
```

Use focused `adb logcat` tags when validating:

```bash
$ADB logcat -v time -s MainViewModel RealtimeManager SupabaseChannelProvider HeartbeatService ApiService CommandExecutor PlaybackManager AndroidRuntime
```

## Success Condition

The dashboard and headset should feel appliance-reliable: pairing is stable, live status appears quickly, commands launch/stop predictably, acknowledgements are durable, video-file problems are clear, and temporary realtime trouble degrades to heartbeat without losing pairing or requiring manual recovery.
