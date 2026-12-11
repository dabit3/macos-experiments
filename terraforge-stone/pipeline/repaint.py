"""Generate the Ember Valley edition's painted interface and cover."""
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

from fal_client import ROOT, paint, style_key
from postprocess import atlas, keyed
from pose_guides import poses

ART = ROOT / "assets/processed"
UI = (
    "icon-pick", "icon-torch", "icon-wall", "icon-turret",
    "icon-timber", "icon-granite", "icon-iron", "icon-moon",
    "frame-slot", "frame-orb", "frame-map", "frame-dial",
    "menu-plaque", "victory-crest", "defeat-crest", "builder-portrait",
)


def paint_title(style):
    cover = paint("edit", "ember_cover", """Paint an exceptional cinematic 16:9 dark fantasy survival game title background. Reference sets grounded granite and timber material realism. Front-facing 3/4 eye-level composition, not isometric, not a diorama. A lone rust-cloaked miner is seen from behind, lower-right, overlooking a deep misty Welsh forest ravine. A tiny amber bonfire and shattered old stonework overlook a towering cave rift with strong cyan mineral light. Massive black spruce framing on both edges, luminous cyan fog layers, fine floating embers, rich oil-painted textures, no text. Keep the entire left 45 percent deliberately dark with simple atmospheric silhouettes, for a game logo and menu.""", (style,), "16:9")
    im = Image.open(cover).convert("RGB")
    im.thumbnail((1920, 1080), Image.Resampling.LANCZOS)
    im.save(ART / "ember-cover.webp", quality=89)
    logo = paint("edit", "ember_logo", """Paint one horizontally centered premium fantasy game logotype on EXACT uniform #FF00FF, opaque and clean, no other elements. The top line must say exactly TERRAFORGE in large custom all-caps engraved chiseled ivory lettering. The much smaller gold subtitle says exactly REALMS OF STONE. Thin gold horizontal rules beside subtitle. Chiseled serif typography, finely shaded ivory and pale metal with deep charcoal beveled shadows, dark medieval mountain-craft identity. No crest, no illustration, no glows outside silhouette. Logo fills 90% of width. Reference for material palette only.""", (style,), "16:9")
    im = keyed(Image.open(logo))
    im = im.crop(im.getbbox())
    im.thumbnail((950, 370), Image.Resampling.LANCZOS)
    im.save(ART / "ember-logo.webp", quality=90)


def paint_hud(style):
    image = paint("edit", "ember_hud", """A precisely aligned production sprite sheet for a premium dark fantasy action RPG, grounded painterly iron, stone, enamel and aged gold like the reference. EXACT 4 by 4 uniform grid, one isolated asset centered in each cell with 14% empty safe margin, all empty background exact pure #FF00FF. No text, numbers, squares behind icons, grid guides, violet pigment, or cast shadows. Row one: a diagonal two-ended steel pickaxe; a lit amber timber torch; a small crenellated dark granite wall; a mounted heavy wooden bolt thrower with gold fittings. Row two: two cut pine logs; blue-grey granite offcuts; blue-green raw iron ore chips; silver crescent moon over a small eight-point star. Row three: square open-centered forged iron slot ring with rivets; circular open-centered antique metal orb ring with bright gold fittings; wide open-centered rectangular carved slate minimap frame; circular ornate open-centered brass and slate astronomical dial with gold tick marks. Interiors of all FOUR frames must be solid pure #FF00FF. Row four: long low horizontal dark gunmetal menu plaque with engraved bronze edges; radiant gold winged sunrise crest; antique red and black extinguished ember crest; circular head and shoulders portrait of a determined ash-smudged human miner with a rust-orange hood. Beautiful handcrafted readable silhouettes, always one asset per cell.""", (style,))
    im = keyed(Image.open(image))
    for i, name in enumerate(UI):
        x, y = i % 4, i // 4
        tile = im.crop((im.width*x//4, im.height*y//4, im.width*(x+1)//4, im.height*(y+1)//4))
        tile = tile.crop(tile.getbbox())
        tile.thumbnail((240, 240), Image.Resampling.LANCZOS)
        tile.save(ART / f"{name}.webp", quality=90)


def paint_valley(style):
    prompt = """Create a production-ready fantasy survival game's isometric painterly environmental sprite sheet. Exact 4 columns by 2 rows, equal-sized cells; one full isolated asset per cell. 14% empty margins. Exact pure magenta #FF00FF background, no floor or shadow, no text. Welsh wet stone and conifer palette from the identity reference, but richer and more saturated turquoise and fern green. First row: broad deep-green fern with gold-green tips, tall lavender-blue lupins, cluster of translucent tall blue-green mineral crystals, exposed mossy evergreen roots entwined around broken weathered granite. Second row: large ruined stone mining arch with iron supports and a deep blue-black opening with cyan rim-lit rocks, dark granite cairn carved with an ancient lit amber runic mark, low swath of pale cream glowing mushrooms, yellow-green tuft of wiry bog grass. Three-quarter view from above, visually crisp readable silhouettes."""
    source = paint("edit", "ember_undergrowth", prompt, (style,), "16:9")
    frames = atlas(source, 4, 2, 208, ART / "undergrowth.png", chroma=True, fit=True)
    normal = paint("normal", "ember_undergrowth_normal", "Tangent-space RGB normal map. Keep exact underlying framing and orientation.", (source,), "16:9")
    atlas(normal, 4, 2, 208, ART.parent / "normals/undergrowth.png", boxes=frames)


def paint_builder(style):
    raw = ART.parent / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    identity = raw / "builder_identity.png"
    if not identity.exists():
        identity = ART / "builder.png"
    guide = poses(raw / "ember_pose_guide.png")
    source = paint("edit", "ember_moves", """Painterly isometric game sprites of the reference miner, rust hood and steel pick. Strict 4 columns 6 rows, perfectly uniform grid, same grounded foot position and scale in every cell. Solid chroma magenta #FF00FF, no shadows. Rows 1 to 5 are walk cycles with four stride poses following pose reference, directions: toward camera, toward camera-right, directly right, away toward upper-right, away from camera. Row 6 is a right-facing pick swing: windup, raised overhead, diagonal downward hit, recovery. Each sprite fully inside its cell with at least 10% empty space. Readable compact silhouette, no borders, no typography.""", (style, identity, guide), "2:3")
    frames = atlas(source, 4, 6, 152, ART / "miner.png", chroma=True, fit=True)
    normal = paint("normal", "ember_moves_normal", "Tangent-space RGB normal map. Preserve the exact cells and framing.", (source,), "2:3")
    atlas(normal, 4, 6, 152, ART.parent / "normals/miner.png", boxes=frames)


if __name__ == "__main__":
    import sys

    style = style_key()
    jobs = (paint_valley,) if "--valley-only" in sys.argv else (
        (paint_builder,) if "--builder-only" in sys.argv else (paint_title, paint_hud, paint_valley, paint_builder)
    )
    with ThreadPoolExecutor(len(jobs)) as pool:
        for job in [pool.submit(generate, style) for generate in jobs]:
            job.result()
