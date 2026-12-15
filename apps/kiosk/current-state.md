# Poetics Kiosk — Current State

> Last updated: 2026-06-21

## Overview

Standalone Android APK for offline kiosk video playback on Meta Quest headsets. Supports flat (2D) and immersive (360°) video with an intro video feature. Uses Meta Spatial SDK 0.13.0 for spatial playback via a dual-panel architecture.

**Branch**: `offline-kiosk-app`  
**Package**: `com.poetics.kiosk`  
**Min/Target SDK**: 32 / 35  
**Key deps**: Media3 1.5.1, Compose BOM 2024.12, Meta Spatial SDK 0.13.0, Kotlin 2.3.0, Gradle 8.11.1

---

## Architecture

### Process Model

Two processes communicate via DataStore (file-backed):

```
┌─────────────────────────────────────┐
│  Main Process (com.poetics.kiosk)   │
│  ┌───────────────────────────────┐  │
│  │ MainActivity                  │  │  ← 2D Compose UI
│  │ KioskPlaybackScreen           │  │  ← flat video (PlayerView)
│  │ AdminScreen                   │  │  ← full-screen admin
│  │ KioskManager                  │  │  ← arm/disarm state
│  │ KioskPlaybackEngine           │  │  ← format detection + dispatch
│  │ KioskStateStore (DataStore)   │  │  ← persistent prefs
│  └───────────────────────────────┘  │
└─────────────────────────────────────┘
         │ startActivity(intro+main)
         ▼
┌─────────────────────────────────────┐
│  :vr Process (com.poetics.kiosk:vr) │
│  ┌───────────────────────────────┐  │
│  │ KioskSpatialPlaybackActivity  │  │  ← AppSystemActivity
│  │   MONO panel (ID 1001)        │  │  ← 4320×2160, StereoMode.None
│  │   STEREO panel (ID 1002)      │  │  ← 4320×4320, StereoMode.UpDown
│  │   ExoPlayer (playlist)        │  │  ← [intro?, main]
│  │   Subtitle ViewPanel          │  │  ← viewer-relative
│  └───────────────────────────────┘  │
└─────────────────────────────────────┘
```

### State Flow

```
KioskStateStore (DataStore)
  ├── isArmed: Boolean
  ├── selectedVideo: String?
  ├── subtitlesEnabled: Boolean
  └── introEnabled: Boolean
         │ combine()
         ▼
KioskManager.state: StateFlow<KioskState>
         │ collectAsState()
         ▼
UI (AdminScreen / KioskContent)
```

### Admin Exit

Volume Up + Volume Down held 3 seconds → `adminExit()` starts MainActivity with `EXTRA_ADMIN_EXIT` → `finish()`.
MainActivity sets `adminExitPending`, then on resume calls `justReturnedFromSpatial()` + `kioskManager.disarm()`.
Any other spatial exit (file not found, player error, the system closing the VR activity during a slow cold boot)
only resets the engine: the kiosk stays armed and the film plays again on the next wake or boot.
Before auto-play, MainActivity waits up to 60 s for the film file to become readable (shared storage can be late after a cold boot).
If a spatial player for the same film is still alive (checked in the live task list — `getRunningTasks`, since `appTasks` omits the excludeFromRecents player), `launchSpatialPlayback` brings it to front
(`FLAG_ACTIVITY_REORDER_TO_FRONT`) instead of clearing the task and starting a new one. Two Spatial SDK sessions in the
`:vr` process left the new one with sound but no video (passthrough) after a long sleep. The running player restarts the film itself in `onResume`.

---

## Features Implemented

### Video Playback
- **Flat (2D)**: In-process ExoPlayer + Compose PlayerView
- **360° (immersive)**: Launches `KioskSpatialPlaybackActivity` in `:vr` process
- **Format detection**: `VideoFormat.fromFile()` — filename conventions (`_360`, `_LR`, `_TB`, `intro`) + dimension-based heuristics (TB: ≥3000×3000 ~1:1, LR: ≥7000 ~4:1, MONO: ≥1800×900 ~2:1)
- **LEFT_RIGHT stereo**: Supported via filename (`_LR`, `_SBS`, `_3DLR`) and dimension detection
- **Looping**: Both flat and spatial loop continuously. Volume combo is the only exit.

