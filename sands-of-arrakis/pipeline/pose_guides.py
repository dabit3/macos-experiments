import argparse
from pathlib import Path

from PIL import Image, ImageDraw

from fal_client import CONFIG


JOINTS = {
    "head": (.54, .19), "neck": (.50, .29), "hips": (.47, .56),
    "far_shoulder": (.41, .32), "far_elbow": (.32, .42), "far_hand": (.36, .52),
    "near_shoulder": (.57, .34), "near_elbow": (.61, .49), "near_hand": (.62, .57),
    "far_knee": (.38, .71), "far_foot": (.35, .88), "near_knee": (.56, .73),
    "near_foot": (.59, .91),
}
POSES = {
    "idle": {},
    "stride": {"far_knee": (.32, .71), "far_foot": (.24, .87), "near_knee": (.63, .69),
               "near_foot": (.75, .91), "near_hand": (.54, .52), "far_hand": (.26, .46)},
    "return_stride": {"far_knee": (.56, .69), "far_foot": (.68, .86),
                      "near_knee": (.39, .74), "near_foot": (.32, .91),
                      "far_hand": (.49, .50), "near_hand": (.65, .56)},
    "recover": {"head": (.52, .27), "neck": (.49, .36), "hips": (.47, .61),
                "near_knee": (.58, .73), "near_foot": (.65, .91)},
    "aim": {"near_elbow": (.67, .42), "near_hand": (.78, .40),
            "far_elbow": (.51, .46), "far_hand": (.69, .44)},
    "recoil": {"head": (.48, .21), "neck": (.47, .31), "near_elbow": (.60, .37),
               "near_hand": (.71, .32), "far_hand": (.65, .37)},
    "brace": {"head": (.53, .25), "neck": (.48, .34), "hips": (.43, .59),
              "far_foot": (.23, .89), "near_foot": (.65, .91), "far_hand": (.68, .39),
              "near_elbow": (.67, .48), "near_hand": (.77, .34)},
    "lunge": {"head": (.65, .24), "neck": (.58, .34), "hips": (.45, .58),
              "far_foot": (.19, .87), "near_knee": (.69, .65), "near_foot": (.76, .91),
              "near_shoulder": (.61, .35), "near_elbow": (.74, .38), "near_hand": (.90, .33)},
    "kneel": {"head": (.60, .37), "neck": (.53, .47), "hips": (.41, .69),
              "far_knee": (.48, .84), "far_foot": (.32, .88), "near_knee": (.64, .76),
              "near_foot": (.61, .91), "near_shoulder": (.55, .48),
              "near_elbow": (.65, .59), "near_hand": (.73, .72)},
}


def render_pose_strip(poses, cell=CONFIG["resolution"]["sprite_frame"]):
    if not poses or cell < 16:
        raise ValueError("Expected at least one pose and cells of at least 16 pixels")
    result = Image.new("RGB", (cell * len(poses), cell), CONFIG["palette"]["chroma_key"])
    for index, pose in enumerate(poses):
        frame = Image.new("RGB", (cell, cell), CONFIG["palette"]["chroma_key"])
        draw = ImageDraw.Draw(frame)
        joints = {name: (round(x * cell), round(y * cell))
                  for name, (x, y) in {**JOINTS, **POSES[pose]}.items()}

        def limb(points, width, color):
            width = max(1, round(width * cell))
            for a, b in zip(points, points[1:]):
                draw.line((joints[a], joints[b]), fill=color, width=width)
            radius = width / 2
            for point in points:
                x, y = joints[point]
                draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=color)

        limb(("far_shoulder", "far_elbow", "far_hand"), .066, "#424755")
        limb(("hips", "far_knee", "far_foot"), .085, "#424755")
        limb(("hips", "near_knee", "near_foot"), .087, "#657382")
        limb(("neck", "hips"), .15, "#657382")
        limb(("near_shoulder", "neck", "far_shoulder"), .10, "#657382")
        limb(("near_shoulder", "near_elbow", "near_hand"), .076, "#8797A1")
        limb(("neck", "head"), .073, "#8797A1")
        limb(("head",), .13, "#A5AEB7")
        result.paste(frame, (index * cell, 0))
    return result


def render_pose_grid(poses, cols, cell=CONFIG["resolution"]["sprite_frame"]):
    if cols < 1 or not poses or len(poses) % cols:
        raise ValueError("Expected complete rows of poses")
    rows = len(poses) // cols
    grid = Image.new("RGB", (cell * cols, cell * rows), CONFIG["palette"]["chroma_key"])
    for row in range(rows):
        grid.paste(render_pose_strip(poses[row * cols:(row + 1) * cols], cell), (0, row * cell))
    return grid


def render_worm_strip(cell=CONFIG["resolution"]["sprite_frame"]):
    grid = Image.new("RGB", (4 * cell, cell), CONFIG["palette"]["chroma_key"])
    draw = ImageDraw.Draw(grid)
    for i, (rise, bend) in enumerate(((.20, .15), (.42, .12), (.68, .04), (.56, .24))):
        def ellipse(x, y, rx, ry, color):
            draw.ellipse(((i + x - rx) * cell, (y - ry) * cell,
                          (i + x + rx) * cell, (y + ry) * cell), fill=color)

        count = 3 + i
        for j in range(count):
            t = j / (count - 1)
            ellipse(.38 + bend * t * t, .80 - t * rise, .20 - .06 * t,
                    .075 + .025 * t, "#876E65" if j % 2 else "#A28F80")
        ellipse(.38 + bend, .8 - rise, .09, .063, "#3C2C35")
        ellipse(.42, .91, .33, .04, "#BC9869")
    return grid


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Render a magenta-backed mannequin reference strip")
    parser.add_argument("output", type=Path)
    parser.add_argument("poses", nargs="+", choices=POSES)
    parser.add_argument("--cell", type=int, default=CONFIG["resolution"]["sprite_frame"])
    args = parser.parse_args()
    render_pose_strip(args.poses, args.cell).save(args.output)
