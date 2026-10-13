# Quest local verification

## Isolation and prerequisites

- Connected headset for this audit: Quest 3S `340YC10GB407GF`, Android 14; initial battery 100%, charging, temperature 31°C.
- Existing packages: `com.poetics.player.lobby` and `com.poetics.kiosk`. Both were force-stopped before waking the device; their installed APKs and private data were preserved.
- Test packages are separate: `com.poetics.player.localsmoke` and `com.poetics.kiosk.localsmoke`.
- The companion `localSmoke` build compiles its backend as `http://127.0.0.1:54329` with a dummy public key. `-PquestLocalPort=PORT` changes only the loopback port (1024–65535), never the host.
- The local companion does not import/delete a shared `PoeticsVideos/session.json` or install/replace bundled media. Pairing uses the mock endpoint and dummy credentials. Realtime is deliberately unavailable in this fixture so heartbeat fallback is exercised.
- No production Edge Functions, database writes, or pairing operations are part of these commands.

## Build and run

Set `JAVA_HOME` to Java 17 and `ANDROID_HOME` to the installed Android SDK. Run in **each** Android app directory:

```sh
./gradlew :app:testDebugUnitTest :app:assembleDebug :app:assembleLocalSmoke --offline --max-workers=2
```

From the repository root, install only isolated APKs:

```sh
adb -s 340YC10GB407GF install -r apps/headset-android/app/build/outputs/apk/localSmoke/app-localSmoke.apk
adb -s 340YC10GB407GF install -r apps/kiosk/app/build/outputs/apk/localSmoke/app-localSmoke.apk
adb -s 340YC10GB407GF reverse tcp:54329 tcp:54329
python3 scripts/quest_local_smoke.py --output /path/to/evidence/quest-protocol.jsonl
```

The fixture binds **127.0.0.1 only**, uses Python's standard library, and makes no outbound requests. Pair code `AB12CD34` succeeds; other codes return 400. Native pairing now accepts eight uppercase hexadecimal characters, matching the new server-generated code contract. Its `/control` endpoint accepts `commands`, `heartbeat_status`, and `kiosk`; `/evidence` returns timestamped requests without Authorization headers.

Generate disposable media outside the repository and push unique filenames:

```sh
ffmpeg -f lavfi -i 'testsrc2=size=640x360:rate=24' -t 30 -c:v libx264 -pix_fmt yuv420p -an quest_smoke_flat.mp4
ffmpeg -f lavfi -i 'testsrc2=size=1024x512:rate=24' -t 8 -c:v libx264 -pix_fmt yuv420p -an quest_smoke_360.mp4
adb -s 340YC10GB407GF push quest_smoke_flat.mp4 /sdcard/PoeticsVideos/quest_smoke_flat.mp4
adb -s 340YC10GB407GF push quest_smoke_360.mp4 /sdcard/PoeticsVideos/quest_smoke_360.mp4
python3 scripts/quest_local_smoke_run.py --serial 340YC10GB407GF
```

The runner clears **only the local companion's test data**. It checks invalid/successful pairing, polling telemetry without Realtime, missing-file and unknown-command failures, duplicate failed-command acknowledgement, flat playback/pause/resume/volume/stop, HTTP 503 recovery, spatial playback/stop, transient HTTP 401 recovery without re-pairing, and sustained unauthorized responses followed by foreground pairing and successful re-pairing. An exit hook restores the original volume through a receiver compiled only into the smoke APK and stops that package. It does not certify VR visual quality.

The kiosk's `SmokeControlActivity` exists only in the `localSmoke` source set. It operates the real state store and manager:

```sh
adb -s 340YC10GB407GF shell appops set com.poetics.kiosk.localsmoke MANAGE_EXTERNAL_STORAGE allow
adb -s 340YC10GB407GF shell am start -n com.poetics.kiosk.localsmoke/com.poetics.kiosk.SmokeControlActivity --es action arm --es video quest_smoke_flat.mp4 --ez intro false --ez subtitles false
adb -s 340YC10GB407GF shell am start -n com.poetics.kiosk.localsmoke/com.poetics.kiosk.SmokeControlActivity --es action disarm
```

## Evidence and limitations

Audit date: **2026-10-13**. Android builds interrupted by the coding server restart are not counted as passes.

### Bugs reproduced and repaired

