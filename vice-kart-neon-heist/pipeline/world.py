import json

from PIL import Image, ImageDraw

from fal_client import ROOT

WIDTH, HEIGHT = 2240, 1440
STRIDE = 8
ROAD = 176
POINTS = [(360, 802), (652, 815), (989, 801), (1280, 736), (1390, 594),
          (1310, 456), (1120, 398), (1035, 293), (951, 179), (706, 168),
          (572, 272), (458, 400), (271, 419), (166, 538), (177, 706)]
LEGEND = {"deepWater": "#133f65", "beach": "#80688c", "district": "#325455",
          "verge": "#735568", "road": "#4a4158", "start": "#eece92",
          "checkpoint": "#38b4af"}
GATES = [0, 3, 6, 9, 12]

def scaled(points):
    return [(round(x * WIDTH / 1600), round(y * HEIGHT / 1024)) for x, y in points]

POINTS = scaled(POINTS)

def track():
    path = []
    for i, (bx, by) in enumerate(POINTS):
        a, c, d = (POINTS[j % len(POINTS)] for j in (i - 1, i + 1, i + 2))
        for t in (j / 12 for j in range(12)):
            path.append([round(.5 * (2*b + (-aa + cc)*t + (2*aa-5*b+4*cc-dd)*t*t
                                      + (-aa+3*b-3*cc+dd)*t*t*t), 2)
                         for aa, b, cc, dd in zip(a, (bx, by), c, d)])
    return path


def ribbon(draw, points, width, color):
    draw.line(points + points[:1], fill=color, width=width, joint="curve")
    radius = width / 2
    x, y = points[0]
    draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=color)


def build_plan():
    plan = Image.new("RGB", (WIDTH, HEIGHT), LEGEND["deepWater"])
    draw = ImageDraw.Draw(plan)
    draw.polygon(scaled([(0, 0), (1530, 0), (1600, 395), (1560, 745), (1370, 893),
                        (896, 966), (470, 954), (0, 850)]), fill=LEGEND["beach"])
    draw.polygon(scaled([(0, 0), (1450, 0), (1540, 390), (1520, 665), (1335, 824),
                        (900, 892), (430, 876), (0, 804)]), fill=LEGEND["district"])
    path = track()
    line = [tuple(point) for point in path]
    ribbon(draw, line, ROAD + 38, LEGEND["verge"])
    ribbon(draw, line, ROAD, LEGEND["road"])
    for n, gate in enumerate(GATES):
        x, y = POINTS[gate]
        draw.ellipse((x-8, y-8, x+8, y+8), fill=LEGEND["start" if n == 0 else "checkpoint"])
    plan.save(ROOT / "assets/plan/map_plan.png")
    (ROOT / "assets/plan/surface_legend.json").write_text(json.dumps(LEGEND, indent=2) + "\n")
    codes = {bytes.fromhex(color[1:]): i for i, color in enumerate(LEGEND.values())}
    mask = plan.resize((WIDTH // STRIDE, HEIGHT // STRIDE), Image.Resampling.NEAREST)
    pixels = mask.tobytes()
    data = dict(width=WIDTH, height=HEIGHT, stride=STRIDE, road=ROAD, route=path,
                gates=[g * 12 for g in GATES], surfaces=list(LEGEND),
                mask="".join(str(codes[pixels[i:i+3]]) for i in range(0, len(pixels), 3)))
    (ROOT / "assets/processed/track.js").write_text(
        "globalThis.VICE_TRACK = " + json.dumps(data, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    build_plan()
