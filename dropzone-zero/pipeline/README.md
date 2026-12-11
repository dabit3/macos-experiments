# Dropzone Zero asset pipeline

Run these commands from `dropzone-zero/`. The runtime game does not need Python or your fal API key.

```sh
python3 -m pip install -r pipeline/requirements.txt
python3 pipeline/fal_client.py style
python3 pipeline/fal_client.py dense assets/style/style_key.png assets/normals/style_key_normal.png
```

Set `FAL_KEY` in your environment for fal commands. They keep untouched downloads in the ignored `assets/raw/` directory. The `generate` and `edit` commands take an output PNG path, prompt, and optional `--aspect-ratio`; `edit` also takes one or more `--reference` arguments (local images or HTTPS URLs). Use PNG output paths for game assets.

- **Adjacent chunks:** `python3 pipeline/chunk_stitcher.py PLAN.png REFERENCE.png --strip 64 --north NORTH.png --east EAST.png` overlays the facing edges of equal-size neighboring chunks on the plan. Use the output as an edit reference.
- **Enemy poses:** `python3 pipeline/pose_guides.py assets/plan/enemy_poses.png` draws an evenly spaced six-frame guide in idle, walk A, walk B, shoot, hit, and death order.
- **Sprite prep:** `python3 pipeline/postprocess.py ENEMY_SHEET.png assets/processed/enemy.png --grid 6 1 --key --pot` removes the magenta backing, slices the sheet in reading order, and resizes each frame's dimensions to the next powers of two.
- **Audio:** `python3 pipeline/spectrogram_to_audio.py SPECTROGRAM.png assets/audio/effect.wav --duration 0.7` reconstructs normalized mono PCM. Paint on pure black, from silence (black) to peak intensity (bright), with time flowing left to right and frequency rising bottom to top. Frequency and sample rate are set in `config.json`.

## Generate the arena

```sh
python3 pipeline/generate_map_plan.py
python3 pipeline/paint_arena.py floor
python3 pipeline/paint_arena.py normal arena_floor
for material in wall_concrete container_metal cover_holo; do
  python3 pipeline/paint_arena.py material "$material"
  python3 pipeline/paint_arena.py normal "$material"
done
```

`assets/plan/surface_legend.json` defines the exact RGB codes and dimensions for parsing `map_plan.png`. Sample the center pixel of every cell without filtering. Pixel columns increase along world +X; rows increase along +Z. The 32×32 grid is centered at world (0, 0), so the center of cell (column, row) is `((column + 0.5 - 16) * 2.5, (row + 0.5 - 16) * 2.5)` in meters. Floor and spawn cells are walkable; obstacle cells describe solid footprints and heights. A sniper spawn with `elevationMeters` sits on a platform of that height and its specified `supportMaterial`.

The paint process saves four plan crops, neighbor-conditioned references, and fal source images as `chunk_<column>_<row>*` in `assets/raw/`. After an interrupted floor run, use `floor --reuse-chunks` to reuse completed paints for the unchanged plan. The final arena atlas only joins the interior two seams; its storm perimeter does not repeat. The architectural materials wrap along both axes. Runtime collision and spawns come from the semantic plan, never the painted textures.

## Paint the enemy billboards

```sh
for enemy in trooper breacher sniper; do
  python3 pipeline/paint_enemies.py design "$enemy"
  python3 pipeline/paint_enemies.py sprite "$enemy"
  python3 pipeline/paint_enemies.py normal "$enemy"
done
python3 pipeline/paint_enemies.py metadata
```

Each sprite command generates a matching `assets/plan/pose_<enemy>.png` guide. The designs are 2×2 turnarounds on magenta; the runtime sheets each have four 512×512 RGBA frames: idle, advance, fire, and stagger from left to right. Normals share the albedo's alpha mask and frame layout. Raw fal paints stay in `assets/raw/`. The frame indices and paths relative to `assets/` are in `assets/processed/enemy_sprites.json`.

## Paint first-person weapons, muzzle effects, and audio

```sh
for weapon in rifle shotgun railgun; do
  python3 pipeline/paint_effects.py weapon "weapon_$weapon"
  python3 pipeline/paint_effects.py normal "weapon_$weapon"
done
python3 pipeline/paint_effects.py vfx
python3 pipeline/paint_effects.py normal vfx_muzzle_sheet
for effect in rifle shotgun railgun cover hit; do
  python3 pipeline/paint_audio.py "$effect"
done
```

Weapon viewmodels and normals are paired 1024×1024 RGBA images. The VFX stage paints a base flash, tiles it into a numbered guide, and sends one edit request to paint all four stages. Read the 512×512 cells from left to right as onset, peak, spark bloom, and smoke decay. The corresponding normals share the albedo alpha masks. Fal source art and the numbered guide stay in `assets/raw/`.

Each sound stage saves the painted magnitude image as `assets/audio/sfx_<effect>_spec.png` and reconstructs `sfx_<effect>.wav` at 44.1 kHz mono PCM using `spectrogram_to_audio.py`. Time is left-to-right, frequency is linear from 80 Hz at the bottom to 14 kHz at the top, and black denotes silence.