| Finding | Evidence and repair |
| --- | --- |
| Duplicate failed commands became successful acknowledgements; a duplicate at the 100-entry boundary executed twice | Two new `CommandExecutorTest` cases failed against the original code (`13 tests completed, 2 failed`). Cache the complete result atomically and evict only when inserting a new entry beyond capacity. Device mock received `failed` for both deliveries of a missing-file launch. |
| Unpairing/HTTP 401 left the spatial lobby in front of the pairing UI | After 401, the old build logged “returning to pairing” while `LobbyActivity` remained top-resumed. Clear pairing before emitting idle, close the lobby, stop the service, and foreground MainActivity. The local runner now verifies foreground pairing and re-pairing. |
| Ordinary Compose recompositions restarted the heartbeat service; cancellation was logged as a network failure | Start the service in a pairing-keyed effect and rethrow coroutine cancellation in heartbeat collectors/loop. |
| Kiosk permission screen could not open or refresh | `resolve-activity` returned “No activity found” for the old global settings intent with a package URI. The app-specific intent resolves. On device, grant while settings is open → Back → `isGranted=true`, resumed permission state and autoplay without process restart. |
| Kiosk admin exit was unreliable | Repeat events reset the hold timestamps, and the elapsed calculation used the first key rather than overlapping hold time. Monotonic overlap tracking plus a scheduled callback fixes it. On-device 1-second injected combo kept playback active; 3.5-second combo exited. |
| Kiosk disarmed during spatial launch and removed its return activity | Before repair, “Cleaning up after spatial playback exit” appeared **before** spatial `onCreate`. Preserve MainActivity and consume an explicit cross-process exit marker. Final run retained arm through launch and disarmed only after the admin exit. |
| Intro preference was ignored when arming | Logs showed `Arming ... intro=true`, immediately followed by `play() ... intro=false`. Persist all arm preferences together and expose one complete DataStore snapshot. Final run logged `intro=intro.mp4` and the `1001→1002` intro-to-Genesis transition. |
| Decoder errors during spatial teardown | Old exit logs included `rendering to non-initialized(obsolete) surface`. Release the kiosk player before finishing/SDK destruction; stop/detach the companion decoder before starting its return activity. Final marked runs had **0 fatal/player/released-surface error lines** for either app, including the companion's final Genesis HEVC stop. |

### Build and unit checks

- Companion: **118 JVM tests, 0 failures/errors/skips**; `assembleDebug`, `assembleLocalSmoke`, and `compileReleaseKotlin` pass offline.
- Kiosk: **56 JVM tests, 0 failures/errors/skips**; both APK variants pass offline. Includes overlapping key-hold, explicit spatial-exit, atomic preferences, projection/stereo mapping, boot decision, and device-owner policy regression tests.
- Python fixture/runner: `python3 -m py_compile scripts/quest_local_smoke.py scripts/quest_local_smoke_run.py` passes.
- Cleanup failure path: with the fixture stopped, the runner fails with connection refused and its exit hook restores 12/15 media volume and stops the isolated companion. The smoke receiver's actual ADB broadcast returned `result=12`, confirmed with `cmd media_session volume --stream 3 --get`.
- `./scripts/check_conflict_markers.sh` passes.
- Final companion APK DEX scan finds `http://127.0.0.1:54329` and does **not** find the production project hostname. Kiosk merged manifest has no INTERNET permission.
- Android integration-test configuration now defaults to loopback and rejects remote, credential-bearing, or misleading URLs before network access. Its two actual `IntegrationConfigTest` methods passed using the cached Kotlin 2.3.0 compiler and JUnit runtime. The normal `:integration-tests:test --tests '*IntegrationConfigTest*' --offline` task is blocked by uncached Supabase JVM 3.6.0 artifacts and `kotlinx-io-core:0.8.2`; no live integration suite was run.

### Device checks

The following successful full playback runs preceded the subsequent renderer/Realtime/401/eight-character audit changes. Follow-up device constraints are recorded separately below; these earlier passes are not claimed as hardware validation of those later changes.

