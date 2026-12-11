from PIL import Image, ImageDraw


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
