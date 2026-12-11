import json
from pathlib import Path
from functools import lru_cache

import fal_client
import requests

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())


@lru_cache(maxsize=32)
def upload(path):
    return fal_client.upload_file(path)


def render(kind, path, prompt="", references=(), ratio="16:9", request_id=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and not request_id:
        return path
    endpoint = CONFIG[kind]
    if request_id:
        result = fal_client.result(endpoint, request_id)
    else:
        images = [upload(str(ref)) for ref in references]
        if kind == "normals":
            args = {"image_url": images[0], "task": "surface_normals", "seed": CONFIG["seed"],
                    "prompt": prompt}
        else:
            args = {"prompt": prompt, "aspect_ratio": ratio, "resolution": CONFIG["resolution"],
                    "output_format": "png", "seed": CONFIG["seed"]}
            if images:
                args["image_urls"] = images
        result = fal_client.subscribe(endpoint, arguments=args)
    candidates = result.get("images") or [result.get("image")]
    response = requests.get(candidates[0]["url"], timeout=90)
    response.raise_for_status()
    path.write_bytes(response.content)
    print(f"Rendered {path.relative_to(ROOT)}; cost: {result.get('usage', {}).get('cost', 'unreported')}", flush=True)
    return path
