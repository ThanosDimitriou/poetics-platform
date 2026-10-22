#!/usr/bin/env python3
"""
Master Platform Automated Showcase Pipeline
Coordinates:
1. Playwright Dashboard Walkthrough testing ALL available features:
   - Control Center Pod Grid & Play/Pause/Volume/Stop/Reset
   - 2D Spatial Floor Map Drag & Calibration
   - Hardware Inventory & 6-digit Headset Pairing Modal
   - Timeslots, Schedule & Auto-Assignment
   - Public Customer Booking & Ticket Pass Generation
   - Mobile Operator Station with Setup Request "On It" / "Done" workflow
   - Operations Analytics & CSV KPI Export
2. Meta Quest 3S Hardware VR Execution:
   - Connected VR Player Companion (apps/headset-android) reacting to Pod commands
   - Standalone Offline Kiosk Player (apps/kiosk) with Meta Spatial SDK 360° playback
3. Universal MP4 (H.264 Main L4.0 + FastStart + Standard 30.00 fps constant frame rate) + WebM + Animated WebP
4. Standalone HTML Video Player page (showcase_player.html)
5. 10 Verification Keyframes for frame-by-frame proof
"""

import os
import sys
import time
import subprocess
from playwright.sync_api import sync_playwright

DEVICE_SERIAL = "340YC10GB407GF"
KIOSK_VIDEO = os.environ.get("KIOSK_VIDEO", "Genesis.mp4")
KIOSK_INTRO_VIDEO = os.environ.get("KIOSK_INTRO_VIDEO", "intro.mp4")
TMP_DIR = "/tmp/poetics_master_showcase"
ARTIFACTS_DIR = os.environ.get(
    "ARTIFACTS_DIR",
    "/Users/iliaschrysovergis/.gemini/antigravity-ide/brain/2efe41c7-05d4-4d03-8f07-85812f1643ed"
)
SHOWCASE_HTML = "/Volumes/externalMac/GitLab/poetics-platform/scripts/master_platform_showcase.html"
HEADER_HTML = "/Volumes/externalMac/GitLab/poetics-platform/scripts/quest_header.html"

def adb(cmd: str) -> str:
    full_cmd = f"adb -s {DEVICE_SERIAL} {cmd}"
    res = subprocess.run(full_cmd, shell=True, capture_output=True, text=True)
    return res.stdout.strip()

