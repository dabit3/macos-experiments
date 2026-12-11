import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

ACTIONS = {
    "idle": (6, 1.2, True),
    "walk": (8, 0.8, True),
    "run": (8, 0.6, True),
    "dash": (6, 0.35, False),
    "jump": (8, 0.65, False),
    "vault": (8, 0.6, False),
    "slash": (8, 0.45, False),
    "shoot": (6, 0.33, False),
    "hit": (6, 0.32, False),
    "death": (8, 0.8, False),
}
CELL = (160, 152)
FLOOR = 132


def pose(action, t):
    phase = t * math.tau
    x, y, lean = 80, 91, 4
    feet = [(70, FLOOR), (91, FLOOR)]
    hands = [(-13, 20), (15, 20)]
    airborne = False
    if action == "idle":
        y += math.sin(phase) * 2
    elif action in {"walk", "run"}:
        stride = 27 if action == "run" else 17
        y += abs(math.sin(phase)) * 3
        lean = 12 if action == "run" else 5
        feet = [(x + stride * math.cos(a), FLOOR - 15 * max(0, math.sin(a)))
                for a in (phase, phase + math.pi)]
        hands = [(10 + d * stride * 0.65 * math.cos(phase), 14) for d in (1, -1)]
    elif action == "dash":
        y += 11 * math.sin(math.pi * t)
        lean = 9 + 23 * math.sin(math.pi * t)
        feet = [(64, FLOOR), (92 - 18 * math.sin(math.pi * t), FLOOR - 11 * t)]
        hands = [(-19, 9), (7, 17)]
    elif action in {"jump", "vault"}:
        lift = math.sin(math.pi * t)
        y -= 37 * lift
        lean = 5 + 18 * lift
        feet = [(70 + 24 * lift, FLOOR - 49 * lift), (91 - 20 * lift, FLOOR - 41 * lift)]
        hands = [(-16, 8 - 18 * lift), (20 + 9 * lift, 12 - 29 * lift)]
        airborne = lift > 0.01
        if action == "vault" and 0.24 <= t <= 0.58:
            hands[1] = (122 - x - lean, 64 - (y - 30))
    elif action == "slash":
        sweep = max(0, min(1, (t - 0.18) / 0.5))
        angle = -2.7 + 3.1 * sweep
        lean = 6 + 10 * sweep
        feet = [(62, FLOOR), (105, FLOOR)]
        hands[1] = (27 * math.cos(angle), 27 * math.sin(angle))
    elif action == "shoot":
        recoil = max(0, 1 - abs(t - 0.2) * 6)
        lean = 11 - 8 * recoil
        feet = [(65, FLOOR), (101, FLOOR)]
        hands = [(18, 4 - 5 * recoil), (31, 2 - 7 * recoil)]
    elif action == "hit":
        recoil = math.sin(math.pi * t)
        lean = 3 - 24 * recoil
        y += 9 * recoil
        hands = [(-19, 3), (19, -4)]
    elif action == "death":
        fall = t * t * (3 - 2 * t)
        x += 14 * fall
        y += 30 * fall
        lean = 4 - 54 * fall
        feet = [(97 + 29 * fall, FLOOR), (92 + 24 * fall, FLOOR - 3 * fall)]
        hands = [(-14, 17 - 11 * fall), (13, 13 - 5 * fall)]
    shoulder = (x + lean, y - 30 + (29 * t if action == "death" else 0))
    head = (shoulder[0] + 3, shoulder[1] - 13 + (9 * t if action == "death" else 0))
    hip = (x, y)
    arms = [(shoulder[0] + dx, shoulder[1] + dy) for dx, dy in hands]
    return hip, shoulder, head, arms, feet, airborne


