import argparse
import base64
import io
import json
import mimetypes
import os
import time
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

import requests
from PIL import Image

PIPELINE = Path(__file__).resolve().parent
STYLE_KEY = PIPELINE.parent / "assets/style/style_key.png"
CONFIG = json.loads((PIPELINE / "config.json").read_text())
QUEUE = "https://queue.fal.run"


def image_uri(path):
    path = Path(path)
    mime = mimetypes.guess_type(path)[0]
    if not mime or not mime.startswith("image/"):
        raise ValueError(f"Unsupported reference image: {path}")
    data = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{data}"


def request(session, method, url, **kwargs):
    for attempt in range(4):
        try:
            response = session.request(method, url, timeout=(10, 60), **kwargs)
        except requests.RequestException as error:
            # A submission that timed out after connecting may already be billable.
            retryable = isinstance(error, requests.ConnectTimeout) or (
                method == "GET" and isinstance(error, (requests.ConnectionError, requests.Timeout))
            )
            if not retryable or attempt == 3:
                raise
        else:
            statuses = {429, 500, 502, 503, 504} if method == "GET" else {429}
            if response.status_code not in statuses or attempt == 3:
                response.raise_for_status()
                return response
        time.sleep(2 ** attempt)


def queue_url(url):
    parts = urlsplit(url)
    if (parts.scheme, parts.netloc) != ("https", "queue.fal.run"):
        raise ValueError("fal returned a non-queue URL")
    return url


def run(endpoint, payload, *, deadline_seconds=600):
    key = os.environ.get("FAL_KEY")
    if not key:
        raise ValueError("Set FAL_KEY to a fal API key")
    with requests.Session() as session:
        session.headers["Authorization"] = f"Key {key}"
        queued = request(session, "POST", f"{QUEUE}/{endpoint}", json=payload).json()
        status_url = queue_url(queued["status_url"])
        response_url = queue_url(queued["response_url"])
        deadline = time.monotonic() + deadline_seconds
        while time.monotonic() < deadline:
            status = request(session, "GET", status_url).json()["status"]
            if status == "COMPLETED":
                return request(session, "GET", response_url).json()
            if status not in {"IN_QUEUE", "IN_PROGRESS"}:
                raise RuntimeError(f"Unexpected fal request status: {status}")
            time.sleep(2)
    raise TimeoutError(f"Timed out waiting for fal request {queued['request_id']}")


def save_png(image, output):
    url = image["url"]
    if urlsplit(url).scheme != "https":
        raise ValueError("Expected an HTTPS fal output URL")
    with requests.Session() as session:
        data = request(session, "GET", url).content
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(io.BytesIO(data)) as result:
        result.load()
        with NamedTemporaryFile(dir=output.parent, suffix=".png", delete=False) as tmp:
            path = Path(tmp.name)
            try:
                result.save(tmp, format="PNG")
                tmp.close()
                path.replace(output)
            finally:
                path.unlink(missing_ok=True)
        return result.size


def main():
    parser = argparse.ArgumentParser(description="Generate one Nano Banana 3 PNG.")
    parser.add_argument("operation", choices=CONFIG["endpoints"])
    parser.add_argument("output", type=Path)
    parser.add_argument("--prompt", default="")
    parser.add_argument("--reference", type=Path, action="append", default=[])
    parser.add_argument("--style-key", type=Path, default=STYLE_KEY)
    parser.add_argument("--aspect", default=None)
    parser.add_argument("--resolution", choices=("1K", "2K", "4K"), default=CONFIG["resolution"])
    parser.add_argument("--seed", type=int, default=9)
    parser.add_argument("--task", choices=("surface_normals", "metric_depth", "instance_segmentation"),
                        default="surface_normals")
    args = parser.parse_args()
    payload = {"seed": args.seed, "resolution": args.resolution}
    if args.aspect:
        payload["aspect_ratio"] = args.aspect
    if args.prompt:
        payload["prompt"] = args.prompt
    if args.operation == "dense_perception":
        if len(args.reference) != 1:
            parser.error("dense_perception takes exactly one source image")
        payload.update(image_url=image_uri(args.reference[0]), task=args.task)
    else:
        if not args.prompt:
            parser.error(f"{args.operation} requires --prompt")
        payload.update(num_images=1, output_format="png")
        if args.operation == "edit":
            payload["image_urls"] = [image_uri(path) for path in [*args.reference, args.style_key]]
        elif args.reference:
            parser.error("Use edit to condition generation on reference images")
    try:
        result = run(CONFIG["endpoints"][args.operation], payload)
        image = result["image"] if args.operation == "dense_perception" else result["images"][0]
        width, height = save_png(image, args.output)
    except (requests.RequestException, OSError, ValueError, RuntimeError, KeyError, IndexError) as error:
        parser.exit(1, f"fal: {error}\n")
    print(f"{args.output}: {width} × {height} PNG")


if __name__ == "__main__":
    main()
