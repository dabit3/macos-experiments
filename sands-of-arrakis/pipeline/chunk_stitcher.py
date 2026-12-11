from pathlib import Path

from PIL import Image, ImageDraw


def chunk_boxes(size, overlap):
    if size % 2 or not 0 < overlap < size // 2:
        raise ValueError("Expected an even square map and overlap smaller than half its side")
    half = size // 2
    return {
        (x, y): (x * (half - overlap), y * (half - overlap),
                 half + overlap + x * (half - overlap), half + overlap + y * (half - overlap))
        for y in range(2) for x in range(2)
    }


def conditioned_chunk(plan, tile, boxes, finished):
    box = boxes[tile]
    base = plan.crop(box)
    mask = Image.new("L", base.size, 255)
    draw = ImageDraw.Draw(mask)
    for neighbor, painted in finished.items():
        if sum(abs(a - b) for a, b in zip(neighbor, tile)) != 1:
            continue
        nbox = boxes[neighbor]
        left, top = max(box[0], nbox[0]), max(box[1], nbox[1])
        right, bottom = min(box[2], nbox[2]), min(box[3], nbox[3])
        strip = painted.crop((left - nbox[0], top - nbox[1], right - nbox[0], bottom - nbox[1]))
        x, y = left - box[0], top - box[1]
        base.paste(strip, (x, y))
        draw.rectangle((x, y, right - box[0] - 1, bottom - box[1] - 1), fill=0)
    return base, mask


def preserve_neighbors(painted, base, mask):
    return Image.composite(painted.convert("RGB").resize(base.size, Image.Resampling.LANCZOS),
                           base, mask)


def stitch(size, boxes, finished):
    if finished.keys() != boxes.keys():
        raise ValueError("All four finished tiles are required")
    result = Image.new("RGB", (size, size))
    for tile, image in finished.items():
        box = boxes[tile]
        if image.size != (box[2] - box[0], box[3] - box[1]):
            raise ValueError(f"Wrong dimensions for tile {tile}: {image.size}")
        result.paste(image, box[:2])
    return result