### Intro Video
- **File**: `/sdcard/Android/media/com.poetics.kiosk/intro.mp4` (hidden from admin video picker)
- **No longer bundled** in APK assets. Intro video must be placed manually on device.
- **Toggle**: Admin panel "Intro Video" switch, persisted to DataStore
- **Playback**: Intro plays before the armed video. Both play in the same spatial session.
- **Format handling**: Dual-panel architecture — MONO panel for MONO content, STEREO panel for TB/LR content. Panels switch automatically on media transition.

### Subtitle System
- Sidecar `.srt`/`.vtt` discovery (extracted from headset app)
- Spatial subtitles: viewer-relative `ViewPanelRegistration`, 10° below eye level, 17sp bold white text with shadow

### Admin Panel
- Full-screen, two-column layout (Poetics design system)
- Left: video list with format badges (360°/flat) and CC indicators
- Right: Preferences card (Subtitles + Intro Video toggles) + Actions card (Arm, Preview, Disarm, Clear)
- Status card: armed/disarmed indicator with video name
- No PIN gate

### Idle Screen
- Centered Poetics Kiosk logo (`poetics_kiosk_logo.png`, 40dp)
- Armed/disarmed status badge

### Video Folder (2026-12-05)
- **Primary**: `/sdcard/Android/media/com.poetics.kiosk/` — readable without any storage permission, so managed (Horizon managed services / MDM) headsets need no per-device grant. Created at app start via `externalMediaDirs`; `adb push` writes to it directly.
- **Managed files fallback**: `/sdcard/Managed files/` (note the space) — where Horizon managed services (HMS) puts files assigned to a headset or shared-mode preset (flat, original names). Used only if the primary folder has no videos **and** "All files access" is granted.
- **Download fallback**: `/sdcard/Download/` — same conditions, tried last (files copied by hand over USB or the Files app).
- **Legacy fallback**: `/sdcard/PoeticsVideos/` — same conditions, tried after Managed files (headsets set up before the app media folder existed). On each fresh start without the grant the app opens the system "All files access" screen (`AllFilesAccessPrompt`; not on resume, not on boot auto-play) until it is granted, and never blocks on it. Or grant over adb with `adb shell appops set --uid com.poetics.kiosk MANAGE_EXTERNAL_STORAGE allow` (and the same without `--uid`). A reinstall resets the grant.
- **Caveat**: Android deletes the primary folder on uninstall (updates keep it). Keep one signing key so updates never force an uninstall.

### Volume Control
- Auto-play sets media volume to 70%

### Lock-Task
- Device-owner only. Silent no-op for unmanaged deployments.

---

## Key Source Files

| File | Purpose | Lines |
|------|---------|-------|
| `MainActivity.kt` | Entry point, lifecycle, auto-play, permissions | ~400 |
| `AdminScreen.kt` | Full-screen admin panel, Poetics design system | ~350 |
| `KioskPlaybackScreen.kt` | Idle screen + flat PlayerView | ~280 |
| `KioskPlaybackEngine.kt` | Format detection, flat/spatial dispatch, intro support | ~350 |
| `KioskSpatialPlaybackActivity.kt` | Spatial 360° playback, dual-panel, playlist | ~590 |
| `VideoFormat.kt` | Filename + dimension-based format classifier | ~170 |
| `KioskManager.kt` | Arm/disarm, lock-task, state flow | ~140 |
| `KioskStateStore.kt` | DataStore-backed persistent prefs | ~100 |
| `KioskState.kt` | Immutable state snapshot (4 fields) | ~15 |
| `Constants.kt` | VIDEO_DIR, LEGACY_VIDEO_DIR, prefs keys, intro name | ~40 |
| `VideoStorage.kt` | Picks the video folder: app media dir, else `/sdcard/Managed files/`, else `/sdcard/PoeticsVideos/`, else `/sdcard/Download/` (first with videos; all but the first need All-files access) | ~55 |
| `VideoFileProvider.kt` | File discovery (filters intro.mp4) | ~40 |
| `SubtitleResolver.kt` | Sidecar subtitle discovery | ~extracted |
| `PoeticsColors.kt` | Dark design tokens | ~40 |
| `PoeticsOrbs.kt` | Atmospheric orb composable (unused currently) | ~100 |
| `BootReceiver.kt` | BOOT_COMPLETED → auto-launch | ~80 |

