import base64
import json
import mimetypes
import re

from fal_client import ROOT


def data(path):
    mime = mimetypes.guess_type(path.name)[0]
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


if __name__ == "__main__":
    game = ROOT / "game"
    assets = ROOT / "assets"
    css = (game / "style.css").read_text(encoding="utf-8")
    css = re.sub(r"url\('\.\./(assets/[^']+)'\)", lambda match: f"url('{data(ROOT / match[1])}')", css)
    packed = {
        "../" + path.relative_to(ROOT).as_posix(): data(path)
        for folder, pattern in (("processed", "*.png"), ("normals", "*.png"), ("audio", "*.wav"))
        for path in sorted((assets / folder).glob(pattern))
    }
    parts = []
    for name in ("map.js", "temple.js", "paint.js", "main.js"):
        source = (game / name).read_text(encoding="utf-8")
        source = re.sub(r"^import .*;\n", "", source, flags=re.M)
        source = re.sub(r"^export ", "", source, flags=re.M)
        source = re.sub(r"new URL\(([^,]+),import\.meta\.url\)", r"new URL(packedAssets[\1])", source)
        parts.append(source)
    script = "const packedAssets = " + json.dumps(packed, separators=(",", ":")) + ";\n" + "\n".join(parts)
    html = (game / "index.html").read_text(encoding="utf-8")
    html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>{css}</style>")
    html = html.replace('<script type="module" src="main.js"></script>', f'<script type="module">{script}</script>')
    license_text = (assets / "processed/pixelify-OFL.txt").read_text(encoding="utf-8")
    html = html.replace("</body>", f'<script type="text/plain" id="pixelify-license">\n{license_text}</script>\n</body>')
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    out = dist / "index.html"
    out.write_text(html, encoding="utf-8")
    print(f"Wrote {out.relative_to(ROOT)} ({out.stat().st_size:,} bytes)")
