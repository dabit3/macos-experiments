import base64
import hashlib
import json
import os
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())


def data_url(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def call(model, payload, output):
    cache_stamp = output.with_suffix(".sha256") if model == "normals" else None
    source_hash = hashlib.sha256(payload["image_url"].encode()).hexdigest() if cache_stamp else None
    if output.exists() and (cache_stamp is None or
                            cache_stamp.exists() and cache_stamp.read_text().strip() == source_hash):
        return
    headers = {"Authorization": "Key " + os.environ["FAL_KEY"]}

    def checked(response):
        if not response.ok:
            raise RuntimeError(f"{model}: HTTP {response.status_code}: {response.text}")
        return response.json()

    job = checked(requests.post("https://queue.fal.run/" + CONFIG[model],
                                json=payload, headers=headers, timeout=90))
    for _ in range(180):
        status = checked(requests.get(job["status_url"], headers=headers, timeout=30))
        if status["status"] == "COMPLETED":
            break
        time.sleep(3)
    else:
        raise TimeoutError(f"{model}: generation did not complete")
    result = checked(requests.get(job["response_url"], headers=headers, timeout=60))
    candidates = result.get("images", []) or [result.get("image") or result.get("normal_map")]
    if not candidates[0]:
        raise RuntimeError(f"{model}: no image in result; keys={list(result)}")
    image = requests.get(candidates[0]["url"], timeout=60)
    image.raise_for_status()
    if cache_stamp:
        cache_stamp.unlink(missing_ok=True)
    output.write_bytes(image.content)
    if cache_stamp:
        cache_stamp.write_text(source_hash + "\n")
    print(f"{model}: {output.relative_to(ROOT)}", flush=True)


STYLE = ROOT / "assets/style/style_key.png"
STYLE_PROMPT = """A high-end hand-painted videogame key art for the original arcade chase racer
Vice Kart: Neon Heist. Absolutely no lettering or UI. Wide cinematic landscape, 16:9.
Dark metallic teal wedge getaway supercar fills the right half in dramatic front 3/4 view,
drifting hard towards camera on a rain-slick coastal boulevard at midnight, blue-white headlights,
hot-pink reflections and tire smoke. Smaller white police cars with red and blue lights behind,
palms, pink art deco towers, midnight ocean, orange horizon. Left half dark with atmospheric
negative space. Palette near-black navy, aqua mint, shocking magenta, warm coral. Hard-edged
painterly illustration, inked contours, richly textured gouache, arcade game cover, no text."""


if __name__ == "__main__":
    try:
        call("generate", {"prompt": STYLE_PROMPT, "resolution": CONFIG["resolution"],
                          "aspect_ratio": "16:9", "output_format": "png", "num_images": 1}, STYLE)
    except (RuntimeError, TimeoutError) as error:
        sys.exit(str(error))
