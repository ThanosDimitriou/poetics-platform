---
name: poetics-kiosk
description: Poetics Kiosk — standalone offline Android APK for unattended video playback. Architecture, state model, lock-task policy, subtitle system, admin UI conventions, testing patterns, and rules for safe changes.
metadata:
  origin: ECC
  updated: 2026-06-21
---

# Poetics Kiosk — Agent Guide

## Overview

`apps/kiosk/` is a **standalone Android APK** module inside the `poetics-platform` monorepo. Its purpose is offline kiosk playback for Poetics VR pods when headset-to-machine connectivity or internet is unavailable.

**Key constraint**: It must be **autonomous at runtime** — zero dependency on the headset app (`apps/headset-android/`). Logic may be extracted/copied from the headset app's source files (e.g. `SubtitleResolver.kt`, `VideoFormat.kt`, `ImmersivePlaybackActivity.kt`) but only as safe, standalone copies — never as a runtime dependency.

**Spatial playback**: Uses Meta Spatial SDK 0.13.0 for 360° immersive video. Flat (2D) videos play in-process via ExoPlayer + PlayerView; 360°/immersive videos launch `KioskSpatialPlaybackActivity` (extends `AppSystemActivity`) in a separate `:vr` process with `VideoSurfacePanelRegistration` and appropriate shape options (`Equirect360ShapeOptions`, `Equirect180ShapeOptions`, `QuadShapeOptions`).

## Module Structure

```
apps/kiosk/
├── build.gradle.kts              # Root build: AGP 8.9.3, Kotlin 2.3.0
├── settings.gradle.kts           # Standalone Gradle project
├── gradle.properties             # JVM args, AndroidX, Compose
├── gradle/libs.versions.toml     # Version catalog (Compose BOM 2024.12, Media3 1.5.1, etc.)
├── gradlew / gradlew.bat         # Gradle wrapper
└── app/
    ├── build.gradle.kts          # App module: minSdk 32, targetSdk 35, Compose, Media3
    ├── proguard-rules.pro        # ProGuard: keep serialization, Compose, Media3
    └── src/
        ├── main/
        │   ├── AndroidManifest.xml
        │   ├── kotlin/com/poetics/kiosk/
        │   │   ├── KioskApp.kt              # Application class
        │   │   ├── MainActivity.kt          # Entry point + back-press handler
        │   │   ├── BootReceiver.kt          # BOOT_COMPLETED → auto-launch
        │   │   ├── Constants.kt             # VIDEO_DIR, prefs keys, admin PIN
        │   │   ├── data/
        │   │   │   └── KioskStateStore.kt   # DataStore-backed persistent state
        │   │   ├── domain/
        │   │   │   ├── KioskState.kt        # Immutable state snapshot
        │   │   │   ├── KioskManager.kt      # Arm/disarm + lock-task lifecycle
        │   │   │   └── KioskDeviceAdminUtil.kt  # DeviceAdminReceiver
        │   │   ├── playback/
        │   │   │   ├── KioskPlaybackEngine.kt        # Format detection + flat/spatial dispatch
        │   │   │   ├── KioskSpatialPlaybackActivity.kt  # Meta Spatial SDK 360° playback
        │   │   │   ├── VideoFormat.kt              # Dimension/filename-based classifier
        │   │   │   ├── PlaybackState.kt            # IDLE/LOADING/PLAYING/PAUSED/FINISHED/ERROR
        │   │   │   ├── SubtitleResolver.kt         # Sidecar .srt/.vtt discovery (extracted)
        │   │   │   └── VideoFileProvider.kt        # File discovery from VIDEO_DIR
        │   │   └── ui/
        │   │       ├── theme/
        │   │       │   ├── PoeticsColors.kt     # Dark design tokens (from headset app)
        │   │       │   └── PoeticsOrbs.kt       # Atmospheric orb composable (unused)
        │   │       └── screens/
        │   │           ├── AdminScreen.kt       # Full-screen two-column admin (no PIN)
        │   │           └── KioskPlaybackScreen.kt  # Fullscreen player + idle branding
        │   └── res/
        │       ├── values/strings.xml, themes.xml
        │       ├── drawable/ic_launcher_*.xml
        │       ├── mipmap-anydpi-v26/ic_launcher.xml
        │       └── xml/device_admin_policies.xml
        └── test/kotlin/com/poetics/kiosk/
            ├── domain/
            │   ├── KioskStateTest.kt         # 7 tests: arm/disarm/canAutoPlay
            │   └── KioskManagerTest.kt       # 7 tests: delegation + lock-task
            └── playback/
                ├── VideoFileProviderTest.kt   # 10 tests: file discovery
                └── SubtitleResolverTest.kt   # 13 tests: sidecar discovery + subtitles
```

