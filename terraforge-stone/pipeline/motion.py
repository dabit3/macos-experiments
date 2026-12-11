"""Paint grounded, pose-conditioned isometric animation cycles."""
from concurrent.futures import ThreadPoolExecutor
import json
from math import cos, pi, sin
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import label

from fal_client import paint, style_key
from postprocess import atlas, keyed
from wilds import ART, NORMAL, RAW

DIRECTIONS = ("toward camera", "down-right in screen space", "directly right",
              "up-right in screen space", "away from camera")
ACTORS = {
    "builder": "human builder, compact rust hood and steel pickaxe",
    "skitter": "armored obsidian cave wolf, bright cobalt eyes",
    "stalker": "lean violet cave predator, sickle claws and turquoise eyes",
    "golem": "massive granite guardian, incandescent amber eyes",
}
DESCRIPTIONS = {
    "walk": "right foot contact, right loading, right passing, right lift, mirrored left contact, left loading, left passing, left lift",
    "run": "right extended contact, compress, passing, aerial push-off, then mirrored left contact, compress, passing and aerial push-off",
    "vault": "ready, deep crouch, push off, tuck knees, airborne brace, feet down, impact compression, recover",
    "turn": "neutral, glance, shoulders follow, lead foot pivots, hips follow, rear foot pivots, settle, neutral",
    "mine": "ready, draw back, overhead, swing starts, angled downward impact, low follow-through, rebound, recover",
    "attack": "ready, tense, shoulder wind-up, lunge forward, extended strike, follow through, pull back, recover",
    "recoil": "brace, struck, shoulders snap backward, step back, crouch, lift, settle, ready",
    "death": "upright, impact, snap backward, buckle, sink, collapse, impact on ground, motionless low body",
}


