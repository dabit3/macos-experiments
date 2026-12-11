import argparse
import base64
import json
import mimetypes
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GAME = ROOT / "game"


def data_url(path):
    media = mimetypes.guess_type(path)[0] or "application/octet-stream"
    return f"data:{media};base64," + base64.b64encode(path.read_bytes()).decode()


def build():
    html = (GAME / "index.html").read_text()
    css = (GAME / "ui.css").read_text()
    font_license = (ROOT / "assets" / "fonts" / "OFL.txt").read_text()
    styles = set(re.findall(r'url\("([^"]+)"\)', css))
    for path in sorted(styles):
        css = css.replace(path, data_url(GAME / path))
    urls = {}
    for folder in ("processed", "normals", "audio", "plan"):
        for path in sorted((ROOT / "assets" / folder).iterdir()):
            if path.name not in ("atlas.json", "geometry.json") and path.suffix not in (".webp", ".wav"):
                continue
            if f"../assets/{folder}/{path.name}" in styles or path.name == "cover.webp":
                continue
            urls[f"../assets/{folder}/{path.name}"] = json.loads(path.read_text()) if path.suffix == ".json" else data_url(path)
    scripts = []
    for name in ("shaders", "mission", "renderer", "input", "main"):
        source = (GAME / f"{name}.js").read_text()
        scripts.append(re.sub(r"^import .*?;\n|^export ", "", source, flags=re.M))
    content = "<script>globalThis.ELY_FILES=" + json.dumps(urls, separators=(",", ":")) + ";\n" + "\n".join(scripts) + "</script>"
    return html.replace('<link rel="stylesheet" href="ui.css">', f"<!--\n{font_license}\n-->\n<style>{css}</style>").replace(
        '<script type="module" src="main.js"></script>', content
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    output = parser.parse_args().output
    output.write_text(build())
    print(f"Wrote {output} ({output.stat().st_size:,} bytes)")
