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

Volume Up + Volume Down held 3 seconds → `disarmAndFinish()` → `finish()`.
MainActivity detects `isSpatialPlaying` on resume → calls `justReturnedFromSpatial()` + `kioskManager.disarm()`.

---

## Features Implemented

### Video Playback
- **Flat (2D)**: In-process ExoPlayer + Compose PlayerView
- **360° (immersive)**: Launches `KioskSpatialPlaybackActivity` in `:vr` process
- **Format detection**: `VideoFormat.fromFile()` — filename conventions (`_360`, `_LR`, `_TB`, `intro`) + dimension-based heuristics (TB: ≥3000×3000 ~1:1, LR: ≥7000 ~4:1, MONO: ≥1800×900 ~2:1)
- **LEFT_RIGHT stereo**: Supported via filename (`_LR`, `_SBS`, `_3DLR`) and dimension detection
- **Looping**: Both flat and spatial loop continuously. Volume combo is the only exit.

### Intro Video
- **File**: `/sdcard/PoeticsVideos/intro.mp4` (hidden from admin video picker)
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
- White Poetics logo (288dp), "Kiosk player" subtitle
- Armed/disarmed status badge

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
| `Constants.kt` | VIDEO_DIR, prefs keys, intro name | ~35 |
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

### B. Frame Flash on Intro→Main Transition

**Symptom**: When the intro ends and the main video begins, a single frame from ~3-4 seconds into the main video briefly flashes before normal playback from the start.

**What we've tried**:
1. Manual transitions (single item, no prefetch) — eliminated flash but caused other issues
2. `playWhenReady = false` gating during panel swap — flash persists
3. Both panels always visible (no visibility toggle) — caused frozen frame overlap
4. Visibility toggle with `playWhenReady` gate — flash persists

**Root cause hypothesis**: ExoPlayer's look-ahead prefetch decodes the first keyframe of the main video while the intro is still playing. When the surface switches, the already-decoded frame renders immediately. The first keyframe might not be at position 0 (depends on video encoding).

**Potential solutions**:
- Disable ExoPlayer look-ahead prefetch (no public API)
- Accept the flash as a minor visual artifact
- Use a single panel with MONO settings for both intro and main (loses 3D stereo)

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
│       ├── assets/
│       │   ├── poetics_logo_intro_360.mp4
│       │   ├── roadshow_logo_intro_360.mp4
│       │   └── roadshow_poetics_merged_360.mp4
│       ├── res/
│       │   ├── drawable/ic_poetics_logo.xml
│       │   ├── drawable/poetics_logo.png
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

# Grant storage
adb shell appops set com.poetics.kiosk MANAGE_EXTERNAL_STORAGE allow

# Place videos
adb push video.mp4 /sdcard/PoeticsVideos/
adb push intro.mp4 /sdcard/PoeticsVideos/intro.mp4

# Place subtitles
adb push video.srt /sdcard/PoeticsVideos/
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
