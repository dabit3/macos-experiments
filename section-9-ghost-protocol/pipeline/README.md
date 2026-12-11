# Asset pipeline

Run these commands from `section-9-ghost-protocol/`. The tools need Python 3.10+
and the packages in `pipeline/requirements.txt`. Set `FAL_KEY` in the environment
for Nano Banana 3 calls; local processing does not need the key.

## Canonical style

```sh
python pipeline/fal_client.py generate assets/style/style_key.png --aspect 16:9 \
  --prompt "$(cat pipeline/style_prompt.txt)"
```

Use `edit` after the initial generation: pass each source plan, pose sheet, or
design anchor with its own `--reference PATH`. The client always appends the
canonical style key to those edit requests. Use `dense_perception --reference PATH`
on the resulting painting with `--task surface_normals` (the default). The dense
endpoint accepts only the source image, not a separate style reference.

## Build the Kowloon district

```sh
python pipeline/build_world.py
```

The script writes the 3840×1080 semantic plan and parses the saved plan back
into level geometry. It then paints three overlapping chunks left to right,
generates matching surface normals, and feathers the overlaps into
`assets/processed/world_albedo.png` and `assets/normals/world_normal.png`.
Both final textures use the same pixel coordinates as `assets/plan/map_plan.png`.
Raw model outputs remain in `assets/raw/` at their native output dimensions.
Use `--plan-only` for a run without fal, or `--reuse-raw` to resume with
unchanged existing chunk renders.

## Build character atlases

```sh
python pipeline/build_characters.py --design-only
python pipeline/build_characters.py
```

Inspect the four turnarounds in `assets/raw/characters/` before the full build.
Each new animation request uses the numbered pose grid, entity turnaround, and
style key. The build always reuses existing raw PNGs; add `--entity NAME` to
target one character, or remove the raw PNGs for stages that need repainting.
When replacing an earlier stage, also remove its dependent raw PNGs.

The build packs 256×256 frames into transparent RGBA atlases. Metadata gives
top-left frame rectangles, per-frame pivots relative to the frame, and
zero-based animation indices. The normal atlases match the albedo frames and
alpha byte for byte. The `enforcer` atlas represents the level plan's `guard`
patrol kind.

## Build effects and painted audio

```sh
python pipeline/build_vfx_audio.py
```

Each effect starts from four copies of a seeded icon. A single numbered edit
paints onset, build, peak, and decay, followed by a dense normal pass. The
packed atlases use 256×256 frames with matching alpha, frame timing, and pivots.
For audio, the generator paints log-frequency magnitude on black; the pipeline
reconstructs the six mono PCM WAVs at 44.1 kHz using seeded Griffin–Lim.
Raw effects and painted spectrogram PNGs are reused on resume. Use
`--only NAME` (repeatable) to rebuild specific assets; when repainting a VFX
sheet, remove its cached raw normal too.

## Local processing

- `chunk_stitcher.py PLAN OUTPUT --overlap PX --left PAINTED_CHUNK`: paste the
  finished chunk's right-hand overlap into the new chunk's left edge. Dimensions
  along each shared edge must match; use `--right`, `--top`, or `--bottom`
  when appropriate.
- `pose_guides.py ACTION OUTPUT`: render a numbered side-view strip and timing
  JSON. Use `--facing left` or choose `--frames` and `--scale`.
- `postprocess.py SHEET OUTPUT --grid COLS ROWS --frame-size W H`: resize each
  keyed frame and pack a power-of-two PNG atlas and JSON rectangles.
  `--frames-dir PATH` exports individual PNGs; `--no-key` preserves color
  on planar art and normal-map sheets.
- `spectrogram_to_audio.py PAINTING OUTPUT.wav --duration SECONDS`: reconstruct
  log-frequency magnitude paint as mono PCM. Use `--box L T R B` if the
  spectrogram shares a sheet with animation frames.
