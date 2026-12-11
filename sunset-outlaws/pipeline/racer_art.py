import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import json

import numpy as np
from PIL import Image

from fal_client import ROOT, generate, image_ref, paint
from spectrogram_to_audio import synthesize

RAW = ROOT / "assets/raw/racer"
OUT = ROOT / "game/assets"
STYLE = ROOT / "assets/style/vice_key.png"
KEY_PROMPT = ("Canonical premium arcade kart racing key art: a low chase camera behind an orange dune kart "
              "with wide tires, roll cage, and bright blue boost sparks. A pack of colorful karts races along "
              "a sweeping Ocean Drive in retrofuturist Miami Beach: pastel art deco hotels and angled neon "
              "signs, tropical palms with long shadows, hibiscus, striped umbrellas, and cyan ocean beyond "
              "the beach railings. Rich late-afternoon sunlight from the right. Detailed stylized 3D game art "
              "with vivid color, clear silhouettes, and strong velocity. Leave the left third comparatively "
              "dark for title graphics. No UI, lettering, logos, or watermarks.")
PROMPTS = {
    "sky": ("A seamless panoramic game sky panorama. Only sky above a perfectly flat clear ocean horizon on the BOTTOM 12%, no sun disk, no roads or buildings or trees. Exquisite hand-painted highly detailed warm South Florida golden-hour cumulus clouds, dramatic pink blush illuminated by peach sunlight in the low center-left, clean cobalt and dreamy lavender high above. The cloud formations are soft but rich with crisp internal detail, saturation as reference. Wide outdoor location establishing shot.", "21:9"),
    "facades": ("A game texture atlas of exactly 3 columns and 2 rows, each cell completely filled edge-to-edge by a flat square front elevation of a South Beach art deco building facade. Orthographic material render face on, zero perspective, no sides or roof visible and no background. No letters. Row 1 left pastel shell-pink deco hotel with horizontal turquoise neon and bright dark teal windows, center pale ivory yellow art-deco hotel with mint windows and lavender arches, right teal and periwinkle ocean hotel with cream ribbing. Row 2 left salmon and yellow pastel condo with blue glass, middle cerulean high rise with saturated aqua window glazing and ribbons, right cream deco driving club with crimson plinth and repeating balconies. Palatial ornamental detail and cohesion with reference. Absolute rigid equal size grid, no gutters, no margins, no frames.", "3:2"),
    "props": ("Exactly four separate video game sprite shapes in a strict 2x2 grid with one prop centered in each square quadrant. Top left tall single slender Florida palm tree about 8m with elegant curved trunk, lush fine leaflets grouped into sweeping fronds. Top right broad shorter coconut palm tree with thick curved trunk deep green gold lit leaflets. Bottom left dense low hibiscus hedge with emerald leaves and coral blooms. Bottom right elegant South Beach striped turquoise and white beach parasol on slender pole. Entire silhouettes visible, not cropped, pure flat vivid key-magenta #ff00ff background without shadows, lettering or borders; no magenta in the props. Ultra clean detailed contemporary stylized video game painted realism, warm late afternoon key light.", "1:1"),
    "materials": ("Seamless texture atlas exactly 2x2 same size cells edge-to-edge. Game PBR orthographic straight-down swatches with flat diffuse lighting, no depth perspective or drop shadows, strictly tileable. Top-left finely textured smooth clean slate-purple dark gray asphalt with faint tire dust and small aggregate, NO paint or lines. Top-right pale pink and warm ivory concrete aggregate tiles used in Miami sidewalks. Bottom-left pale peachy white South Beach sand with tiny ripples, bright warm and subtle. Bottom-right saturated South Florida sea surface in deep cyan turquoise, fine repeating stylized glint structure with cyan and cream ripples, no horizon or objects. Match reference game colors, no hard black lines, no gutters, no words.", "1:1"),
    "wordmark": ("Create a bespoke distinctive polished premium game LOGO that literally reads SUNSET OUTLAWS. ONLY those two correctly spelled words in two wide centered lines. Top line SUNSET, larger bottom line OUTLAWS. Late 80s Florida arcade racing brand, fiercely forward tilted, chunky wide custom racing block letters with sculpted off-white, pale apricot and salmon surfaces, tiny turquoise accent notch, sharp square angular glyphs and cool deep navy extruded paper-cut drop shadow, explosive kinetic slanted layout. Absolutely NO other words, signage, icons, figures, gradients or sparkles outside the mark. Whole logo centered with clear margins on flat pure key-magenta #ff00ff field; do not use magenta in lettering.", "4:3"),
    "kart": ("Single vivid orange street kart with wide black slick tires, low body, tow hook, cyan headlights, visible central seat and gold open-face helmet of driver. Exactly four orthographic views in equal 2x2 grid: front three-quarter, rear three-quarter, left side, top down. Industrial toy hero design in an incredible modern arcade racer. No lettering or frames or shadows outside kart. Flat exact pure #ff00ff background. Keep each complete silhouette inside its quadrant.", "1:1"),
    "items": ("Six game item icons in strict equally sized grid 3 columns and 2 rows, isolated with generous padding. Top row: green aerodynamic turtle-shell-inspired toy bumper projectile with white rim; red aerodynamic bumper projectile with white rim and tiny fins; shiny turquoise soda nitro bottle with pink lightning decal. Bottom row: ludicrous black-and-yellow leaking oil can with drip; bright gold five point star with sunglasses; gold casino chip with carved letter S. Each item stylized rendered handheld vinyl toy with cast shadows inside silhouette, consistent elevated 3/4 camera and warm highlights, no labels, no UI frame or borders, flat #ff00ff background. Do not use magenta on objects.", "3:2"),
    "effects": ("Bright isolated 2D game VFX sprite sheet, one precisely centered graphic in each square cell of a 3 by 2 grid, with generous empty gutters. Pure black background for additive light blending. Top row: an explosive diagonal fan of fine blue electric tire sparks; then the same sharp comet sparks in flame orange; then the same fine sparks in electric lilac-purple. Bottom row: turquoise round plasma burst with dark core; hard round golden flash with gold flecks; cyan iridescent energy starburst with prismatic white highlights. Hand-painted precision, very sharp streaks and white cores, sparse dark falloff to perfectly black borders. No words, no frames, no roads or karts.", "3:2"),
    "crowd": ("An isolated group of 14 cheering stylized 3D arcade kart racing fans in late summer Miami streetwear. Front view at spectator eye height, sun-gold highlights, colorful shirts, caps, two teal or coral pennants raised, friendly diverse adult characters. All faces and hands fit the frame, shoes visible, crowd fills width. No signs or text. Pure solid key magenta #ff00ff field, no magenta in objects, no floor shadows. A single cutout game billboard with rich painterly texture and strong clear outline.", "16:9"),
    "sunset": ("A breathtaking golden sunset Miami oceanfront establishing background for a 3D kart racing podium. Camera at standing height looking over serene saturated teal tropical water, clean wide horizontal bay with rocky distant island and warm coral, pink and amber clouds, a brilliant orange sun at the right quarter reflecting across ocean, distant silhouettes of palms and an Art Deco boardwalk at far left edge only. No roads, no people, no boats in foreground, no text, no logos. Fill the frame with an actual highly detailed rendered cinematic evening panorama. Bay horizon just below center.", "21:9"),
    "selector": ("One small isolated hand-painted right-pointing racing pinstripe selector ornament, a sweeping ivory enamel and seafoam brushstroke with a pointed nose on the right and two tapering ivory trails to the left. Organic brush edges and elegant automotive sign painting, crisp silhouette readable at 45 pixels. No background inside the mark, no plaque, no border, no button, no letters or other elements. Centered with clean margins on a single flat solid key magenta #ff00ff background; strictly no magenta in the mark.", "16:9"),
    "roulette": ("Isolated video game HUD item roulette housing, front orthographic. Near square racing gauge, dark midnight teal flat empty center, ivory and aquamarine painted enamel rim with polished steel mounting rivets and restrained deco stripes. Center is large and completely blank for an icon. No text, no symbol, unmistakable dimensional hand-painted hardware with distinct rim and small lower lip. Exterior field pure chroma key magenta #ff00ff, no magenta in object.", "1:1"),
    "plaque": ("One extremely wide and shallow isolated motorsport results plaque, 7:1 proportions, front orthographic, pale warm ivory enamel sign with visible subtle hand-painted wear and inlaid teal speed stripes ONLY near each outer end. Center 80 percent clean flat light cream for dark standings type; no characters, symbols, text, logos or external shadow. Solid pure magenta #ff00ff background, no magenta in plaque. Full object centered, single shape.", "4:1"),
    "liveries": ("2 columns by 4 rows precise atlas, each cell fully occupied by an orthographic wide rectangular bodywork decal from an authentic retro Miami kart racing sponsor. No kart image, only graphic decals flat. Eight different bold racing liveries in reading order: coral shark, cyan wave, lime lightning, pink flamingo, lavender snake, gold sun, silver ghost, deep teal sailfish. Distinct cream speed stripes, racing team pictograms, fine sponsor typography, colored stripes on near-black navy. Strict evenly aligned grid, no gutters or margins.", "1:1"),
    "beachbay": ("High fidelity realistic stylized 3D coastal racing game scene, evening South Beach service bay open to the ocean, tiled Art Deco architecture, shaded upper left, polished retro motorsport service equipment on the edges, view of sunset-lit palms and cyan ocean across the right rear, beach boardwalk and pink stone. Eye level camera, clear empty center and bottom foreground where a real 3D kart will be composited. No karts, drivers, lettering or UI. Extremely precise video game environmental art.", "16:9"),
    "audio_sheet": ("Six sound-effect spectrograms — nothing else. A 3 columns by 2 rows equal cells atlas. Each panel completely black with only the painted sound spectrum, no labels, ticks, grids, margins or frames. Time runs left to right for 0.55s, frequency runs from 80Hz bottom to 10kHz top on log scale. Row 1 col 1 a short chunky ascending laser chirp with a harmonic at twice the frequency; col 2 two stacked peaks and upward low engine woosh; col 3 broadband bright burst at 10% decaying down with low rumble. Row 2 col 1 a short staccato high click with grain; col 2 running series of double thin bright bands, drift tire scrape; col 3 sharp impact into long curving bright bass note. Color and white amplitude on pure black, no fade around edges outside the signal.", "3:2"),
    "music_sheet": ("Paint one continuous wide rectangular audio spectrogram on pure black. No landscape, no subject, no text, no margins, no grid. Time left to right is an exactly 4-second loop of 120 BPM 1980s Miami synthwave video-game bass line. Frequency bottom-to-top is logarithmic 80Hz to 10kHz. Warm magenta and cyan spectral intensity. Eight evenly spaced warm bursts at 100–170Hz with long horizontal bands at 220, 440 and 660 Hz in groups, additional ascending thin horizontal ribbons from 500 to 1300 Hz in a four-note repeating phrase, bright fine snare transients at about 25% and 75%, soft hi hat dithering above 5000 Hz. Full width black background and sparse contrast. Electronics visualization, no lettering.", "4:1"),
}


