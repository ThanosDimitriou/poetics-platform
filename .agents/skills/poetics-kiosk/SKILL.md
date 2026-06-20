---
name: poetics-kiosk
description: Poetics Kiosk — standalone offline Android APK for unattended video playback. Architecture, state model, lock-task policy, subtitle system, admin UI conventions, testing patterns, and rules for safe changes.
metadata:
  origin: ECC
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
        │   │       │   └── PoeticsColors.kt     # Dark design tokens (from headset app)
        │   │       └── screens/
        │   │           ├── AdminScreen.kt       # PIN-gated admin surface
        │   │           └── KioskPlaybackScreen.kt  # Fullscreen player + states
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
│  │  subtitlesEnabled: Boolean          │ ◄── toggle       │
│  └──────────────────────────────────────┘                   │
│           ↓ 3x Flow                                         │
│  KioskManager.state (combine)                               │
│           ↓ StateFlow<KioskState>                            │
│  UI collects via collectAsState()                           │
└─────────────────────────────────────────────────────────────┘
```

- **KioskStateStore**: Uses Jetpack DataStore (Preferences). Survives reboot.
- **KioskManager**: Combines three DataStore flows into a single `StateFlow<KioskState>` with `stateIn(WhileSubscribed(5000))`.
- **KioskState**: Immutable data class with `canAutoPlay` computed property (true only when `isArmed && !selectedVideo.isNullOrBlank()`).

### Arm/disarm contract

| Action | Effect |
|--------|--------|
| `arm(video, subtitles)` | Persists video + subtitle flag + armed=true |
| `disarm()` | Clears all three keys from DataStore |
| `clearSelection()` | Removes video + subtitle keys, keeps armed state |
| `setSubtitlesEnabled(bool)` | Toggles subtitle flag only |
| Manual quit (back press / Quit button) | Calls `disarm()` + `stop()` + `exitLockTask()` + `finishAndRemoveTask()` |

## Admin Exit from Spatial Playback

The spatial (360°) playback scene locks the headset to the immersive experience. Admin exit uses a **hardware key combo** that bypasses the spatial SDK's input system:

- **Volume Up + Volume Down held simultaneously for 3 seconds** → disarms kiosk + exits spatial activity.
- This works because hardware volume keys are routed through `dispatchKeyEvent()` even in spatial scenes.
- On exit: `KioskStateStore.disarm()` writes to DataStore (across processes), then `startActivity(MainActivity)` with `FLAG_ACTIVITY_CLEAR_TOP | FLAG_ACTIVITY_SINGLE_TOP` brings the 2D admin panel to foreground.
- Controller buttons (B, back, etc.) are **not** routable in `AppSystemActivity` — the spatial SDK consumes them before they reach Android key events.

## Kiosk Runtime Flow

| Event | Behavior |
|-------|----------|
| **Boot** | `BootReceiver` → wake screen → `MainActivity` with `EXTRA_AUTO_PLAY` → auto-play if armed |
| **HMD wake** | Main activity: `onResume` → auto-play if armed. Spatial activity: `seekTo(0)` + resume (no process switch) |
| **Flat video selected** | In-process ExoPlayer in `KioskPlaybackScreen` |
| **360° video selected** | `KioskSpatialPlaybackActivity` launched in `:vr` process with correct projection + stereo mode |
| **Video ends naturally** | Spatial: disarm + `startActivity(MainActivity)` → back to idle. Flat: `FINISHED` state in main process |
| **Admin exit** | Hold Vol↑+Vol↓ 3s → disarm + exit to MainActivity. Long-press on idle screen → PIN gate → admin |
| **Headset sleep** | Spatial: pause after 1.5s grace period. Flat: normal Android lifecycle pause |
| **Headset wake** | Spatial: seek to 0 + resume. Flat: `onResume` → auto-play if armed |
| **Quit from main** | Disarm + `exitLockTask()` + `finishAndRemoveTask()` |
| **Permissions** | `PermissionGate` composable prompts for `MANAGE_EXTERNAL_STORAGE` on first launch. Can also be granted via `adb shell appops set com.poetics.kiosk MANAGE_EXTERNAL_STORAGE allow` |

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

- **Position**: Viewer-relative — `viewerSubtitlePose()` calculates position 5.8m in front of viewer, offset 7° down.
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
- `play()` detects format via `VideoFormat.fromFile(videoFile)`:
  - `_360` in filename → 360° projection.
  - Large square dimensions (≥3000×3000, aspect ~1:1) → TOP_BOTTOM stereo.
  - 2:1 aspect (≥1800×900) → MONO.
  - Everything else → FLAT.
- If `usesImmersive` is true → launches `KioskSpatialPlaybackActivity` in `:vr` process with format extras.
- Spatial activity uses `VideoSurfacePanelRegistration` with `Equirect360ShapeOptions`, `Equirect180ShapeOptions`, or `QuadShapeOptions` based on detected projection.
- Stereo mode (`MONO`, `TOP_BOTTOM`, `LEFT_RIGHT`) mapped to Meta Spatial SDK `StereoMode`.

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

- PIN-gated (default `0000`, from `Constants.ADMIN_DEFAULT_PIN`).
- Dark theme using `PoeticsColors` tokens (same as headset app, no coupling).
- Sections: Kiosk State, Video Selection, Subtitles Toggle, Actions, Playback State, Device Info.
- Video list shows available files from `VideoFileProvider.listVideos()`.
- "CC" label next to videos that have matching sidecar subtitles.
- Actions: Arm, Disarm & Stop, Clear Selection, Preview Video.

### Playback Screen (`KioskPlaybackScreen.kt`)

- Four visual states: `IDLE` (kiosk info), `PLAYING/LOADING/PAUSED` (fullscreen PlayerView), `FINISHED` (ended message), `ERROR` (error message).
- Hint overlay auto-fades after 5 seconds.
- Quit button with confirmation dialog.

### Color system

Token values are identical to the headset app (`com.poetics.player.ui.theme.PoeticsColors`), copied as a standalone file. See the skill `poetics-dashboard-ui-system` for Poetics UI conventions beyond colors.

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

# Grant storage permission (needed on API 33+ for /sdcard/PoeticsVideos/)
adb shell appops set com.poetics.kiosk MANAGE_EXTERNAL_STORAGE allow
```

**Gradle caveats**: If transforms fail with "Companion" errors in `ClasspathEntrySnapshotTransform`, clear caches: `rm -rf ~/.gradle/caches/ ~/.gradle/.tmp/`. Gradle 8.11.1 works (same as VR player). Avoid declaring `meta-spatial-plugin` in root `build.gradle.kts` with `apply false` — only apply it in `app/build.gradle.kts`.

The APK is standalone — no server, no Supabase project, no pairing flow required. Sideload it onto any Android 13+ (API 33+) Quest device, place `.mp4`/`.mkv`/`.webm` files in `/sdcard/PoeticsVideos/`, add optional `.srt`/`.vtt` sidecar files, open the app, select a video, and arm.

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
| UI | `AdminScreen.kt`, `KioskPlaybackScreen.kt`, `PoeticsColors.kt` | Admin surface, player screen, tokens |
| Resources | `AndroidManifest.xml`, `themes.xml`, `strings.xml`, `ic_launcher_*.xml`, `device_admin_policies.xml` | Manifest (with horizonos-sdk, VR activity), theme, strings, icons |
| Tests (37) | `VideoFileProviderTest.kt` (10), `SubtitleResolverTest.kt` (13), `KioskStateTest.kt` (7), `KioskManagerTest.kt` (7) | File discovery, subtitles, state, manager |
