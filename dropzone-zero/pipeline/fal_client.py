"""Generate Dropzone Zero art with the fal queue API."""

import argparse
import base64
import json
import mimetypes
import os
import shutil
import time
from pathlib import Path
from urllib.parse import urlsplit

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CONFIG = json.loads((ROOT / "pipeline/config.json").read_text())
QUEUE = "https://queue.fal.run"


def image_url(source):
    if source.startswith("https://"):
        return source
    path = Path(source)
    mime = mimetypes.guess_type(path)[0]
    if not mime or not mime.startswith("image/"):
        raise ValueError(f"Expected a local image or HTTPS URL: {source}")
    content = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{content}"


class FalClient:
    def __init__(self):
        key = os.environ.get("FAL_KEY")
        if not key:
            raise ValueError("Set FAL_KEY before making fal requests")
        self.session = requests.Session()
        self.session.headers["Authorization"] = f"Key {key}"

    def call(self, model, payload, timeout=300):
        endpoints = self.request("POST", f"{QUEUE}/{model}", json=payload)
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            status = self.request("GET", endpoints["status_url"])
            state = status["status"]
            if state == "COMPLETED":
                return self.request("GET", endpoints["response_url"])
            if state not in {"IN_PROGRESS", "IN_QUEUE"}:
                raise RuntimeError(f"fal {model} ended with status {state}")
            time.sleep(1)
        raise TimeoutError(f"fal {model} timed out (request {endpoints['request_id']})")

    def request(self, method, url, **kwargs):
        if urlsplit(url).netloc != "queue.fal.run" or not url.startswith("https://"):
            raise ValueError("Unexpected fal queue URL")
        with self.session.request(
            method, url, timeout=30, allow_redirects=False, **kwargs
        ) as response:
            if not 200 <= response.status_code < 300:
                raise RuntimeError(
                    f"fal {method} returned HTTP {response.status_code} "
                    f"for {urlsplit(url).path}"
                )
            return response.json()

    def generate(self, prompt, aspect_ratio="auto"):
        return self._paint("generate", prompt, aspect_ratio)

    def edit(self, prompt, references, aspect_ratio="auto"):
        if not references:
            raise ValueError("Supply at least one reference image")
        return self._paint(
            "edit", prompt, aspect_ratio, image_urls=[image_url(ref) for ref in references]
        )

    def _paint(self, mode, prompt, aspect_ratio, **inputs):
        result = self.call(CONFIG["models"][mode], {
            "prompt": prompt,
            "resolution": CONFIG["image"]["resolution"],
            "output_format": CONFIG["image"]["output_format"],
            "aspect_ratio": aspect_ratio,
            "num_images": 1,
            **inputs,
        })
        return result["images"]

    def dense(self, source, task="surface_normals"):
        result = self.call(CONFIG["models"]["dense"], {
            "image_url": image_url(source),
            "task": task,
            "resolution": CONFIG["image"]["resolution"],
        })
        return [result["image"]]


def save_images(images, output):
    if not images:
        raise ValueError("fal returned no images")
    for index, item in enumerate(images, 1):
        target = output if len(images) == 1 else output.with_stem(f"{output.stem}-{index}")
        url = item["url"]
        if not url.startswith("https://"):
            raise ValueError("Expected an HTTPS fal asset URL")
        raw = ROOT / "assets/raw" / f"{target.stem}.png"
        raw.parent.mkdir(parents=True, exist_ok=True)
        with requests.get(url, timeout=60) as response:
            response.raise_for_status()
            raw.write_bytes(response.content)
        with Image.open(raw) as img:
            img.verify()
        if target.resolve() != raw.resolve():
            target.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(raw) as img:
                if img.format == "PNG":
                    shutil.copyfile(raw, target)
                else:
                    img.save(target)
        with Image.open(target) as img:
            print(f"{target}: {img.width}x{img.height} {img.format}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("style")
    for command in ("generate", "edit"):
        cmd = sub.add_parser(command)
        cmd.add_argument("output", type=Path)
        cmd.add_argument("prompt")
        cmd.add_argument("--aspect-ratio", default="auto")
        if command == "edit":
            cmd.add_argument("--reference", action="append", required=True)
    dense = sub.add_parser("dense")
    dense.add_argument("source")
    dense.add_argument("output", type=Path)
    dense.add_argument("--task", choices=["surface_normals", "metric_depth"], default="surface_normals")
    args = parser.parse_args()

    try:
        client = FalClient()
        if args.command == "style":
            images = client.generate(CONFIG["style_prompt"], CONFIG["image"]["style_aspect_ratio"])
            output = ROOT / "assets/style/style_key.png"
        else:
            output = args.output
            if args.command == "dense":
                images = client.dense(args.source, args.task)
            elif args.command == "edit":
                images = client.edit(args.prompt, args.reference, args.aspect_ratio)
            else:
                images = client.generate(args.prompt, args.aspect_ratio)
        save_images(images, output)
    except (OSError, ValueError, KeyError, RuntimeError, requests.RequestException) as exc:
        parser.exit(1, f"{parser.prog}: {exc}\n")


if __name__ == "__main__":
    main()
