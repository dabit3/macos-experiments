import argparse
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw

from fal_client import ROOT, paint

A = ROOT / "assets"
KEY = A / "style/pixel_key.png"
RAW = A / "raw"
OUT = A / "processed"
NORMALS = A / "normals"
STYLE = """
Hand-authored 32-bit SNES/Saturn dark fantasy action-adventure pixel art, exact crisp square pixel clusters,
deliberate dithering, painterly color blocking but no fuzzy illustration, no purple glow haze or rim lighting.
Materia: chipped limestone masonry, midnight teal slate, fern and little wild flowers, tarnished metal,
clusters of blue crystal and amber brazier coals. Shadows are near-black blue-green, cool mint or cyan
magic in small areas, punchy bronze honey highlights. No outlines around terrain. Think practical
professional sprite artwork with readability and bespoke forms, never voxel or cartoon rendering.
"""
PALETTE = """
0a1119 101b24 142832 1e343a 273d3e 304a47 3d5551 4a6258
576e62 6c8070 869180 a4a18a b8b19b ccc5aa e5d8b8 f7ebd0
0a1823 102331 163447 1a4555 1e5c66 287b7e 3a9691 56bdb0 78d6c5
a2e9d2 d0f7de 202737 313a4c 444f65 596981 788797 9ba8ae c2cace
182c2a 234037 325343 45644a 587749 75864c 94a05e b7b779
211e20 35292a 493934 60483c 795641 956b4b b78852 c79b5e e4bd75 f4d996 fff1c1
261b28 453039 683741 8b4650 ac5356 ca655f ed8571 f7b293
333340 47435d 625579 8a6b8e b48eb2 d9b6c6 9b6c6c dfac93
"""


def style_key():
    return paint("generate", KEY, """Master visual target for the fantasy videogame Chrono Ocarina: Ruins of Aethel.
    A 3/4 overhead playable pixel art screen of a forgotten mountain temple in pine forest at night, straight vertical
    masonry, planar slate walkways: player is a slender dusky skinned young adventurer with black cropped hair,
    rusty vermilion mantle, warm pale shirt with one simple bronze pauldron, teal trousers, bronze round shield, silver short
    sword, at a small scale in the frame (about one tenth of frame height). Crisp readable fern and stone clusters,
    bespoke stepped limestone entrance on the far side with luminous cyan circular time relic, irregular raised garden
    beds, crumbling low walls, wet stones and warm amber lamps. Hand-placed visible square game pixels as if
    drawn at a native 640x360 then scaled up 4x nearest. Strong dark open floor around the hero; rich environment
    framing; bold readable silhouette, color contrast, and superb sense of place. No writing, no text, no UI.
    """ + STYLE, seed=18201)


def edit(name, prompt, refs=(), ratio="16:9", seed=None):
    return paint("edit", RAW / (name + ".png"), prompt + STYLE, refs, ratio, style=KEY, seed=seed)


def normal(name, source):
    return paint("normals", RAW / (name + "_normal.png"), refs=(source,), seed=18202)


def locked():
    colors = [tuple(bytes.fromhex(c)) for c in PALETTE.split()]
    palette = Image.new("P", (1, 1))
    palette.putpalette([x for rgb in colors + [colors[-1]] * (256-len(colors)) for x in rgb])
    return palette


def pixels(source, size, keyed=False):
    image = source.convert("RGB").resize(size, Image.Resampling.LANCZOS)
    if keyed:
        r,g,b = np.asarray(image, dtype=np.int16).transpose(2,0,1)
        alpha = Image.fromarray(np.uint8(np.where((np.minimum(r,b)-g>52)&(r>128)&(b>112),0,255)))
    rgb = image.quantize(palette=locked(),dither=Image.Dither.NONE).convert("RGB")
    if keyed:
        rgb.putalpha(alpha)
    return rgb


def world():
    source = edit("pixel_temple", """Image 2 is EXACT collision plan. Paint directly over it across the entire canvas.
    Plan is 16x10 square cells, no gridlines. Three contiguous rectangular chambers, fortress courtyard left (~31% width),
    sunken time gallery middle, inner sanctum right. Trace every architectural boundary from image 2; DO NOT redraw
    room widths or add new blocking obstacles or curves. Outer slate perimeter cells are raised masonry corridors;
    vertical wall only in grid column 6 (x31%-37.5%) EXCEPT an open corridor at y50%-60%. Chasm lies exactly between
    x62.5%-68.75%, deep and filled with blue-black fog and tucked fungal lights. Floor in open rooms must remain entirely
    traversable including all small marker colors. Place low ruined planters and gnarled roots along perimeter edges
    ONLY. Authentic ancient temple courtyard with asymmetrical mossy rubble clustered around walls; clean rhythmic
    slate flagstones, sparse worn path left to right, blooming fern fringe, teal channels, large pale circular inlaid
    compass at the center of the left room. A cyan stone dais in the center gallery and four intricately carved
    metal ornamental mosaics. Eye-level NO, strict 3/4 overhead square grid. No characters or interface. Pixel clusters
    should be obvious when reduced to native 720x450. Entire area top to bottom shown, no forced vanishing point.
    """, (A / "plan/map_plan.png",), "16:9", 18203)
    pixels(Image.open(source),(720,450)).save(OUT / "pixel_temple.png")
    Image.open(normal("pixel_temple",source)).convert("RGB").resize(
        (720,450),Image.Resampling.LANCZOS).save(NORMALS / "pixel_temple_normal.png")


