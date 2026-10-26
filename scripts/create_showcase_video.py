#!/usr/bin/env python3
"""
Create the comprehensive Poetics Platform showcase video.

1. Stages the freshly generated browser E2E screenshots (artifacts/e2e/) plus
   results.json into artifacts/e2e-showcase/ and confirms every scenario passed.
2. Renders each screenshot as a 1080p slide covering all 8 E2E scenarios.
3. Appends (default) or cross-cuts (--layout crosscut) the live Meta Quest 3S
   hardware + dashboard split-screen recording produced by
   scripts/record_master_showcase.py (artifacts/master_platform_showcase.mp4).
4. Encodes a universal 1080p H.264 MP4 (yuv420p, 30 fps CFR, +faststart) at
   artifacts/poetics-platform-showcase.mp4 and an animated WebP preview at
   artifacts/poetics-platform-showcase.webp.

Simple concatenation without text overlays (FFmpeg drawtext filter not available).
"""

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
E2E_DIR = REPO_ROOT / "artifacts/e2e"
ARTIFACTS_DIR = REPO_ROOT / "artifacts/e2e-showcase"
MASTER_RECORDING = REPO_ROOT / "artifacts/master_platform_showcase.mp4"
OUTPUT_VIDEO = REPO_ROOT / "artifacts/poetics-platform-showcase.mp4"
OUTPUT_PREVIEW = REPO_ROOT / "artifacts/poetics-platform-showcase.webp"
TEMP_DIR = Path("/tmp/poetics_video")

FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
FFPROBE = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"

# Video configuration
WIDTH, HEIGHT, FPS = 1920, 1080, 30
DURATION_PER_SLIDE = 3  # seconds per screenshot
EXPECTED_SCENARIOS = 8

# Showcase sequence: Tracks 1-3 + Audit summary slides followed by all 8 E2E scenarios.
SHOWCASE_SEQUENCE = [
    ("tracks-1-2-3", [
        "track1-vr-unified-headset.png",
        "track2-rollout-reconciliation-audit.png",
        "track3-gitlab-ci-fleet-benchmark.png",
        "track4-multi-model-audit-signoff.png",
    ]),
    ("auth-isolation", ["auth-alpha.png", "auth-isolation.png"]),
    ("durable-commands", ["durable-commands.png"]),
    ("routes", ["routes.png", "route-floor-map.png", "route-devices.png", "route-timeslots.png", "route-reports.png"]),
    ("setup", ["setup.png"]),
    ("booking-checkin", ["public-booking-confirmation.png", "operator-checkin.png", "booking-checkin.png"]),
    ("mobile", ["mobile.png", "mobile-requests.png"]),
    ("reconnect", ["reconnect.png"]),
    ("offline-replay", ["offline-checkin-pending.png", "offline-floor-position-pending.png", "offline-replay.png"]),
]

SCALE_PAD = (
    f"scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=decrease:flags=lanczos,"
    f"pad={WIDTH}:{HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=black,"
    f"fps={FPS},format=yuv420p"
)

# Shared encoder settings so every intermediate segment is stream-copy compatible.
SEGMENT_CODEC = [
    "-r", str(FPS),
    "-video_track_timescale", str(FPS * 1000),
    "-c:v", "libx264", "-preset", "fast", "-profile:v", "main", "-level", "4.0",
    "-crf", "24", "-pix_fmt", "yuv420p", "-an",
]


def run(cmd, label):
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"❌ {label} failed:")
        print(result.stderr)
        return False
    return True


def probe_duration(path):
    result = subprocess.run(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True,
    )
    try:
        return float(result.stdout.strip())
    except ValueError:
        return 0.0


def stage_e2e_artifacts():
    """Copy the latest E2E screenshots and results.json into the showcase directory."""
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    copied = 0
    for src in sorted(E2E_DIR.glob("*.png")):
        shutil.copy2(src, ARTIFACTS_DIR / src.name)
        copied += 1
    results_src = E2E_DIR / "results.json"
    if results_src.exists():
        shutil.copy2(results_src, ARTIFACTS_DIR / "results.json")
    print(f"📂 Staged {copied} screenshots from {E2E_DIR} → {ARTIFACTS_DIR}")
    return results_src.exists()


