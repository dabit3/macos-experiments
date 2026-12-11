from PIL import Image, ImageDraw


def motion_guide(path):
    image = Image.new("RGB", (1024, 1024), "#ff00ff")
    draw = ImageDraw.Draw(image)
    poses = [
        (0, 0, 0, 0, 0), (-2, -24, 23, 0, 17), (-5, -15, 16, 0, 27), (1, 3, 6, 0, 31),
        (5, 22, -18, 0, 20), (3, 24, -23, 17, 0), (5, 16, -15, 27, 0), (-1, -6, -3, 31, 0),
        (-5, -18, 22, 20, 0), (-14, -6, 16, 0, 0), (10, -12, 16, 0, 0), (6, -14, 14, 0, 0),
        (-8, -15, 18, 0, 0), (-21, -16, 25, 0, 0), (-33, -22, 20, 9, 0), (-49, -20, 24, 17, 0),
    ]
    for i, (lean, a, b, lift_a, lift_b) in enumerate(poses):
        x, y = (i % 4) * 256 + 128, (i // 4) * 256
        down = (i - 12) * 22 if i >= 12 else (4 if i in (2, 6) else 0)
        head, shoulder, hip = (x + lean, y + 52 + down), (x + lean, y + 84 + down), (x, y + 142 + down // 2)
        for side, step, lift, color in ((-1, a, lift_a, "#d4dde0"), (1, b, lift_b, "#bdc4c4")):
            foot = (x + side * 13 + step, y + 224 - lift)
            draw.line([(x + side * 11, hip[1]), (foot[0] - side * lift // 2, y + 183 - lift // 2), foot],
                      fill=color, width=18, joint="curve")
        draw.line([hip, shoulder], fill="#7ca2a8", width=43)
        hx, hy = head
        draw.ellipse((hx - 18, hy - 20, hx + 18, hy + 18), fill="#e0e7e7")
        aiming = 10 <= i <= 12
        sx, sy = shoulder
        draw.line([(sx - 23, sy), (sx - 37, sy + 31), (sx - 10, sy + (12 if aiming else 26))],
                  fill="#d4dde0", width=15)
        draw.line([(sx + 22, sy), (sx + 34, sy + 26), (sx + 6, sy + (10 if aiming else 26))],
                  fill="#bdc4c4", width=15)
        draw.line([(sx - 17, sy + (8 if aiming else 26)), (sx + 23, sy + (8 if aiming else 43))],
                  fill="#453d52", width=12)
    image.save(path)


def render(path):
    image = Image.new("RGB", (1024, 1024), "#ff00ff")
    draw = ImageDraw.Draw(image)
    stride = [(0, 0), (-26, 24), (26, -24), (0, 0)]
    for j in range(4):
        for i, (f, b) in enumerate(stride):
            x, y = i * 256 + 128, j * 256 + 34
            draw.ellipse((x - 19, y, x + 19, y + 38), fill="#e0e7e7")
            hit = -12 if i == 3 else 0
            draw.line([(x + hit, y + 46), (x, y + 107)], fill="#7ca2a8", width=47)
            draw.line([(x - 13, y + 102), (x - 20 + f, y + 138),
                       (x - 21 + f, y + 180)], fill="#d4dde0", width=18)
            draw.line([(x + 13, y + 102), (x + 20 + b, y + 138),
                       (x + 21 + b, y + 180)], fill="#bdc4c4", width=18)
            draw.line([(x - 24, y + 50), (x - 38 - f // 2, y + 88)], fill="#d4dde0", width=17)
            draw.line([(x + 24, y + 50), (x + 42 + f // 2, y + (55 if i == 3 else 91))],
                      fill="#bdc4c4", width=17)
    image.save(path)
