import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
from standalone import ROOT, build


class StandaloneTest(unittest.TestCase):
    def test_embedded_font_preserves_license(self):
        html = build()
        license_text = (ROOT / "assets" / "fonts" / "OFL.txt").read_text()
        self.assertIn(license_text, html)
        self.assertIn('src:url("data:font/woff2;base64,', html)
