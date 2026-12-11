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

    def test_combat_atlas_has_six_distinct_cels_for_each_direction(self):
        with Image.open(edition.ART / "edition-combat.webp") as atlas, Image.open(
            edition.NORM / "edition-combat_normal.webp"
        ) as normals:
            self.assertEqual(atlas.size, (1536, 3072))
            self.assertEqual(normals.size, atlas.size)
            alpha = atlas.getchannel("A")
            for y in range(0, atlas.height, 128):
                for x in (0, 768):
                    cels = [alpha.crop((x + i * 128, y, x + (i + 1) * 128, y + 128)) for i in range(6)]
                    self.assertTrue(all(cel.getbbox() for cel in cels), (x, y))
                    self.assertEqual(len({cel.tobytes() for cel in cels}), 6, (x, y))
