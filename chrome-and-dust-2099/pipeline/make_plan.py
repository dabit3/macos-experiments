import json

from PIL import Image

from fal_client import ASSETS, CFG

GRID = """
#######################
#...##.......##...Y..K#
#.................#...#
#.###.#....#.#....#...#
#.....#..Z.#.#........#
#.Z.........##..###...#
#....###........#.....#
#....#......#...#..Y..#
#...........#.........#
#.##..X.....#....##...#
#....#...#.......##...#
#.......##...#........#
#................##...#
#..Z.....#....X...#...#
#....#.......#........#
#...X#................#
#..S.........#........#
#######################
""".strip().splitlines()

SETPIECES = [
    {"kind": "gate", "x": 3, "z": 14, "turn": 0},
    {"kind": "gate", "x": 21, "z": 2, "turn": 0},
    {"kind": "colossus", "x": 2, "z": 11, "turn": 0},
    {"kind": "wreck", "x": 5, "z": 12, "turn": 0},
    {"kind": "wreck", "x": 19, "z": 10, "turn": 0},
    {"kind": "road", "x": 7, "z": 12, "turn": 1},
    {"kind": "road", "x": 8, "z": 12, "turn": 1},
    {"kind": "road", "x": 9, "z": 12, "turn": 1},
    {"kind": "road", "x": 10, "z": 12, "turn": 1},
    {"kind": "road", "x": 11, "z": 12, "turn": 1},
]

LEGEND = {
    "#": {"rgb": [42, 31, 35], "name": "impassable ruin", "blocked": True},
    ".": {"rgb": [189, 100, 60], "name": "walkable dust"},
    "S": {"rgb": [99, 245, 200], "name": "hunter insertion", "spawn": "player"},
    "X": {"rgb": [249, 202, 91], "name": "scout synth", "spawn": "scout"},
    "Y": {"rgb": [241, 116, 143], "name": "raider", "spawn": "raider"},
    "Z": {"rgb": [85, 182, 237], "name": "ward synth", "spawn": "ward"},
    "K": {"rgb": [235, 238, 248], "name": "rogue bounty", "spawn": "bounty"},
}


def author():
    assert len({len(row) for row in GRID}) == 1
    plan = ASSETS / "plan/map_plan.png"
    image = Image.new("RGB", (len(GRID[0]), len(GRID)))
    image.putdata([tuple(LEGEND[key]["rgb"]) for row in GRID for key in row])
    image.save(plan)
    (ASSETS / "plan/surface_legend.json").write_text(json.dumps(list(LEGEND.values()), indent=2) + "\n")


def export():
    original = Image.open(ASSETS / "plan/map_plan.png").convert("RGB")
    legend = json.loads((ASSETS / "plan/surface_legend.json").read_text())
    by_rgb = {tuple(entry["rgb"]): entry for entry in legend}
    cells, spawns = [], []
    for y in range(original.height):
        row = []
        for x in range(original.width):
            entry = by_rgb[original.getpixel((x, y))]
            row.append(int(entry.get("blocked", False)))
            if "spawn" in entry:
                spawns.append({"kind": entry["spawn"], "x": x, "z": y})
        cells.append(row)
    assert all(cells[prop["z"]][prop["x"]] == 0 for prop in SETPIECES)
    data = {"cellSize": CFG["cell_size"], "seed": CFG["seed"], "walls": cells,
            "spawns": spawns, "setpieces": SETPIECES}
    (ASSETS / "plan/arena.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    import sys
    if "--author" in sys.argv:
        author()
    export()
