from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

import nb_fal


class RenderCacheTests(TestCase):
    def test_selected_style_request_replaces_cached_style(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            style = root / "style_key.png"
            style.write_bytes(b"previous style")
            result = {"images": [{"url": "https://example.test/selected.png"}]}
            response = Mock(content=b"selected style")
            with (
                patch.object(nb_fal, "ROOT", root),
                patch.object(nb_fal.fal_client, "result", return_value=result) as fetch,
                patch.object(nb_fal.fal_client, "subscribe") as submit,
                patch.object(nb_fal.requests, "get", return_value=response) as download,
            ):
                self.assertEqual(nb_fal.render("generate", style, request_id="selected"), style)
            fetch.assert_called_once_with(nb_fal.CONFIG["generate"], "selected")
            submit.assert_not_called()
            download.assert_called_once_with(result["images"][0]["url"], timeout=90)
            self.assertEqual(style.read_bytes(), b"selected style")

    def test_implicit_request_uses_cached_style(self):
        with TemporaryDirectory() as folder:
            style = Path(folder) / "style_key.png"
            style.write_bytes(b"cached style")
            with patch.object(nb_fal.fal_client, "subscribe") as submit:
                self.assertEqual(nb_fal.render("generate", style), style)
            submit.assert_not_called()
            self.assertEqual(style.read_bytes(), b"cached style")

    def test_style_changes_invalidate_dependent_art_and_uploads(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            style = root / nb_fal.STYLE_KEY
            style.parent.mkdir(parents=True)
            style.write_bytes(b"old style")
            sheet = root / "sheet.png"
            normal = root / "normal.png"
            result = {"images": [{"url": "https://example.test/output.png"}]}
            response = Mock(content=b"unchanged output")
            with (
                patch.object(nb_fal, "ROOT", root),
                patch.object(nb_fal.fal_client, "upload_file", side_effect=["style-v1", "sheet", "style-v2"]) as upload,
                patch.object(nb_fal.fal_client, "subscribe", return_value=result) as submit,
                patch.object(nb_fal.requests, "get", return_value=response),
            ):
                for _ in range(2):
                    nb_fal.render("edit", sheet, references=[style])
                    nb_fal.render("normals", normal, references=[sheet])
                self.assertEqual(submit.call_count, 2)
                style.write_bytes(b"new style")
                nb_fal.render("edit", sheet, references=[style])
                nb_fal.render("normals", normal, references=[sheet])
                self.assertEqual(submit.call_count, 4)
                self.assertEqual(submit.call_args_list[2].kwargs["arguments"]["image_urls"], ["style-v2"])
                self.assertEqual(upload.call_count, 3)
