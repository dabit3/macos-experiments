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


ENEMIES = {
    "sentry": "squat adult-sized moss knight, tarnished angular bronze helmet with a single amber eye slit, chipped moss-green slate armor, a notched axe and cloth wrappings",
    "wisp": "small levitating wraith, ivory funerary mask with three dark eye slits, layered violet shroud, ragged pointed tail and two little cyan flames",
    "guardian": "towering ancient slate golem twice the height of the hero, broad asymmetric pillar fists, bronze joints, moss and a deep-set brass clock dial glowing cyan in its chest",
}


def sheet(kind, source, columns=4, rows=4, size=64):
    image=Image.open(source)
    pair=Image.open(normal(kind,source)).convert("RGB").resize(image.size,Image.Resampling.LANCZOS)
    atlas_size=(size*(1 << (columns-1).bit_length()),size*(1 << (rows-1).bit_length()))
    albedo=Image.new("RGBA",atlas_size)
    normals=Image.new("RGB",atlas_size,"#8080ff")
    for y in range(rows):
        for x in range(columns):
            box=(x*image.width//columns,y*image.height//rows,(x+1)*image.width//columns,(y+1)*image.height//rows)
            at=(x*size,y*size)
            albedo.paste(pixels(image.crop(box),(size,size),True),at)
            normals.paste(pair.crop(box).resize((size,size),Image.Resampling.LANCZOS),at)
    albedo.save(OUT / (kind+".png"))
    normals.save(NORMALS / (kind+"_normal.png"))


def enemy(name):
    subject=ENEMIES[name]
    seed=18300+list(ENEMIES).index(name)*10
    design=edit("pixel_"+name+"_design",f"""An exact 2x2 video game monster turnaround design sheet of {subject}.
    Each equal cell is one full body centered with padding and 3/4 overhead game camera. Top-left faces front,
    top-right west profile, bottom-left faces away, bottom-right east profile. Match image 1 pixel resolution
    and dark fantasy scale. Pure flat #FF00FF chroma backdrop, no ground, shadows, labels, numbers or borders.
    """,ratio="1:1",seed=seed)
    def poses(entry):
        motion,special=entry
        kind="pixel_"+name+("_combat" if special else "")
        pose=RAW/(kind+"_pose.png")
        guide(pose,special)
        source=edit(kind,f"""Precisely 4 columns by 4 rows of centered separate equal square videogame animation
        cells for the exact identity in image 2: {subject}. Image 3 poses indicate only pose center, direction,
        head and feet registration. Row facing: west, north back, east, south front. {motion}
        Put every monster in no more than 70% of its cell. Keep feet on same y=71% baseline in all poses except
        death; no asset crossing into another frame. Large clean pure flat #FF00FF field, no floor, shadows,
        dividers or text. Crisp small readable overhead game sprites.
        """,(design,pose),"1:1",seed+1+special)
        sheet(kind,source)
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(poses,[
            ("Columns idle, advance with left leg, weight at center, advance with right leg. If floating, billow and bank in four distinct positions.",False),
            ("Columns 1 tense backward windup, 2 aggressive extended strike with own weapon or fist, 3 reeling stagger hit leaning back, 4 death crumpled on floor, rubble or fading cloth.",True)]))


def minimap():
    source=edit("pixel_map", """One hand painted overhead antique dark vellum dungeon map for a videogame HUD.
    Image 2 is the precise floor layout: three side-by-side square chambers, narrow west-to-east hallway between
    first and middle chamber in lower-middle, a dark river rift between second and third chamber. Proper geometry:
    trace the blueprint exactly, no other room or path. Umber paper, rich rust on creases, thin deliberate hand-inked
    paths, pale warm tan floors inside each room, thin moss symbol clusters, tiny stone shrine diamond,
    emerald triangle at the far room center, teal ripples in the rift, mysterious scratches. Camera perpendicular
    and flat, edge to edge, no UI frame or text or compasses. Astoundingly clear at tiny UI scale.
    """,(A/"plan/map_plan.png",),"16:9",18333)
    pixels(Image.open(source),(180,112)).save(OUT/"pixel_map.png")


def props():
    kind="pixel_props"
    source=edit(kind,"""Fixed 4 COLUMN by 2 ROW isolated videogame prop atlas. Pure flat #FF00FF background,
    one sprite centered in each cell with 20% padding, no text or shadows. Overhead 3/4 front view in every cell.
    Row 1: (1) stone and brass brazier with little burnt coals, (2) tall broken fluted limestone pillar with
    trailing ivy down face, (3) overhanging several long broad botanical vines trailing down from off-screen,
    (4) half-collapsed dark stone arch with moss. Row 2: (1) waist-high ancient tilted readable stone tablet
    carved with cyan markings but no western letters, (2) a small crimson circular copper arrow sigil target,
    (3) large brass and cyan grappling ring mounted on a short stone tripod, (4) decorative cyan fern cluster
    with teal crystals and tiny mushrooms. Exact grid and order. Sharp deliberate pixels with texture.
    """,ratio="16:9",seed=18334)
    sheet(kind,source,4,2,128)


