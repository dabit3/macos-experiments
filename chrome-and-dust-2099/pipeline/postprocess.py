import numpy as np
from PIL import Image

from fal_client import CFG


def key(image):
    rgb = np.asarray(image.convert("RGB")).astype(np.float32)
    channel_key = np.asarray(CFG["key_rgb"])
    r, g, b = rgb.transpose(2, 0, 1)
    magenta = np.minimum(r, b) - g
    distance = np.linalg.norm(rgb - channel_key, axis=2)
    alpha = np.clip((distance - 55) / 105, 0, 1)
    alpha *= 1 - np.clip((magenta - 40) / 100, 0, 1)
    rgb[:, :, 0] = np.minimum(r, g + 80)
    rgb[:, :, 2] = np.minimum(b, g + 80)
    return Image.fromarray(np.dstack((rgb, alpha * 255)).astype("uint8"))


def grid(image, cols, rows, width, height, mapper=lambda tile: tile):
    atlas = Image.new("RGBA", (cols * width, rows * height))
    for y in range(rows):
        for x in range(cols):
            box = (round(x * image.width / cols), round(y * image.height / rows),
                   round((x + 1) * image.width / cols), round((y + 1) * image.height / rows))
            tile = mapper(image.crop(box)).resize((width, height), Image.Resampling.LANCZOS)
            atlas.paste(tile, (x * width, y * height))
    return atlas
