"""Build an edit reference by laying painted neighbor edges over a plan chunk."""

import argparse
from pathlib import Path

from PIL import Image

SIDES = ("north", "east", "south", "west")


def stitch(plan, neighbors, strip):
    width, height = plan.size
    if not 0 < strip <= min(width, height) // 2:
        raise ValueError("Strip width must be positive and no larger than half a chunk")
    result = plan.convert("RGBA")
    edges = {
        "north": ((0, height - strip, width, height), (0, 0)),
        "east": ((0, 0, strip, height), (width - strip, 0)),
        "south": ((0, 0, width, strip), (0, height - strip)),
        "west": ((width - strip, 0, width, height), (0, 0)),
    }
    for side in SIDES:
        if side not in neighbors:
            continue
        neighbor = neighbors[side]
        if neighbor.size != plan.size:
            raise ValueError(f"{side} neighbor must match the plan size")
        crop, origin = edges[side]
        result.alpha_composite(neighbor.crop(crop).convert("RGBA"), origin)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--strip", type=int, default=64)
    for side in SIDES:
        parser.add_argument(f"--{side}", type=Path)
    args = parser.parse_args()
    neighbors = {}
    for side in SIDES:
        path = getattr(args, side)
        if path:
            with Image.open(path) as image:
                neighbors[side] = image.copy()
    with Image.open(args.plan) as plan:
        output = stitch(plan, neighbors, args.strip)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    output.save(args.output)


if __name__ == "__main__":
    main()
