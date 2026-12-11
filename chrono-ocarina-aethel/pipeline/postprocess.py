import numpy as np
from PIL import Image


def resize(source, target, size):
    Image.open(source).convert("RGB").resize(size, Image.Resampling.LANCZOS).save(target)


def atlas(source, normal, target, target_normal, columns, rows, size=128):
    diffuse = Image.open(source).convert("RGB")
    normals = Image.open(normal).convert("RGB").resize(diffuse.size, Image.Resampling.LANCZOS)
    base = Image.new("RGBA", (columns * size, (1 << (rows-1).bit_length()) * size))
    light = Image.new("RGB", base.size, "#8080ff")
    for y in range(rows):
        for x in range(columns):
            box = (x * diffuse.width // columns, y * diffuse.height // rows,
                   (x + 1) * diffuse.width // columns, (y + 1) * diffuse.height // rows)
            pixels = np.array(diffuse.crop(box), dtype=np.float32)
            r, g, b = pixels.transpose(2, 0, 1)
            key = np.minimum(r, b) - g
            alpha = 1 - np.clip((key - 37) / 115, 0, 1)
            pixels[:, :, 0] -= (1 - alpha) * np.maximum(0, r - g)
            pixels[:, :, 2] -= (1 - alpha) * np.maximum(0, b - g)
            cell = Image.fromarray(np.dstack((pixels, alpha * 255)).astype("uint8"), "RGBA")
            offset = (x * size, y * size)
            base.paste(cell.resize((size, size), Image.Resampling.LANCZOS), offset)
            light.paste(normals.crop(box).resize((size, size), Image.Resampling.LANCZOS), offset)
    base.save(target)
    light.save(target_normal)
