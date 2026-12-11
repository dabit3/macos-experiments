from PIL import Image, ImageDraw


def poses(path):
    image = Image.new("RGB", (640, 640), "#ff00ff")
    draw = ImageDraw.Draw(image)
    for i, stride in enumerate([-23, -9, 23, 9]):
        x, y = 160 + i % 2 * 320, 250 + i // 2 * 320
        bob = abs(stride) // 4
        draw.ellipse((x - 22, y - 153 - bob, x + 22, y - 112 - bob), fill="#f2c277")
        draw.line([(x, y - 107 - bob), (x, y - 54)], fill="#878a81", width=37)
        for side in (-1, 1):
            draw.line([(x + 11 * side, y - 60), (x + stride * side, y - 33), (x + stride * side, y)], fill="#604e43", width=16)
            draw.line([(x + 14 * side, y - 107), (x + 24 * side, y - 80), (x - stride * side, y - 74)], fill="#c99e61", width=12)
    image.save(path)
    return path
