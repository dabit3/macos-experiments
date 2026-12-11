import json

from PIL import Image, ImageDraw, ImageFilter

from fal_client import ROOT

PLAN = ROOT / "assets/plan"
CELL = 16
SIZE = (60, 36)
CUT = 30 * CELL
OVERLAP = 48
LEGEND = {
    "water": ("15658c", False), "buildings": ("cd573b", False),
    "palms": ("358c50", False), "road": ("4b4654", True),
    "plaza": ("a99781", True), "beach": ("edc17e", False),
    "boardwalk": ("936046", True), "garage": ("17c8b4", True),
    "spawn": ("faf0a1", True), "sprint": ("f99143", True),
    "convoy": ("f05d91", True), "enforcer": ("9d77d2", True),
}


def layout(legend):
    im = Image.new("RGB", SIZE, legend["buildings"]["rgb"])
    draw = ImageDraw.Draw(im)
    def rect(key, x0, y0, x1, y1):
        draw.rectangle((x0, y0, x1, y1), fill=legend[key]["rgb"])
    rect("road", 4, 4, 55, 9)
    rect("road", 4, 15, 55, 20)
    rect("road", 4, 25, 55, 31)
    for x in (4, 17, 27, 39, 50):
        rect("road", x, 4, x+5, 29)
    rect("plaza", 33, 10, 38, 14)
    rect("plaza", 10, 21, 16, 24)
    rect("palms", 10, 11, 16, 13)
    rect("palms", 33, 22, 38, 24)
    rect("boardwalk", 0, 32, 59, 32)
    rect("beach", 0, 33, 59, 33)
    rect("water", 0, 34, 59, 35)
    for key, x, y in [("spawn", 15, 28), ("garage", 10, 27), ("sprint", 22, 28),
                      ("convoy", 46, 17), ("enforcer", 12, 17)]:
        rect(key, x, y, x, y)
    return im


def author():
    PLAN.mkdir(parents=True, exist_ok=True)
    plan_path = PLAN / "map_plan.png"
    legend_path = PLAN / "surface_legend.json"
    if not legend_path.exists():
        legend_path.write_text(json.dumps(
            {key: {"rgb": "#" + color, "drive": drive} for key, (color, drive) in LEGEND.items()},
            indent=2) + "\n")
    legend = json.loads(legend_path.read_text())
    if not plan_path.exists():
        layout(legend).resize(tuple(d * CELL for d in SIZE), Image.Resampling.NEAREST).save(plan_path)
    return legend


def chunk(side, out, neighbor=None):
    plan = Image.open(PLAN / "map_plan.png")
    left = 0 if side == 0 else CUT - OVERLAP
    right = CUT + OVERLAP if side == 0 else plan.width
    guide = plan.crop((left, 0, right, plan.height))
    if neighbor:
        guide.paste(Image.open(neighbor).convert("RGB").crop(
            (CUT - OVERLAP, 0, CUT + OVERLAP, plan.height)), (0, 0))
    guide.save(out)
    return guide.size


def align_streets(district, zones, normal):
    width, height = len(zones[0]), len(zones)
    indexed = Image.new("1", (width, height))
    paved = {"road", "spawn", "garage", "sprint", "convoy", "enforcer"}
    indexed.putdata([int(key in paved) for row in zones for key in row])
    road = Image.new("RGB", district.size)
    sample = district.crop((91,263,123,295))
    if not normal:
        sample = Image.blend(sample.filter(ImageFilter.MedianFilter(5)), Image.new("RGB", sample.size, "#394654"), .46)
    for y in range(0,road.height,32):
        for x in range(0,road.width,32):
            road.paste(sample,(x,y))
    if not normal:
        pen = ImageDraw.Draw(road)
        edge, dashed = "#976b69", "#c29383"
        def street(x,y):
            return 0 <= x < width and 0 <= y < height and zones[y][x] in paved
        for y, row in enumerate(zones):
            for x, key in enumerate(row):
                if key not in paved:
                    continue
                a,b=x*CELL,y*CELL
                if not street(x-1,y):
                    pen.line((a+1,b,a+1,b+15),edge)
                if not street(x+1,y):
                    pen.line((a+14,b,a+14,b+15),edge)
                if not street(x,y-1):
                    pen.line((a,b+1,a+15,b+1),edge)
                if not street(x,y+1):
                    pen.line((a,b+14,a+15,b+14),edge)
                road_cols = (4,17,27,39,50)
                road_rows = (4,15,25)
                if y in (6,17,28) and not any(j<=x<j+6 for j in road_cols):
                    pen.line((a+3,b+7,a+11,b+7),dashed)
                if x in (6,19,29,41,52) and not any(j<=y<j+6 for j in road_rows):
                    pen.line((a+7,b+3,a+7,b+11),dashed)
                if x in (10,16,23,26,33,38,45,49) and any(j<=y<j+6 for j in road_rows):
                    for offset in (2,7,12):
                        pen.rectangle((a+4,b+offset,a+10,b+offset+1),fill=edge)
    district.paste(road, (0,0), indexed.resize(district.size, Image.Resampling.NEAREST))
    return district