## Architecture & State Model

### State flow

```
┌─────────────────────────────────────────────────────────────┐
│  KioskStateStore (DataStore)                                │
│  ┌──────────────────────────────────────┐                   │
│  │  isArmed: Boolean                    │ ◄── arm/disarm   │
│  │  selectedVideo: String?             │ ◄── select video │
│  │  subtitlesEnabled: Boolean          │ ◄── toggle       │    │  introEnabled: Boolean              │ ◄── toggle       ││  └──────────────────────────────────────┘                   │
│           ↓ 3x Flow                                         │
│  KioskManager.state (combine)                               │
│           ↓ StateFlow<KioskState>                            │
│  UI collects via collectAsState()                           │
└─────────────────────────────────────────────────────────────┘
```

- **KioskStateStore**: Uses Jetpack DataStore (Preferences). Survives reboot. 4 persistent keys.
- **KioskManager**: Combines four DataStore flows into `StateFlow<KioskState>`.
- **KioskState**: Immutable data class with `canAutoPlay`, `introEnabled`, `subtitlesEnabled` fields.

### Arm/disarm contract

| Action | Effect |
|--------|--------|
| `arm(video, subtitles, intro)` | Persists video + subtitles + intro flags + armed=true |
| `disarm()` | Clears all three keys from DataStore |
| `clearSelection()` | Removes video + subtitle keys, keeps armed state |
| `setSubtitlesEnabled(bool)` | Toggles subtitle flag only |
| Manual quit (back press / Quit button) | Calls `disarm()` + `stop()` + `exitLockTask()` + `finishAndRemoveTask()` |

## Admin Exit from Spatial Playback

The spatial (360°) playback scene locks the headset to the immersive experience. Admin exit uses a **hardware key combo** that bypasses the spatial SDK's input system:

- **Volume Up + Volume Down held simultaneously for 3 seconds** → disarms kiosk + exits spatial activity.
- This works because hardware volume keys are routed through `dispatchKeyEvent()` even in spatial scenes.
- On exit: `disarmAndFinish()` calls `finish()`. MainActivity detects `isSpatialPlaying` on resume and **disarms from the main process** (cross-process DataStore writes are unreliable).
- Controller buttons (B, back, etc.) are **not** routable in `AppSystemActivity` — the spatial SDK consumes them before they reach Android key events.

## Kiosk Runtime Flow

| Event | Behavior |
|-------|----------|
| **Boot** | `BootReceiver` → wake screen → `MainActivity` with `EXTRA_AUTO_PLAY` → auto-play if armed |
| **HMD wake** | Main: cleanup spatial if needed → auto-play. Spatial: re-attach surface + `seekTo(0, 0L)` |
| **Flat video selected** | In-process ExoPlayer playlist `[intro?, main]` with `REPEAT_MODE_ALL` |
| **360° video selected** | `KioskSpatialPlaybackActivity` in `:vr` with dual-panel + playlist |
| **Video ends naturally** | Both flat and spatial: **loop to start**. Volume combo is only exit |
| **Admin exit** | Vol↑+Vol↓ 3s → `finish()`. Main cleans up + disarms on resume |
| **Headset sleep** | Spatial: marks `pausedByLifecycle`, keeps decoder primed |
| **Headset wake** | Spatial: surface re-attach + `seekTo(0, 0L)`. Flat: auto-play if armed |
| **Intro video** | Plays before armed video. Togglable. `intro.mp4` hidden from picker |
| **Quit from main** | Disarm + `exitLockTask()` + `finishAndRemoveTask()` |
| **Storage** | No permission prompt. Videos/subtitles/intro live in `/sdcard/Android/media/com.poetics.kiosk/` (no permission needed). `VideoStorage.videoDir()` falls back to legacy `/sdcard/PoeticsVideos/` only if the primary folder has no videos and All-files access is already granted. Always resolve the folder via `VideoStorage.videoDir()`, never `File(Constants.VIDEO_DIR)` directly |

