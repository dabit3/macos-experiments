import math

from PIL import Image, ImageDraw


def guide(path, row):
    image = Image.new("RGB", (1024, 256), "#ff00ff")
    draw = ImageDraw.Draw(image)
    for frame, angle in enumerate((0, math.pi / 2, math.pi, 3 * math.pi / 2)):
        x = 128 + frame * 256
        swing = math.sin(angle) * 25
        lift = abs(swing) * .43
        draw.line((x - 14, 145, x - 23 + swing, 195 - lift), "#384658", width=17)
        draw.line((x + 14, 145, x + 23 - swing, 195 - lift), "#52647c", width=17)
        draw.ellipse((x - 53, 69, x + 53, 146), fill="#65768c")
        draw.ellipse((x - 21, 50, x + 25, 97), fill="#a5b6c3")
        draw.line((x + 28, 94, x + 54, 123 - swing, x + 75, 114 - swing), "#263746", width=17)
        if row == 1:
            draw.ellipse((x - 39, 159, x + 39, 177), fill="#6d9eb5")
    image.save(path)
