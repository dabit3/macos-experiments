import sys
import unittest
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
from postprocess import key


class ChromaKeyTest(unittest.TestCase):
    def test_uncontaminated_colors_remain_unchanged(self):
        colors = [(45, 230, 165), (224, 146, 48), (49, 181, 246)]
        image = Image.new("RGB", (len(colors), 1))
        image.putdata(colors)
        keyed = key(image)
        self.assertEqual([keyed.getpixel((x, 0)) for x in range(len(colors))], [(*color, 255) for color in colors])

    def test_magenta_still_loses_opacity_and_excess(self):
        image = Image.new("RGB", (2, 1))
        image.putdata([(255, 0, 255), (200, 90, 200)])
        keyed = key(image)
        self.assertEqual([keyed.getpixel((x, 0)) for x in range(2)], [(0, 0, 0, 0), (137, 90, 137, 109)])