## Lock-Task Policy (Partial Mode)

**Critical behavioral rule**: This APK must work in **both** managed (device-owner) and unmanaged deployments.

| Scenario | Behavior |
|----------|----------|
| Device-owner | `startLockTask()` called on playback start, `stopLockTask()` on stop/error/finish |
| Not device-owner | `enterLockTask()` is a **silent no-op** — no Android screen-pinning prompt shown |
| Error during playback | `exitLockTask()` called to release any active lock |
| Playback finished | After 2-second delay, `exitLockTask()` called |
| Quit | `exitLockTask()` + disarm + finish |

`KioskManager.isDeviceOwner` checks `DevicePolicyManager.isDeviceOwnerApp()`. If false, lock-task is skipped entirely. This is the **partial mode** rule — the app runs fullscreen via `FLAG_KEEP_SCREEN_ON` and theme, without any pinning prompt.

## Subtitle System

Subtitle handling is extracted from the headset app's `SubtitleResolver.kt` — same convention, standalone implementation.

### Sidecar file convention

```
echoes_of_the_deep.mp4  →  echoes_of_the_deep.srt    (default, language=en)
                         →  echoes_of_the_deep.vtt    (fallback)
                         →  echoes_of_the_deep.fr.srt  (language-tagged)
                         →  echoes_of_the_deep.es.vtt  (language-tagged)
```

- Priority: `.srt` > `.vtt`; default (no language tag) first, then alphabetically by language.
- Discovery is handled by `SubtitleResolver.discoverSidecars()` which returns `List<SidecarCandidate>` with `isDefault`, `language`, and `selectionFlags`.
- `SubtitleResolver.buildMediaItem()` builds a `MediaItem` with attached `SubtitleConfiguration`s. Subtitles are only attached when `subtitlesEnabled=true` AND matching sidecar files exist.
- `VideoFileProvider` handles video file listing — supported extensions: `.mp4`, `.mkv`, `.webm`.

### Spatial subtitle rendering

In `KioskSpatialPlaybackActivity`, subtitles render via a `ViewPanelRegistration` with a `TextView`:

- **Position**: Viewer-relative — `viewerSubtitlePose()` calculates position 5.8m in front of viewer, offset 10° down.
- **Panel dimensions**: 34° × 7.4° angular (≈3.4m × 0.75m at 5.8m distance).
- **Text style**: 17sp, sans-serif bold, white with black shadow (7px radius, 2px offset).
- **Background**: Rounded `GradientDrawable` (20dp corner radius, 90 alpha black).
- **Max lines**: 3, with 1.12× line spacing.
- **Visibility**: `GONE` when empty, `VISIBLE` when text present.
- **Cue source**: Media3 `Player.Listener.onCues(List<Cue>)` callback — renders embedded and sidecar subtitles.

## Playback Engine

`KioskPlaybackEngine` handles both flat and 360° video:

### Flat video (in-process)
- ExoPlayer + PlayerView inside `KioskPlaybackScreen` (Compose).
- Non-looping — `REPEAT_MODE_OFF`. Natural end → `FINISHED` state.
- Position updated every second via `LaunchedEffect` in `KioskContent`.

### 360°/immersive video (spatial process)
- `play()` detects format via `VideoFormat.fromFile(videoFile)` — filename hints + dimension heuristics for TB/LR/MONO.
- If `usesImmersive` → launches `KioskSpatialPlaybackActivity` in `:vr` process with format extras + optional intro file name.
- **Dual-panel**: Two `VideoSurfacePanelRegistration` entries (MONO 1001: 4320×2160, STEREO 1002: 4320×4320). Panel visibility + surface attachment switch on `onMediaItemTransition`.
- Playlist `[intro.mp4, main.mp4]` pre-buffered via `setMediaItems()`. Loops via `seekToDefaultPosition(0)` on `STATE_ENDED`.
- See `apps/kiosk/current-state.md` for known issues with wake delay and transition flash.

