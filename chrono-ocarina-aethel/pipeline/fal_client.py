import base64
import json
import os
import time
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())
STYLE = ROOT / "assets/style/style_key.png"


def request(url, body=None, auth=True):
    headers = {"Authorization": "Key " + os.environ["FAL_KEY"]} if auth else {}
    if body is not None:
        headers["Content-Type"] = "application/json"
    return urlopen(Request(url, None if body is None else json.dumps(body).encode(), headers), timeout=120).read()


def uri(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def paint(kind, target, prompt="", refs=(), ratio="16:9", *, style=STYLE, seed=None):
    if target.exists():
        return target
    if kind == "normals":
        body = {"image_url": uri(refs[0]), "task": "surface_normals",
                "prompt": "Preserve the exact composition and pixel registration. Camera-space surface normals, flat faces near RGB 128 128 255."}
    else:
        body = {"prompt": prompt, "resolution": CONFIG["resolution"],
                "aspect_ratio": ratio, "output_format": "png"}
        if kind == "edit":
            body["image_urls"] = [uri(style), *(uri(p) for p in refs)]
    if seed is not None:
        body["seed"] = seed
    print(f"fal {kind}: {target.name}", flush=True)
    ticket = json.loads(request("https://queue.fal.run/" + CONFIG[kind], body))
    for _ in range(150):
        status = json.loads(request(ticket["status_url"]))
        if status["status"] == "COMPLETED":
            break
        time.sleep(2)
    else:
        raise TimeoutError(target)
    result = json.loads(request(ticket["response_url"]))
    picture = result.get("images") or [result["image"]]
    target.write_bytes(request(picture[0]["url"], auth=False))
    return target


if __name__ == "__main__":
    paint("generate", STYLE, """A cinematic wide painterly HD 2D fantasy video game style key, no text, no lettering.
    At blue hour a small red-caped dark-haired explorer holding a simple silver sword and round brass shield stands
    with back to camera at the left lower third, before an immense ruined mossy limestone temple arch, a glowing
    turquoise circular stone seal at its center, aged gold details, terracotta rust and evergreen vines, scattered warm
    amber pedestal lanterns, blue-black pine mountain silhouettes and mist. High top-down three-quarter orthographic
    game camera, a painted storybook by a professional concept artist, rich carved surface texture, carefully composed,
    deep blue-green shadows, dark negative space in left upper half for a game logo. Full bleed, no frames.""")