def title():
    source = edit("pixel_title", """Pixel art videogame TITLE KEY ART ONLY. No letters or text of any kind.
    Widescreen dramatic layered establishing vista of an impossibly ancient stepped ruined limestone and bronze
    cathedral with a massive circular clock portal full of fine turquoise chimes in the central distance, framed
    by pine silhouettes. Tall mountains, a deep night blue sky with thin starlight and a crescent moon. An adventurer
    with vermilion cape sits on a fallen stone in the lower right beside a tiny golden lantern; fog and dark ferns
    along foreground. Composition: top central half and exact center should have dark blue clean negative space
    for a wide logo. Portal should be BELOW center so shadows can frame the logo. Symmetric focal axis with staggered
    depth planes. Small warm amber lights among cool jade masonry. Detailed fine 32-bit game pixel clusters,
    640x360 native look, no screen frame, no text.""", ratio="16:9", seed=18204)
    pixels(Image.open(source),(640,360)).save(OUT / "pixel_title.png")


def logo():
    source = edit("pixel_logo", """One professional fantasy videogame painted logotype wordmark, centered isolated
    on pure solid #FF00FF chroma background, exactly legible spelling: CHRONO OCARINA (two stacked lines,
    CHRONO on first line, OCARINA bigger on second line). Ornate bespoke hand-drawn Roman capital letterforms with
    carved golden bevels, ivory highlights and dark umber outline, not a typed standard font, no random flourish.
    A small copper time dial behind the letter O, subtle radius filigree lines, slender symmetrical
    brass wing ornaments on either side and a single teal circular gemstone hanging just below at the center.
    No other lettering, no subtitle, no drop shadow or gradient behind. Pixel logo with large readable faces
    and meticulously handcrafted stone and brass pixels. Include generous margin 8% around entire mark.
    """, ratio="16:9", seed=18205)
    image=Image.open(source)
    art=pixels(image,(512,288),True)
    bounds=art.getbbox()
    if not bounds:
        raise ValueError("Logo has no foreground")
    art.crop(bounds).save(OUT / "pixel_logo.png")