### State
- `playbackState`, `positionSeconds`, `durationSeconds`, `currentVideoFileName`, `errorMessage` — exposed as StateFlows.
- `isSpatialPlaying` — true when 360° playback is active in the spatial process.
- `currentVideoFormat` — detected `VideoFormat` for the current/loaded video.

### Auto-play & wake
- `BootReceiver` launches `MainActivity` with `EXTRA_AUTO_PLAY=true` on boot.
- `KioskContent` auto-plays on boot, on HMD wake (via lifecycle `ON_RESUME`), and when kiosk is first armed.
- `justReturnedFromSpatial()` prevents auto-play after manual exit from spatial playback.
- On headset sleep → spatial playback pauses. On headset wake → spatial activity seeks to 0 and resumes (no process switch).

## UI Conventions

### Admin Screen (`AdminScreen.kt`)

- **Full-screen** (not modal), no PIN gate.
- Two-column layout: left = video list (with 360°/flat format badges), right = Preferences card (Subtitles + Intro toggles) + Actions card.
- Status card: armed/disarmed indicator dot, video name, subtitle/intro indicators.
- Format badges: `360°` or `flat` pill per video row.
- Arm + Preview buttons side-by-side. Arm button has cobalt glow shadow when enabled.

### Playback Screen (`KioskPlaybackScreen.kt`)

- Four visual states: `IDLE` (Poetics logo 288dp + "Kiosk player" + status badge), `PLAYING/LOADING/PAUSED` (fullscreen PlayerView), `FINISHED`, `ERROR`.
- Hint overlay auto-fades after 5 seconds.
- Quit button with confirmation dialog.

### Color system

Token values are identical to the headset app (`com.poetics.player.ui.theme.PoeticsColors`), copied as a standalone file. See the skill `poetics-dashboard-ui-system` for Poetics UI conventions beyond colors.

## Test Results (2026-06-21)

First-test date: **2026-06-21** · SHA: `6de2625` · Device: 340YC10GB506KL

### Summary
20/30 tests PASS verified via logcat + UI automation. Core Issue B fix (no intro→main flash via single-item manual transition with `player.stop()`) is working.

### Critical fix applied during testing
Panel-switch flash (MONO→STEREO) was fixed in `KioskSpatialPlaybackActivity.kt`: the intro→main transition and wake-from-sleep handler now **prepare the main item and seek to 0 BEFORE switching panels**, so the new panel's surface is only attached once the player is already positioned at 0 — eliminating the uninitialized-surface flash.

### Key results
- **TC-2.1–2.3**: All provisioning tests PASS (intro self-provisioned, no-op, permission-gate graceful)
- **TC-3.1–3.4**: Spatial playback format detection, panel assignment, and intro/main/no-intro modes all PASS via logcat
- **TC-3.2**: Panel switch `1001→1002 (intro→main)` confirmed; visual flash check pending user observation
- **TC-4.1–4.4**: Wake-from-sleep restarts from intro correctly (3 wake cycles confirmed)
- **TC-5.1–5.3**: Flat playback with/without intro, looping, and PlayerView render all PASS
- **TC-6.1**: Arm persists across force-stop/relaunch PASS
- **TC-6.2**: Disarm stops playback PASS
- **TC-6.6**: Intro hidden from picker PASS

### Remaining visual checks (10 tests)
The following need on-headset observation: TC-3.1 flash, TC-3.5 loop boundary, TC-4.3 wake sans intro, TC-6.3–6.5 toggles, TC-7.x subtitles, TC-8.x exit/error/rapid-arm.

See `apps/kiosk/TEST_PLAN.md` for the complete result table.

## Testing Patterns

### JVM unit tests only

All tests are pure JVM (no Robolectric). Android SDK methods like `Uri.fromFile()` are **not available** in this environment — they return null or throw NPE. Workarounds:

