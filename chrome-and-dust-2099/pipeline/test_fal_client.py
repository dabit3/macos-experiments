import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from PIL import Image

import fal_client


class PaintCacheTest(unittest.TestCase):
    def test_guide_and_style_changes_invalidate_edit_and_normal_outputs(self):
        for mode in ("edit", "normals"):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                style, guide, out = (root / name for name in ("style.png", "guide.png", "out.png"))
                Image.new("RGB", (12, 12), "blue").save(style)
                Image.new("RGB", (12, 12), "red").save(guide)
                image = BytesIO()
                Image.new("RGB", (12, 14), "gray").save(image, format="PNG")
                file = {"url": "https://example.test/image.png"}

                def reply(url, data=None):
                    if data:
                        return {"request_id": "mock", "status_url": "status", "response_url": "response"}
                    return {"status": "COMPLETED"} if url == "status" else {"image": file, "images": [file]}

                with (patch.object(fal_client, "STYLE", style),
                      patch.object(fal_client, "request", side_effect=reply) as request,
                      patch.object(fal_client, "urlopen", side_effect=lambda *a, **kw: BytesIO(image.getvalue()))):
                    def paint():
                        return fal_client.paint(out, references=(guide,), mode=mode)

                    self.assertEqual(paint(), out)
                    self.assertEqual(paint(), out)
                    self.assertEqual(request.call_count, 3)
                    Image.new("RGB", (12, 12), "green").save(guide)
                    paint()
                    self.assertEqual(request.call_count, 6)
                    Image.new("RGB", (12, 12), "cyan").save(style)
                    paint()
                    self.assertEqual(request.call_count, 9)


if __name__ == "__main__":
    unittest.main()
