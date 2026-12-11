from PIL import Image, ImageDraw
import math


def poses(path, kind):
    width, height = (1024, 1024)
    image = Image.new("RGB", (width, height), "#ff00ff")
    draw = ImageDraw.Draw(image)
    for i in range(8):
        x, y = (i % 4) * 256 + 128, (i // 4) * 512 + 256
        angle = i * math.tau/8

        def polygon(points, col):
            draw.polygon([(x+u*math.cos(angle)-v*math.sin(angle),
                           y+(u*math.sin(angle)+v*math.cos(angle))*0.82) for u,v in points], fill=col)

        half = 48 if kind in ("Outrider", "Interceptor") else 62
        polygon([(-82,-half),(56,-half),(90,-half+14),(90,half-14),(56,half),(-82,half)], "#f16e59")
        polygon([(-52,-half+12),(25,-half+12),(44,half-12),(-54,half-12)], "#424656")
        for s in (-1,1):
            polygon([(73,s*(half-16)),(85,s*(half-16)),(86,s*(half-28)),(73,s*(half-28))], "#fff0ce")
    image.save(path)
