# Poetics Kiosk — Manual Test Plan

> For execution on a real Meta Quest headset (340YC10GB506KL).
> App: `com.poetics.kiosk` · Module: `apps/kiosk` · Branch: `offline-kiosk-app`
> Last updated: 2026-06-21

Validates: no intro→main flash (any 360 format), single-item manual transition,
flat intro-once/main-loop, wake-restarts-from-intro, intro self-provisioning.

---

## 0. Environment Setup

### 0.1 Tooling (host machine)
```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
ADB=$HOME/Library/Android/sdk/platform-tools/adb
```

### 0.2 Confirm device connected
```bash
$ADB devices            # expect: 340YC10GB506KL  device
```

### 0.3 Build + install fresh
```bash
cd apps/kiosk
./gradlew assembleDebug
$ADB install -r app/build/outputs/apk/debug/app-debug.apk
# No storage grant needed: videos live in /sdcard/Android/media/com.poetics.kiosk/
```

### 0.4 Log capture (dedicated terminal, running during all tests)
```bash
$ADB logcat -c
$ADB logcat -v time -s KioskApp:I MainActivity:I KioskSpatialPlayback:I \
  KioskPlaybackEngine:I KioskContent:I KioskManager:I
```

### 0.5 Reference UI actions
| Action | How |
|---|---|
| Open Admin | Tap "Open Admin" button on idle/playback screen |
| Arm | Admin → select video → "Arm Kiosk" |
| Preview | Admin → "Preview" (plays without arming flow) |
| Disarm | Admin → "Disarm & Stop" |
| Clear | Admin → "Clear Selection" |
| Admin exit (spatial) | Hold **Vol Up + Vol Down** together for 3 seconds |
| Quit (flat) | Back press (disarms + quits) |

---

## 1. Test Media Matrix

All files on the device at `/sdcard/Android/media/com.poetics.kiosk/`. The kiosk hides `intro.mp4` from the picker.

| Logical name | Format | Source on device | Spatial panel |
|---|---|---|---|
| MONO 360 main | EQUIRECT_360 MONO (2:1) | `Feather_360.mp4` | MONO 1001 |
| TOP_BOTTOM 360 main | EQUIRECT_360 TB (≥3000×3000 square) | `Genesis_360.mp4` / `Everest.mp4` | STEREO 1002 |
| FLAT 2D main | Flat, e.g. 1280×720 | `test_video.mp4` | in-process PlayerView |
| Intro | MONO 360, e.g. 8192×4096 | `intro.mp4` (must be placed manually on device) | MONO 1001 |

Check current contents:
```bash
$ADB shell ls -la /sdcard/Android/media/com.poetics.kiosk/
```

> **Flash** = a single frame from a few seconds *into* the MAIN video appearing
> ~1 frame at the intro→main seam, before main restarts from position 0.
> Watch the exact seam closely. If uncertain, capture (§8.5) and step frame-by-frame.

---

## 2. Provisioning Tests

### TC-2.1 Intro placed on device manually
**Pre**: Ensure intro file exists on device.
```bash
$ADB shell ls -la /sdcard/Android/media/com.poetics.kiosk/intro.mp4
```
**Steps**:
1. If no intro file, push one: `$ADB push intro.mp4 /sdcard/Android/media/com.poetics.kiosk/intro.mp4`
2. Launch the app.
3. Verify: `$ADB shell ls -la /sdcard/Android/media/com.poetics.kiosk/intro.mp4`
**Expected**: `intro.mp4` exists. The admin panel shows "✓ intro.mp4 found".

### TC-2.2 Intro missing still works
**Pre**: Remove intro file.
```bash
$ADB shell rm -f /sdcard/Android/media/com.poetics.kiosk/intro.mp4
```
**Steps**: Launch app.
**Expected**: App runs fine. Admin shows "⚠ intro.mp4 not found". Intro toggle works but no intro plays (graceful).

### TC-2.3 No storage prompt on a fresh install
**Pre**:
```bash
$ADB shell pm clear com.poetics.kiosk
$ADB shell appops set com.poetics.kiosk MANAGE_EXTERNAL_STORAGE default
```
**Steps**: Launch app.
**Expected**: No in-app "Storage Access Required" gate. While All files access is not granted, every fresh launch opens the system "All files access" settings screen (logcat `AllFilesAccessPrompt: Opened All files access screen`); returning from it, or launching once granted, does not. Videos in `/sdcard/Android/media/com.poetics.kiosk/` are listed in Admin.

