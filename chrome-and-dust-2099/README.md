# Chrome & Dust: Frontier 2099

A first-person sci-fi bounty hunt across Sector 07, a city of concrete ruins buried in orange dust. Track the rogue synth, fight through scout synths, raiders, and ward synths, then retire the target before your suit goes dark.

## Play in a browser

From the repository root, run:

```sh
python3 -m http.server 8765 --directory chrome-and-dust-2099
```

Open **[http://localhost:8765](http://localhost:8765)** in a browser that supports WebGL 2. No build, CDN, fal.ai key, or account is required. You can also serve the folder on any static host. On a phone, use the server's LAN address or a static host. Serve it over HTTP rather than double-clicking `index.html`.

| Action | Keyboard + mouse | Touch |
| --- | --- | --- |
| Move / sprint | **WASD** / **Shift** | Left joystick |
| Aim / fire | Mouse / left click (or **Space** to fire) | Drag on the right / **Fire** |
| Switch weapons / reload | **1**, **2** / **R** | **Swap** / **Reload** |
| Plasma grenade / thermal visor | **G** / **Q** | **Plasma** / **Thermal** |
| Pause | **Esc** | **Ⅱ** |

Follow the HUD's bounty bearing. Thermal highlights enemies in sight but drains while active; switch it off to recharge. The remaining charge is displayed on the visor control when playing by touch. Strafe away from incoming energy bolts, use walls as cover, and save plasma for clustered opponents. Side kills repair 8 suit integrity. On desktop, the game requests pointer lock; if unavailable, hold the mouse button to aim by drag, or use the left/right arrows to turn.

## Screenshots

![The Chrome & Dust contract terminal overlooking the ruined megacity](docs/desktop-title.jpg)

- Desktop: [first contact](docs/desktop-gameplay.jpg) · [thermal visor](docs/desktop-thermal.jpg) · [plasma blast](docs/desktop-engagement.jpg) · [contract closed](docs/desktop-win.jpg) · [signal lost](docs/desktop-loss.jpg)
- Touch: [portrait title](docs/mobile-title.jpg) · [portrait controls](docs/mobile-gameplay.jpg) · [paused](docs/mobile-pause.jpg) · [landscape thermal view](docs/mobile-landscape.jpg)

## Source and asset pipeline

- `game/arena.mjs`: seeded time-stepped gameplay; grid collision, line of sight, pathfinding, equipment, and outcome logic.
- `game/view.mjs`: Three.js arena, normal-mapped terrain, props and enemies, height-based dust, dynamic lighting, and an adaptive-resolution post pass. HUD and weapon artwork stay at display resolution.
- `game/audio.mjs`: directional combat mix, synthesized foley and ambience, and the painted-spectrogram effects.
- `assets/plan/map_plan.png`: semantic map. Its palette is defined in `surface_legend.json`; `pipeline/make_plan.py` exports the collision, spawns, and set-piece locations in `arena.json`. The pipeline also paints the same plan in two overlapping passes.
- `pipeline/config.json`: Nano Banana 3 generation, edit, and dense-perception IDs. In edits the style key is passed as a reference; the single-input dense-perception endpoint receives a composite with the style reference outside the target crop.
- `assets/{style,processed,normals,audio,type}`: committed style reference, runtime media, and SIL Open Font License typography. Raw model intermediates in `assets/raw` are a local cache. Each opponent's 4×4 sprite sheet contains idle, eight distance-driven gait poses, two pivots, two attack poses, a hit reaction, and two collapse poses. VFX rows are revolver, scattergun, plasma, and spectrograms; each effect has four frames.

Optional regeneration (requires a fal.ai credential in `FAL_KEY`):

```sh
cd chrome-and-dust-2099
python -m pip install -r pipeline/requirements.txt
python pipeline/fal_client.py
python pipeline/make_plan.py
python pipeline/generate.py
```

Use `python pipeline/make_plan.py --author` to rebuild the semantic map from the authored grid. To regenerate individual runtime asset groups, pass `key_art`, `arena`, `belt_surfaces`, `belt_opponents`, `belt_loadout`, `belt_landmarks`, `colossus`, or `effects` to `generate.py`. Model generations can vary; RGBA atlas processing and Griffin–Lim audio synthesis are deterministic for cached source images.

Run the simulation tests with `node --test chrome-and-dust-2099/game/arena.test.mjs` from the repository root.