- Companion protocol suite: invalid/valid pairing; telemetry with no Realtime session; missing-file/unknown commands; failed-command redelivery; flat playback position, pause/resume, volume and stop; 503 recovery; 360° playback and stop; 401 and re-pairing.
- Additional companion media check: existing **Genesis.mp4 (4096×4096 HEVC, 10-bit)** after `intro_360.mp4`, with subtitles enabled; advancing telemetry and spatial pause/resume/stop confirmed. This proves decoder/protocol execution, not image or subtitle quality.
- Kiosk: flat H.264 playback and natural looping; armed-state persistence across force-stop/relaunch; permission-settings return; missing-file error UI (UIAutomator text `Video not found: missing_smoke.mp4`); recovery to flat playback and another loop.
- Kiosk spatial: repeated launches, mono fixture, Genesis top-bottom mode, actual intro-to-main panel transition, injected sleep (`mWakefulness=Asleep`) then wake (`Headset woke — restarting from intro`), short/long admin key combinations, return to main and disarm.
- Unmanaged lock-task behavior logged `Skipping lock task ... avoiding screen-pinning prompt`.
- A compositor screenshot was captured and inspected; it showed a dark headset view, so it cannot validate the flat panel's appearance. UIAutomator confirmed the player/error UI hierarchy.

### Local evidence files

Evidence directory: `/private/var/folders/mq/rwyvv6693016c1d64fsqj15w0000gn/T/opencode/` (untracked, machine-local).

- `quest-command-red.log`: the two failing baseline dedup regressions.
- `quest-companion-final-build.log`, `quest-kiosk-verified-build.log`: final offline build output.
- `quest-volume-cleanup-build.log`: subsequent successful isolated-variant build adding the cleanup-only receiver.
- `quest-companion-verified-smoke.log`: final protocol runner results.
- `quest-cleanup-negative.log`: fixture-unavailable negative test of the cleanup hook.
- `quest-protocol.jsonl`: timestamped mock requests/statuses, including intentional 400/401/503 cases.
- `quest-device-logcat.txt`: continuous device log, with `FINAL_KIOSK_START` and `FINAL_COMPANION_START` markers separating final runs from earlier reproductions.
- `quest-kiosk-flat.png`: inspected compositor screenshot; unsuitable for visual acceptance.

### Remaining verification limits

- Real Supabase Realtime/auth refresh, production fleet behavior, device-owner lock task, true reboot/autostart, long-duration battery/thermal endurance, and physical controller/proximity interactions were not exercised. Network tests used the local fixture only.
- Kiosk 180° mono/LR/TB mapping is repaired, unit-tested, and exercised through actual SDK registration/ExoPlayer activation. The remaining new matrix cases and visual acceptance are limited by intermittent Guardian/input-focus interruption (see follow-up).
- Existing SDK/Gradle deprecation warnings remain. The root platform quality gate is owned by the coordinating session.
- During cleanup, Quest Guardian/ClearActivity blocked an additional activity launch, and shell-originated volume writes did not change the actual stream. The smoke-only broadcast receiver restored volume without launching VR or disabling Guardian.

Physical headset observation is still required for stereo correctness, subtitle readability, comfort, intro-transition flashes, audible output, and wake/compositor latency. Logs, decoder state, telemetry, and screenshots are evidence of execution, not a substitute for those observations.

## Audit repair follow-up

### Projection and stereo registration

Inspected the installed **Meta Spatial SDK 0.13.0 AARs** using `javap`, including `Equirect180ShapeOptions`, `Equirect360ShapeOptions`, `QuadShapeOptions`, `MediaPanelSettings`, and `StereoMode.None/LeftRight/UpDown`. No SDK upgrade was made.

- Spatial registrations are keyed by the **complete main/intro format**, not a mono-versus-stereo bucket. Identical formats share a panel; differing projection or eye packing gets a separate immutable registration.
- Flat, 180°, and 360° map to native quad, hemisphere, and sphere shapes respectively. Mono/LR/TB map to the SDK's matching stereo mode. Display dimensions preserve each eye's intended aspect ratio.
- Mixed flat/spatial intro-main playlists route through the spatial player so an equirectangular intro is not displayed as a flat packed image.
- Explicit stereo filename tokens retain priority. Large square 180° mono is no longer misclassified using 360° top/bottom heuristics; unrelated names such as `walk_outdoors.mp4` do not match the `_OU` token.
- Reserved EAC/fisheye projections have no native shape in the inspected SDK and the mapping API rejects them rather than substituting a visually incorrect sphere/hemisphere. They are not advertised by the filename classifier.
- Admin badges now distinguish `180°`, `360°`, and `3D flat`.