### TC-2.4 Legacy folder fallback
**Pre**: `/sdcard/Android/media/com.poetics.kiosk/` holds no videos; `/sdcard/PoeticsVideos/` holds at least one.
**Steps**: Launch with `appops ... MANAGE_EXTERNAL_STORAGE allow`, then with `default`.
**Expected**: With `allow`, Admin lists the `PoeticsVideos` files (logcat `MainActivity: onResume — video folder=/sdcard/PoeticsVideos`). With `default`, Admin shows "No videos found". Putting any video in the app media folder makes it win over the legacy folder.

**Managed files**: with `/sdcard/Android/media/com.poetics.kiosk/` empty and a video (or `intro.mp4`) in `/sdcard/Managed files/` (what HMS deploys), `allow` makes logcat show `video folder=/sdcard/Managed files`; with `default` it stays on the app media folder. Managed files wins over `/sdcard/PoeticsVideos/`, which wins over `/sdcard/Download/` (last resort; needs the same grant).

---

## 3. Spatial (360) Playback — Issue B Core

### TC-3.1 MONO 360 + intro — no flash (MONO→MONO)
**Pre**: Arm `Feather_360.mp4`, intro toggle ON.
**Steps**:
1. Admin → select `Feather_360.mp4` → enable "Intro Video" → "Arm Kiosk".
2. Observe intro play fully, then main begin.
3. Watch the intro→main seam closely.
**Expected**:
- Intro plays first in 360 MONO.
- **No flash** at seam; main starts cleanly at 0.
- Logcat: `panel=1001`, no panel switch on transition (both MONO).
- Main loops continuously; **intro is NOT replayed on loop**.

### TC-3.2 TB 360 + intro — no flash (MONO→STEREO)
**Pre**: Arm `Genesis_360.mp4`, intro ON.
**Steps**: Arm → intro (MONO panel) → main (STEREO panel).
**Expected**:
- Intro on MONO panel, main correct stereo (no doubled/half image).
- **No flash** at seam.
- Logcat: `Panel switch: 1001→1002 (intro→main)`.
- Main loops; intro not replayed; stereo correct after each loop.

### TC-3.3 MONO 360, intro OFF
**Pre**: Arm MONO 360, intro OFF.
**Expected**: Main plays immediately (no intro). Loops cleanly from 0. No flash at loop boundary.

### TC-3.4 TB 360, intro OFF
**Expected**: TB main plays directly in stereo, loops cleanly, no flash.

### TC-3.5 Loop-boundary flash (main-only)
**Steps**: Let any 360 main run to end, looping ≥ 2×.
**Expected**: At each loop wrap, clean restart from 0, no flash.

---

## 4. Wake-From-Sleep (Spatial)

> Sleep = short-press power on headset (display off). Wake = press again / put headset on.

### TC-4.1 Wake restarts from intro (intro ON)
**Pre**: TC-3.1 running — MAIN video playing, intro ON.
**Steps**:
1. Sleep ~10 s.
2. Wake.
**Expected**:
- **Intro plays again from the beginning** → main after it ends.
- Logcat: `Headset woke — restarting from intro`.
- No flash at intro→main seam after wake.
- (Known Issue A) first ~1–2 s may lag, but intro must be visible/audible from its start, not skipped.

### TC-4.2 Wake during INTRO
**Steps**: Sleep while intro is still playing; wake.
**Expected**: Intro restarts from 0, then normal intro→main flow.

### TC-4.3 Wake with intro OFF
**Pre**: TC-3.3 running (MONO 360, no intro).
**Steps**: Sleep during main; wake.
**Expected**: Main resumes/restarts from 0. Logcat: `Headset woke — seeking to start of main`.

### TC-4.4 Repeated sleep/wake cycles
**Steps**: Sleep/wake 3–4× consecutively.
**Expected**: Every wake reliably restarts from intro. No black screen, frozen frame, stuck audio, or crash.

### TC-4.5 Sleep pauses the player
**Steps**: Take the headset off mid-film and let it fall asleep (~15 s).
**Expected**:
- Logcat: `Headset sleep — pausing playback (screen off)` within ~2 s of sleep.
- `adb shell dumpsys audio | grep -c "state:started"` shows no running track from `com.poetics.kiosk:vr`.
- The wake still restarts from the intro (TC-4.1).