EFFECTS = {
    "sword":"A thin sweeping golden sector slash with a silver hot edge and amber fragments",
    "bow":"A small sharp honey-gold arrow glint with a white core tapering trail",
    "hook":"A silver chain-ring impact with ice-blue sparks and diamond shapes",
    "ocarina":"Turquoise sound rings and a trail of sparse shining musical motes",
    "era":"Cyan time magic wave front in a circular glyph with discrete ivory clock ticks and spark fragments",
}


def effect(name):
    kind="pixel_"+name
    subject=EFFECTS[name]
    seed=18340+list(EFFECTS).index(name)*2
    static=edit(kind+"_static",f"""ONE hand drawn small videogame VFX sprite of: {subject}. No floor or
    characters. Visible hard clean pixel edges, pure flat #FF00FF backdrop, central effect with wide clear margin.
    """,ratio="1:1",seed=seed)
    refs=Image.new("RGB",(1024,768),"#ff00ff")
    icon=Image.open(static).convert("RGB").resize((256,256),Image.Resampling.LANCZOS)
    for y in range(3):
        for x in range(4):
            refs.paste(icon,(x*256,y*256))
    template=RAW/(kind+"_template.png")
    refs.save(template)
    source=edit(kind,f"""Follow image 2 EXACT 4 columns by 3 rows equal tiles. Animate this effect: {subject}.
    Chronological frames left to right then downward: 1 first little glint, 2 onset, 3 trail starts, 4 turning
    point, 5 full arc or ring, 6 slightly expanded, 7 escaping flecks, 8 thin trailing whorls, 9 small distant
    flecks, 10 dissolves, 11 two single pixels, 12 final fleck. Effect must not touch adjacent cells. Keep
    pure exact #FF00FF behind and between effects, no dividers numbers text or scenery. Discrete visible pixels.
    """,(template,),"4:3",seed+1)
    sheet(kind,source,4,3)


MOTIONS = {
    "stride":"Even 8-frame cyclic gait: left contact, left weight down, right foot passing under body, left heel raised, right contact, right weight down, left passing, right heel raised. Fixed body registration, clearly alternate the two distinct boots; cloth swings a pose behind the body. For a ghost, the same cadence billows its shroud instead of feet.",
    "run":"Eight-frame cyclic committed run: left contact, left compression, right passing and hips rising, left toe push and suspended right knee, then repeat with mirrored legs. Strong lean and staggered swinging arms. Scarf whips a full frame behind.",
    "strike":"Eight consecutive attack poses: ready, gather weight, distinctly recoil in anticipation, attack extension, maximum impact extension, follow-through, settle, ready. Keep body registered, move shoulders and hips as well as weapon. For the stone Warden use an overhead double-fist slam; for the ghost a slashing lunge, for the knight its axe, for the hero a low sword cut.",
    "reactions":"Eight poses in order: neutral idle breathing in, breathing out, turning toward facing row leading with the head, committed turn leading with the hips, torso flinches backward weapon close, catches balance still recoiling, knees buckle and weapon drops, collapsed motionless (ghost dissolves into ragged cloth, golem crumbles into stones).",
}