Seven mapping tests cover all nine supported shape/packing combinations, actual SDK type/enum mapping, per-eye aspect ratio, separate intro/main registrations, shared-format reuse, unsupported enums, and filename/dimension precedence. SDK default sampler construction depends on Android `Build.BOARD`; tests exercise the actual shape/stereo/display mapping separately from that Android-dependent assembly.

Labelled synthetic media can be reproduced without any network access:

```sh
python3 scripts/quest_local_smoke_media.py --output /path/to/quest-format-media
```

This uses installed Pillow plus ffmpeg, generates nine silent videos and reference PNGs, and refuses to overwrite existing videos. Left/right eye regions have distinct colours and visible eye labels. The generated 180-LR reference PNG was inspected.

**Hardware evidence:** all nine unique `quest_format_*` fixtures were generated and pushed. The installed APK registered `Equirect180ShapeOptions` with `None`, `LeftRight`, and `UpDown` respectively, and ExoPlayer reported active playback for **180° mono, LR, and TB**. Admin exit/disarm completed for mono and LR. A focus/lifecycle transition interrupted the injected exit combination during TB; the isolated package was force-stopped for cleanup.

Guardian intermittently prevented subsequent activity starts, blocking completion of the new 360°/flat-stereo/mixed-projection matrix. A compositor screenshot was inspected but showed the headset's dark surroundings rather than labelled output; it is not visual acceptance. Guardian was not disabled or reconfigured.

The format runner keeps a continuous filtered log (the noisy device ring buffer evicted an earlier test marker). Its default per-case cleanup resets only the isolated process; `--verify-exit` additionally tests key holds when the headset retains input focus. Resume indices avoid repeating completed cases:

```sh
adb -s 340YC10GB407GF push /path/to/quest-format-media/*.mp4 /sdcard/PoeticsVideos/
python3 scripts/quest_local_smoke_formats.py --serial 340YC10GB407GF --log /path/to/new-format-log.txt
# Index 3 resumes at 360 mono after the three completed 180 cases.
```

Logs: `quest-kiosk-format-run.log`, `quest-format-matrix.log`, `quest-kiosk-format-matrix-results.log`, `quest-format-matrix-rest.log`, `quest-kiosk-format-rest-results.log`. These contain both successful individual cases and the accurately reported blocked/incomplete matrix; they are not labelled a full matrix pass.

### Boot and device-owner testability

- Boot handling now uses `goAsync`, an eight-second bounded coroutine and one atomic DataStore snapshot instead of main-thread `runBlocking` reads. The pending broadcast is finished in `finally`.
- The isolated APK adds `SmokeBootReceiver` (custom action) and `arm_only` control. These exercise the real boot handler without broadcasting a system boot event or rebooting the headset:

```sh
adb -s 340YC10GB407GF shell am start -n com.poetics.kiosk.localsmoke/com.poetics.kiosk.SmokeControlActivity --es action arm_only --es video quest_format_180_LR.mp4 --ez intro false
adb -s 340YC10GB407GF shell am broadcast --include-stopped-packages --allow-background-activity-starts -a com.poetics.kiosk.localsmoke.TEST_BOOT -n com.poetics.kiosk.localsmoke/com.poetics.kiosk.SmokeBootReceiver
```

- The real receiver's **disarmed path passed on hardware**: `Boot completed — checking kiosk arm state`, followed by `Kiosk not armed — no auto-launch`. After the mapping tests had armed a fixture, a second custom broadcast confirmed persistence across force-stop and logged `Kiosk armed with video=quest_format_180_TB.mp4 — launching MainActivity`. Guardian limited actual foreground completion. This checks receiver/state/launch logic; the shell's one-broadcast background-start allowance is not proof of OS delivery/background-start behavior during a real reboot.
- Three boot unit tests cover unarmed/missing selection, sleeping wake-before-launch, and awake launch without wake lock.
- Two added policy tests verify that device-owner mode allowlists only its own package before `startLockTask`, and policy rejection does not enter lock task. Hardware `dpm list-owners` reported `no owners`; no owner/admin/persistent policy was assigned.

### Realtime command authorization (B1)

