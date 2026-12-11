import base64
from io import BytesIO
import json
import os
from pathlib import Path
import time

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())


def image_ref(path):
    if path.stat().st_size > 600_000:
        image = Image.open(path).convert("RGB")
        stream = BytesIO()
        image.save(stream, format="JPEG", quality=92, subsampling=0)
        return "data:image/jpeg;base64," + base64.b64encode(stream.getvalue()).decode()
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def generate(endpoint, out, payload, field="images"):
    if out.exists():
        return out
    headers = {"Authorization": "Key " + os.environ["FAL_KEY"]}
    url = "https://queue.fal.run/" + CONFIG[endpoint]

    def checked(response):
        if not response.ok:
            raise RuntimeError(f"{CONFIG[endpoint]}: HTTP {response.status_code}: {response.text[:1200]}")
        return response

    job = checked(requests.post(url, json=payload, headers=headers, timeout=90)).json()
    print(f"{out.name}: {job['request_id']}", flush=True)
    for _ in range(180):
        status = checked(requests.get(job["status_url"], headers=headers, timeout=45)).json()
        if status["status"] not in ("IN_QUEUE", "IN_PROGRESS"):
            break
        time.sleep(3)
    else:
        raise TimeoutError(f"{out.name}: {job['request_id']}")
    response = checked(requests.get(job["response_url"], headers=headers, timeout=60)).json()
    item = response[field]
    if isinstance(item, list):
        item = item[0]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(checked(requests.get(item["url"], timeout=90)).content)
    return out


def paint(out, prompt, *refs, ratio="1:1"):
    payload = {"prompt": prompt, "resolution": CONFIG["resolution"],
               "aspect_ratio": ratio, "output_format": "png", "num_images": 1}
    if refs:
        payload["image_urls"] = [image_ref(ref) for ref in refs]
    return generate("edit" if refs else "generate", out, payload)