def atlas(image, cols, rows):
    return [image.crop((round(x*image.width/cols), round(y*image.height/rows),
                       round((x+1)*image.width/cols), round((y+1)*image.height/rows)))
            for y in range(rows) for x in range(cols)]


def keyed(image):
    pixels = np.array(image.convert("RGB"), dtype=np.int16)
    r,g,b = pixels.transpose(2,0,1)
    excess = np.minimum(r,b) - g
    mask = (r > 140) & (b > 125) & (excess > 52)
    alpha = np.uint8(~mask) * 255
    pixels[mask] = 0
    return Image.fromarray(np.dstack((pixels.astype(np.uint8), alpha)), "RGBA")


def export(im, key, size, alpha=False, crop=False):
    if alpha:
        im = keyed(im)
        if crop and im.getbbox():
            im = im.crop(im.getbbox())
    im.thumbnail(size, Image.Resampling.LANCZOS)
    path = OUT / f"race-{key}.{'png' if alpha else 'webp'}"
    if alpha:
        im.save(path, optimize=True)
    else:
        im.convert("RGB").save(path, quality=89, method=6)
    return path


def normals(path):
    image = Image.open(path).convert("RGB")
    strip = image.height//8
    guide = Image.new("RGB", (image.width, image.height+strip), "#808080")
    guide.paste(image, (0,0))
    guide.paste(Image.open(STYLE).convert("RGB").resize((strip*2,strip)), (0,image.height))
    guide_file = RAW / f"{path.stem}-normal-input.png"
    guide.save(guide_file)
    f = generate("normals", RAW / f"{path.stem}-normal.png",
                 {"image_url":image_ref(guide_file), "task":"surface_normals", "resolution":"2K",
                  "prompt":"Keep every position aligned. The far bottom small strip is only style reference. Translate the upper atlas one-to-one into a camera-space surface normal atlas, flat areas RGB 128 128 255."},
                 field="image")
    result=Image.open(f).convert("RGB")
    return result.crop((0,0,result.width,round(result.height*image.height/(image.height+strip))))


