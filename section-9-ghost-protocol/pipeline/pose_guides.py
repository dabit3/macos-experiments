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


HERO_FLOOR = 220
HERO_V3 = {
    "run": (
        ("Right heel strike, long split stride, left elbow leading", (120, 130), (153, 207, 0.12), (85, 198, 0.76), (163, 104), (92, 116)),
        ("Right-leg weight absorption, flexed knee, left heel rises", (121, 138), (131, 213, 0), (91, 187, 0.98), (156, 111), (102, 122)),
        ("Left knee drives forward in passing stride, right toe bears weight", (123, 126), (108, 208, 0.60), (145, 176, -0.12), (113, 111), (155, 104)),
        ("Right toe pushes off behind, left foot reaches forward", (124, 123), (85, 201, 0.96), (151, 185, 0.05), (98, 113), (167, 96)),
        ("Left heel strike, long split stride, right elbow leading", (120, 130), (85, 198, 0.76), (153, 207, 0.12), (92, 116), (163, 104)),
        ("Left-leg weight absorption, flexed knee, right heel rises", (121, 138), (91, 187, 0.98), (131, 213, 0), (102, 122), (156, 111)),
        ("Right knee drives forward in passing stride, left toe bears weight", (123, 126), (145, 176, -0.12), (108, 208, 0.60), (155, 104), (113, 111)),
        ("Left toe pushes off behind, right foot reaches forward", (124, 123), (151, 185, 0.05), (85, 201, 0.96), (167, 96), (98, 113)),
    ),
    "idle": (
        ("Guard ready: weight over back leg, head looking right", (119, 132), (106, 213, 0), (144, 213, 0), (137, 112), (154, 107)),
        ("Inhale: chest expands a little, boots unchanged", (120, 130), (106, 213, 0), (144, 213, 0), (138, 110), (154, 106)),
        ("Top of the breath: shoulders rise slightly, boots unchanged", (121, 129), (106, 213, 0), (144, 213, 0), (140, 110), (156, 106)),
        ("Exhale: settle toward the starting silhouette, boots unchanged", (120, 131), (106, 213, 0), (144, 213, 0), (138, 111), (155, 107)),
    ),
    "jump": (
        ("Takeoff: compressed knees and arms driving forward", (121, 143), (106, 213, 0), (144, 210, 0.35), (149, 111), (157, 100)),
        ("Ascending: knees tuck, one thigh high and the other trailing", (120, 122), (102, 175, 0.60), (153, 157, 0.05), (112, 94), (160, 84)),
        ("Vault: lead hand reaches forward, rear boot kicks back", (124, 123), (79, 174, 0.78), (149, 156, 0.15), (163, 85), (188, 104)),
        ("Descent: legs extend below hips, arms spread to balance", (123, 130), (110, 205, 0.40), (147, 202, 0.20), (99, 104), (163, 91)),
    ),
    "attack": (
        ("Katana wind-up, sword drawn back behind shoulder", (116, 137), (91, 213, 0), (145, 213, 0), (106, 99), (93, 78)),
        ("Katana horizontal cleave, hips drive forward into cut", (129, 139), (93, 211, 0.1), (163, 213, 0), (155, 107), (173, 104)),
        ("Katana follow-through, blade sweeps low across the body", (125, 140), (95, 213, 0), (158, 213, 0), (150, 125), (162, 128)),
        ("Katana recovery to a low ready stance", (121, 134), (103, 213, 0), (148, 213, 0), (135, 112), (149, 127)),
        ("SMG aim with both hands, braced split stance", (119, 138), (95, 213, 0), (148, 213, 0), (150, 93), (169, 93)),
        ("SMG recoil, foregrip and barrel tip lift slightly", (118, 138), (95, 213, 0), (148, 213, 0), (146, 91), (166, 88)),
        ("SMG controlled burst, return to sight line", (120, 137), (95, 213, 0), (148, 213, 0), (152, 92), (171, 92)),
        ("SMG settles while still braced and facing right", (119, 138), (95, 213, 0), (148, 213, 0), (149, 94), (167, 94)),
    ),
}


def hero_joint(start, end, upper, lower, bend):
    dx, dy = end[0] - start[0], end[1] - start[1]
    distance = math.hypot(dx, dy)
    ux, uy = (dx / distance, dy / distance) if distance else (0, 1)
    length = min(upper + lower - 0.5, max(abs(upper - lower) + 0.5, distance))
    base = (upper ** 2 - lower ** 2 + length ** 2) / (2 * length)
    offset = math.sqrt(max(0, upper ** 2 - base ** 2)) * bend
    return ((start[0] + ux * base + uy * offset, start[1] + uy * base - ux * offset),
            (start[0] + ux * length, start[1] + uy * length))


def hero_v3_grid(action, *, key="#FF00FF", cell_width=256):
    frames = HERO_V3[action]
    size = 256
    image = Image.new("RGB", (cell_width * 4, size * (len(frames) // 4)), key)
    for index, (_, hip, near, far, hand_far, hand_near) in enumerate(frames):
        tile = Image.new("RGB", (size, size), key)
        draw = ImageDraw.Draw(tile)
        draw.line((35, HERO_FLOOR + 2, 221, HERO_FLOOR + 2), fill="#945d95", width=1)
        lean = 15 if action == "run" else 9 if action != "idle" else 4
        shoulder = hip[0] + lean, hip[1] - 49
        head = shoulder[0] + 4, shoulder[1] - 23

        def leg(foot, color):
            knee, ankle = hero_joint(hip, foot[:2], 46, 43, 1)
            toe = ankle[0] + 15 * math.cos(foot[2]), ankle[1] + 15 * math.sin(foot[2])
            draw.line([hip, knee, ankle], fill=color, width=13, joint="curve")
            draw.line([ankle, toe], fill=color, width=9)

        def arm(hand, color):
            elbow, wrist = hero_joint(shoulder, hand, 27, 26, -1)
            draw.line([shoulder, elbow, wrist], fill=color, width=10, joint="curve")
            draw.ellipse((wrist[0]-5, wrist[1]-5, wrist[0]+5, wrist[1]+5), fill=color)
            return wrist

        leg(far, "#555b75")
        arm(hand_far, "#555b75")
        leg(near, "#192e40")
        draw.polygon([(shoulder[0] - 13, shoulder[1] - 5), (shoulder[0] + 11, shoulder[1] - 4),
                      (hip[0] + 11, hip[1] + 3), (hip[0] - 12, hip[1] + 1)], fill="#223a4b")
        draw.line([hip, shoulder, head], fill="#223a4b", width=11)
        draw.ellipse((head[0]-13, head[1]-16, head[0]+12, head[1]+13), fill="#192e40")
        draw.line((head[0] + 2, head[1] - 3, head[0] + 13, head[1] - 3), fill="#8cefe7", width=3)
        wrist = arm(hand_near, "#192e40")
        if action == "attack" and index < 4:
            end = ((52, 59), (232, 99), (209, 158), (199, 142))[index]
            draw.line([wrist, end], fill="#c3f8ff", width=4)
        elif action == "attack":
            recoil = -7 if index == 5 else 0
            draw.polygon([(wrist[0]-4, wrist[1]+2), (wrist[0]+45, wrist[1]+recoil),
                          (wrist[0]+45, wrist[1]+recoil-8), (wrist[0]-4, wrist[1]-9)], fill="#3d566e")
        trim = (size - cell_width) // 2
        image.paste(tile.crop((trim, 0, trim + cell_width, size)),
                    (index % 4 * cell_width, index // 4 * size))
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
