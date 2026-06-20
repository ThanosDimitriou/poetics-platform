---
name: poetics-kiosk
description: Poetics Kiosk — standalone offline Android APK for unattended video playback. Architecture, state model, lock-task policy, subtitle system, admin UI conventions, testing patterns, and rules for safe changes.
metadata:
  origin: ECC
---

# Poetics Kiosk — Agent Guide

## Overview

`apps/kiosk/` is a **standalone Android APK** module inside the `poetics-platform` monorepo. Its purpose is offline kiosk playback for Poetics VR pods when headset-to-machine connectivity or internet is unavailable.

**Key constraint**: It must be **autonomous at runtime** — zero dependency on the headset app (`apps/headset-android/`). Logic may be extracted/copied from the headset app's source files (e.g. `SubtitleResolver.kt`, `KioskManager.kt`, `PlaybackManager.kt`) but only as safe, standalone copies — never as a runtime dependency.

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
        │   │   │   ├── KioskPlaybackEngine.kt   # ExoPlayer wrapper (flat video only)
        │   │   │   ├── PlaybackState.kt         # IDLE/LOADING/PLAYING/PAUSED/FINISHED/ERROR
        │   │   │   ├── SubtitleResolver.kt      # Sidecar .srt/.vtt discovery (extracted)
        │   │   │   └── VideoFileProvider.kt     # File discovery from VIDEO_DIR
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

### Boot auto-launch

1. `BootReceiver.onReceive()` fires on `BOOT_COMPLETED`
2. Reads `isArmed` from DataStore synchronously via `runBlocking { first() }`
3. If armed + video selected → wakes screen with `PowerManager.SCREEN_BRIGHT_WAKE_LOCK` → launches `MainActivity` with `EXTRA_AUTO_PLAY=true`
4. `MainActivity.onCreate()` reads `EXTRA_AUTO_PLAY` → `KioskContent` composable executes `LaunchedEffect` → calls `playbackEngine.play()` → calls `kioskManager.enterLockTask()`
5. If not armed → no-op (receiver returns immediately)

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

## Playback Engine

`KioskPlaybackEngine` is a simplified ExoPlayer wrapper:

- **Flat video only** — no VR, no 360°, no immersive activity, no cross-process bridge.
- **Non-looping** — `REPEAT_MODE_OFF`. Natural end → `FINISHED` state.
- **State exposed as StateFlow** — `playbackState`, `positionSeconds`, `durationSeconds`, `currentVideoFileName`, `errorMessage`.
- **Player exposed via `getPlayer()`** for `PlayerView` binding in Compose UI.
- **Position updated** every second via `LaunchedEffect` in `KioskContent`.
- **Error handling** — player errors set `ERROR` state + error message.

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
- **Extract from proven source files only.** Safe files: `PlaybackManager.kt`, `SubtitleResolver.kt`, `SubtitleTrackSelector.kt`, `KioskManager.kt`, `AdminPanel.kt` (UI patterns only).
- **Verify each behavior with tests** before claiming completion. At minimum: file discovery, subtitle toggle, arm/disarm state, boot auto-launch, quit disarm, lock-task fallback.
- **Use coroutine testing** (`runTest`, `coVerify`) for suspend function tests.
- **Mark Android SDK-dependent tests** with comments explaining the JVM test limitation.

### DON'T

- **Don't add dashboard, network, Supabase, or pairing dependencies.** The kiosk is fully offline after initial install.
- **Don't call `startLockTask()` unless `isDeviceOwner` is true.** This would trigger an Android screen-pinning prompt in unattended mode, breaking the kiosk experience.
- **Don't use Robolectric** for Android SDK stubs. Keep tests pure JVM.
- **Don't create per-mask or per-stage state.** Kiosk is global scope — one video target for the whole device.
- **Don't use `MutableStateFlow` with sentinel values** when `KioskState` default covers it. The existing `KioskState()` default (all false/null) is the correct sentinel.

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
```

The APK is standalone — no server, no Supabase project, no pairing flow required. Sideload it onto any Android 13+ (API 33+) device, place `.mp4`/`.mkv`/`.webm` files in `/sdcard/PoeticsVideos/`, add optional `.srt`/`.vtt` sidecar files, open the app, select a video, and arm.

## File Inventory Reference

28 source files, 37 tests. Full inventory:

| Layer | Files | Purpose |
|-------|-------|---------|
| Build | `build.gradle.kts`, `settings.gradle.kts`, `gradle.properties`, `gradle-wrapper.properties`, `gradlew`, `gradlew.bat`, `proguard-rules.pro` | Standalone Gradle project |
| Version catalog | `gradle/libs.versions.toml` | Compose BOM 2024.12, Media3 1.5.1, Coroutines 1.9, MockK 1.13, Turbine 1.2 |
| App | `KioskApp.kt`, `MainActivity.kt`, `Constants.kt`, `BootReceiver.kt` | Lifecycle, entry point, constants, boot |
| Data | `KioskStateStore.kt` | DataStore-backed persistent state |
| Domain | `KioskManager.kt`, `KioskState.kt`, `KioskDeviceAdminUtil.kt` | Arm/disarm, lock-task, state model |
| Playback | `KioskPlaybackEngine.kt`, `PlaybackState.kt`, `SubtitleResolver.kt`, `VideoFileProvider.kt` | Player, subtitles, file discovery |
| UI | `AdminScreen.kt`, `KioskPlaybackScreen.kt`, `PoeticsColors.kt` | Admin surface, player screen, tokens |
| Resources | `AndroidManifest.xml`, `themes.xml`, `strings.xml`, `ic_launcher_*.xml`, `device_admin_policies.xml` | Manifest, theme, strings, icons |
| Tests (37) | `VideoFileProviderTest.kt` (10), `SubtitleResolverTest.kt` (13), `KioskStateTest.kt` (7), `KioskManagerTest.kt` (7) | File discovery, subtitles, state, manager |