`RealtimeManager` no longer depends on `CommandExecutor` or `ApiService` and cannot execute or acknowledge broadcast payloads. A matching device hint only calls `HeartbeatService.requestCommandPoll()`. The existing service-owned loop consumes a conflated, one-entry signal and polls the authenticated endpoint after a 250ms coalescing window; a sustained hint flood is bounded to four additional polls/second. Existing error backoff is retained. No per-hint coroutine or detached ack scope remains.

Regression tests prove that a forged launch produces no playback or ack, cannot poison later delivery of the same ID, and an authoritative heartbeat command uses the backend's payload. Separate tests cover other-device hints, a 20,000-hint burst, fallback cadence and cancellation. Realtime integration helpers/tests now insert durable rows through the local backend's user-authorized REST/RLS path and treat broadcasts as hints only; broadcast-only payloads are explicitly rejected as executable commands.

The integration sources/tests compile against cached Android-equivalent Supabase SDK dependencies. The normal JVM integration Gradle task remains blocked by uncached JVM artifacts; real Realtime tests were not run against production or any remote project.

**Control-topic policy coordination:** migration `20261013044439` permits device subscription/presence but restricts broadcast INSERT to admins/owners. Initial, periodic, and state-change device telemetry broadcasts have therefore been removed from `RealtimeManager`; connection success no longer requires broadcast write permission. A regression with a channel that throws `403` on every broadcast remains connected for a simulated minute, tracks presence, receives a command hint, and makes **zero broadcast attempts and zero reconnect attempts**. Integration telemetry tests now exercise authenticated heartbeat writes plus user-authorized durable telemetry reads.

This deliberately removes the device-to-dashboard broadcast fast path until a separate telemetry topic is designed. Existing HTTP cadence remains: immediate state-change telemetry, approximately 1 second during active playback, 5 seconds in poll-only idle, and **10 seconds in Realtime-connected idle**. Presence and command hints remain Realtime. Firmware and the SQL policy need coordinated rollout; no new topic architecture was introduced.

### Unauthorized heartbeat recovery (B8)

One or two unauthorized primary polling responses preserve credentials and use normal backoff. Three unauthorized primary polls without a successful heartbeat trigger re-pairing. Any successful heartbeat resets the counter; immediate telemetry failures cannot independently wipe credentials. Unit tests cover the threshold and repeated transient failures separated by success.

The updated APK's device run passed eight-character pairing, durable command playback/controls, 503 recovery, and a transient 401 followed by successful telemetry with **no additional pairing request**. Its first end-of-run assertion used Quest accessibility output, which did not expose the pairing surface reliably; the actual service logged its three-rejection decision and cleared credentials. The runner now checks only the isolated app's empty DataStore **file size**, never credential contents, before verifying successful re-pairing. The focused `--auth-only` rerun passed all seven checks (`quest-audit-auth-verified.log`).

### External provisioning and pairing (M6 / pairing contract)

- Standard `debug` and `release` builds set `ALLOW_ADB_PROVISIONING=false`. Legacy `session.json`, `session_json`, `pair_code`, and direct playback/control extras are ignored. Explicit `provisioning` and loopback `localSmoke` builds opt in; localSmoke still never reads/deletes the shared session file.
- Release Kotlin compilation passed. `javap` confirms release `processIncomingIntent` contains only a null check/return, with no credential import or file read. Generated BuildConfig values were checked for all four variants.
- Internal spatial playback activities in both apps are no longer exported to other applications.
- Native UI and submission validation now use eight-character uppercase hexadecimal codes, an ASCII keyboard, and eight boxes grouped 4+4. Six-digit legacy codes are rejected. Pair codes are no longer logged.
- Companion/backend kiosk config contract remains `experience_id` plus `video_file_name`; backend repair is coordinated separately and no backend files were changed here.

First-audit follow-up evidence: `quest-companion-control-topic-build.log`, `quest-kiosk-renderer-device-build.log`, `quest-integration-compile.log`, `quest-kiosk-format-device.log` (111 companion + 56 kiosk tests at that point). Device evidence is `quest-audit-device-run.log`, `quest-audit-auth-verified.log`, and `quest-audit-protocol.jsonl`. That continuous capture contains no `FATAL EXCEPTION`, native fatal signal, `Player error`, or `Playback error` matches; intentional sustained-401 decisions are logged separately.

## Round-two native repairs (C1, C10)

### C1: mixed-version-safe hint event

