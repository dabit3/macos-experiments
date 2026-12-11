import base64
import io
import json
import os
import time
from pathlib import Path

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())


def data_url(path):
    with Image.open(path) as source:
        image = source.convert("RGB")
    image.thumbnail((1100, 1100))
    encoded = io.BytesIO()
    image.save(encoded, format="JPEG", quality=92, subsampling=0)
    return "data:image/jpeg;base64," + base64.b64encode(encoded.getvalue()).decode()


def paint(mode, name, prompt, references=(), ratio="1:1"):
    path = ROOT / ("assets/style/style_key.png" if name == "style_key" else f"assets/raw/{name}.png")
    if path.exists():
        return path
    headers = {"Authorization": f"Key {os.environ['FAL_KEY']}"}
    body = dict(prompt=prompt, aspect_ratio=ratio, resolution=CONFIG["resolution"], seed=CONFIG["seed"])
    if mode == "normal":
        body.update(task="surface_normals", image_url=data_url(references[0]))
        body["resolution"] = "1K"
    elif references:
        body.update(image_urls=[data_url(ref) for ref in references])
    response = requests.post(f"https://queue.fal.run/{CONFIG[mode]}", headers=headers, json=body, timeout=90)
    if not response.ok:
        raise RuntimeError(f"fal {name}: HTTP {response.status_code} {response.text[:250]}")
    job = response.json()
    print(f"Queued {name}", flush=True)
    for _ in range(150):
        status = requests.get(job["status_url"], headers=headers, timeout=35)
        if status.ok and status.json()["status"] == "COMPLETED":
            result = requests.get(job["response_url"], headers=headers, timeout=60)
            if not result.ok:
                raise RuntimeError(f"fal {name}: HTTP {result.status_code} {result.text[:250]}")
            output = result.json()
            url = output["image"]["url"] if mode == "normal" else output["images"][0]["url"]
            image = requests.get(url, timeout=90)
            image.raise_for_status()
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(image.content)
            print(f"Saved {name}", flush=True)
            return path
        if not status.ok:
            raise RuntimeError(f"fal {name}: status HTTP {status.status_code}")
        time.sleep(4)
    raise TimeoutError(name)


def style_key():
    return paint("generate", "style_key", """Premium game key art WITHOUT typography or UI, wide 16:9. TERRAFORGE: an isolated Welsh granite valley seen in realistic painterly detailed isometric 2.5D, orthographic steep three-quarter camera. In the RIGHT HALF: human miner wearing rust-orange hood and dark leather carrying a pickaxe, on a terrain cutaway with exposed layered grey granite cubes, warm campfire ember and amber torch, dense pine forest and yawning cavern with turquoise iron mineral seams. Far mist, dark evergreen and petrol blue, stronger orange in fire. Keep LEFT HALF deliberately dark quiet and low contrast, dark wooded ridges and atmosphere, space for launch menu UI overlay. Sophisticated engraved texture, natural stone and timber, muted palette. No writing, no labels, no frame. Art-directed videogame cover, richly detailed but readable.""", ratio="16:9")


if __name__ == "__main__":
    style_key()
