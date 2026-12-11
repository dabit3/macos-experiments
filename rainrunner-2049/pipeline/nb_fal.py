from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path

import fal_client
import requests

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())
STYLE_KEY = Path("assets/style/style_key.png")


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


@lru_cache(maxsize=32)
def upload(path, content_hash):
    return fal_client.upload_file(path)


def render(kind, path, prompt="", references=(), ratio="16:9", request_id=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    endpoint = CONFIG[kind]
    references = [(Path(ref), digest(Path(ref))) for ref in references]
    cache_key = None
    cache_file = path.with_name(path.name + ".cache-key")
    if references:
        style = ROOT / STYLE_KEY
        cache_key = sha256(json.dumps([
            endpoint, prompt, ratio, CONFIG["seed"], CONFIG["resolution"],
            digest(style) if style.exists() else None,
            [content_hash for _, content_hash in references],
        ]).encode()).hexdigest()
    if path.exists() and not request_id and (
        cache_key is None or cache_file.exists() and cache_file.read_text() == cache_key
    ):
        return path
    if request_id:
        result = fal_client.result(endpoint, request_id)
    else:
        images = [upload(str(ref), content_hash) for ref, content_hash in references]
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
    if cache_key is not None:
        cache_file.write_text(cache_key)
    print(f"Rendered {path.relative_to(ROOT)}; cost: {result.get('usage', {}).get('cost', 'unreported')}", flush=True)
    return path
