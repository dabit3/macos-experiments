import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import edition


class MotionCacheTest(unittest.TestCase):
    def test_motion_uses_edition_turnarounds_instead_of_base_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            raw = Path(directory)
            for stem in ("exo_design", "edition_exo_run", "edition_exo_actions"):
                (raw / f"{stem}.png").touch()

            def render(kind, path, prompt, refs, aspect):
                self.assertFalse(path.exists(), path)
                if len(refs) == 3:
                    self.assertEqual(refs[1], raw / "edition_exo_design.png")
                Image.new("RGB", (32, 32)).save(path)
                return path

            with patch.multiple(edition, RAW=raw, ART=raw, NORM=raw,
                                ENTITIES=edition.ENTITIES[:1], render=render,
                                normal=lambda image, aspect: image):
                edition.motion(raw / "style.png")

            self.assertTrue((raw / "edition_exo_design.png").exists())
            self.assertTrue((raw / "edition-motion.webp").exists())
