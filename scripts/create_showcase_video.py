#!/usr/bin/env python3
"""
Create a showcase video from E2E test screenshots demonstrating the complete Poetics Platform.
Simple concatenation without text overlays (FFmpeg drawtext filter not available).
"""

import os
import subprocess
from pathlib import Path

ARTIFACTS_DIR = Path("artifacts/e2e-showcase")
OUTPUT_VIDEO = Path("artifacts/poetics-platform-showcase.mp4")
TEMP_DIR = Path("/tmp/poetics_video")

# Video configuration
DURATION_PER_SLIDE = 3  # seconds per screenshot

# Showcase sequence
SHOWCASE_SEQUENCE = [
    "auth-isolation.png",
    "routes.png",
    "route-floor-map.png",
    "route-devices.png",
    "route-timeslots.png",
    "public-booking-confirmation.png",
    "operator-checkin.png",
    "mobile.png",
    "route-reports.png",
    "setup.png"
]

def create_video_from_image(image_path, duration, output_path):
    """Convert a single image to a video segment."""
    cmd = [
        "ffmpeg", "-y",
        "-loop", "1",
        "-i", str(image_path),
        "-vf", "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black",
        "-t", str(duration),
        "-pix_fmt", "yuv420p",
        "-c:v", "libx264",
        "-preset", "fast",
        str(output_path)
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"❌ Error creating video from {image_path}:")
        print(result.stderr)
        return False
    return True

def main():
    print("🎬 Creating Poetics Platform Showcase Video...")
    print(f"📁 Source: {ARTIFACTS_DIR}")
    print(f"📹 Output: {OUTPUT_VIDEO}")
    
    # Create temp directory
    TEMP_DIR.mkdir(parents=True, exist_ok=True)
    
    # Convert each screenshot to a video segment
    video_segments = []
    
    for idx, image_name in enumerate(SHOWCASE_SEQUENCE, start=1):
        image_path = ARTIFACTS_DIR / image_name
        
        if not image_path.exists():
            print(f"⚠️  Skipping {image_name} (not found)")
            continue
        
        print(f"🖼️  Processing {idx}/{len(SHOWCASE_SEQUENCE)}: {image_name}")
        output_path = TEMP_DIR / f"{idx:02d}_{image_name.replace('.png', '.mp4')}"
        
        if create_video_from_image(image_path, DURATION_PER_SLIDE, output_path):
            video_segments.append(str(output_path))
        else:
            print(f"❌ Failed to process {image_name}")
    
    if not video_segments:
        print("❌ No video segments created!")
        return 1
    
    # Create concat file
    concat_file = TEMP_DIR / "concat.txt"
    with open(concat_file, "w") as f:
        for segment in video_segments:
            f.write(f"file '{segment}'\n")
    
    # Concatenate all segments
    print(f"🎞️  Concatenating {len(video_segments)} segments...")
    OUTPUT_VIDEO.parent.mkdir(parents=True, exist_ok=True)
    
    cmd = [
        "ffmpeg", "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", str(concat_file),
        "-c", "copy",
        str(OUTPUT_VIDEO)
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    
    if result.returncode == 0:
        file_size = OUTPUT_VIDEO.stat().st_size / (1024 * 1024)
        duration = len(video_segments) * DURATION_PER_SLIDE
        print(f"\n✅ Showcase video created successfully!")
        print(f"📹 Output: {OUTPUT_VIDEO}")
        print(f"📊 Size: {file_size:.2f} MB")
        print(f"⏱️  Duration: {duration} seconds ({len(video_segments)} slides)")
        print(f"\n🎬 To view: open {OUTPUT_VIDEO}")
        return 0
    else:
        print(f"\n❌ FFmpeg concatenation error:")
        print(result.stderr)
        return 1

if __name__ == "__main__":
    exit(main())
