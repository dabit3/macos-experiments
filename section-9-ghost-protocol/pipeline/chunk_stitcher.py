import argparse
from contextlib import ExitStack
from pathlib import Path

from PIL import Image

SIDES = ("left", "right", "top", "bottom")


def composite_neighbors(plan, neighbors, overlap):
    if overlap < 1 or set(neighbors) - set(SIDES):
        raise ValueError("Use a positive overlap and valid neighbor sides")
    output = plan.convert("RGB")
    w, h = output.size
    for side in SIDES:
        if side not in neighbors:
            continue
        neighbor = neighbors[side]
        nw, nh = neighbor.size
        if side in {"left", "right"}:
            if nh != h or overlap > min(w, nw):
                raise ValueError(f"{side} neighbor must match the plan height and fit the overlap")
            if side == "left":
                box, position = (nw - overlap, 0, nw, h), (0, 0)
            else:
                box, position = (0, 0, overlap, h), (w - overlap, 0)
        else:
            if nw != w or overlap > min(h, nh):
                raise ValueError(f"{side} neighbor must match the plan width and fit the overlap")
            if side == "top":
                box, position = (0, nh - overlap, w, nh), (0, 0)
            else:
                box, position = (0, 0, w, overlap), (0, h - overlap)
        output.paste(neighbor.crop(box).convert("RGB"), position)
    return output


def main():
    parser = argparse.ArgumentParser(description="Paste adjacent painted overlaps onto a flat map chunk.")
    parser.add_argument("plan", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--overlap", type=int, required=True)
    for side in SIDES:
        parser.add_argument(f"--{side}", type=Path)
    args = parser.parse_args()
    with ExitStack() as stack:
        plan = stack.enter_context(Image.open(args.plan))
        neighbors = {side: stack.enter_context(Image.open(path)) for side in SIDES
                     if (path := getattr(args, side))}
        result = composite_neighbors(plan, neighbors, args.overlap)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    result.save(args.output, format="PNG")


if __name__ == "__main__":
    main()
