from argparse import ArgumentParser
from base64 import b64encode
from pathlib import Path
from mimetypes import guess_type
import re

GAME = Path(__file__).resolve().parents[1] / "game"


def data(path):
    return "data:" + (guess_type(path)[0] or "application/octet-stream") + ";base64," + b64encode((GAME / path).read_bytes()).decode()


def main():
    parser = ArgumentParser(description="Create one playable HTML file from the local game.")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    html = (GAME / "index.html").read_text()
    css = (GAME / "style.css").read_text()
    css = re.sub(r"url\((assets/[\w.]+)\)", lambda m: "url(" + data(m[1]) + ")", css)
    html = html.replace('<link rel="stylesheet" href="style.css">', "<style>\n"+css+"</style>")
    html = re.sub(r'<script defer src="([\w/.]+)"></script>',
                  lambda m: "<script>\n"+(GAME / m[1]).read_text()+"</script>", html)
    html = re.sub(r'<img src="(assets/[\w.]+)"', lambda m: '<img src="' + data(m[1]) + '"', html)
    # Keep the original script order, moving execution below the DOM.
    scripts = re.findall(r"<script>.*?</script>", html, flags=re.S)
    html = re.sub(r"<script>.*?</script>", "", html, flags=re.S)
    html = html.replace("</body>", "\n".join(scripts)+"\n</body>")
    args.output.write_text(html)
    print(f"{args.output.name}: {args.output.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
