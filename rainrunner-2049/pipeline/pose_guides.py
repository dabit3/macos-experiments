from math import cos, pi, sin

from PIL import Image, ImageDraw


MOTION = (
    ("idle", ("neutral stance", "inhale", "exhale", "pivot with planted feet")),
    ("stride-a", ("left heel contact", "left weight down", "left toe passing", "left toe push-off")),
    ("stride-b", ("right heel contact", "right weight down", "right toe passing", "right toe push-off")),
    ("fire", ("raise weapon", "fire and snap back", "recover shoulder", "settle to aim")),
    ("react", ("hit flinch", "hit recovery", "dash push-off", "dash stretched")),
    ("fall", ("knees buckle", "falling to side", "shoulder drops to ground", "motionless on ground")),
)


def motion_guide(path, group, actor):
    w, h = 264, 320
    image = Image.new("RGB", (4 * w, 4 * h), "#ff00ff")
    draw = ImageDraw.Draw(image)
    for row, yaw in enumerate((-1, 1, -1, 1)):
        for frame in range(4):
            gait = group.startswith("stride")
            phase = (frame + (4 if group == "stride-b" else 0)) * pi / 4
            x, y = frame * w + w // 2, row * h + 281
            scale = 1.18 if actor == "stalker" else .76 if actor == "warden" else 1
            bob = (0, 6, 0, -5)[frame] if gait else (0, -3, 2, 0)[frame]
            lean = {"idle": (0, 2, -2, 16), "fire": (10, -19, -9, 3),
                    "react": (-25, -13, 24, 42), "fall": (-14, -36, -64, -82)}.get(group, (14, 16, 20, 18))[frame]
            collapse = (8, 29, 61, 99)[frame] if group == "fall" else 0
            hip = (x, y - 87 + bob + collapse * .67)
            chest = (x + yaw * lean, y - 158 + bob + collapse * 1.29)
            head = (chest[0] + yaw * 8, chest[1] - max(5, 36 - collapse * .35))
            for leg in (-1, 1):
                reach = leg * cos(phase) * 41 * scale if gait else (14 * leg + max(lean, 0) * -.35)
                lift = max(0, leg * sin(phase)) * 39 * scale if gait else (24 if group == "react" and frame >= 2 else 0)
                ankle = (x + yaw * reach + leg * 10, y - lift)
                knee = (x + yaw * reach * .58 + leg * 12, (hip[1] + ankle[1]) / 2 - lift * .17)
                draw.line([hip, knee, ankle], fill="#354963", width=19 if actor == "warden" else 14)
                draw.line([ankle, (ankle[0] + yaw * 11, ankle[1])], fill="#526781", width=10)
                extension = 54 if group == "fire" else 43 if actor == "stalker" and gait else 16
                hand = (chest[0] + yaw * extension + leg * 13, chest[1] + (7 if group == "fire" else 44 + leg * cos(phase) * 10))
                draw.line([chest, hand], fill="#71819c", width=15)
            breadth = 54 if actor == "warden" else 33 if actor == "stalker" else 42
            draw.line([hip, chest], fill="#889bb8", width=breadth)
            draw.ellipse((head[0] - 16, head[1] - 18, head[0] + 16, head[1] + 18), fill="#a0abc3")
            if row < 2:
                draw.rectangle((head[0] + yaw * 6 - 4, head[1] - 3, head[0] + yaw * 6 + 4, head[1] + 2),
                               fill="#e9c18a")
    image.save(path)
    return path