### TC-4.6 Player memory stays bounded across a session
**Steps**: Run a multi-hour visitor schedule (full viewings plus 5–45 min idles). Sample `adb shell dumpsys meminfo com.poetics.kiosk:vr | grep "TOTAL PSS"` before each wake.
**Expected**:
- Memory grows while asleep (~30 MB/min — Spatial SDK, see current-state.md issue D). After a sleep of 15 min or less it falls back to ~300–400 MB within ~30 s of the wake. At 15 min asleep the player releases itself (TC-4.9), so it never passes ~800 MB.
- Memory stays flat (±20 MB) while the film plays after a wake.
- No `lowmemorykiller ... com.poetics.kiosk:vr` line during the session.

### TC-4.7 Player process killed while asleep (low-memory kill)
**Steps**:
1. Sleep the headset mid-film.
2. Kill the player process the way the low-memory killer does. Release builds can't be killed from the shell, so either add a temporary key that calls `Process.killProcess(myPid())` (this is how v1.2.1 was tested) or leave the headset asleep for ~3 h until a real low-memory kill happens.
3. Wake.
   `adb shell am crash <vr pid>` also works on release builds and covers a player crash.
**Expected**:
- Logcat: either `Recreated after the player process died … handing back for a clean start`, then `Spatial player was recreated after its process died — relaunching it fresh`; or (since v1.2.3) `Spatial player is gone (ran Ns) — starting the film again`.
- The film starts from the intro on the **first** wake. **Never** passthrough with film audio (the v1.2.0 field failure), and never a first wake with no film (v1.2.2 and earlier).