def hud():
    source = edit("pixel_hud", """Asset sheet, exactly one object per equal cell in a 4 COLUMN by 3 ROW grid.
    Pure true solid magenta #FF00FF empty background with neutral outlines only. Crisp tiny top-down fantasy pixel art
    videogame items: rich bronze, enamel glass, pale highlight pixels; centered, use almost 70% of individual cell,
    no labels or numbers or dividers. Row 1 left-to-right: (1) glowing ruby-red faceted HEART life icon with bronze trim,
    (2) dark EMPTY carved bronze heart outline with near-black interior, (3) upright tiny jade green faceted rupee gem,
    (4) little antique bronze key. Row 2: (1) upright silver short sword tipped upper right, (2) circular bronze buckler with
    teal fabric, (3) yew wood bow with nocked gold-tipped arrow, (4) silver metal grappling hook on a short bronze
    chain. Row 3: (1) cobalt ceramic ocarina held horizontally with holes, (2) circular blank bronze frame with dark teal
    center as UI icon backing, (3) round bright honey daylight sun medallion, (4) indigo and pale cyan crescent moon medallion.
    Sheet must not include shadows in background or objects touching each other. Keep exact count and row order.
    """, ratio="4:3", seed=18206)
    image=Image.open(source)
    atlas=Image.new("RGBA",(256,192))
    for row in range(3):
        for col in range(4):
            box=(col*image.width//4,row*image.height//3,(col+1)*image.width//4,(row+1)*image.height//3)
            atlas.paste(pixels(image.crop(box),(64,64),True),(col*64,row*64))
    atlas.save(OUT / "pixel_hud.png")


def frame():
    source=edit("pixel_frame", """A single precise straight-edged 2D square 1:1 videogame HUD window border, front on
    orthographic view. Full bleed to every image edge. Outer thickness only ONE TENTH of total image. Detailed dark carved
    teal slate with a thin outer and inner inlaid antique brass line, four matching small beveled etched brass corner
    fittings with single pale gold highlight pixel. Horizontal and vertical edges only, no perspective or rounded corners.
    Empty interior filled completely with flat near-black navy #0a1119, huge interior greater than 80% total. No additional
    frames, typography, ornament outside corners, text, grids, reflections or scenery. Classic diegetic 1990s dark fantasy
    JRPG HUD, a nine-slice source image drawn at 96x96 native pixels.""", ratio="1:1", seed=18207)
    pixels(Image.open(source),(96,96)).save(OUT / "pixel_frame.png")


def guide(path, combat=False):
    image=Image.new("RGB",(1024,1024),"#ff00ff")
    draw=ImageDraw.Draw(image)
    for row in range(4):
        facing=(-1,0,1,0)[row]
        for col in range(4):
            x,y=col*256+128,row*256+130
            t=(0,22,0,-22)[col]
            draw.ellipse((x-19,y-61,x+19,y-23),fill="#e9bf88")
            draw.polygon([(x-18,y-25),(x+18,y-25),(x+22,y+20),(x-20,y+20)],fill="#b67155")
            for side in (-1,1):
                draw.line(((x+side*10,y+15),(x+side*17+t*side//2,y+48+t*side//2)),fill="#52766e",width=13)
                hx=x+side*33+facing*16; hy=y+12+t*side//2
                if combat:
                    hx=x+facing*(28+col*5)+side*23
                    hy=y+(-25,0,26,-7)[col]
                draw.line(((x+side*18,y-18),(hx,hy)),fill="#caa684",width=11)
                if side==1 and combat and col!=3:
                    draw.line(((hx,hy),(hx+(facing or 1)*34,hy+(-28,0,20,0)[col])),fill="#c8e1e1",width=6)
                if side==-1 and combat and col==3:
                    draw.ellipse((hx-21,hy-20,hx+21,hy+20),fill="#9b774a")
    image.save(path)


def hero():
    design=edit("pixel_hero_design", """Draw one detailed 2x2 show turnaround design sheet for the SAME slender young
    dusky-skinned adult adventurer from image 1 with cropped black hair, rusty vermilion split scarf mantle, pale shirt,
    bronze shoulder plate, smoke teal trousers, silver sword and round bronze buckler. Front, west profile, north back,
    and east 3/4. Crisp square game pixels, entirely isolated bodies on pure #FF00FF solid magenta. Pose relaxed.
    The face is simplified, not anime or exaggerated chibi. Classic adventure protagonist proportional silhouette.
    No labels, no scenery or shadows.""",ratio="1:1",seed=18208)
    def strip(entry):
        kind,combat=entry
        pose=RAW / (kind+"_pose.png")
        guide(pose,combat)
        motion=("Columns: raised sword anticipation, full committed swipe, trailing cape follow through, shield braced."
                if combat else "Columns: standing idle, left stride, passing, right stride. Feet contact at y=72% of cell.")
        source=edit(kind, """Strict 4 columns x 4 rows equally-sized sprite atlas. Image 2 locks explorers appearance;
        image 3 is exact animation guide. One body inside middle 64% of each cell with 17% clear padding above
        and around each side. Row order: west (facing left), north (back facing viewer), east (facing right),
        south (front facing viewer). Same character proportions and scale in all sixteen poses. """+motion+"""
        Pure flat #FF00FF background without gradients or noise. Hands and silver sword must never cross cell boundary.
        No lettering, ground, cast shadow or guides. Classic carefully authored SNES 16-bit action adventure sprite with
        clean pixel clusters, a russet scarf, black hair silhouette and clearly visible brass on greenish costume.
        """,(design,pose),"1:1",18210+combat)
        image=Image.open(source)
        pair=Image.open(normal(kind,source)).convert("RGB").resize(image.size,Image.Resampling.LANCZOS)
        albedo=Image.new("RGBA",(256,256))
        normals=Image.new("RGB",(256,256),"#8080ff")
        for row in range(4):
            for col in range(4):
                box=(col*image.width//4,row*image.height//4,(col+1)*image.width//4,(row+1)*image.height//4)
                at=(col*64,row*64)
                albedo.paste(pixels(image.crop(box),(64,64),True),at)
                normals.paste(pair.crop(box).resize((64,64),Image.Resampling.LANCZOS),at)
        albedo.save(OUT / (kind+".png"))
        normals.save(NORMALS / (kind+"_normal.png"))
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(strip,[("pixel_hero",False),("pixel_hero_combat",True)]))


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("target",choices=("style","all","world","title","logo","hud","frame","hero"))
    target=parser.parse_args().target
    if target=="style":
        style_key()
    elif target=="all":
        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(lambda make:make(),(world,title,logo,hud,frame,hero)))
    else:
        globals()[target]()