def produce(name):
    prompt, ratio = PROMPTS[name]
    raw = paint(RAW / f"{name}.png", prompt, STYLE, ratio=ratio)
    im = Image.open(raw)
    if name in ("sky","wordmark","kart","crowd","sunset"):
        export(im,name,(1600,800) if name in ("sky","sunset") else (1050,850),
               alpha=name not in ("sky","sunset"),crop=name in ("wordmark","crowd"))
    elif name in ("roulette","plaque","beachbay","liveries"):
        if name=="liveries":
            for i,tile in enumerate(atlas(im,2,4)):
                export(tile,f"liveries-{i}",(384,224))
            for i,tile in enumerate(atlas(normals(raw),2,4)):
                export(tile,f"liveries-n{i}",(384,224))
        else:
            export(im,name,(1600,900) if name=="beachbay" else (480,300),alpha=name!="beachbay",crop=name!="beachbay")
    elif name=="selector":
        export(im,name,(256,128),alpha=True,crop=True)
    elif name in ("facades","materials","props","items","effects"):
        cols,rows = (3,2) if name in ("facades","items","effects") else (2,2)
        for i,tile in enumerate(atlas(im,cols,rows)):
            max_size=(360,360) if name in ("facades","materials") else (300,300)
            export(tile,f"{name}-{i}",max_size,alpha=name in ("props","items"),crop=True)
        if name in ("facades","materials"):
            for i,tile in enumerate(atlas(normals(raw),cols,rows)):
                export(tile,f"{name}-n{i}",(360,360))
    elif name == "audio_sheet":
        for snd,spectrum in zip(("coin","boost","hit","item","drift","go"),atlas(im,3,2)):
            synthesize(spectrum, OUT / f"race-{snd}.wav", .56)
    elif name == "music_sheet":
        synthesize(im, OUT / "race-music.wav", 4)