def cadence_guide(path, motion):
    image=Image.new("RGB",(1792,896),"#ff00ff")
    draw=ImageDraw.Draw(image)
    for y,(fx,fy) in enumerate(((-1,0),(0,-1),(1,0),(0,1))):
        for x in range(8):
            cx,cy=112+x*224,104+y*224
            a=np.pi*x/4
            step=int(np.cos(a)*(34 if motion=="run" else 24))
            lean=12 if motion=="run" else 0
            lift=abs(int(np.sin(a)*6))
            if motion=="strike":
                lean=(-1,-7,-16,8,21,17,8,0)[x]
                lift=(0,0,2,2,-7,-12,-5,0)[x]
            if motion=="reactions":
                lean=(0,0,-6,8,-19,-12,-7,2)[x]
                lift=(2,-2,0,0,0,-8,-25,-43)[x]
            h=(cx+fx*lean,cy-35+fy*lean//2-lift)
            draw.ellipse((h[0]-12,h[1]-12,h[0]+12,h[1]+12),fill="#e9bf88")
            draw.line((h,(cx,cy+20-lift//2)),fill="#aa684e",width=27)
            for side in (-1,1):
                dx=fx*step*side+side*(9 if fx else 13)
                dy=fy*step*side//2
                foot=(cx+dx,cy+58+dy-max(0,side*int(np.sin(a)*16)))
                draw.line(((cx+side*9,cy+17-lift//2),foot),fill="#547976",width=9)
                draw.rectangle((foot[0]-6,foot[1]-4,foot[0]+6,foot[1]+2),fill="#6a473b")
                sw=((-14,-30,-43,19,45,30,8,0)[x] if motion=="strike" else -side*step//2)
                hand=(cx+side*23+fx*(lean+sw),cy+4+fy*sw//2-lift)
                draw.line(((h[0]+side*11,h[1]+18),hand),fill="#ca9671",width=8)
                if side==1 and motion=="strike":
                    draw.line((hand,(hand[0]+fx*(17+sw//2),hand[1]+fy*18-18)),fill="#f4e7bc",width=5)
    image.save(path)


def cadence(actor,motion):
    kind=f"pixel_{actor}_{motion}"
    guide_file=RAW/(kind+"_guide.png")
    design=RAW/f"pixel_{actor}_design.png"
    previous=OUT/f"pixel_{actor}.png"
    subject=ENEMIES.get(actor,"slender dark-haired young explorer with bronze shield, steel sword, and a trailing rust-red cape")
    cadence_guide(guide_file,motion)
    source=edit(kind,f"""Game sprite sheet for the IDENTICAL {subject} shown in image 2 and existing tiny sprites image 4.
    Follow image 3 EXACTLY as an eight column, four row guide. 32 cells, same sized. In strict order rows face WEST (left),
    NORTH (back), EAST (right), SOUTH (front). Each cell contains ONE complete character centered. Match all rows to the
    same shoulder height and same size, feet baseline about y=72% within each cell. Keep generous empty magenta gutters
    and isolate every sprite. No cast shadow. Pure flat #FF00FF everywhere behind characters. Precise authored 16 bit
    shapes; dark outlines, painterly highlights; do not redraw outfit or weapon.
    The motion, column by column left-to-right: {MOTIONS[motion]}
    """,(design,guide_file,previous),"16:9",18500+list(("hero",*ENEMIES)).index(actor)*10+list(MOTIONS).index(motion))
    sheet(kind,source,8,4)


def ending_banner(word):
    kind="pixel_"+word
    tone="warm amber, a small turquoise keystone and rising laurel engraving" if word=="victory" else "tarnished silver, a dark oxblood keystone and split downward-pointing engravings"
    source=edit(kind,f"""One wide cinematic end-of-level game banner isolated entirely on perfect
    flat chroma #FF00FF, lettered exactly '{word.upper()}' in large ornate custom Roman serif capitals,
    embossed ivory metal like image 2. A SINGLE slim carved runestone plaque with narrow pointed wings,
    {tone}. Typeface and edges drawn by hand in the style of the game logo. Very wide and short, at least
    five times wider than tall, straight and front on. Do not add prose, sparkle, floor, scene or drop-shadow.
    """,(OUT/"pixel_logo.png",),"21:9",18549+(word=="defeat"))
    art=pixels(Image.open(source),(658,282),True)
    art.crop(art.getbbox()).save(OUT/(kind+".png"))


def menu_frame():
    source=edit("pixel_menu_frame","""One flat square nine-slice inventory frame for a dark fantasy console game.
    The edges, exactly outer 12 percent, are a straight frame of engraved blue-green sandstone and regular inlaid
    bronze with turquoise gemstones only at the four corners. The inner 76% square is entirely flat uniform dark
    charcoal teal parchment, devoid of objects, grids, typography, letters, rules, reflection or decoration.
    Front on, hard edges square not rounded, no bevel perspective, frame touches all four edges exactly.
    """,ratio="1:1",seed=18551)
    pixels(Image.open(source),(128,128)).save(OUT/"pixel_menu_frame.png")


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("target",choices=("style","all","world","title","logo","hud","frame","hero","chapter","motion"))
    target=parser.parse_args().target
    if target=="style":
        style_key()
    elif target=="all":
        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(lambda make:make(),(world,title,logo,hud,frame,hero)))
    elif target=="chapter":
        jobs=[(enemy,key) for key in ENEMIES]+[(minimap,None),(props,None)]+[(effect,key) for key in EFFECTS]
        with ThreadPoolExecutor(max_workers=7) as pool:
            list(pool.map(lambda job:job[0]() if job[1] is None else job[0](job[1]),jobs))
    elif target=="motion":
        with ThreadPoolExecutor(max_workers=9) as pool:
            jobs=[pool.submit(cadence,actor,motion) for actor in ("hero",*ENEMIES)
                  for motion in MOTIONS if motion!="run" or actor=="hero"]
            jobs.extend(pool.submit(ending_banner,w) for w in ("victory","defeat"))
            jobs.append(pool.submit(menu_frame))
            for job in jobs:
                job.result()
    else:
        globals()[target]()