- Test core logic methods that don't call Android SDK (e.g. `discoverSidecars()` instead of `buildMediaItem()`).
- For methods that must use Android SDK (e.g. `videoUri()`), verify the method doesn't throw rather than asserting on the return value.
- For `KioskManager` tests, use MockK with `coVerify` for suspend function calls.

### Test structure

| Test class | What it covers | Android SDK dependency |
|------------|---------------|----------------------|
| `VideoFileProviderTest` | `listVideos()` — empty dir, file filtering, sorting, case-insensitive extensions | No |
| `SubtitleResolverTest` | `discoverSidecars()` — priority, language tags, defaults; `hasSidecar()` — boolean checks; `findSidecarFiles()` — multiple returns; `buildMediaItem()` — non-throwing contract check | Minimal (Uri in buildMediaItem is stubbed) |
| `KioskStateTest` | `canAutoPlay` — all four boundary conditions; state defaults | No |
| `KioskManagerTest` | Arm/disarm delegation via `coVerify`; `isDeviceOwner` = false when DPM null; non-device-owner lock-task skip; `exitLockTask` calls `stopLockTask()` | MockK-mocked Context |

### Running tests

```bash
cd apps/kiosk
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
./gradlew testDebugUnitTest
```

## Safety Rules for Changes

### DO

- **Reuse logic, not runtime coupling.** When extracting behavior from `apps/headset-android/`, copy the source file into `apps/kiosk/` as a standalone copy. Never add a Gradle dependency on the headset module.
- **Extract from proven source files only.** Safe files: `PlaybackManager.kt`, `SubtitleResolver.kt`, `SubtitleTrackSelector.kt`, `KioskManager.kt`, `AdminPanel.kt` (UI patterns only), `VideoType.kt`/`VideoFormat.kt` (format classifier), `ImmersivePlaybackActivity.kt` (spatial panel API patterns).
- **Verify each behavior with tests** before claiming completion. At minimum: file discovery, subtitle toggle, arm/disarm state, boot auto-launch, quit disarm, lock-task fallback, video format detection (filename + dimensions).
- **Use coroutine testing** (`runTest`, `coVerify`) for suspend function tests.
- **Mark Android SDK-dependent tests** with comments explaining the JVM test limitation.
- **Use Meta Spatial SDK 0.13.0** via `gradle/libs.versions.toml`. The plugin (`com.meta.spatial.plugin`) must be applied in `app/build.gradle.kts` (NOT in root `build.gradle.kts`).
- **Keep spatial activity self-contained**: lifecycle, playback, subtitles, controller suppression, admin exit — all in `KioskSpatialPlaybackActivity.kt`.

### DON'T

- **Don't add dashboard, network, Supabase, or pairing dependencies.** The kiosk is fully offline after initial install.
- **Don't call `startLockTask()` unless `isDeviceOwner` is true.** This would trigger an Android screen-pinning prompt in unattended mode, breaking the kiosk experience.
- **Don't use Robolectric** for Android SDK stubs. Keep tests pure JVM.
- **Don't create per-mask or per-stage state.** Kiosk is global scope — one video target for the whole device.
- **Don't use `MutableStateFlow` with sentinel values** when `KioskState` default covers it. The existing `KioskState()` default (all false/null) is the correct sentinel.
- **Don't rely on controller B button or `KEYCODE_BACK`** for spatial exit — the Meta Spatial SDK consumes these before they reach Android key events. Use hardware volume keys (`KEYCODE_VOLUME_UP` + `KEYCODE_VOLUME_DOWN`) instead.
- **Don't try to read Controller component data via `Entity.getComponent(Controller::class.java)`** — the Meta Spatial SDK uses `ComponentRecyler` internally; reading Controller button state requires internal APIs that aren't accessible.

## Build & Deploy