---

## Current Issues (Unresolved)

### A. Wake-Up Delay (2-3 seconds lost from intro)

**Symptom**: After sleep/wake, the intro's first 2-3 seconds are lost. The video plays, but the user doesn't see/hear the beginning.

**What we've tried**:
1. `stop()` + `prepare()` cycle on wake — made it worse (full decoder release/re-acquire)
2. Not pausing on sleep, just seeking on wake — decoder stays primed but surface is invalidated
3. Full playlist pre-buffered (`setMediaItems`) + `seekTo(0, 0L)` on wake — still delayed

**Root cause hypothesis**: The Meta Spatial SDK invalidates the video surface during sleep. Re-attaching the surface via `setVideoSurface()` on wake triggers a re-initialization in the VR compositor that takes 2-3 seconds before frames actually render.

**Potential solutions**:
- Keep the player paused (not stopped) with decoder primed; re-attach surface on wake
- Pre-render a static frame to the panel before playback starts
- Accept the limitation (VR compositor startup time)

### B. Frame Flash on Intro→Main Transition — **FIXED 2026-06-21**

**Symptom** (was): When the intro ends and the main video begins, a single frame from the main video briefly flashes before normal playback from the start.

**Root cause**: After `player.stop()`, the panel switch and surface re-attach happened before the player was prepared at position 0. The new panel's surface was uninitialized, and the decoder rendered a stale/prefetched frame.

**Fix applied** (`KioskSpatialPlaybackActivity.kt`):
- **Intro→main transition**: `player.stop()` + `clearMediaItems()` → `setMediaItem(main)` → `prepare()` → `seekTo(0L)` → **then** switch panel + attach surface → `playWhenReady = true`
- **Wake-from-sleep**: Same reorder — prepare intro and seek to 0 before switching to the target panel
- The new panel's surface is only attached once the player is already positioned at 0, eliminating uninitialized-surface flash

**Verification**: Panel switch `1001→1002` confirmed in logcat. Visual observation of Genesis+intro pending.

### D. Player Memory Growth While Asleep — **FIXED 2026-12-15 (v1.2.1–v1.2.3)**

**Symptom** (v1.0.1 → v1.2.0): The `:vr` player process grew without bound during a day of use (≈440 MB → 6 GB over ~4 h of sleeps and viewings). The low-memory killer then killed it on a wake; Android recreated the activity without VR focus and the visitor saw passthrough with the film's audio.

**Cause**: The player was never paused on sleep — ExoPlayer kept "playing" into a surface nobody drained. Introduced by `6de2625` (2026-06-21). On top of that, the Spatial SDK leaks native memory (~30 MB/min) while the headset is asleep or the player is hidden, even when paused.

**Fix** (`KioskSpatialPlaybackActivity.kt`, `KioskPlaybackEngine.kt`, `MainActivity.kt`):
- v1.2.1: pause on `ACTION_SCREEN_OFF`, and 1.5 s after `onPause` if the headset is no longer interactive. Wake still restarts from the intro.
- v1.2.1: if the activity is recreated after its process died (saved state, or a launch more than 60 s old), it hands back to `MainActivity` with `EXTRA_RELAUNCH_PLAYER` and kills its own process; `MainActivity` relaunches the player fresh. Verified on real overnight low-memory kills (6–7 GB).
- v1.2.2: a wake after more than 15 min asleep (`LONG_SLEEP_MS`), or with a native heap above 700 MB (`FRESH_PLAYER_HEAP_MB`), takes the same hand-back to start a fresh player process. After a long sleep the old process does **not** give its memory back: from ~2 GB it kept growing ~130 MB/min while playing. Short sleeps keep the same player, whose memory is released on wake.

