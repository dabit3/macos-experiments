from PIL import Image
import numpy as np

from fal_client import CONFIG


def snap(image, size, keyed=False, normals=False):
    values = np.asarray(image.convert("RGB").resize(size, Image.Resampling.BOX)).copy()
    r, g, b = values.transpose(2, 0, 1).astype(int)
    mask = (r > 145) & (b > 145) & (g < 90) & (np.abs(r-b) < 65)
    if keyed:
        values[mask] = 0
    if not normals:
        palette = Image.new("P", (1, 1))
        colors = bytes.fromhex("".join(CONFIG["palette"]))
        palette.putpalette(colors + colors[:3] * (256 - len(colors)//3))
        result = Image.fromarray(values).quantize(palette=palette, dither=Image.Dither.NONE).convert("RGB")
    else:
        result = Image.fromarray(values)
    if keyed:
        result.putalpha(Image.fromarray((~mask * 255).astype("uint8")))
    return result


def transparent_frames(image, source_alpha, rects, size, normal=False):
    atlas = Image.new("RGBA", (size[0] * len(rects), size[1]))
    for i, rect in enumerate(rects):
        frame = snap(image.crop(rect), size, not normal, normal)
        if normal:
            frame.putalpha(source_alpha.crop((i*size[0], 0, (i+1)*size[0], size[1])).getchannel("A"))
        atlas.paste(frame, (i*size[0], 0))
    return atlas