```bash
# Debug APK (for testing)
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
cd apps/kiosk && ./gradlew assembleDebug

# Release APK (with ProGuard)
cd apps/kiosk && ./gradlew assembleRelease

# Output
ls app/build/outputs/apk/debug/app-debug.apk
ls app/build/outputs/apk/release/app-release.apk

# Install to Quest headset
adb install -r app/build/outputs/apk/debug/app-debug.apk

# Place videos — no storage grant needed (app media folder; deleted on uninstall)
adb push film_360.mp4 /sdcard/Android/media/com.poetics.kiosk/
```

**Release signing (since 2026-12-05)**: release builds MUST be signed with the permanent key `poetics-kiosk` (cert SHA-256 `5a9e1abf…dc91407d`). Locally it is read from `~/.gradle/gradle.properties` (`KIOSK_KEYSTORE_FILE`, `KIOSK_KEYSTORE_PASSWORD`, `KIOSK_KEY_ALIAS`); in CI from the `KIOSK_*` GitHub secrets. `assembleRelease` fails without it, and the workflow verifies the fingerprint. A different key means headsets refuse the update and need an uninstall, which wipes the video folder. Version: `-PKIOSK_VERSION_CODE` / `-PKIOSK_VERSION_NAME` (CI passes run number + semver).

**Managed headsets**: fleet headsets are enrolled in Meta Horizon managed services (device owner `com.oculus.q4b.mdm`). HMS installs Kiosk and blocks `adb uninstall`; deploy and remove builds through the HMS console.

**Gradle caveats**: If transforms fail with "Companion" errors in `ClasspathEntrySnapshotTransform`, clear caches: `rm -rf ~/.gradle/caches/ ~/.gradle/.tmp/`. Gradle 8.11.1 works (same as VR player). Avoid declaring `meta-spatial-plugin` in root `build.gradle.kts` with `apply false` — only apply it in `app/build.gradle.kts`.

The APK is standalone — no server, no Supabase project, no pairing flow required. Sideload it onto any Android 13+ (API 33+) Quest device, place `.mp4`/`.mkv`/`.webm` files in `/sdcard/Android/media/com.poetics.kiosk/`, add optional `.srt`/`.vtt` sidecar files, open the app, select a video, and arm.

## File Inventory Reference

30 source files, 37 tests. Full inventory:

| Layer | Files | Purpose |
|-------|-------|---------|
| Build | `build.gradle.kts`, `settings.gradle.kts`, `gradle.properties`, `gradle-wrapper.properties`, `gradlew`, `gradlew.bat`, `proguard-rules.pro` | Standalone Gradle project with Meta Spatial SDK |
| Version catalog | `gradle/libs.versions.toml` | Compose BOM 2024.12, Media3 1.5.1, Coroutines 1.9, MockK 1.13, Turbine 1.2, Meta Spatial SDK 0.13.0 |
| App | `KioskApp.kt`, `MainActivity.kt`, `Constants.kt`, `BootReceiver.kt` | Lifecycle, entry point, auto-play, constants, boot |
| Data | `KioskStateStore.kt` | DataStore-backed persistent state |
| Domain | `KioskManager.kt`, `KioskState.kt`, `KioskDeviceAdminUtil.kt` | Arm/disarm, lock-task, state model |
| Playback | `KioskPlaybackEngine.kt`, `KioskSpatialPlaybackActivity.kt`, `VideoFormat.kt`, `PlaybackState.kt`, `SubtitleResolver.kt`, `VideoFileProvider.kt` | Flat + 360 playback, format classifier, subtitles, file discovery |
| UI | `AdminScreen.kt`, `KioskPlaybackScreen.kt`, `PoeticsColors.kt`, `PoeticsOrbs.kt` | Admin panel, player screen, tokens, atmospheric orbs |
| Resources | `AndroidManifest.xml`, `themes.xml`, `strings.xml`, `ic_launcher_*.xml`, `device_admin_policies.xml` | Manifest (horizonos-sdk, VR activity, dual-process), theme, strings, icons |
| Docs | `current-state.md` | Architecture snapshot, unresolved issues, file inventory |
| Tests (37) | `VideoFileProviderTest.kt` (10), `SubtitleResolverTest.kt` (13), `KioskStateTest.kt` (7), `KioskManagerTest.kt` (7) | File discovery, subtitles, state, manager |
