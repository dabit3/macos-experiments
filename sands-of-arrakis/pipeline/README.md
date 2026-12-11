# Art pipeline

Run from `sands-of-arrakis/` with Python 3, Pillow, NumPy and SciPy. For fal calls, supply the fal API credential as `FAL_KEY` in the environment. The renderer should use the processed assets directly and does not need the key.

| Command | Output |
| --- | --- |
| `python pipeline/world_plan.py` | Lossless semantic plan and exact RGB legend in `assets/plan/`. |
| `python pipeline/build_world.py` | Style key, terrain albedo, and paired surface normals. Cached raw chunks let an interrupted run resume; delete the matching `assets/raw/map-chunk-*.png` files after changing the plan, style or paint prompt. |
| `python pipeline/build_assets.py` | Character turnarounds, pose guides, sprites, props, effects, and painted audio. Up to four fal jobs run concurrently; rerun to resume from cached raw images. Use `--only hero thumper worm_roar` to build selected assets. |
| `python pipeline/build_ui.py` | Painted title, results banners, portrait, and ability icons in `assets/ui/`. Up to four fal jobs run concurrently; use `--only title_logo` to rebuild one image. Delete its `assets/raw/ui-*.png` cache entry to repaint it. |
| `python pipeline/build_ui.py --only btn_play btn_play_again` | Painted menu plaques referencing the processed `assets/ui/title_logo.png`. |
| `python pipeline/pose_guides.py guide.png idle stride brace lunge kneel` | Equal magenta-backed mannequin poses for image conditioning. |
| `python pipeline/postprocess.py sprite-sheet.png atlas.png --cols 5 --rows 1` | RGBA atlas padded to power-of-two dimensions and JSON frame metadata with bottom-center pivots. |
| `python pipeline/spectrogram_to_audio.py spectrogram.png fx.wav --duration 0.8 --frequency-scale log` | Mono 32 kHz WAV. Paint time left-to-right, logarithmic frequency bottom-to-top (80 Hz–14 kHz), and amplitude as brightness above black. |

The semantic plan, albedo and normal map share the same north-up UV coordinates. Sample the semantic map without interpolation. Apply the isometric projection in the renderer, not to the texture files. When painting the four tiles, already-painted neighboring strips are pasted over the corresponding semantic plan pixels and protected by an edit mask. The style reference is a separate input. The final stitch retains those shared strips.

The humanoid atlases contain movement frames 0–3 and action frames 4–7. The worm, props, and combat effects each use one row of four frames. In `vfx_combat`, frames 0–1 are shield and 2–3 are slow-blade. Normals match the atlases' pixel dimensions and alpha. Raw sheets, including the turnarounds and pose guides, are saved locally in `assets/raw/`; the game uses only the processed PNGs, metadata, and WAVs.
