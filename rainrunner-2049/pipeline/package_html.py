from argparse import ArgumentParser
from pathlib import Path
import re


def package(root):
    html = (root / "index.html").read_text()
    html = re.sub(
        r'<link rel="stylesheet" href="([^"]+)">',
        lambda link: "<style>\n" + (root / link[1]).read_text() + "</style>",
        html,
    )

    def inline(path):
        source = (root / path).read_text().replace("</script", r"<\/script")
        return "<script>\n" + source + "\n</script>"

    paths = re.findall(r'<script defer src="([^"]+)"></script>', html)
    html = re.sub(r'^  <script defer src="[^"]+"></script>\n', "", html, flags=re.M)
    scripts = "\n".join(inline(path) for path in ["assets/processed/offline-textures.js", *paths])
    return html.replace("</body>", scripts + "\n</body>", 1)


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(package(Path(__file__).resolve().parents[1]))