def strip(action, count, *, facing="right", scale=1):
    if action not in ACTIONS or count < 2 or facing not in {"left", "right"} or scale < 1:
        raise ValueError("Use a known action, at least two frames, and positive integer scale")
    width, height = CELL
    duration, loop = ACTIONS[action][1:]
    image = Image.new("RGB", (width * count * scale, height * scale), "#dce3e9")
    draw = ImageDraw.Draw(image)
    frames = []
    for index in range(count):
        hip, shoulder, head, arms, feet, airborne = pose(action, index / (count if loop else count - 1))

        def point(p):
            x, y = p
            if facing == "left":
                x = width - x
            return (round((x + width * index) * scale), round(y * scale))

        def line(points, fill, stroke):
            draw.line([point(p) for p in points], fill=fill, width=stroke * scale, joint="curve")

        def circle(p, r, fill):
            x, y = point(p)
            r *= scale
            draw.ellipse((x - r, y - r, x + r, y + r), fill=fill)

        line([(12, FLOOR + 3), (width - 12, FLOOR + 3)], "#a6b4c0", 1)
        if action == "vault":
            line([(124, 63), (124, FLOOR)], "#a6b4c0", 2)
        for side, (hand, foot) in enumerate(zip(arms, feet)):
            color = "#607284" if side == 0 else "#263340"
            knee = ((hip[0] + foot[0]) / 2 + 8, (hip[1] + foot[1]) / 2)
            elbow = ((shoulder[0] + hand[0]) / 2 - 5, (shoulder[1] + hand[1]) / 2 + 5)
            line([hip, knee, foot], color, 9)
            line([foot, (foot[0] + 7, foot[1])], color, 5)
            line([shoulder, elbow, hand], color, 6)
            circle(knee, 4, color)
            circle(hand, 3, color)
        line([hip, shoulder], "#263340", 13)
        line([shoulder, head], "#263340", 5)
        circle(head, 8, "#263340")
        circle((head[0] + 5, head[1] - 1), 2, "#dce3e9")
        if action in {"slash", "shoot"}:
            hand = arms[1]
            angle = -2.7 + 3.1 * max(0, min(1, (index / (count - 1) - 0.18) / 0.5))
            end = ((hand[0] + 32 * math.cos(angle), hand[1] + 32 * math.sin(angle))
                   if action == "slash" else (hand[0] + 15, hand[1]))
            line([hand, end], "#607284", 3 if action == "slash" else 6)
        draw.text(point((9 if facing == "right" else width - 9, 9)), str(index + 1), fill="#46586a")
        frames.append({"index": index, "duration_ms": round(duration * 1000 / count, 3),
                       "airborne": airborne, "floor_y": FLOOR * scale})
    return image, frames


def machine_guide(rig, frame):
    image = Image.new("RGB", CELL, "#dce3e9")
    draw = ImageDraw.Draw(image)
    dark, steel = "#263340", "#607284"
    if rig == "drone":
        y = (71, 63, 68, 75)[frame]
        draw.polygon([(27, y-8), (53, y-23), (101, y-20), (132, y+2),
                      (114, y+17), (48, y+19), (23, y+6)], fill=dark)
        draw.rounded_rectangle((35, y+9, 101, y+23), radius=3, fill=steel)
        eye = (109, 113, 101, 106)[frame]
        draw.ellipse((eye-7, y-7, eye+7, y+7), fill="#dce3e9")
        for x in (45, 65, 85):
            draw.line((x, y+25, x-4, y+39), fill=steel, width=2)
    elif rig == "turret":
        aim = (86, 72, 77, 102)[frame]
        draw.rounded_rectangle((39, 117, 111, 131), radius=3, fill=dark)
        draw.polygon([(55, 119), (61, 89), (86, 88), (94, 120)], fill=steel)
        draw.rounded_rectangle((34, 66, 100, 105), radius=5, fill=dark)
        draw.line((83, 83, 129, aim), fill=dark, width=11)
        draw.ellipse((72, 76, 87, 91), fill="#dce3e9" if frame != 3 else steel)
        draw.line((15, FLOOR+3, 145, FLOOR+3), fill="#a6b4c0")
    else:
        raise ValueError(f"Unknown mechanical rig: {rig}")
    return image


def sprite_grid(frames, columns, *, cell_size=(252, 252)):
    if not frames or columns < 1 or len(frames) % columns:
        raise ValueError("Pose frames must fill a nonempty rectangular grid")
    width, height = cell_size
    image = Image.new("RGB", (columns * width, len(frames) // columns * height), "#dce3e9")
    draw = ImageDraw.Draw(image)
    for index, (action, count, frame) in enumerate(frames):
        if not 0 <= frame < count:
            raise ValueError(f"Invalid pose frame {frame} of {count}")
        if action in ACTIONS:
            poses, _ = strip(action, count, scale=2)
            w, h = (value * 2 for value in CELL)
            cell = poses.crop((frame * w, 0, (frame + 1) * w, h))
            ImageDraw.Draw(cell).rectangle((0, 0, 52, 34), fill="#dce3e9")
        else:
            cell = machine_guide(action, frame)
        x, y = (index % columns) * width, (index // columns) * height
        image.paste(cell.resize(cell_size, Image.Resampling.LANCZOS), (x, y))
        draw.rectangle((x, y, x + width - 1, y + height - 1), outline="#a6b4c0")
        draw.text((x + 8, y + 8), str(index + 1), fill="#263340")
    return image


def main():
    parser = argparse.ArgumentParser(description="Draw a numbered side-view mannequin pose strip.")
    parser.add_argument("action", choices=ACTIONS)
    parser.add_argument("output", type=Path)
    parser.add_argument("--frames", type=int)
    parser.add_argument("--scale", type=int, default=2)
    parser.add_argument("--facing", choices=("left", "right"), default="right")
    args = parser.parse_args()
    count = ACTIONS[args.action][0] if args.frames is None else args.frames
    image, frames = strip(args.action, count, facing=args.facing, scale=args.scale)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    image.save(args.output, format="PNG")
    metadata = {"action": args.action, "facing": args.facing, "columns": count,
                "frame_size": [size * args.scale for size in CELL], "frames": frames}
    args.output.with_suffix(".json").write_text(json.dumps(metadata, indent=2) + "\n")


if __name__ == "__main__":
    main()
