from PIL import Image


def chunk_guide(plan, bounds, target, previous=None):
    guide = plan.crop(bounds).resize((768, 768), Image.Resampling.NEAREST)
    if previous:
        art = Image.open(previous).convert("RGB").resize((768, 768))
        guide.paste(art.crop((672, 0, 768, 768)), (0, 0))
    guide.save(target)
    return target