def verify_results():
    """Confirm the staged results.json reports every scenario as passed."""
    results_path = ARTIFACTS_DIR / "results.json"
    if not results_path.exists():
        print("⚠️  results.json not found; skipping scenario verification")
        return None
    with open(results_path) as handle:
        results = json.load(handle)
    cases = results.get("cases", [])
    passed = [case["name"] for case in cases if case.get("status") == "passed"]
    failed = [case["name"] for case in cases if case.get("status") != "passed"]
    browser = results.get("browser", "unknown browser")
    print(f"🧪 E2E results ({browser}): {len(passed)}/{len(cases)} scenarios passed")
    if failed:
        print(f"⚠️  Failing scenarios: {', '.join(failed)}")
    if len(cases) != EXPECTED_SCENARIOS:
        print(f"⚠️  Expected {EXPECTED_SCENARIOS} scenarios, found {len(cases)}")
    return not failed and len(cases) == EXPECTED_SCENARIOS


def create_video_from_image(image_path, duration, output_path):
    """Convert a single image to a 1080p/30fps video segment."""
    cmd = [
        FFMPEG, "-y", "-loop", "1", "-framerate", str(FPS),
        "-i", str(image_path),
        "-vf", SCALE_PAD, "-t", str(duration),
        *SEGMENT_CODEC, str(output_path),
    ]
    return run(cmd, f"creating video from {image_path.name}")


def create_segment_from_recording(start, duration, output_path):
    """Normalise a slice of the hardware recording to the shared segment format."""
    cmd = [FFMPEG, "-y", "-ss", f"{start:.3f}", "-i", str(MASTER_RECORDING)]
    if duration is not None:
        cmd += ["-t", f"{duration:.3f}"]
    cmd += ["-vf", SCALE_PAD, *SEGMENT_CODEC, str(output_path)]
    return run(cmd, f"extracting hardware recording from {start:.1f}s")


def build_slide_groups():
    """Render slide segments grouped by E2E scenario."""
    groups = []
    total = sum(len(images) for _, images in SHOWCASE_SEQUENCE)
    idx = 0
    for scenario, images in SHOWCASE_SEQUENCE:
        segments = []
        for image_name in images:
            idx += 1
            image_path = ARTIFACTS_DIR / image_name
            if not image_path.exists():
                print(f"⚠️  Skipping {image_name} (not found)")
                continue
            print(f"🖼️  Processing {idx}/{total} [{scenario}]: {image_name}")
            output_path = TEMP_DIR / f"slide_{idx:02d}_{image_name.replace('.png', '.mp4')}"
            if create_video_from_image(image_path, DURATION_PER_SLIDE, output_path):
                segments.append(output_path)
            else:
                print(f"❌ Failed to process {image_name}")
        if segments:
            groups.append((scenario, segments))
    return groups


def build_hardware_segments(layout, group_count):
    """Split (crosscut) or wholly normalise (append) the hardware recording."""
    if not MASTER_RECORDING.exists():
        print(f"⚠️  Hardware recording not found at {MASTER_RECORDING}; E2E slides only")
        return []
    total = probe_duration(MASTER_RECORDING)
    if total <= 0:
        print(f"⚠️  Could not read duration of {MASTER_RECORDING}; skipping")
        return []
    print(f"🥽 Hardware recording: {MASTER_RECORDING.name} ({total:.1f}s, Meta Quest 3S + dashboard split-screen)")

    if layout == "append" or group_count == 0:
        output_path = TEMP_DIR / "hardware_full.mp4"
        return [output_path] if create_segment_from_recording(0.0, None, output_path) else []

    chunk = total / group_count
    segments = []
    for i in range(group_count):
        output_path = TEMP_DIR / f"hardware_{i + 1:02d}.mp4"
        print(f"✂️  Hardware chunk {i + 1}/{group_count}: {i * chunk:.1f}s → {(i + 1) * chunk:.1f}s")
        if create_segment_from_recording(i * chunk, chunk, output_path):
            segments.append(output_path)
    return segments


def assemble_timeline(layout, slide_groups, hardware_segments):
    """Order segments: E2E slides then live recording, or interleaved per scenario."""
    timeline = []
    if layout == "crosscut" and hardware_segments:
        for i, (_, segments) in enumerate(slide_groups):
            timeline.extend(segments)
            if i < len(hardware_segments):
                timeline.append(hardware_segments[i])
        timeline.extend(hardware_segments[len(slide_groups):])
    else:
        for _, segments in slide_groups:
            timeline.extend(segments)
        timeline.extend(hardware_segments)
    return timeline


