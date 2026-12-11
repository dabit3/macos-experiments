import argparse
import base64
import json
import mimetypes
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def inline(path):
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def package(output):
    html = (ROOT / "index.html").read_text()
    css = (ROOT / "style.css").read_text()
    css = re.sub(r'url\("(assets/[^"]+)"\)', lambda m: f'url("{inline(ROOT / m[1])}")', css)
    html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>{css}</style>")
    assets = {}

    def script(match):
        source = (ROOT / match[1]).read_text()
        if match[1] == "renderer.js":
            for path in re.findall(r'"((?:processed|normals|plan)/[^"]+)"', source):
                assets[path] = inline(ROOT / "assets" / path)
            source = source.replace('const assets = "assets/";', "")
            source = source.replace("image.src = assets+path;", "image.src = bundledAssets[path];")
            source = "const bundledAssets = " + json.dumps(assets) + ";\n" + source
        if match[1] == "game.js":
            audio = {name: inline(ROOT / "assets/audio" / (name+".wav"))
                     for name in ("nitro", "emp", "oil", "jammer")}
            source = source.replace('new Audio("assets/audio/"+name+".wav")', "new Audio(bundledAudio[name])")
            source = "const bundledAudio = " + json.dumps(audio) + ";\n" + source
        return f"<script>{source}</script>"

    scripts = []
    def defer(match):
        scripts.append(script(match))
        return ""
    html = re.sub(r'<script defer src="([^"]+)"></script>', defer, html)
    html = html.replace("</body>", "\n".join(scripts) + "\n</body>")
    output.write_text(html)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Package an offline, double-clickable Vice Kart HTML build.")
    parser.add_argument("output", type=Path)
    package(parser.parse_args().output)
