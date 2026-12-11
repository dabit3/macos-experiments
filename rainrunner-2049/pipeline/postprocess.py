import numpy as np
from PIL import Image


def keyed(image):
    data = np.asarray(image.convert("RGB"), dtype=np.float32)
    r, g, b = data.transpose(2, 0, 1)
    strength = np.clip((np.minimum(r, b) - g - 30) / 140, 0, 1)
    alpha = (1 - strength) ** 2
    data[:, :, 0] = r * (1 - strength) + np.minimum(r, g * 1.2) * strength
    data[:, :, 2] = b * (1 - strength) + np.minimum(b, g * 1.2) * strength
    return Image.fromarray(np.dstack([data, 255 * alpha]).astype("uint8"), "RGBA")


def atlas(sheet, normal, cols, rows, cell, height_fraction=1):
    color = Image.open(sheet).convert("RGB")
    normal = Image.open(normal).convert("RGB").resize(color.size, Image.Resampling.BILINEAR)
    w, h = color.size
    frames, normals = [Image.new("RGBA", (cols * cell, rows * cell)) for _ in range(2)]
    for y in range(rows):
        for x in range(cols):
            region = (round(x * w / cols), round(y * h * height_fraction / rows),
                      round((x + 1) * w / cols), round((y + 1) * h * height_fraction / rows))
            tile = keyed(color.crop(region))
            bounds = tile.getchannel("A").point(lambda a: 255 if a > 128 else 0).getbbox()
            if not bounds:
                continue
            tile = tile.crop(bounds)
            tile.thumbnail((cell - 8, cell - 8), Image.Resampling.LANCZOS)
            norm = normal.crop(region).crop(bounds).resize(tile.size, Image.Resampling.BILINEAR)
            norm.putalpha(tile.getchannel("A"))
            dest = (x * cell + (cell - tile.width) // 2, (y + 1) * cell - tile.height - 4)
            frames.paste(tile, dest)
            normals.paste(norm, dest)
    return frames, normals