def encode_final(timeline):
    concat_file = TEMP_DIR / "concat.txt"
    with open(concat_file, "w") as handle:
        for segment in timeline:
            handle.write(f"file '{segment}'\n")

    print(f"🎞️  Concatenating {len(timeline)} segments into universal 1080p H.264 MP4...")
    OUTPUT_VIDEO.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        FFMPEG, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_file),
        "-vf", f"fps={FPS},format=yuv420p",
        "-r", str(FPS), "-video_track_timescale", str(FPS * 1000),
        "-c:v", "libx264", "-preset", "slow", "-profile:v", "main", "-level", "4.0",
        "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an",
        str(OUTPUT_VIDEO),
    ]
    return run(cmd, "FFmpeg concatenation")


def encode_preview():
    print("🖼️  Generating animated WebP preview...")
    img2webp = shutil.which("img2webp") or "/opt/homebrew/bin/img2webp"
    frames_dir = TEMP_DIR / "webp_frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    frames_dir.mkdir(parents=True, exist_ok=True)
    extract_cmd = [
        FFMPEG, "-y", "-i", str(OUTPUT_VIDEO),
        "-vf", "fps=2,scale=720:-2:flags=lanczos",
        str(frames_dir / "frame_%04d.png"),
    ]
    if not run(extract_cmd, "extracting WebP preview frames"):
        return False
    frames = sorted(frames_dir.glob("frame_*.png"))
    if not frames or not Path(img2webp).exists():
        print("⚠️  img2webp or frames unavailable for WebP preview")
        return False
    webp_cmd = [img2webp, "-loop", "0", "-lossy", "-q", "70"]
    for frame in frames:
        webp_cmd.extend(["-d", "500", str(frame)])
    webp_cmd.extend(["-o", str(OUTPUT_PREVIEW)])
    return run(webp_cmd, "animated WebP preview (img2webp)")



def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--layout", choices=("append", "crosscut"), default="append",
        help="append: E2E slides then the full live recording (default); "
             "crosscut: interleave live recording chunks between scenario slide groups",
    )
    parser.add_argument("--skip-hardware", action="store_true", help="Build the E2E slide sequence only")
    args = parser.parse_args()

    print("🎬 Creating Poetics Platform Showcase Video...")
    print(f"📁 E2E source: {E2E_DIR}")
    print(f"📹 Output: {OUTPUT_VIDEO}")
    print(f"🧩 Layout: {args.layout}")

    if TEMP_DIR.exists():
        shutil.rmtree(TEMP_DIR)
    TEMP_DIR.mkdir(parents=True, exist_ok=True)

    stage_e2e_artifacts()
    all_passed = verify_results()
    if all_passed is False:
        print("❌ Refusing to build showcase from a failing E2E run")
        return 1

    slide_groups = build_slide_groups()
    if not slide_groups:
        print("❌ No video segments created!")
        return 1

    hardware_segments = [] if args.skip_hardware else build_hardware_segments(args.layout, len(slide_groups))
    timeline = assemble_timeline(args.layout, slide_groups, hardware_segments)

    if not encode_final(timeline):
        return 1
    if not encode_preview():
        return 1

    file_size = OUTPUT_VIDEO.stat().st_size / (1024 * 1024)
    preview_size = OUTPUT_PREVIEW.stat().st_size / (1024 * 1024)
    duration = probe_duration(OUTPUT_VIDEO)
    slide_count = sum(len(segments) for _, segments in slide_groups)
    print("\n✅ Showcase video created successfully!")
    print(f"📹 Output: {OUTPUT_VIDEO}")
    print(f"📊 Size: {file_size:.2f} MB")
    print(f"⏱️  Duration: {duration:.1f} seconds "
          f"({slide_count} E2E slides across {len(slide_groups)} scenarios"
          f"{' + live Quest 3S hardware recording' if hardware_segments else ''})")
    print(f"🖼️  Preview: {OUTPUT_PREVIEW} ({preview_size:.2f} MB)")
    print(f"\n🎬 To view: open {OUTPUT_VIDEO}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
