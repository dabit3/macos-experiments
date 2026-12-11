from PIL import Image

from nb_fal import CONFIG

SIZE = tuple(CONFIG["stage"])
CUT = 768
OVERLAP = 96


def context(plan, path, left=None):
    image = Image.open(plan).convert("RGB")
    if left is None:
        image.crop((0, 0, CUT + OVERLAP, SIZE[1])).save(path)
    else:
        image = image.crop((CUT - OVERLAP, 0, SIZE[0], SIZE[1]))
        neighbor = Image.open(left).convert("RGB").resize((CUT + OVERLAP, SIZE[1]), Image.Resampling.LANCZOS)
        image.paste(neighbor.crop((CUT - OVERLAP, 0, CUT + OVERLAP, SIZE[1])), (0, 0))
        image.save(path)
    return path


def stitch(left, right):
    size = (CUT + OVERLAP, SIZE[1])
    left, right = [Image.open(file).convert("RGB").resize(size, Image.Resampling.LANCZOS) for file in (left, right)]
    image = Image.new("RGB", SIZE)
    image.paste(left, (0, 0))
    mask = Image.new("L", (size[0], 1), 255)
    mask.putdata([min(255, int(255 * x / (2 * OVERLAP))) for x in range(size[0])])
    image.paste(right, (CUT - OVERLAP, 0), mask.resize(size, Image.Resampling.NEAREST))
    return image
