import base64
import json
import os
import time
from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())


def ref(path, style_ref=False):
    if not style_ref:
        return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()
    buffer = BytesIO()
    with Image.open(path) as image:
        image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
        image.convert("RGB").save(buffer, "JPEG", quality=90)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def request(url, payload=None, auth=False):
    headers = {"Content-Type": "application/json"}
    if auth:
        headers["Authorization"] = "Key " + os.environ["FAL_KEY"]
    with urlopen(Request(url, None if payload is None else json.dumps(payload).encode(), headers), timeout=120) as response:
        return response.read()


def render(kind, path, prompt, refs=(), aspect="auto"):
    if path.exists():
        return path
    payload = dict(prompt=prompt, aspect_ratio=aspect, resolution=CONFIG["resolution"], seed=CONFIG["seed"])
    if kind == "normal":
        payload.update(image_url=ref(refs[0]), task="surface_normals")
    else:
        payload.update(output_format="png")
        if refs:
            payload.update(image_urls=[ref(image, index == 0) for index, image in enumerate(refs)])
    endpoint = CONFIG["endpoints"][kind]
    job = json.loads(request("https://queue.fal.run/" + endpoint, payload, auth=True))
    print(f"{path.name}: {endpoint} {job['request_id']}", flush=True)
    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        status = json.loads(request(job["status_url"], auth=True))
        if status["status"] == "COMPLETED":
            result = json.loads(request(job["response_url"], auth=True))
            output = (result["image"] if kind == "normal" else result["images"][0])["url"]
            data = base64.b64decode(output.split(",", 1)[1]) if output.startswith("data:") else request(output)
            with Image.open(BytesIO(data)) as image:
                image.save(path)
            return path
        time.sleep(4)
    raise TimeoutError(path.name)


def style():
    return render("generate", ASSETS / "style/style_key.png", """
Hand-painted key art for an original 2.5D sci-fi exosuit tactical shooter called Orbital Ring: Elysium Break.
An aerial three-quarter view, camera high above a lone weathered amber-armored industrial exosuit with turquoise circuitry,
standing on an immense abandoned ring freight and hospital complex. Sun-bleached iron oxide scrapyard and open
landing deck at left, sleek ivory ceramic and gold sterile orbital trauma ward at right. A black ring arc and
pale planet in distant sky at upper right. Refined painterly high-definition game concept art, fine large material shapes,
soft directional sunlight from upper left, atmospheric ochre dust and blue shadows, magenta security alarm pinlights,
cool aqua medical lights. Wide cinematic landscape. No words, typography, HUD, branding, margins, panels, or borders.
""", aspect="16:9")


if __name__ == "__main__":
    style()
