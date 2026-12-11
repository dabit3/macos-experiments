import json

from PIL import Image, ImageColor, ImageDraw

from fal_client import ASSETS, CONFIG


def make_plan():
    size = CONFIG["resolution"]["plan"]
    terrain = {
        name: CONFIG["palette"][name]
        for name in (
            "walkable_sand", "deep_open_sand", "rock_outcrop", "monolith_wall",
            "spice_vein", "thumper_pad", "player_spawn", "enemy_spawn",
        )
    }
    image = Image.new("RGB", (size, size), terrain["walkable_sand"])
    draw = ImageDraw.Draw(image)

    def coords(points):
        return [(round(x * size), round(y * size)) for x, y in points]

    def polygon(surface, points):
        draw.polygon(coords(points), fill=terrain[surface])

    def ellipse(surface, x, y, rx, ry):
        draw.ellipse(coords([(x - rx, y - ry), (x + rx, y + ry)]), fill=terrain[surface])

    polygon("deep_open_sand", [
        (0, .25), (.19, .18), (.44, .26), (.60, .19), (.89, .22), (1, .31),
        (1, .65), (.89, .74), (.72, .71), (.54, .74), (.35, .62), (.16, .72), (0, .61),
    ])
    for rim in (
        [(0, .10), (.09, .07), (.21, .08), (.28, .15), (.20, .24), (.07, .27), (0, .24)],
        [(.69, 0), (.90, 0), (1, .08), (1, .19), (.89, .22), (.77, .18), (.67, .08)],
        [(.01, .82), (.12, .75), (.22, .79), (.26, .91), (.20, 1), (.03, 1)],
        [(.73, .79), (.87, .76), (1, .83), (1, 1), (.78, 1), (.69, .89)],
        [(.41, .47), (.48, .40), (.55, .42), (.65, .38), (.68, .43), (.59, .53), (.49, .54)],
    ):
        polygon("rock_outcrop", rim)
    for box in (
        [(0, .04), (.40, .04), (.40, .08), (0, .08)],
        [(.33, .08), (.40, .08), (.40, .16), (.33, .16)],
        [(.69, .04), (1, .04), (1, .09), (.69, .09)],
        [(.76, .92), (1, .92), (1, .98), (.76, .98)],
        [(.52, .88), (.56, .88), (.56, 1), (.52, 1)],
    ):
        polygon("monolith_wall", box)
    for x, y, rx, ry in [(.23, .36, .045, .027), (.73, .32, .055, .027),
                         (.33, .57, .056, .026), (.71, .65, .057, .027),
                         (.86, .51, .039, .03), (.47, .69, .041, .022)]:
        ellipse("spice_vein", x, y, rx, ry)
    for x, y in [(.12, .49), (.53, .27), (.91, .64), (.42, .78)]:
        ellipse("thumper_pad", x, y, .018, .018)
    ellipse("player_spawn", .32, .84, .018, .018)
    for x, y in [(.45, .14), (.85, .27), (.88, .74), (.27, .26)]:
        ellipse("enemy_spawn", x, y, .015, .015)
    return image, {name: list(ImageColor.getrgb(color)) for name, color in terrain.items()}


def save_plan(plan, legend):
    target = ASSETS / "plan"
    target.mkdir(parents=True, exist_ok=True)
    plan.save(target / "map_plan.png")
    (target / "surface_legend.json").write_text(json.dumps(legend, indent=2) + "\n")


if __name__ == "__main__":
    save_plan(*make_plan())
