import numpy as np
from PIL import Image


def keyed(image):
    rgba = np.array(image.convert("RGBA"))
    rgb = rgba[..., :3].astype(np.float32)
    r, g, b = rgb.transpose(2, 0, 1)
    magenta = np.clip((np.minimum(r, b) - g - 12) / 62, 0, 1)
    rgba[..., 3] = np.round(rgba[..., 3] * (1 - magenta))
    rgba[..., 0] = r - magenta * (r - g)
    rgba[..., 2] = b - magenta * (b - g)
    return Image.fromarray(rgba)


def resize(path, size, out):
    image = Image.open(path).convert("RGB").resize(size, Image.Resampling.LANCZOS)
    image.save(out)
    return image


def atlas(path, cols, rows, cell, out, *, chroma=False, fit=False, boxes=None):
    image = Image.open(path).convert("RGB")
    image = keyed(image) if chroma else image
    result = Image.new(image.mode, (cols * cell, rows * cell))
    transforms = []
    for i in range(cols * rows):
        x, y = i % cols, i // cols
        box = (round(x * image.width / cols), round(y * image.height / rows),
               round((x + 1) * image.width / cols), round((y + 1) * image.height / rows))
        if boxes:
            relative, dimensions, offset = boxes[i]
            crop = image.crop(tuple(round(v * (box[2] - box[0] if j % 2 == 0 else box[3] - box[1]))
                                    + box[j % 2] for j, v in enumerate(relative)))
        else:
            crop = image.crop(box)
            inner = crop.getbbox() if fit else None
            relative = (0, 0, 1, 1)
            dimensions, offset = (cell, cell), (0, 0)
            if inner:
                relative = tuple(v / (crop.width if j % 2 == 0 else crop.height) for j, v in enumerate(inner))
                crop = crop.crop(inner)
                scale = min((cell - 12) / crop.width, (cell - 8) / crop.height)
                dimensions = (round(crop.width * scale), round(crop.height * scale))
                offset = ((cell - dimensions[0]) // 2, cell - dimensions[1] - 3)
        result.paste(crop.resize(dimensions, Image.Resampling.LANCZOS), (x * cell + offset[0], y * cell + offset[1]))
        transforms.append((relative, dimensions, offset))
    result.save(out)
    return transforms
