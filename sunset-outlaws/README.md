# Sunset Outlaws: Drift & Turf

A top-down arcade racer set in Del Sol, a fictional beachside block at golden hour. Claim three contracts in one run to take the district: race the Ocean Drive checkpoints, wreck Heatwave's two-car convoy, and hold the Lockdown ring for ten seconds. In between, free-roam or spend cash at Nightshift on nitro, armor, and paint.

## Play

Open **`game/index.html`** in a modern browser with WebGL 2 enabled. Keep the `game/` folder intact: all art and audio are local, and opening the file does not need a web server. To serve it instead, run from `sunset-outlaws/`:

```sh
python3 -m http.server 8069 --directory game
```

Then open [localhost:8069](http://localhost:8069/).

For a single shareable file, run `python3 pipeline/package.py sunset-outlaws.html` and open the output. The packager uses only the Python standard library.

| Action | Keyboard | Standard gamepad |
|---|---|---|
| Drive toward a direction | Arrow keys or WASD | Left stick or D-pad |
| Drift and regenerate charge | Space | LB |
| Nitro | Shift | RT |
| Ram | Q | RB |
| Pulse and stun nearby rivals | E | X |
| Interact with a marker or the garage | F | A |
| Restart the run | R | Menu |

On a touch screen, use the directional pad and ability buttons. You can press a direction and an ability at the same time. Local best scores update only when a run ends.

## Art, audio, and builds

`assets/style/style_key.png` is the canonical Nano Banana 3 style image. `assets/plan/` contains the flat semantic atlas and color legend. The plan drives collision, spawn and contract markers, the minimap, and registration of street art; the painted environment does not define collision.

The shipped build uses a palette-locked render of the style image, two overlapping edited environment chunks, four vehicle turnaround and eight-direction sets, and four six-frame ability sheets. Fal's dense-perception output supplies the matching normal maps. The WebGL 2 shader lights the scene and atlases with the headlights, neon garage, patrol cars, and ability flashes. The sound for each ability is drawn in the bottom quarter of its sheet, then converted to WAV by seeded Griffin–Lim reconstruction and decoded by Web Audio. There is no generated background music.

To regenerate, install the pipeline-only dependencies and make a fal key available as `FAL_KEY` in your shell:

```sh
python3 -m pip install -r pipeline/requirements.txt
python3 pipeline/build.py style
python3 pipeline/build.py world
python3 pipeline/build.py vehicles
python3 pipeline/build.py effects
python3 pipeline/package.py --textures
```

Endpoint IDs, palette, and audio frequency bounds are in `pipeline/config.json`. Requests cache their original outputs under the ignored `assets/raw/`; post-processing is repeatable on those inputs, while new fal calls can return different paintings. Chunks are stitched from west to east using the prior overlap as a guide, then street texture and striping are registered to the semantic mask. Normals have the style key appended as a reference strip outside the target image, because dense perception accepts one image; the strip is cropped off before slicing.

Run the simulation tests with `node --test game/sim.test.cjs`.
