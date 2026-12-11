import numpy as np
from PIL import Image


def grid(image, columns, rows):
    for row in range(rows):
        for col in range(columns):
            yield image.crop((round(image.width * col / columns), round(image.height * row / rows),
                              round(image.width * (col + 1) / columns), round(image.height * (row + 1) / rows)))


def key(image):
    rgb = np.asarray(image.convert("RGB")).astype("float32")
    r, g, b = rgb.transpose(2, 0, 1)
    excess = (np.minimum(r, b) - g).clip(0)
    likeness = ((excess - 50) / 105).clip(0, 1) * (1 - (abs(r - b) - 40).clip(0, 60) / 60)
    for channel in (0, 2):
        rgb[:, :, channel] = np.maximum(g, rgb[:, :, channel] - excess * likeness)
    return Image.fromarray(np.dstack((rgb, (1 - likeness) * 255)).clip(0, 255).astype("uint8"))


def pack(sheets, normal_sheets, atlas, normals):
    texture = Image.new("RGBA", (512, 512))
    normal = Image.new("RGB", texture.size, (128, 128, 255))
    for row, (image_path, normal_path) in enumerate(zip(sheets, normal_sheets)):
        with Image.open(image_path) as image, Image.open(normal_path) as normal_image:
            for col, (cell, normal_cell) in enumerate(zip(grid(image, 4, 1), grid(normal_image, 4, 1))):
                origin = (col * 128, row * 128)
                texture.paste(key(cell).resize((128, 128), Image.Resampling.LANCZOS), origin)
                normal.paste(normal_cell.resize((128, 128), Image.Resampling.LANCZOS), origin)
    texture.save(atlas, "WEBP", quality=92)
    normal.save(normals, "WEBP", quality=94)
