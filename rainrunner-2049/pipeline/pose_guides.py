from PIL import Image, ImageDraw


def guide(path):
    w, h = 320, 448
    image = Image.new("RGB", (4 * w, 4 * h), "#ff00ff")
    draw = ImageDraw.Draw(image)
    for row, yaw in enumerate((-1, 1, -1, 1)):
        for column, (step, lean) in enumerate(((0, 0), (46, 12), (-43, 9), (26, 45))):
            x, y = column * w + w // 2, row * h + 386
            hip = (x, y - 137)
            chest = (x + yaw * lean, y - 230)
            head = (chest[0] + 7 * yaw, chest[1] - 50)
            for leg in (-1, 1):
                knee = (x + leg * (25 + step // 3), y - 72)
                foot = (x + leg * (30 + step), y - (20 if step * leg < -25 else 0))
                draw.line([hip, knee, foot], fill="#34445b", width=22)
                hand = (chest[0] + leg * 41, chest[1] + (48 if column < 3 else 14))
                draw.line([chest, hand], fill="#70809b", width=18)
            draw.line([hip, chest], fill="#889bb8", width=68)
            draw.ellipse((head[0] - 24, head[1] - 29, head[0] + 24, head[1] + 29), fill="#a0abc3")
    image.save(path)
    return path
