#!/usr/bin/env python3
"""Generate silent, labelled Quest format fixtures locally (requires ffmpeg/Pillow).

No device or backend access. Outputs quest_format_* files only; existing files
are not overwritten. Each eye has a different colour and an explicit eye label.
"""

import argparse
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--font", type=Path, default=Path("/System/Library/Fonts/Supplemental/Arial.ttf"))
    args = parser.parse_args()
    if not args.font.is_file():
        parser.error("Provide --font pointing to a local TrueType font")
    args.output.mkdir(parents=True, exist_ok=True)
    font = ImageFont.truetype(str(args.font), 28)

    for projection, size in (("flat", (640, 360)), ("180", (512, 512)), ("360", (1024, 512))):
        for packing in ("MONO", "LR", "TB"):
            file = args.output / f"quest_format_{projection}_{packing}.mp4"
            if file.exists():
                raise FileExistsError(file)
            width, height = size
            frame = Image.new("RGB", (width * (2 if packing == "LR" else 1),
                                      height * (2 if packing == "TB" else 1)))
            eyes = ("MONO",) if packing == "MONO" else ("LEFT", "RIGHT")
            for index, eye in enumerate(eyes):
                image = Image.new("RGB", size, "#962d38" if index == 0 else "#237f62")
                draw = ImageDraw.Draw(image)
                for x in range(0, width, 64):
                    draw.line((x, 0, x, height), fill="#888888")
                for y in range(0, height, 64):
                    draw.line((0, y, width, y), fill="#888888")
                draw.text((width / 2, height / 2), f"{projection} {packing} {eye}", font=font,
                          fill="white", stroke_width=2, stroke_fill="black", anchor="mm")
                frame.paste(image, (index * width if packing == "LR" else 0,
                                    index * height if packing == "TB" else 0))
            image_file = file.with_suffix(".png")
            frame.save(image_file)
            command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-n", "-loop", "1",
                       "-framerate", "24", "-i", str(image_file), "-t", "8", "-c:v", "libx264",
                       "-pix_fmt", "yuv420p", "-an", str(file)]
            subprocess.run(command, check=True)
            print(file, flush=True)


if __name__ == "__main__":
    main()
