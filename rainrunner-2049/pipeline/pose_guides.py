from PIL import Image, ImageDraw


POSES = (
    ("idle", "idle breathing", "run left contact", "run right contact"),
    ("shoot aim", "shoot recoil", "hit recoil", "death fallen"),
)


def guide(path, action=False):
    w, h = 320, 448
    image = Image.new("RGB", (4 * w, 4 * h), "#ff00ff")
    draw = ImageDraw.Draw(image)
    for row, yaw in enumerate((-1, 1, -1, 1)):
        poses = ((16, 24), (19, -12), (28, -38), (58, -95)) if action else (
            (0, 0), (7, 5), (46, 22), (-43, 22),
        )
        for column, (step, lean) in enumerate(poses):
            x, y = column * w + w // 2, row * h + 386
            fallen = action and column == 3
            hip = (x, y - (25 if fallen else 137))
            chest = (x + yaw * lean, y - (46 if fallen else 230))
            head = (chest[0] + (28 if fallen else 7) * yaw * (-1 if fallen else 1),
                    chest[1] - (3 if fallen else 50))
            for leg in (-1, 1):
                knee = (x + leg * (25 + step // 3), y - (12 if fallen else 72))
                foot = (x + leg * (30 + step), y - (20 if step * leg < -25 else 0))
                draw.line([hip, knee, foot], fill="#34445b", width=22)
                hand = (chest[0] + (yaw * (82 + leg * 15) if action and column < 2 else leg * 41),
                        chest[1] + (8 if action and column < 2 else 48))
                draw.line([chest, hand], fill="#70809b", width=18)
            draw.line([hip, chest], fill="#889bb8", width=68)
            draw.ellipse((head[0] - 24, head[1] - 29, head[0] + 24, head[1] + 29), fill="#a0abc3")
            if row < 2:
                vx = head[0] + yaw * 14
                draw.rectangle((vx - 5, head[1] - 4, vx + 5, head[1] + 4), fill="#e9c18a")
    image.save(path)
    return path