The production subscriber now selects **exactly `command_hint`**, never the old executable `command` event. `CommandHintWire` decodes only a string `device_id` into a `CommandHint`; executable fields and command IDs cannot enter the manager through this type. Malformed JSON values/fields and other-device messages are ignored without terminating the flow. Old firmware ignores this distinct event and continues using durable polling, avoiding failed/empty hint executions and dedup poisoning during mixed-version rollout.

The wire/flow regression records the subscription event, feeds a forged legacy command and nonsense/array/numeric/missing-target payloads, verifies zero poll requests, then verifies that a minimal valid hint still works. Existing tests continue proving that even a valid targeted hint cannot execute/ack its payload or poison later authoritative delivery. Local integration helpers and the CLI simulator also use `command_hint`; the simulator now executes/acks only heartbeat commands and does not publish device telemetry on the restricted control topic.

### C10: media basename containment

`MediaFiles` rejects blank/dot names, forward/backslash paths and control characters **before filesystem metadata access**. Valid basenames preserve Unicode, spaces and embedded dots. Canonical-parent validation additionally blocks symlinks escaping the media directory.

The guard covers main playback, intro lists, `_360` fallback rewriting, immersive queued items, video URI/existence helpers, subtitle lookup and media/sidecar discovery. Invalid intro names reject the request before playback/file lookup; invalid names do not close the lobby or reach format resolution. Direct queued activity entries are checked again.

Six regression tests cover early rejection, Greek/Japanese/Arabic/combining-mark/emoji names, symlink escapes, intro validation, subtitle/URI entry points and the `.._360` fallback edge case. The companion suite now passes **118 tests** with zero failures/errors/skips; debug/local-smoke builds and release Kotlin compilation pass offline. Kiosk was not changed in this round (its previously verified 56 tests remain the applicable result).

Evidence: `quest-round2-companion-verified.log`, `quest-round2-integration-compile.log` (cached-SDK source compilation only), and focused device files `quest-round2-media-paths.log`, `quest-round2-protocol.jsonl`, `quest-round2-device.log`. The focused device command is:

```sh
adb -s 340YC10GB407GF push quest_smoke_flat.mp4 '/sdcard/PoeticsVideos/quest_smoke_Γένεσις.mp4'
python3 scripts/quest_local_smoke_run.py --serial 340YC10GB407GF --paths-only
```

**Round-two hardware result: PASS.** The local backend received failed acknowledgements for `./basename`, `../PoeticsVideos/basename`, an absolute `/sdcard/PoeticsVideos/basename`, a backslash path, and an invalid intro path. The literal Greek basename then received a successful launch acknowledgement, advancing playing telemetry, and successful stop/idle telemetry. Five matching rejection log lines were captured; there were no fatal/native-fatal/player/playback-error matches. This verifies the changed file boundary on the device, not cloud Realtime transport or VR image quality.

Round-two cleanup is complete: the additional Greek-named fixture was removed, the local companion stopped, port 54329 forwarding removed, fixture/log processes terminated, and media volume verified at **12/15**. Original fleet APK paths remain unchanged. No kiosk code, production backend, device policy, or Git history was changed in this round. `py_compile`, scoped `git diff --check`, and the conflict-marker scanner also passed.

## Cleanup

Completed cleanup after both passes: local test packages are stopped; fixture and log captures are terminated; port 54329's USB reverse mapping, **all 11 created video fixtures**, and temporary UI dumps are removed; media volume is restored and verified at **12/15**. The isolated kiosk's test data was cleared to remove its armed fixture selection. Existing fleet APK paths and original media sizes/timestamps are unchanged. The isolated test APKs remain installed but stopped. Existing fleet apps remain stopped to avoid resuming production heartbeats. `dpm list-owners` still reports `no owners`.

Repeatable cleanup (restore your own captured volume index):

```sh
adb -s 340YC10GB407GF shell am broadcast --include-stopped-packages -n com.poetics.player.localsmoke/com.poetics.player.SmokeVolumeReceiver --ei volume_index 12
adb -s 340YC10GB407GF shell am force-stop com.poetics.player.localsmoke
adb -s 340YC10GB407GF shell am force-stop com.poetics.kiosk.localsmoke
adb -s 340YC10GB407GF reverse --remove tcp:54329
adb -s 340YC10GB407GF shell rm /sdcard/PoeticsVideos/quest_smoke_flat.mp4 /sdcard/PoeticsVideos/quest_smoke_360.mp4
```
