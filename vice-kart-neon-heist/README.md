# Vice Kart: Neon Heist

![Vice Kart: Neon Heist title screen](docs/screenshots/title.png)

Race seven rivals around Ocean Drive, a tropical Art Deco circuit that goes from sunset to night over **three laps**. Drift for mini-turbos, grab mystery crates, and stay clear of police interceptors as you fight for a place on the podium.

## Play

From the repository root, run:

```sh
python3 -m http.server 8765 --directory vice-kart-neon-heist
```

Open **http://localhost:8765** in a WebGL2 browser and select **Race**. No account, Internet access, or API key is required. To make a single HTML file you can open directly instead of serving the folder:

```sh
python3 vice-kart-neon-heist/pipeline/package.py vice-kart.html
```

| Action | Keyboard | Touch | Standard gamepad |
| --- | --- | --- | --- |
| Accelerate / brake or reverse | W / S or ↑ / ↓ | ▲ / − | A or RT / B |
| Steer | A / D or ← / → | ‹ / › | Left stick |
| Drift while steering | Space | ↯ | LB |
| Use item | E | ✦ or item slot | RB |
| Pause | Esc | Ⅱ | Menu |
| Recover after spinning out | C | Pause → Back to track | — |
| Restart the current run | R | Pause → Restart race | — |

- Hit the gas just after the countdown shows **1** for a rocket start. Hold drift through a corner to charge blue, orange, or pink sparks, then release while accelerating for a mini-turbo. Run over cyan chevrons for a separate speed boost.
- Drive through a crate and wait for the roulette to settle. **Nitro** boosts your top speed; **EMP** stalls nearby cars; **Oil Slick** drops a trap behind you; **Jammer** lowers heat and disrupts police; **Cash Drop** sends a decoy toward a rival and slows them down.
- Checkpoints count in circuit order and only when crossed forward. Leaving the asphalt slows you down. Recover returns a stopped or off-track kart to the road. Restart discards the current run; only completed races are eligible for a personal best.

## Image-first pipeline

The checked-in deliverables are ready to play. To rebuild the assets using cached fal originals, or to generate missing raw outputs with fal:

```sh
cd vice-kart-neon-heist
python3 -m pip install -r pipeline/requirements.txt
python3 pipeline/sunset.py
```

Set `FAL_KEY` in the environment only when requesting new model outputs. Endpoint IDs and frequency bounds are in [pipeline/config.json](pipeline/config.json). Deleting a raw output makes the next build request it again; keep the style key fixed when iterating. The service can vary even with seeded prompts, but post-processing and audio reconstruction are deterministic for a given set of input images.

| Asset | Source and integration |
| --- | --- |
| Title and portraits | Nano Banana 3 generates a coastal style key; Edit paints the independent, text-free title art and driver portraits. Title lettering and race typography use the local Barlow Condensed fonts. |
| Circuit | Python authors the [seven-color plan](assets/plan/surface_legend.json) and exports the 2240×1440 surface mask, centerline, and checkpoints. Nano Banana 3 Edit paints the entire circuit as one north-up oblique scene using that plan. The speed-reactive camera pans and looks ahead without rotating the painted facades. The plan, not the painting, controls the road rules. |
| Vehicles | Fal TRELLIS.2 converts the Nano Banana design lineup into five 3D chassis, including the police interceptor. Run `python3 pipeline/kart_meshes.py` to clean and pack the cached GLBs; uncached generations require `FAL_KEY`. The game replaces baked textures with solid race liveries, cel shading, ink silhouettes and colored highlights. Modeled wings, helmeted drivers with turning heads, and separate steering wheels are added in WebGL2. |
| Street and overlays | Foreground palms are cut from the circuit and depth-sorted with spectators, civilian traffic and lamps. Wet road shading uses the circuit normals, procedural pooling and painted puddles, drains, manhole covers and lane markings. Edit also paints the roulette housing, course badge, and the winners' stage; Dense Perception supplies the stage normals for the moving lights. |
| Pickups and VFX | Items and five four-frame ability sequences use separate Edit atlases. Crate rows use the drivable surface mask and each animated crate has a contact shadow. |
| Normal maps | Dense Perception produces normal maps for the final circuit painting and VFX. WebGL2 shades these and the kart meshes with headlights, police strobes, street lamps, and ability lights as the race progresses into night. Wet-road streaks respond to moving lights, and supported hardware adds a floating-point scene buffer, quarter-resolution bloom, and tone mapping. |
| Audio | The original four ability WAVs are reconstructed from the painted spectrogram sheet by `pipeline/build_assets.py`. Cash Drop shares the EMP clip. Web Audio synthesizes the engine, drift squeal, score, and race cues at runtime. |

Raw paintings and perception outputs live in `assets/raw/`. HUD, road markings, ability rings and trails are drawn in code.

## Verification

From the game folder, run `node --test tests/race.test.cjs` and `python3 -m unittest discover -s tests -p 'test_*.py'`. With the local server running, install Playwright for Python, set `CHROME_PATH` to your Chrome executable, and run `python3 tests/browser.py`. Set `VICE_SCREENSHOTS=1` to refresh [docs/screenshots/](docs/screenshots/). The browser test drives all three laps with trusted keyboard input, checks two-finger touch controls and restart, and checks rotated camera coverage across four aspect ratios. Chrome's software rasterizer is for functional coverage, not a hardware GPU benchmark.

On a Tesla T4 with an X display, run the same browser test with `VICE_GPU=1` for headed ANGLE OpenGL ES at 1920×1080. The test confirms the active WebGL renderer, floating-point buffer support, and HDR scene MSAA, and reports mean and median frame rate and p95 frame interval. The game resolves the multisampled scene before bloom and uses the browser's antialiased backbuffer on the non-HDR path.

## Walkthrough

With the static server running and Chrome, Playwright, and ffmpeg with NVENC and libass installed, run `python3 pipeline/capture_film.py ~/vice-kart-walkthrough.mp4 --url http://localhost:8765` on an NVIDIA-equipped X display. The capture driver advances exactly 1/60 second per race frame, advances the interface animations on the same clock, and reads back the composited game through Chrome DevTools. A separate OfflineAudioContext renders the stereo soundtrack. FFmpeg edits a pursuit cold open, the title, captioned driving lessons, the podium and a clean cut to painted closing key art.
