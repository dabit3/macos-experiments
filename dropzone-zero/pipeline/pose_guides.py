"""Create an evenly spaced, left-to-right enemy pose reference strip."""

import argparse
from pathlib import Path

from PIL import Image, ImageDraw

# Head, shoulder, hip, near elbow/hand, far elbow/hand, near knee/foot, far knee/foot.
POSES = {
    "idle": ((48, 22), (48, 33), (49, 56), (58, 43), (72, 46), (42, 44), (58, 47), (43, 70), (42, 87), (54, 69), (57, 87)),
    "walk-a": ((51, 22), (49, 33), (46, 55), (51, 43), (67, 42), (41, 43), (60, 45), (59, 69), (71, 86), (37, 71), (26, 86)),
    "walk-b": ((49, 21), (48, 32), (48, 55), (57, 44), (67, 43), (42, 41), (59, 43), (36, 70), (30, 85), (60, 67), (67, 86)),
    "shoot": ((51, 23), (48, 35), (44, 56), (55, 43), (73, 35), (61, 45), (81, 36), (52, 70), (56, 87), (37, 69), (32, 87)),
    "hit": ((43, 24), (47, 35), (53, 57), (38, 47), (24, 45), (61, 43), (76, 31), (62, 69), (60, 87), (46, 70), (48, 87)),
    "death": ((24, 78), (35, 78), (57, 80), (38, 88), (53, 89), (39, 70), (29, 67), (72, 77), (85, 87), (63, 85), (77, 89)),
}

ENEMY_FRAMES = {
    "idle": "idle",
    "advance": "walk-a",
    "fire": "shoot",
    "stagger": "hit",
}
ARCHETYPE_PROPORTIONS = {
    "trooper": (1.0, 37),
    "breacher": (1.25, 28),
    "sniper": (0.84, 50),
}


def pose_strip(frame_size=256, archetype=None):
    if frame_size < 1:
        raise ValueError("Frame size must be positive")
    names = ENEMY_FRAMES.values() if archetype else POSES
    width_scale, barrel = ARCHETYPE_PROPORTIONS[archetype] if archetype else (1, 37)
    canvas = Image.new("RGB", (frame_size * len(names), frame_size))
    for index, name in enumerate(names):
        frame = Image.new("RGB", (300, 300), "#FF00FF")
        draw = ImageDraw.Draw(frame)
        points = [(3 * x, 3 * y) for x, y in POSES[name]]
        for joints, width, shade in (
            ((1, 5, 6), 7, "#222833"),
            ((2, 9, 10), 10, "#222833"),
            ((1, 2), 19, "#353D4B"),
            ((2, 7, 8), 10, "#404B5A"),
            ((1, 3, 4), 8, "#495362"),
            ((0, 1), 7, "#353D4B"),
        ):
            draw.line([points[joint] for joint in joints], fill=shade, width=round(3 * width * width_scale), joint="curve")
        x, y = points[0]
        draw.ellipse((x - 20, y - 24, x + 20, y + 24), fill="#495362")
        if name not in {"hit", "death"}:
            x, y = points[4]
            draw.rounded_rectangle((x - 12, y - 12, x + barrel, y + 2), 3, fill="#10141C")
        canvas.paste(frame.resize((frame_size, frame_size), Image.Resampling.LANCZOS), (index * frame_size, 0))
    return canvas


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--frame-size", type=int, default=256)
    parser.add_argument("--archetype", choices=ARCHETYPE_PROPORTIONS)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    pose_strip(args.frame_size, args.archetype).save(args.output)


if __name__ == "__main__":
    main()
