import json
import os
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


PIPELINE = Path(__file__).resolve().parent
ASSETS = PIPELINE.parent / "assets"
CONFIG = json.loads((PIPELINE / "config.json").read_text())


class FalClient:
    def __init__(self, raw_dir=ASSETS / "raw"):
        self.raw_dir = raw_dir
        self.headers = {"Authorization": f"Key {os.environ['FAL_KEY']}"}

    def _json(self, url, payload=None):
        headers = {**self.headers, "Content-Type": "application/json"}
        data = json.dumps(payload).encode() if payload is not None else None
        try:
            with urlopen(Request(url, data, headers), timeout=90) as response:
                return json.load(response)
        except HTTPError as exc:
            try:
                detail = json.load(exc).get("detail", exc.reason)
            except (ValueError, AttributeError):
                detail = exc.reason
            if isinstance(detail, list):
                detail = [entry.get("msg", "Invalid input") for entry in detail]
            raise RuntimeError(f"fal HTTP {exc.code}: {detail}") from None

    def _run(self, operation, name, timeout=900, **payload):
        endpoint = CONFIG["endpoints"][operation]
        request = self._json(f"https://queue.fal.run/{endpoint}", payload)
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            status = self._json(request["status_url"])
            if status["status"] == "COMPLETED":
                result = self._json(request["response_url"])
                if operation == "dense_perception":
                    entries = [result["image"]] if result.get("image") else []
                else:
                    entries = result.get("images", [])
                if not entries:
                    raise RuntimeError(f"fal {operation} returned no images for {name}")
                self.raw_dir.mkdir(parents=True, exist_ok=True)
                paths = []
                for index, entry in enumerate(entries):
                    path = self.raw_dir / f"{name}{f'-{index}' if index else ''}.png"
                    with urlopen(entry["url"], timeout=90) as image:
                        path.write_bytes(image.read())
                    paths.append(path)
                return paths
            if status["status"] not in {"IN_QUEUE", "IN_PROGRESS"}:
                raise RuntimeError(f"fal {operation} ended with status {status['status']}")
            time.sleep(3)
        raise TimeoutError(f"fal {operation} timed out for {name}: {request['request_id']}")

    def generate(self, name, prompt, **options):
        return self._run("generate", name, prompt=prompt, output_format="png", **options)

    def edit(self, name, prompt, image_urls, **options):
        return self._run(
            "edit", name, prompt=prompt, image_urls=image_urls, output_format="png", **options
        )

    def dense_perception(self, name, image_url, task="surface_normals", **options):
        return self._run("dense_perception", name, image_url=image_url, task=task, **options)
