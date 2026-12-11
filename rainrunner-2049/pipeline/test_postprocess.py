from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from PIL import Image, ImageDraw

from postprocess import atlas


class AnimationAtlasTests(TestCase):
    def test_source_scale_preserves_crouch_height_and_shared_foot_line(self):
        with TemporaryDirectory() as folder:
            sheet = Path(folder) / "poses.png"
            normal = Path(folder) / "normals.png"
            poses = Image.new("RGB", (480, 300), "#ff00ff")
            draw = ImageDraw.Draw(poses)
            draw.rectangle((40, 80, 159, 259), fill="#225d73")
            draw.rectangle((280, 170, 399, 259), fill="#225d73")
            poses.save(sheet)
            Image.new("RGB", poses.size, "#8080ff").save(normal)
            art, normals = atlas(sheet, normal, 2, 1, 64, pixel_colors=16, scale=.04)
            standing = art.crop((0, 0, 64, 64)).getbbox()
            crouched = art.crop((64, 0, 128, 64)).getbbox()
            self.assertEqual(standing[3], crouched[3])
            self.assertAlmostEqual((standing[3] - standing[1]) / (crouched[3] - crouched[1]), 2, delta=.1)
            self.assertEqual(art.getchannel("A").tobytes(), normals.getchannel("A").tobytes())