- v1.2.3: after 15 min asleep (`LONG_SLEEP_MS`) the player releases itself (`sleepReleaseRunnable`: release ExoPlayer, finish, kill the `:vr` process), so memory never passes ~850 MB. The v1.2.2 wake check stays as a fallback in case the timer lags while the CPU sleeps.
- v1.2.3: when `MainActivity` resumes and the player is gone without an admin exit or a failure (released, killed for memory, crashed), and the headset is awake, it starts the film on that resume (`Spatial player is gone (ran Ns) — starting the film again`). Before, the first wake after a player crash showed no film and only the second wake played. Guards: a player that closed after an error sends `EXTRA_PLAYER_FAILED` and is retried on the next wake only; a player that died within 30 s of its launch (`MIN_RUN_BEFORE_REPLAY_MS`) is not restarted at once, so a crash cannot loop. This also removes the background relaunch (and its "BAL hardening" warning) from the long-sleep path.

**Verified** (Quest 3S, 2026-12-15): v1.2.2 — 90-min day run 20/20 and overnight run 87/87 (gaps 3–45 min, a full viewing, a 3.5 h sleep to 7.1 GB with a low-memory kill on wake recovered in ~4 s, race/storm/strap stress). v1.2.3-rc1 — 12/12: two crashes while asleep each played on the first wake, a 17-min sleep released the player at 15 min (852 MB) and the wake started a fresh one in ~4 s, the next visitor reused it.

### C. Dual-Panel Complexity

The dual-panel architecture (MONO + STEREO) adds significant complexity to `KioskSpatialPlaybackActivity`. Panel visibility toggling, surface switching, and format detection interleave in ways that create subtle timing bugs.

**Potential simplification**: If the intro and main videos always use the same format (both MONO 360), a single panel would suffice. The dual-panel is only needed when the main video uses TOP_BOTTOM stereo and the intro is MONO.

---

## File Inventory

```
apps/kiosk/
├── build.gradle.kts
├── gradle.properties
├── gradle/libs.versions.toml
├── app/
│   ├── build.gradle.kts
│   ├── proguard-rules.pro
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── res/
│       │   ├── drawable/ic_poetics_logo.xml
│       │   ├── drawable/poetics_logo.png
│       │   ├── drawable/poetics_kiosk_logo.png
│       │   ├── mipmap-anydpi-v26/ic_launcher.xml
│       │   ├── values/strings.xml
│       │   ├── values/themes.xml
│       │   └── xml/device_admin_policies.xml
│       └── kotlin/com/poetics/kiosk/
│           ├── BootReceiver.kt
│           ├── Constants.kt
│           ├── KioskApp.kt
│           ├── MainActivity.kt
│           ├── data/KioskStateStore.kt
│           ├── domain/
│           │   ├── KioskDeviceAdminUtil.kt
│           │   ├── KioskManager.kt
│           │   └── KioskState.kt
│           ├── playback/
│           │   ├── KioskPlaybackEngine.kt
│           │   ├── KioskSpatialPlaybackActivity.kt
│           │   ├── PlaybackState.kt
│           │   ├── SubtitleResolver.kt
│           │   ├── VideoFileProvider.kt
│           │   └── VideoFormat.kt
│           └── ui/
│               ├── screens/
│               │   ├── AdminScreen.kt
│               │   └── KioskPlaybackScreen.kt
│               └── theme/
│                   ├── PoeticsColors.kt
│                   └── PoeticsOrbs.kt
└── src/test/kotlin/com/poetics/kiosk/
    ├── domain/
    │   ├── KioskManagerTest.kt
    │   └── KioskStateTest.kt
    └── playback/
        ├── SubtitleResolverTest.kt
        └── VideoFileProviderTest.kt
```

---

## Device Setup

```bash
# Install
adb install -r app/build/outputs/apk/debug/app-debug.apk

# No storage grant needed — the app media folder below is readable without permission.
# (Android deletes this folder on uninstall; app updates keep it.)

# Place videos
adb push video.mp4 /sdcard/Android/media/com.poetics.kiosk/
adb push intro.mp4 /sdcard/Android/media/com.poetics.kiosk/intro.mp4

# Place subtitles
adb push video.srt /sdcard/Android/media/com.poetics.kiosk/
```

## Build Commands

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
cd apps/kiosk && ./gradlew assembleDebug
```

## Logging

```bash
# Clear and watch
adb logcat -c
adb logcat -v brief -s KioskApp:I MainActivity:I KioskSpatialPlayback:I KioskPlaybackEngine:I KioskContent:I KioskManager:I

# Dump recent
adb logcat -d -v time | grep -E "KioskSpatialPlayback|KioskPlaybackEngine|KioskContent"
```
