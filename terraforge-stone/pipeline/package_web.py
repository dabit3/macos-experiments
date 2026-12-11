"""Export one offline HTML file with the same runtime and assets as the static folder."""
import argparse
import base64
import json
import mimetypes
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"


def embed(path):
    mime = "image/webp" if path.suffix == ".webp" else mimetypes.guess_type(path.name)[0]
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


def package(target):
    css = (ROOT / "game/style.css").read_text(encoding="utf-8")
    css_urls = r'url\("\.\./assets/([^"]+)"\)'
    css_assets = set(re.findall(css_urls, css))
    files = {path.relative_to(ASSETS).as_posix(): embed(path)
             for folder in ("plan", "processed", "normals", "audio")
             for path in sorted((ASSETS / folder).iterdir())
             if path.is_file() and not path.name.endswith("_spectrogram.png")
             and path.name not in {"cover.webp", "cinzel-OFL.txt"}
             and path.relative_to(ASSETS).as_posix() not in css_assets}
    source = "const embedded = " + json.dumps(files) + ";\nconst asset = path => embedded[path];\n"
    for module in ("sim", "renderer", "main"):
        script = (ROOT / f"game/{module}.mjs").read_text(encoding="utf-8")
        script = re.sub(r"^import .+;\n", "", script, flags=re.M)
        source += "{\n" + script + "\n}\n" if module == "main" else re.sub(r"^export ", "", script, flags=re.M)
    css = re.sub(css_urls, lambda m: f'url("{embed(ASSETS / m[1])}")', css)
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    html = html.replace('<link rel="stylesheet" href="game/style.css">', f"<style>\n{css}\n</style>")
    html = html.replace('<script type="module" src="game/main.mjs"></script>', f"<script type=\"module\">\n{source}\n</script>")
    target.write_text(html, encoding="utf-8")
    print(f"Exported {target} ({target.stat().st_size:,} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    package(parser.parse_args().output)
