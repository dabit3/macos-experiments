import hashlib
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import fal_client


class NormalCacheTest(unittest.TestCase):
    def test_normal_cache_is_bound_to_the_input_image(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            raw = root / "scene-fal.png"
            stamp = raw.with_suffix(".sha256")
            raw.write_bytes(b"old-normal")
            stamp.write_text(hashlib.sha256(b"previous-image").hexdigest() + "\n")
            submit = Mock(ok=True)
            submit.json.return_value = {"status_url": "status", "response_url": "response"}
            status = Mock(ok=True)
            status.json.return_value = {"status": "COMPLETED"}
            response = Mock(ok=True)
            response.json.return_value = {"images": [{"url": "image"}]}
            download = Mock(content=b"new-normal")
            with (patch.object(fal_client, "ROOT", root),
                  patch.dict(fal_client.os.environ, {"FAL_KEY": "test"}),
                  patch.object(fal_client.requests, "post", return_value=submit) as post,
                  patch.object(fal_client.requests, "get", side_effect=[status, response, download])):
                fal_client.call("normals", {"image_url": "previous-image"}, raw)
                post.assert_not_called()
                self.assertEqual(raw.read_bytes(), b"old-normal")
                for _ in range(2):
                    fal_client.call("normals", {"image_url": "updated-image"}, raw)
                post.assert_called_once()
                self.assertEqual(raw.read_bytes(), b"new-normal")
                self.assertEqual(stamp.read_text().strip(), hashlib.sha256(b"updated-image").hexdigest())
