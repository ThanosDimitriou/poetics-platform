#!/usr/bin/env python3
"""Exercise the isolated companion APK against quest_local_smoke.py over adb reverse.

Requires locally built/installed com.poetics.player.localsmoke, ffmpeg fixtures
quest_smoke_flat.mp4 and quest_smoke_360.mp4 in /sdcard/PoeticsVideos/.
Only this test package's data is cleared. Existing fleet apps are force-stopped.
"""

import argparse
import atexit
import json
import re
import subprocess
import time
import urllib.request
import uuid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--port", type=int, default=54329)
    scenarios = parser.add_mutually_exclusive_group()
    scenarios.add_argument("--auth-only", action="store_true", help="Run pairing and 401 recovery without playback scenarios")
    scenarios.add_argument("--paths-only", action="store_true", help="Check rejected paths and the Unicode basename fixture")
    args = parser.parse_args()
    base = f"http://127.0.0.1:{args.port}"
    package = "com.poetics.player.localsmoke"

    def adb(*command):
        return subprocess.check_output(["adb", "-s", args.serial, *command], text=True)

    volume_output = adb("shell", "cmd", "media_session", "volume", "--stream", "3", "--get")
    original_volume = int(re.search(r"volume is (\d+)", volume_output).group(1))

    def restore_volume():
        # Quest can ignore shell volume writes or block activity launches behind
        # Guardian. This receiver exists only in the isolated smoke build.
        adb("shell", "am", "broadcast", "--include-stopped-packages", "-n",
            f"{package}/com.poetics.player.SmokeVolumeReceiver", "--ei", "volume_index", str(original_volume))
        adb("shell", "am", "force-stop", package)

    atexit.register(restore_volume)

    def request(path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(base + path, data=data, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=5) as response:
            return json.load(response)

    def wait_for(description, predicate, timeout=35):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            result = predicate(request("/evidence"))
            if result:
                print(f"PASS {description}", flush=True)
                return result
            time.sleep(0.25)
        raise AssertionError(f"Timed out: {description}")

    def heartbeat(state, after, position=None):
        return wait_for(f"telemetry {state}", lambda events: next((event for event in reversed(events)
            if event["time"] >= after and event["path"].endswith("device-heartbeat")
            and event["status"] == 200 and event["body"].get("playback_state") == state
            and (position is None or (event["body"].get("playback_position_seconds") or 0) >= position)), None))

    def command(name, payload=None, expected="ack", command_id=None):
        identifier = command_id or str(uuid.uuid4())
        started = time.time()
        request("/control", {"commands": [{"id": identifier, "command": name, "payload": payload}]})
        result = wait_for(f"{name} -> {expected}", lambda events: next((event for event in reversed(events)
            if event["time"] >= started and event["path"].endswith("device-ack-command")
            and event["body"].get("command_id") == identifier), None))
        assert result["body"]["status"] == expected, result
        assert result["body"]["result"] == expected, result
        return started, identifier

    def verify_auth_recovery(component):
        started = time.time()
        pair_count = sum(event["path"].endswith("pair-device") for event in request("/evidence"))
        request("/control", {"heartbeat_status": 401})
        wait_for("transient 401 observed", lambda events: any(event["time"] >= started
            and event["path"].endswith("device-heartbeat") and event["status"] == 401 for event in events))
        request("/control", {"heartbeat_status": 200})
        heartbeat("idle", time.time())
        assert sum(event["path"].endswith("pair-device") for event in request("/evidence")) == pair_count
        print("PASS transient 401 preserved device credentials without re-pairing", flush=True)

        def credentials_cleared():
            # Quest's focused accessibility root may be its keyboard/VR shell.
            # Inspect only the isolated app's empty DataStore size, never tokens.
            size = adb("shell", "run-as", package, "wc", "-c", "files/datastore/poetics_secure_prefs.preferences_pb")
            return int(size.split()[0]) == 0

        started = time.time()
        request("/control", {"heartbeat_status": 401})
        wait_for("credentials cleared after repeated 401s", lambda events:
            sum(event["time"] >= started and event["path"].endswith("device-heartbeat") and event["status"] == 401
                for event in events) >= 3 and credentials_cleared())
        request("/control", {"heartbeat_status": 200})
        started = time.time()
        adb("shell", "am", "start", "-n", component, "--es", "pair_code", "AB12CD34")
        heartbeat("idle", started)

    request("/control", {"commands": [], "heartbeat_status": 200, "kiosk": {"enabled": False}})
    # These packages may already have durable production sessions; never wake them in this test.
    for existing in ("com.poetics.player", "com.poetics.player.lobby", "com.poetics.kiosk"):
        adb("shell", "am", "force-stop", existing)
    adb("shell", "am", "force-stop", package)
    adb("shell", "pm", "clear", package)
    adb("shell", "appops", "set", package, "MANAGE_EXTERNAL_STORAGE", "allow")
    adb("reverse", f"tcp:{args.port}", f"tcp:{args.port}")
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    component = f"{package}/com.poetics.player.ui.MainActivity"
    started = time.time()
    adb("shell", "am", "start", "-n", component, "--es", "pair_code", "00000000")
    wait_for("invalid pairing rejected locally", lambda events: any(event["time"] >= started
        and event["path"].endswith("pair-device") and event["status"] == 400 for event in events))
    adb("shell", "am", "start", "-n", component, "--es", "pair_code", "AB12CD34")
    heartbeat("idle", started)
    if args.auth_only:
        verify_auth_recovery(component)
        return
    if args.paths_only:
        unicode_video = "quest_smoke_Γένεσις.mp4"
        for unsafe in (f"./{unicode_video}", f"../PoeticsVideos/{unicode_video}",
                       f"/sdcard/PoeticsVideos/{unicode_video}", "sub\\video.mp4"):
            command("launch", {"video_file_name": unsafe, "experience_id": "smoke-path"}, expected="failed")
        command("launch", {"video_file_name": unicode_video, "experience_id": "smoke-path",
                           "intro_video_file_names": ["../PoeticsVideos/intro.mp4"]}, expected="failed")
        started, _ = command("launch", {"video_file_name": unicode_video, "experience_id": "smoke-unicode"})
        heartbeat("playing", started, position=1)
        started, _ = command("stop")
        heartbeat("idle", started)
        print("Media basename containment and Unicode playback checks passed.", flush=True)
        return

    _, duplicate = command("launch", {"video_file_name": "missing-smoke-file.mp4", "experience_id": "smoke"}, "failed")
    command("launch", {"video_file_name": "missing-smoke-file.mp4", "experience_id": "smoke"}, "failed", duplicate)
    command("unknown-smoke-command", expected="failed")

    started, _ = command("launch", {"video_file_name": "quest_smoke_flat.mp4", "experience_id": "smoke-flat"})
    heartbeat("playing", started, position=1)
    started, _ = command("pause")
    heartbeat("paused", started)
    started, _ = command("resume")
    heartbeat("playing", started)
    command("set_volume", {"level": 0.2})
    started, _ = command("stop")
    heartbeat("idle", started)

    started = time.time()
    request("/control", {"heartbeat_status": 503})
    wait_for("503 observed", lambda events: any(event["time"] >= started
        and event["path"].endswith("device-heartbeat") and event["status"] == 503 for event in events))
    request("/control", {"heartbeat_status": 200})
    heartbeat("idle", time.time())

    started, _ = command("launch", {"video_file_name": "quest_smoke_360.mp4", "experience_id": "smoke-360"})
    heartbeat("playing", started, position=1)
    started, _ = command("stop")
    heartbeat("idle", started)
    verify_auth_recovery(component)
    print("Companion local protocol checks passed. Inspect logcat and hardware separately.", flush=True)


if __name__ == "__main__":
    main()