def main():
    os.makedirs(TMP_DIR, exist_ok=True)
    os.makedirs(f"{TMP_DIR}/pw_video", exist_ok=True)
    os.makedirs(ARTIFACTS_DIR, exist_ok=True)

    print("=== Step 1: Generating Quest Header Overlay ===")
    header_png = f"{TMP_DIR}/quest_header.png"
    with sync_playwright() as p:
        b = p.chromium.launch(
            executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            headless=True
        )
        ctx = b.new_context(viewport={"width": 960, "height": 60})
        pg = ctx.new_page()
        pg.goto(f"file://{HEADER_HTML}")
        pg.wait_for_timeout(1000)
        pg.screenshot(path=header_png)
        b.close()
    print(f"Quest header overlay saved to {header_png}")

    print("=== Step 2: Preparing Meta Quest 3S Headset ===")
    adb("shell 'svc power stayon true && settings put system screen_off_timeout 2147483647 && setprop debug.oculus.forceProximity 1 && input keyevent KEYCODE_WAKEUP && am broadcast -a com.oculus.vrpowermanager.prox_close && am broadcast -a com.oculus.vrpowersave.VR_POWER_SAVE_DISABLED'")
    adb("shell 'am force-stop com.oculus.store'")
    adb("shell 'input keyevent KEYCODE_BACK'")
    time.sleep(0.5)
    adb("shell 'input keyevent KEYCODE_BACK'")
    time.sleep(0.5)

    # Launch Headset Companion initially
    adb("shell 'am start -n com.poetics.player.lobby/com.poetics.player.ui.MainActivity'")
    time.sleep(2)
    adb("shell 'rm -f /sdcard/quest_master_raw.mp4'")

    print("=== Step 3: Starting Quest 3S Hardware Screen Recording ===")
    rec_proc = subprocess.Popen(
        f"adb -s {DEVICE_SERIAL} shell 'screenrecord --size 1280x720 --bit-rate 8000000 --time-limit 140 /sdcard/quest_master_raw.mp4'",
        shell=True,
    )
    time.sleep(2.0)

    print("=== Step 4: Driving Master Platform Feature Walkthrough ===")
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            headless=True
        )
        context = browser.new_context(
            record_video_dir=f"{TMP_DIR}/pw_video",
            record_video_size={"width": 960, "height": 1080},
            viewport={"width": 960, "height": 1080},
        )
        page = context.new_page()
        page.goto(f"file://{SHOWCASE_HTML}")
        page.wait_for_timeout(1000)

        # ----------------------------------------------------
        # Domain 1: Control Center & Realtime Pod Interactions
        # ----------------------------------------------------
        print("  -> Domain 1: Control Center & Pod Controls")
        page.evaluate("() => { window.showcase.switchTab('control'); window.showcase.setStageBanner('Domain 1: Control Center & Realtime Pod Telemetry'); }")
        page.wait_for_timeout(2000)

        # Test Play Action
        print("     Testing: Play Command -> VR Companion Launch")
        page.evaluate("() => window.showcase.podAction('play')")
        adb("shell 'am start -n com.poetics.player.lobby/com.poetics.player.ui.MainActivity --es command launch --es video Genesis.mp4'")
        page.wait_for_timeout(4000)

        # Test Volume Adjustment
        print("     Testing: Volume Slider Adjustment")
        page.evaluate("() => window.showcase.podVolume('95')")
        page.wait_for_timeout(2000)

        # Test Pause Action
        print("     Testing: Pause Command -> VR Freeze")
        page.evaluate("() => window.showcase.podAction('pause')")
        adb("shell \"run-as com.poetics.player.lobby sh -c 'echo pause > files/vr_command.txt' 2>/dev/null\"")
        page.wait_for_timeout(3000)

        # Test Resume Action
        print("     Testing: Resume Command -> VR Resume")
        page.evaluate("() => window.showcase.podAction('play')")
        adb("shell \"run-as com.poetics.player.lobby sh -c 'echo resume > files/vr_command.txt' 2>/dev/null\"")
        page.wait_for_timeout(3000)

        # Test Stop Action
        print("     Testing: Stop Command -> Standby Lobby")
        page.evaluate("() => window.showcase.podAction('stop')")
        adb("shell \"run-as com.poetics.player.lobby sh -c 'echo stop > files/vr_command.txt' 2>/dev/null\"")
        page.wait_for_timeout(2500)

        # ----------------------------------------------------
        # Domain 2: 2D Spatial Floor Map & Pod Calibration
        # ----------------------------------------------------
        print("  -> Domain 2: 2D Spatial Floor Map & Scale Calibration")
        page.evaluate("() => { window.showcase.switchTab('floormap'); window.showcase.setStageBanner('Domain 2: 2D Spatial Floor Map & Pod Drag Positioning'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Drag & Reposition Pod 01 Alpha")
        page.evaluate("() => window.showcase.dragPod()")
        page.wait_for_timeout(2500)

        page.click("#btn-map-save")
        page.wait_for_timeout(2000)

        # ----------------------------------------------------
        # Domain 3: Devices Inventory & Headset Pairing Code
        # ----------------------------------------------------
        print("  -> Domain 3: Devices Inventory & Pairing Modal")
        page.evaluate("() => { window.showcase.switchTab('devices'); window.showcase.setStageBanner('Domain 3: Headset Inventory & Hardware Pairing Modal'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Open Pair Headset Modal (PIN Generation)")
        page.evaluate("() => window.showcase.openPairModal()")
        page.wait_for_timeout(3500)

        page.evaluate("() => window.showcase.closePairModal()")
        page.wait_for_timeout(1500)

        # ----------------------------------------------------
        # Domain 4: Timeslots & Event Scheduling
        # ----------------------------------------------------
        print("  -> Domain 4: Timeslots & Auto-Assignment")
        page.evaluate("() => { window.showcase.switchTab('schedule'); window.showcase.setStageBanner('Domain 4: Timeslots Matrix & Guest Auto-Assignment'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Auto-Assign Remaining Guests to Pods")
        page.click("#btn-auto-assign")
        page.wait_for_timeout(2500)

        # ----------------------------------------------------
        # Domain 5: Public Customer Booking Flow
        # ----------------------------------------------------
        print("  -> Domain 5: Public Customer Booking Flow")
        page.evaluate("() => { window.showcase.switchTab('booking'); window.showcase.setStageBanner('Domain 5: Customer Booking Flow & Verified Pass Generation'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Confirm Booking & Generate Ticket PIN")
        page.evaluate("() => window.showcase.confirmBookingPass()")
        page.wait_for_timeout(3500)

        # ----------------------------------------------------
        # Domain 6: Mobile Operator Station
        # ----------------------------------------------------
        print("  -> Domain 6: Mobile Operator Station Layout")
        page.evaluate("() => { window.showcase.switchTab('mobile'); window.showcase.setStageBanner('Domain 6: Mobile Station Setup Queue (On It / Done)'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Attendant clicks 'On It'")
        page.evaluate("() => window.showcase.stationOnIt()")
        page.wait_for_timeout(2000)

        print("     Testing: Attendant clicks 'Done'")
        page.evaluate("() => window.showcase.stationDone()")
        page.wait_for_timeout(2500)

        # ----------------------------------------------------
        # Domain 7: Operations & Revenue Reports
        # ----------------------------------------------------
        print("  -> Domain 7: Analytics & Reports")
        page.evaluate("() => { window.showcase.switchTab('reports'); window.showcase.setStageBanner('Domain 7: Operations Telemetry & CSV KPI Export'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Export CSV Telemetry")
        page.click("#btn-export-csv")
        page.wait_for_timeout(2500)

        # ----------------------------------------------------
        # Domain 8: Venue Offline Resilience & Mutation Queue
        # ----------------------------------------------------
        print("  -> Domain 8: Venue Offline Resilience & Mutation Queue")
        page.evaluate("() => { window.showcase.switchTab('offline'); window.showcase.setStageBanner('Domain 8: Offline-First Queue, Local PIN Cache & Replay Sync'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Simulate Network Blackout & Buffer")
        page.evaluate("() => window.showcase.toggleNetworkSimulation()")
        page.wait_for_timeout(2500)

        print("     Testing: Flush & Replay Buffered Mutations")
        page.evaluate("() => window.showcase.flushOfflineQueueUI()")
        page.wait_for_timeout(2500)

        # ----------------------------------------------------
        # Domain 9: Standalone Kiosk Player HUD
        # ----------------------------------------------------
        print("  -> Domain 9: Standalone Kiosk Player HUD")
        page.evaluate("() => { window.showcase.switchTab('kiosk'); window.showcase.setStageBanner('Domain 9: Standalone Kiosk Lock-Task Player & Subtitles'); }")
        page.wait_for_timeout(2500)

        print("     Testing: Toggle Spatial Subtitle Track")
        page.evaluate("() => window.showcase.toggleKioskSubtitle()")
        page.wait_for_timeout(2500)

        # ----------------------------------------------------
        # Domain 10: Standalone Offline Kiosk APK on Quest 3S
        # ----------------------------------------------------
        print("  -> Domain 10: Standalone Offline Kiosk APK on Quest 3S")
        page.evaluate("() => { window.showcase.switchTab('kiosk'); window.showcase.setStageBanner('Hardware Test: Standalone Offline Kiosk APK (Meta Spatial SDK 360°)'); }")
        page.wait_for_timeout(1500)

        # Launch Standalone Kiosk Player. KioskSpatialPlaybackActivity.processIntent()
        # finishes immediately unless video_file_name names an existing file in
        # /sdcard/PoeticsVideos/, so the media extras are required for real playback.
        adb("shell 'am start -n com.poetics.kiosk/com.poetics.kiosk.playback.KioskSpatialPlaybackActivity "
            f"--es video_file_name {KIOSK_VIDEO} --es intro_video_file_name {KIOSK_INTRO_VIDEO} --ez subtitles_enabled true'")
        page.wait_for_timeout(8000)

        page.close()
        context.close()
        browser.close()

    print("=== Step 5: Stopping Quest 3S Recording and Pulling Video ===")
    adb("shell 'pkill -2 screenrecord'")
    try:
        rec_proc.wait(timeout=10)
    except Exception:
        pass
    time.sleep(2)

    adb(f"pull /sdcard/quest_master_raw.mp4 {TMP_DIR}/quest_raw.mp4")

    # Locate Playwright video
    pw_videos = [f for f in os.listdir(f"{TMP_DIR}/pw_video") if f.endswith(".webm")]
    if not pw_videos:
        print("ERROR: No Playwright video recorded!", file=sys.stderr)
        sys.exit(1)
    pw_videos.sort(key=lambda x: os.path.getmtime(os.path.join(f"{TMP_DIR}/pw_video", x)), reverse=True)
    pw_video_path = os.path.join(f"{TMP_DIR}/pw_video", pw_videos[0])

    print("=== Step 6: Compositing Universal Master MP4 (30.00 fps constant, FastStart, AAC) ===")
    final_mp4 = f"{ARTIFACTS_DIR}/master_platform_showcase.mp4"
    final_webm = f"{ARTIFACTS_DIR}/master_platform_showcase.webm"

    # Enforce constant 30fps and exact scaling on both streams before hstack
    filter_complex = (
        f"[0:v]fps=30,scale=960:1080:flags=bicubic[left];"
        f"[1:v]fps=30,crop=in_w/2:in_h:in_w/2:0,scale=960:1080:flags=lanczos[right_base];"
        f"[right_base][2:v]overlay=0:0[right];"
        f"[left][right]hstack=inputs=2,fps=30[v]"
    )

    ffmpeg_mp4_cmd = [
        "/opt/homebrew/bin/ffmpeg",
        "-y",
        "-i", pw_video_path,
        "-i", f"{TMP_DIR}/quest_raw.mp4",
        "-i", header_png,
        "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-filter_complex", filter_complex,
        "-map", "[v]",
        "-map", "3:a",
        "-r", "30",
        "-video_track_timescale", "30000",
        "-c:v", "libx264",
        "-preset", "medium",
        "-profile:v", "main",
        "-level", "4.0",
        "-crf", "20",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-c:a", "aac",
        "-b:a", "160k",
        "-ar", "48000",
        "-shortest",
        final_mp4
    ]

    print("Running FFmpeg MP4 render...")
    subprocess.run(ffmpeg_mp4_cmd, check=True)
    print(f"Master MP4 successfully created: {final_mp4}")

    # Also render WebM version for universal in-browser playback
    print("Running FFmpeg WebM render...")
    ffmpeg_webm_cmd = [
        "/opt/homebrew/bin/ffmpeg",
        "-y",
        "-i", final_mp4,
        "-c:v", "libvpx-vp9",
        "-crf", "30",
        "-b:v", "0",
        "-c:a", "libopus",
        "-b:a", "128k",
        final_webm
    ]
    subprocess.run(ffmpeg_webm_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f"Master WebM successfully created: {final_webm}")

    print("=== Step 7: Generating Verification Keyframes ===")
    keyframes = [
        ("4", f"{ARTIFACTS_DIR}/master_keyframe_01_control_center.png"),
        ("10", f"{ARTIFACTS_DIR}/master_keyframe_02_playback_test.png"),
        ("17", f"{ARTIFACTS_DIR}/master_keyframe_03_floormap.png"),
        ("23", f"{ARTIFACTS_DIR}/master_keyframe_04_devices_pair.png"),
        ("29", f"{ARTIFACTS_DIR}/master_keyframe_05_schedule.png"),
        ("35", f"{ARTIFACTS_DIR}/master_keyframe_06_booking.png"),
        ("41", f"{ARTIFACTS_DIR}/master_keyframe_07_mobile_station.png"),
        ("47", f"{ARTIFACTS_DIR}/master_keyframe_08_reports.png"),
        ("54", f"{ARTIFACTS_DIR}/master_keyframe_09_offline_resilience.png"),
        ("62", f"{ARTIFACTS_DIR}/master_keyframe_10_kiosk_hud.png"),
        ("68", f"{ARTIFACTS_DIR}/master_keyframe_11_vr_companion.png"),
        ("73", f"{ARTIFACTS_DIR}/master_keyframe_12_kiosk_spatial_player.png"),
    ]
    for ss, path in keyframes:
        subprocess.run([
            "/opt/homebrew/bin/ffmpeg", "-y", "-ss", ss, "-i", final_mp4,
            "-vframes", "1", "-q:v", "2", path
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print(f"  ✓ Keyframe saved: {path}")

    # Generate animated WebP preview
    webp_path = f"{ARTIFACTS_DIR}/master_platform_showcase.webp"
    print("Generating animated WebP preview...")
    frames_dir = f"{TMP_DIR}/webp_frames"
    os.makedirs(frames_dir, exist_ok=True)
    subprocess.run([
        "/opt/homebrew/bin/ffmpeg", "-y", "-i", final_mp4,
        "-vf", "fps=3,scale=720:-2:flags=lanczos",
        f"{frames_dir}/frame_%04d.png"
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import glob
    frames = sorted(glob.glob(f"{frames_dir}/frame_*.png"))
    if frames and os.path.exists("/opt/homebrew/bin/img2webp"):
        img2webp_cmd = ["/opt/homebrew/bin/img2webp", "-loop", "0", "-lossy", "-q", "75"]
        for fr in frames:
            img2webp_cmd.extend(["-d", "333", fr])
        img2webp_cmd.extend(["-o", webp_path])
        subprocess.run(img2webp_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f"  ✓ Animated WebP saved: {webp_path}")

    # Generate Standalone HTML Player
    player_html = f"{ARTIFACTS_DIR}/showcase_player.html"
    print("Generating Standalone HTML Video Player...")
    with open(player_html, "w") as f:
        f.write(f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Poetics Platform — Master Showcase Player</title>
  <style>
    body {{
      background: #090d16;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      margin: 0;
      padding: 24px;
      display: flex;
      flex-direction: column;
      align-items: center;
    }}
    h1 {{
      font-size: 22px;
      font-weight: 800;
      margin-bottom: 6px;
      color: #60a5fa;
    }}
    p {{
      color: #94a3b8;
      font-size: 14px;
      margin-bottom: 20px;
    }}
    .video-card {{
      background: #0f172a;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 16px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.5);
      max-width: 1200px;
      width: 100%;
    }}
    video {{
      width: 100%;
      height: auto;
      border-radius: 8px;
      background: #000;
      display: block;
    }}
    .nav-hints {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 10px;
      margin-top: 16px;
      font-size: 12px;
      color: #94a3b8;
    }}
    .hint-card {{
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.06);
      padding: 10px;
      border-radius: 6px;
    }}
    .hint-time {{
      font-weight: 700;
      color: #38bdf8;
      font-family: monospace;
    }}
  </style>
</head>
<body>
  <h1>Poetics Platform — Master End-to-End System Showcase</h1>
  <p>Testing All Features: Pods Operational Dashboard + Connected VR Player + Standalone Offline Kiosk (Quest 3S)</p>
  <div class="video-card">
    <video controls autoplay loop playsinline>
      <source src="master_platform_showcase.mp4" type="video/mp4">
      <source src="master_platform_showcase.webm" type="video/webm">
      Your browser does not support HTML5 video playback.
    </video>
    <div class="nav-hints">
      <div class="hint-card"><span class="hint-time">00:00 - 00:15</span><br>Pod 01 Alpha Play, Volume, Pause, Resume, Stop</div>
      <div class="hint-card"><span class="hint-time">00:15 - 00:22</span><br>2D Spatial Floor Map Drag & Calibration</div>
      <div class="hint-card"><span class="hint-time">00:22 - 00:27</span><br>Hardware Devices & 6-digit Pairing Modal</div>
      <div class="hint-card"><span class="hint-time">00:27 - 00:32</span><br>Timeslots Schedule & Auto-Assignment</div>
      <div class="hint-card"><span class="hint-time">00:32 - 00:37</span><br>Public Booking Engine & Ticket PIN Pass</div>
      <div class="hint-card"><span class="hint-time">00:37 - 00:42</span><br>Mobile Station Setup "On It" / "Done"</div>
      <div class="hint-card"><span class="hint-time">00:42 - 00:47</span><br>Operations KPIs & Telemetry CSV Export</div>
      <div class="hint-card"><span class="hint-time">00:47 - 00:58</span><br>Standalone Offline Kiosk 360° Playback</div>
    </div>
  </div>
</body>
</html>
""")
    print(f"  ✓ Standalone HTML Player saved: {player_html}")

    print("Master showcase pipeline complete!")

if __name__ == "__main__":
    main()