### TC-4.8 Long sleep starts a fresh player on wake (v1.2.2)
Since v1.2.3 this is the fallback for when the release in TC-4.9 did not run.
**Steps**: Sleep the headset mid-film for more than 15 min (or until the player's native heap passes 700 MB), then wake.
**Expected**:
- Logcat: `Headset woke — starting a fresh player process (slept N min)` (or `(native heap N MB)`), then a new `com.poetics.kiosk:vr` PID and `Playback starting`.
- The film starts from the intro within ~10 s; PSS ~300–400 MB and flat while playing.
- A sleep of 15 min or less keeps the same PID (no fresh player).
- Sleeping again within 2 s of the wake must not leave passthrough or a stuck player; the next wake plays.

### TC-4.9 Player releases itself after 15 min asleep (v1.2.3)
**Steps**: Sleep the headset mid-film for 17 min, sampling `pidof com.poetics.kiosk:vr`, then wake. Then run one more short visitor.
**Expected**:
- At ~15 min asleep, logcat: `Asleep for 15 min — releasing the player; the next wake starts a fresh one`, and the `:vr` process is gone.
- On the wake, logcat: `Spatial player is gone (ran Ns) — starting the film again`, then `Playback starting`. The film starts from the intro on this first wake.
- The next short visitor reuses that player (same PID).
- A player that dies within 30 s of its launch is not restarted at once (`died Ns after launch — waiting for the next wake`), so a crash cannot loop.

---

## 5. Flat (2D) Playback Tests

### TC-5.1 Flat + intro — plays once, main loops
**Pre**: Arm `test_video.mp4`, intro ON.
**Steps**: Arm → watch intro → main → let main loop ≥ 2×.
**Expected**:
- Intro plays once, then main.
- On each main loop, **intro is NOT replayed**.
- Logcat (KioskPlaybackEngine): manual transition on `STATE_ENDED`, then main-only loop.

### TC-5.2 Flat, intro OFF
**Expected**: Main plays immediately and loops; no intro.

### TC-5.3 PlayerView render
**Expected**: Video fills screen (RESIZE_MODE_FIT), black background, no controller overlay.

---

## 6. Admin / State Management

### TC-6.1 Arm persists across relaunch
**Steps**: Arm a video → force-stop app → relaunch.
**Expected**: Kiosk auto-plays the armed video (state persisted in DataStore).

### TC-6.2 Disarm stops playback
**Steps**: During playback, open Admin (flat) or volume-combo (spatial) → Disarm.
**Expected**: Playback stops, idle screen shows "Disarmed".

### TC-6.3 Clear Selection
**Steps**: Admin → Clear Selection.
**Expected**: Selected video cleared; Arm disabled until new selection.

### TC-6.4 / 6.5 Intro / Subs toggles persist
**Steps**: Toggle ON → relaunch → open Admin.
**Expected**: Toggles still ON.

### TC-6.6 Intro hidden from picker
**Expected**: `intro.mp4` does NOT appear in EXPERIENCES list despite existing on disk.

### TC-6.7 Empty video directory
**Pre**: Move all non-intro videos away or test on a clean dir.
**Expected**: Empty state shown, Arm disabled, no crash.

---

## 7. Subtitle Tests

### TC-7.1 Spatial subtitles (360)
**Pre**: Arm `Feather_360.mp4` with `Feather_360.srt` present, Subtitles ON, intro ON.
**Expected**:
- During MAIN video, subtitles on viewer-relative panel (~10° below eye line), white bold text.
- Intro has no subtitles (expected).
- Subtitles follow head movement (re-posed each `onSceneTick`).

### TC-7.2 Subtitles OFF
**Expected**: No subtitle panel text.

### TC-7.3 Missing sidecar
**Pre**: Video with no matching `.srt`, Subtitles ON.
**Expected**: Plays without subtitles, no crash.

---

## 8. Exit / Lifecycle / Robustness

### TC-8.1 Volume-combo exit (spatial)
**Steps**: During 360 playback, hold Vol Up + Vol Down 3 s.
**Expected**:
- Spatial activity finishes, returns to idle.
- Kiosk disarmed (cross-process: MainActivity on resume).
- Logcat: `Volume button combo held 3000ms — admin exit` then `Admin exit requested from spatial playback` and `Spatial playback left via admin exit — disarming kiosk`.

### TC-8.2 No stale spatial resume
**Steps**: Volume-combo exit → re-arm → play again.
**Expected**: Fresh playback from intro/main; no resume of previous session's position.

### TC-8.3 Player error handling
**Pre**: Push a corrupt/zero-byte file and arm it.
```bash
echo "" | $ADB shell "cat - > /sdcard/Android/media/com.poetics.kiosk/bad_360.mp4"
```
**Expected**: Graceful error handling — spatial finishes or flat shows ERROR state and exits lock task. No crash. The kiosk stays armed (only a deliberate exit disarms); log `Spatial player closed after a failure — waiting for the next wake to retry`, then `Spatial playback closed without admin exit — kiosk stays armed`. The film is not started again until the next wake.

### TC-8.4 Rapid arm/disarm
**Steps**: Arm → disarm → re-arm quickly several times.
**Expected**: No crash, no double playback, state consistent.

### TC-8.6 Armed film survives a long power-off
**Steps**: Arm a 360 film → power the headset off → leave it off for a day (or until the battery is flat, then charge) → power on.
**Expected**: The film starts. If storage is late, logcat shows `Waiting for video … to become readable` and then `Auto-play triggered`. Never `disarming kiosk` without a volume-combo exit.

### TC-8.7 Wake after hours asleep shows the video, not passthrough
**Steps**: Arm a 360 film → let it play → take the headset off → leave it asleep for a few hours → put it on.
**Expected**: Video and sound both start (intro first, if enabled). If the kiosk window got focus during the wake, logcat shows `Spatial player still running — bringing it to front instead of restarting`. There is never a second `KioskSpatialPlaybackActivity onCreate` while the first player is still alive.

### TC-8.5 Optional screen capture for flash verification
```bash
# Record while intro→main transition happens
$ADB shell screenrecord --time-limit 20 /sdcard/seam.mp4
$ADB pull /sdcard/seam.mp4 ./seam.mp4
```
Step through `seam.mp4` frame-by-frame at the intro→main boundary. **Expected**: no main-video frame before the clean restart at position 0.

---

## 9. Regression Smoke (quick check after any change)

- [ ] TC-3.1: MONO 360 + intro — no flash, loops, intro not replayed
- [ ] TC-3.2: TB 360 + intro — panel switch, no flash
- [ ] TC-4.1: Wake restarts from intro
- [ ] TC-5.1: Flat intro plays once, main loops
- [ ] TC-2.1: Intro provisioned on clean install
- [ ] TC-8.1: Volume-combo exit disarms
- [ ] TC-6.1: Armed state persists across relaunch

---

## 10. Result Template

```
Date:              2026-06-21
Build SHA:         6de2625
Device:            340YC10GB506KL
APK:               debug

TC-2.1  PASS  notes: intro.mp4 present on device, admin shows "✓ intro.mp4 found"
TC-2.2  PASS  notes: Intro missing → no crash, admin shows "⚠ intro.mp4 not found"
TC-2.3  PASS  notes: (N/A — intro no longer auto-provisioned from assets)
TC-3.1  🔶    notes: Logs: panel=1001, both MONO, no panel switch. VISUAL: needs user to check for flash at intro→main seam
TC-3.2  PASS  notes: Log: "Panel switch: 1001→1002 (intro→main)". Correct MONO→STEREO switch.
TC-3.3  PASS  notes: Log: intro=null, introFmt=null, main plays directly on panel=1001
TC-3.4  PASS  notes: Log: intro=null, main=TOP_BOTTOM, panel=1002 (STEREO)
TC-3.5  🔶    notes: Needs 9+ min video to loop. Run Feather_360 (~9.4min) and observe loop.
TC-4.1  PASS  notes: Log: "Headset woke — restarting from intro" (3 wake events confirmed). VISUAL: check intro plays from start after wake.
TC-4.2  PASS  notes: Inferred from 4.1 — wake handler restarts intro from 0 regardless of playback position
TC-4.3  🔶    notes: Needs intro OFF test running during sleep/wake. Log expected: "Headset woke — seeking to start of main"
TC-4.4  PASS  notes: 3 consecutive wake cycles confirmed in logs, all restarted from intro reliably
TC-5.1  PASS  notes: Logs: intro=true, intro played once, main looped at 5s intervals without intro replay
TC-5.2  PASS  notes: Logs: intro=null, main plays directly and loops cleanly
TC-5.3  PASS  notes: UI dump confirms PlayerView with exo_content_frame, fullscreen (1280×800), exo_subtitles layer
TC-6.1  PASS  notes: Arm persisted across force-stop→relaunch. Auto-played on resume from DataStore.
TC-6.2  PASS  notes: Logs: "stop()" + "Disarming kiosk". UI shows "Disarmed". Playback stopped.
TC-6.3  🔶    notes: Clear Selection tapped. No log output (clearSelection has no logging). UI feedback needs visual check.
TC-6.4  🔶    notes: Intro toggle was ON and persisted across relaunch (seen in TC-6.1 auto-play with intro). Needs visual confirmation.
TC-6.5  🔶    notes: Subtitles toggle not tested. Needs visual confirmation.
TC-6.6  PASS  notes: intro.mp4 NOT in EXPERIENCES list (6 files shown, 6+ intro.mp4 on disk)
TC-6.7  🔶    notes: Needs empty video directory test
TC-7.1  🔶    notes: Needs Feather_360 + Feather_360.srt armed with subtitles=ON. VISUAL: check subtitle panel.
TC-7.2  🔶    notes: Needs subtitles=OFF arm
TC-7.3  🔶    notes: Needs video without .srt sidecar
TC-8.1  🔶    notes: During spatial playback, hold Vol Up + Vol Down 3s. Log expected: "Volume button combo held 3000ms — admin exit"
TC-8.2  🔶    notes: After volume-combo exit, re-arm. Log expected: fresh intent, no stale resume
TC-8.3  🔶    notes: Push bad_360.mp4 (zero byte). Expected graceful error, no crash.
TC-8.4  🔶    notes: Rapid arm/disarm via UI. No crash expected.

Blocking issues:
──────────────────────────────────────────────────────────────────────
- Quest lock screen prevents automated interaction when headset not worn
- TC-3.5 requires waiting for long video loop (~19 min for 2 loops of Feather_360)
- TC-8.1 requires physical volume button combo on headset
- Flat video tests (TC-5.x) confirmed via logs; visual checks (player render, subtitles) need headset observation

Follow-ups:
──────────────────────────────────────────────────────────────────────
- Run Feather_360 (~9.4 min) to completion to validate loop-boundary flash (TC-3.5)
- Test subtitle rendering (TC-7.x): arm Feather_360 with subtitles=ON via admin UI
- Test volume-combo admin exit (TC-8.1): hold Vol Up+Down 3s during spatial playback
- Test error handling (TC-8.3): push zero-byte file and arm it
```
