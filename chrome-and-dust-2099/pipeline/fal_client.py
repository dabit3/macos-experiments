import base64
import hashlib
import json
from io import BytesIO
import os
import time
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
CFG = json.loads((ROOT / "pipeline/config.json").read_text())
STYLE = ASSETS / "style/style_key.png"


def request(url, data=None):
    headers = {"Authorization": "Key " + os.environ["FAL_KEY"]}
    if data is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(data).encode()
    with urlopen(Request(url, data, headers), timeout=120) as response:
        return json.load(response)


def inline(path):
    reference = Image.open(path).convert("RGB")
    reference.thumbnail((1536, 1536))
    buffer = BytesIO()
    reference.save(buffer, format="JPEG", quality=91, subsampling=0)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def paint(output, prompt="", references=(), aspect="1:1", mode="edit"):
    inputs = (STYLE, *references) if mode != "generate" else ()
    key = hashlib.sha256(json.dumps([CFG[mode], CFG["resolution"], prompt, aspect,
        [hashlib.sha256(path.read_bytes()).hexdigest() for path in inputs]]).encode()).hexdigest()
    stamp = output.with_suffix(output.suffix + ".sha256")
    if output.exists() and stamp.exists() and stamp.read_text() == key:
        return output
    if mode == "normals":
        source = Image.open(references[0]).convert("RGB")
        strip = source.height // 6
        composite = Image.new("RGB", (source.width, source.height + strip))
        composite.paste(source)
        composite.paste(ImageOps.fit(Image.open(STYLE), (source.width, strip)), (0, source.height))
        buffer = BytesIO()
        composite.save(buffer, format="PNG")
        payload = {"image_url": "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode(),
                   "task": "surface_normals", "resolution": CFG["resolution"],
                   "prompt": "Analyze every panel independently, returning dense RGB normals. "
                             "The bottom strip is a style reference, not part of the atlas above."}
    else:
        payload = {"prompt": prompt, "resolution": CFG["resolution"],
                   "aspect_ratio": aspect, "output_format": "png", "num_images": 1}
        if mode == "edit":
            payload["image_urls"] = [inline(STYLE), *(inline(p) for p in references)]
    job = request("https://queue.fal.run/" + CFG[mode], payload)
    print(f"{output.name}: submitted {job['request_id']}", flush=True)
    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        status = request(job["status_url"])["status"]
        if status == "COMPLETED":
            result = request(job["response_url"])
            file = result["image"] if mode == "normals" else result["images"][0]
            with urlopen(file["url"], timeout=120) as response:
                data = response.read()
            if mode == "normals":
                normal = Image.open(BytesIO(data)).convert("RGB")
                cutoff = round(normal.height * source.height / composite.height)
                normal.crop((0, 0, normal.width, cutoff)).resize(source.size).save(output)
            else:
                output.write_bytes(data)
            stamp.write_text(key)
            print(f"{output.name}: downloaded", flush=True)
            return output
        time.sleep(4)
    raise TimeoutError(output.name)


if __name__ == "__main__":
    if not STYLE.exists():
        paint(STYLE, "Wide cinematic first-person view of a dusty 2099 ruined futuristic "
              "megacity, brutalist concrete high-rise canyon in a desert, a huge pale apricot "
              "sun piercing layers of amber haze, ember orange skies, deep brown-black and "
              "desaturated dark copper foreground silhouettes, sparse dim cyan lights, "
              "abandoned elevated industrial infrastructure, intricate environmental concept "
              "art, tactile digital gouache, gritty painted film grain, stark composition, "
              "keep the left foreground dark for a title overlay. No people in foreground, "
              "no hands, no gun, no writing or graphics, no lettering.", aspect="16:9",
              mode="generate")
    title = Image.open(STYLE).convert("RGB")
    title.thumbnail((1920, 1080))
    title.save(ASSETS / "processed/title.webp", quality=88)