def poses(path, actions, direction, wolf):
    extent = 256
    image = Image.new("RGB", (extent * 4, extent * (len(actions) * 2)), "#ff00ff")
    draw = ImageDraw.Draw(image)
    turn = sin(direction * pi / 4)
    for row, action in enumerate(actions):
        for frame in range(8):
            x, foot = (frame % 4) * extent + 128, (row * 2 + frame // 4) * extent + 205
            phase = frame * pi / 4
            gait = action in {"walk", "run"}
            stride = (26 if action == "walk" else 42) * cos(phase) if gait else 0
            crouch = {"vault": (0, 23, 10, 11, 15, 2, 24, 0),
                      "attack": (0, 3, 15, 13, 6, 9, 7, 0),
                      "mine": (0, 8, 0, 3, 23, 25, 8, 0),
                      "recoil": (0, 14, 27, 19, 14, 8, 4, 0),
                      "death": (0, 7, 15, 35, 55, 75, 91, 93)}.get(action, (0,) * 8)[frame]
            lean = {"attack": (0, -5, -15, 4, 24, 19, 11, 0),
                    "recoil": (0, -14, -24, -15, -8, -5, 0, 0),
                    "death": (0, -12, -25, -32, -40, -41, -41, -41),
                    "turn": (0, 6, 12, 14, 7, -4, -2, 0)}.get(action, (0,) * 8)[frame]
            torso = (x + lean, foot - (76 if wolf else 135) + crouch * (.65 if wolf else 1))
            hips = (x, foot - (58 if wolf else 70) + crouch * .52)
            draw.line([torso, hips], fill="#82968f", width=31)
            draw.ellipse((torso[0]-17,torso[1]-27,torso[0]+17,torso[1]+8), fill="#e3ae75")
            for side in (-1, 1):
                reach = stride * side
                knee = (x + 15 * side + reach * .56 * turn, foot - 35 + crouch * .2)
                ground = (x + 17 * side + reach * turn, foot - max(0, sin(phase) * side) * (17 if gait else 0))
                draw.line([hips, knee, ground], fill="#594a46" if side<0 else "#9c7161", width=13)
                shoulder = (torso[0]+side*13, torso[1]+10)
                hand_z = (0, 22, 50, 22, -10, -19, -8, 0)[frame] if action=="mine" else 0
                hand = (shoulder[0] - reach * turn * .62 + lean * .5, torso[1] + 43 - hand_z)
                draw.line([shoulder,(shoulder[0]+side*10,shoulder[1]+18),hand],fill="#c68967",width=11)
            if wolf:
                draw.line([(x-42,foot-63),(x+26,foot-69)], fill="#809591", width=30)
                draw.line([(x-32,foot-57),(x-40-stride*.4,foot),(x-30-stride*.4,foot)], fill="#a17562", width=11)
    image.save(path)


def cycle(style, actor, direction, actions):
    identity = RAW / f"{actor}_identity.png"
    if not identity.exists():
        identity = ART / f"{actor}.png"
    name = f"motion-{actor}-{direction}-{actions[0]}"
    guide = RAW / f"{name}-guide.png"
    poses(guide, actions, direction, actor == "skitter")
    count = len(actions) * 2
    plan = " ".join(f"Rows {i*2+1} and {i*2+2}: {action}, eight successive frames: {DESCRIPTIONS[action]}." for i, action in enumerate(actions))
    source = paint("edit", name, f"""Animation production sheet for a painterly isometric RPG, {ACTORS[actor]}. Reference 1 sets visual style, 2 exact character identity, 3 exact frame order and pose. Character faces {DIRECTIONS[direction]}, orthographic camera from above. EXACT 4 columns x {count} rows equal-size cells. Read LEFT to RIGHT and TOP to BOTTOM, never repeat positions. {plan} Keep the render size, camera and costume identical in all frames. Anchor the floor at the same point in every cell; airborne poses are drawn compact and the game handles translation. No ground, labels, grid, shadow or trails. Pure solid #FF00FF chroma background. Maintain 12% empty cell margins; nothing crosses a cell boundary. Finely rendered silhouettes and isolated hands and feet.""",
                   (style, identity, guide), "1:1" if count == 4 else "16:9")
    paint("normal", name+"_n", "Tangent-space RGB surface normals; preserve exact frame positions.", (source,),
          "1:1" if count == 4 else "16:9")


def pack(jobs):
    manifest = {}
    for actor, direction, actions in jobs:
        name = f"motion-{actor}-{direction}-{actions[0]}"
        count = len(actions) * 2
        art = RAW / f"{name}.png"
        normal = RAW / f"{name}_n.png"
        if not art.exists() or not normal.exists():
            continue
        path = f"{name}.webp"
        boxes = motion_boxes(art, count)
        atlas(art, 4, count, 160, ART / path, chroma=True, boxes=boxes)
        atlas(normal, 4, count, 160, NORMAL / path, boxes=boxes)
        if name == "motion-skitter-2-walk":
            mirror_frames(ART / path, range(4, 8))
            mirror_frames(NORMAL / path, range(4, 8), normal=True)
        manifest[name] = [4, count, path, path]
    (ART / "motion.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Packed {len(manifest)}/{len(jobs)} pose atlases", flush=True)


def motion_boxes(art, rows):
    with Image.open(art) as raw:
        image = keyed(raw)
    alpha = image.getchannel("A")
    bounds = []
    for frame in range(4 * rows):
        x, y = frame % 4, frame // 4
        left, right = (round(v * alpha.width / 4) for v in (x, x + 1))
        top, bottom = (round(v * alpha.height / rows) for v in (y, y + 1))
        crop = alpha.crop((left, top, right, bottom))
        w, h = crop.size
        solid = crop.point(lambda a: 255 if a >= 192 else 0)
        if art.stem == "motion-builder-4-vault":
            rgb = np.asarray(image.crop((left, top, right, bottom)))[:, :, :3]
            components, _ = label((np.asarray(solid) > 0) & (rgb.min(axis=2) < 185))
            sizes = np.bincount(components.ravel())
            border = np.concatenate((components[0],components[-1],components[:,0],components[:,-1]))
            sizes[border] = 0
            sizes[0] = 0
            if sizes.any():
                solid = Image.fromarray((components == sizes.argmax()).astype("uint8") * 255)
        l, t, r, b = solid.getbbox() or (0, 0, w, h)
        bounds.append((l, t, r, b, w, h))
    baseline = sorted(b/h for _, _, _, b, _, h in bounds)[len(bounds) // 2]
    scale = min(1, 152 / (160 * max((b-t)/h for _, t, _, b, _, h in bounds)))
    result = []
    for l, t, r, b, w, h in bounds:
        l, t, r, b = max(0,l-2), max(0,t-2), min(w,r+2), min(h,b+2)
        width = max(1,round(160*scale*(r-l)/w))
        height = max(1,round(160*scale*(b-t)/h))
        # Shift only the vertical baseline; horizontal reach is part of the pose.
        x = round(80+160*scale*(l/w-.5))
        foot = 157-round(160*scale*max(0,baseline-b/h-.10))
        result.append(((l/w,t/h,r/w,b/h),(width,height),(x,foot-height)))
    return result


def mirror_frames(path, frames, normal=False):
    with Image.open(path) as source:
        sheet = source.convert("RGB" if normal else "RGBA")
    for frame in frames:
        x, y = frame % 4 * 160, frame // 4 * 160
        pose = sheet.crop((x,y,x+160,y+160)).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        if normal:
            r, g, b = pose.split()
            pose = Image.merge("RGB", (r.point(lambda value: 255-value),g,b))
        sheet.paste(pose,(x,y))
    sheet.save(path)


if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    jobs = [("builder", d, pair) for d in range(5)
            for pair in [("walk", "run"), ("vault", "turn"), ("mine", "attack"), ("recoil",)]]
    jobs += [(actor, 2, pair) for actor in ACTORS if actor != "builder"
             for pair in [("walk", "attack"), ("recoil", "death")]]
    if "--pack" not in sys.argv:
        style = style_key()
        with ThreadPoolExecutor(10) as pool:
            for result in [pool.submit(cycle, style, actor, direction, actions)
                           for actor, direction, actions in jobs if len(sys.argv)==1 or actor in sys.argv[1:]]:
                result.result()
    pack(jobs)
