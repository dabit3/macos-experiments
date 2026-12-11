from PIL import Image


def guide(plan, x, columns, output, completed=None):
    left = max(0, x - 2)
    patch = plan.crop((left, 0, min(plan.width, x + columns + 2), plan.height))
    patch = patch.resize((1024, 1024), Image.Resampling.NEAREST)
    if completed:
        with Image.open(completed) as previous:
            strip = previous.crop((round(previous.width * .84), 0, previous.width, previous.height))
            patch.paste(strip.resize((164, 1024), Image.Resampling.LANCZOS), (0, 0))
    patch.save(output)