def roughness():
    for name,count in (("facades",6),("materials",2)):
        for i in range(count):
            im=Image.open(OUT / f"race-{name}-{i}.webp")
            pixels=np.asarray(im.convert("RGB"),dtype=np.float32)/255
            r,g,b=pixels.transpose(2,0,1)
            if name=="facades":
                glass=np.clip((g+b-2*r)*2.9,0,1)
                values=.94-.65*glass
            else:
                values=(.34 if i==0 else .68)+(r+g+b)*(.57 if i==0 else .11)
            Image.fromarray(np.uint8(np.clip(values,0,1)*255)).save(OUT / f"race-{name}-r{i}.webp",lossless=True)


def bundle():
    roughness()
    textures={}
    audio={}
    for path in sorted(OUT.glob("race-*")):
        key=path.stem[5:]
        data=base64.b64encode(path.read_bytes()).decode()
        if path.suffix in (".webp",".png"):
            textures[key]="data:image/"+path.suffix[1:]+";base64,"+data
        elif path.suffix==".wav":
            audio[key]=data
    (OUT/"racer.js").write_text("globalThis.RACE_ART="+json.dumps(textures,separators=(",",":"))+
                               ";\nglobalThis.RACE_AUDIO="+json.dumps(audio,separators=(",",":"))+";\n")


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("assets", nargs="*", help="Names to generate (all if omitted); bundle skips fal calls")
    args=parser.parse_args()
    RAW.mkdir(parents=True,exist_ok=True)
    if args.assets != ["bundle"]:
        paint(STYLE, KEY_PROMPT, ratio="16:9")
        export(Image.open(STYLE), "key", (1800,1020))
        with ThreadPoolExecutor(max_workers=5) as workers:
            list(workers.map(produce,args.assets or list(PROMPTS)))
    bundle()


if __name__=="__main__":
    main()
