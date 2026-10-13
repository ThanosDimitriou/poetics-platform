#!/usr/bin/env python3
"""Check isolated kiosk format registrations/playback on Quest using labelled fixtures.

Requires quest_local_smoke_media.py's MP4s pushed to /sdcard/PoeticsVideos/ and
both isolated APKs installed (companion's receiver restores media volume).
No network/backend access, reboot, or device-policy changes.
"""

import argparse
import re
import subprocess
import time
import uuid
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--log", type=Path, required=True, help="New file for continuous filtered device logs")
    parser.add_argument("--start-at", type=int, choices=range(9), default=0, help="Resume matrix at case index")
    parser.add_argument("--verify-exit", action="store_true", help="Also require injected admin gesture; headset must retain input focus")
    args = parser.parse_args()
    package = "com.poetics.kiosk.localsmoke"

    def adb(*command):
        return subprocess.check_output(["adb", "-s", args.serial, *command], text=True, timeout=20)

    original_volume = int(re.search(r"volume is (\d+)",
        adb("shell", "cmd", "media_session", "volume", "--stream", "3", "--get")).group(1))
    args.log.parent.mkdir(parents=True, exist_ok=True)
    log_stream = args.log.open("x")
    capture = subprocess.Popen(["adb", "-s", args.serial, "logcat", "-T", "1", "-v", "brief", "-s",
        "QuestSmoke:I", "KioskSpatialPlayback:I", "KioskContent:I", "KioskManager:I"], stdout=log_stream)

    def wait_for(marker, predicate, label, timeout=25):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            # Quest's noisy native logs can evict the marker from logcat's ring
            # before an exit completes. Keep a continuous filtered capture.
            logs = args.log.read_text(errors="replace")
            if marker in logs:
                current = logs.split(marker)[-1]
                if predicate(current):
                    print("PASS", label, flush=True)
                    return
            time.sleep(.3)
        raise AssertionError(f"Timed out: {label}; inspect Guardian and device logs")

    try:
        for existing in ("com.poetics.player.lobby", "com.poetics.player", "com.poetics.kiosk", "com.poetics.player.localsmoke"):
            adb("shell", "am", "force-stop", existing)
        adb("shell", "appops", "set", package, "MANAGE_EXTERNAL_STORAGE", "allow")
        # Native shape/stereo matrix, plus the previously broken same-packing
        # 360-mono intro -> 180-mono main transition.
        cases = [(projection, packing, False) for projection in ("180", "360", "flat")
                 for packing in ("MONO", "LR", "TB") if (projection, packing) != ("flat", "MONO")]
        cases.append(("180", "MONO", True))
        for projection, packing, intro in cases[args.start_at:]:
            marker = "FORMAT_" + uuid.uuid4().hex
            adb("shell", "log", "-t", "QuestSmoke", marker)
            adb("shell", "am", "start", "-n", f"{package}/com.poetics.kiosk.SmokeControlActivity",
                "--es", "action", "arm", "--es", "video", f"quest_format_{projection}_{packing}.mp4",
                "--ez", "intro", str(intro).lower(), "--ez", "subtitles", "false")
            shape = {"180": "Equirect180ShapeOptions", "360": "Equirect360ShapeOptions", "flat": "QuadShapeOptions"}[projection]
            stereo = {"MONO": "None", "LR": "LeftRight", "TB": "UpDown"}[packing]
            wait_for(marker, lambda logs: any("Register video panel id=1001" in line and shape in line
                and f"stereo={stereo}" in line for line in logs.splitlines())
                and "Playback active — panel=1001" in logs, f"{projection}/{packing}, intro={intro}", timeout=40)
            if intro:
                wait_for(marker, lambda logs: "Panel switch: 1002→1001" in logs, "mixed-projection intro transition")
            if args.verify_exit:
                adb("shell", "input", "keycombination", "-t", "3500", "KEYCODE_VOLUME_UP", "KEYCODE_VOLUME_DOWN")
                wait_for(marker, lambda logs: "Disarming kiosk" in logs, "admin exit and disarm")
            else:
                # Isolated process reset keeps this mapping test independent of
                # Guardian/proximity taking hardware-key focus during transitions.
                adb("shell", "am", "force-stop", package)
    finally:
        try:
            adb("shell", "am", "force-stop", package)
            adb("shell", "am", "broadcast", "--include-stopped-packages", "-n",
                "com.poetics.player.localsmoke/com.poetics.player.SmokeVolumeReceiver", "--ei", "volume_index", str(original_volume))
            adb("shell", "am", "force-stop", "com.poetics.player.localsmoke")
        finally:
            capture.terminate()
            capture.wait(timeout=10)
            log_stream.close()


if __name__ == "__main__":
    main()
