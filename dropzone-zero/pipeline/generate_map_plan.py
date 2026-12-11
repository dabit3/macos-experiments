"""Generate the color-coded arena plan from its gameplay cell layout."""

import json
from pathlib import Path

from PIL import Image, ImageColor

PLAN = Path(__file__).resolve().parent.parent / "assets/plan"
LEGEND = json.loads((PLAN / "surface_legend.json").read_text())
SIDE = LEGEND["cellsPerSide"]


def make_plan():
    cells = [["storm"] * SIDE for _ in range(SIDE)]

    def rect(surface, x0, z0, x1, z1):
        for z in range(z0, z1):
            for x in range(x0, x1):
                cells[z][x] = surface

    rect("perimeter", 2, 2, 30, 30)
    rect("courtyard", 3, 3, 29, 29)
    rect("dropzone", 14, 3, 18, 29)
    rect("dropzone", 11, 11, 21, 21)

    for bounds in (
        (6, 6, 8, 12), (7, 17, 9, 23), (10, 25, 14, 27),
        (24, 6, 26, 12), (23, 18, 25, 24), (19, 25, 23, 27),
        (11, 7, 14, 9), (19, 7, 22, 9),
    ):
        rect("container", *bounds)
    for bounds in (
        (10, 12, 11, 15), (21, 17, 22, 20), (10, 20, 13, 21),
        (19, 11, 22, 12), (4, 14, 7, 15), (25, 14, 28, 15),
        (13, 23, 15, 24), (17, 9, 19, 10), (16, 5, 18, 6),
        (12, 4, 15, 5), (22, 4, 25, 5),
    ):
        rect("barricade", *bounds)
    for surface, x, z in (
        ("player", 16, 27),
        ("trooper", 11, 15), ("trooper", 20, 13), ("trooper", 19, 20),
        ("breacher", 5, 18), ("breacher", 26, 19), ("breacher", 8, 5),
        ("sniper", 13, 4), ("sniper", 23, 4),
    ):
        cells[z][x] = surface

    palette = {name: ImageColor.getrgb(spec["color"]) for name, spec in LEGEND["surfaces"].items()}
    plan = Image.new("RGB", (SIDE, SIDE))
    plan.putdata([palette[surface] for row in cells for surface in row])
    size = LEGEND["imagePixels"]
    return plan.resize((size, size), Image.Resampling.NEAREST)


if __name__ == "__main__":
    target = PLAN / "map_plan.png"
    image = make_plan()
    image.save(target)
    print(f"{target}: {image.width}x{image.height} {image.mode}")
