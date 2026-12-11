# Vice Kart: Neon Heist

![Vice Kart: Neon Heist title screen](docs/screenshots/title.png)

An arcade getaway racer set on a rain-slick tropical coast. Clear the mint gates in order for **two laps** before the lockdown timer expires or the chase wrecks your car. Every cleared gate buys up to 3.5 seconds. The patrol closes from behind, the rival races ahead, and the interceptor joins as your wanted level rises.

## Play

From the repository root, run:

```sh
python3 -m http.server 8765 --directory vice-kart-neon-heist
```

Open **http://localhost:8765** in a WebGL2 browser and select **Start heist**. No build, account, Internet access, or API key is required to play. The textures need to be served over HTTP; opening the HTML directly with a `file://` URL does not work in browsers that block local WebGL texture uploads.

| Action | Keyboard | Touch | Standard gamepad |
| --- | --- | --- | --- |
| Accelerate / brake or reverse | W / S or ↑ / ↓ | ▲ / ▼ | A / B |
| Steer | A / D or ← / → | ◀ / ▶ | Left stick |
| Drift while steering | Space | ↯ | X |
| Deploy gear | 1–4 | Gear strip | LB / RB / LT / RT |
| Recover after spinning out | C | Recover | — |
| Restart the current run | R | Restart | — |

- **Nitro** boosts top speed. **EMP** stalls nearby pursuers. **Oil slick** drops a trap behind you. **Jammer** lowers heat and briefly disrupts the police. You start with one charge of each; drive through the matching diamonds to resupply.
- Follow the mint gate marker and the minimap. A gate only counts in the direction of the circuit. The painted landscape beyond the curb is slow; crossing the barrier at speed can damage the hull.
- Recover returns a stopped or off-track car to the circuit for a three-second penalty. Restart begins a fresh run without recording the abandoned one. The game stores personal bests from successful runs and audio preference locally where storage is available.

## Image-first pipeline

The checked-in deliverables are ready to play. To rebuild the assets using cached fal originals, or to generate missing raw outputs with fal:

```sh
cd vice-kart-neon-heist
python3 -m pip install -r pipeline/requirements.txt
python3 pipeline/build_assets.py
```

Set `FAL_KEY` in the environment only when requesting new model outputs. Endpoint IDs and frequency bounds are in [pipeline/config.json](pipeline/config.json). Deleting a raw output makes the next build request it again; keep the style key fixed when iterating. The service can vary even with seeded prompts, but post-processing and audio reconstruction are deterministic for a given set of input images.

| Asset | Source and integration |
| --- | --- |
| Title painting | Nano Banana 3 style key; resized to WebP for the browser. |
| Circuit | Python authors the [seven-color plan](assets/plan/surface_legend.json) and exports the road surface mask, centerline, and gate coordinates. Nano Banana 3 Edit paints two overlapping halves using the plan and style key, with the finished west strip pasted into the east guide. The game overlays exact lane markers and road shading from the plan; the model never defines collision or checkpoint positions. |
| Four vehicle sprites | Nano Banana 3 Edit produces a turnaround sheet and then paints over a code-drawn top-view pose strip. Runtime rotation supplies headings; there are no separate body animation frames. |
| Ability animation | Nano Banana 3 Edit paints four key images and expands their tiled guides into four-frame animations. The pipeline keys magenta, crops and packs the sheets. Slot and frame locations are fixed grids, not external metadata. |
| Normal maps | Dense Perception receives each assembled color atlas or map as its single input. The WebGL2 shader samples the paired maps and applies moving headlight cones, police strobes, and ability lights. |
| Ability sounds | Nano Banana 3 Edit paints a separate four-panel time/frequency image; Python converts each panel into WAV with seeded Griffin–Lim phase reconstruction. Web Audio plays the clips; engine hum and interface cues are synthesized at runtime. |

Raw paintings and perception outputs live in `assets/raw/`. HUD, road markings, ability rings and trails are drawn in code.

## Verification

With the local server running, install Playwright for Python and set `CHROME_PATH` to the Chrome executable on your machine, then run `python3 tests/browser.py`. The smoke test uses actual keyboard and touch events and writes the results to [docs/screenshots/](docs/screenshots/). Chrome's software rasterizer is for functional coverage, not a hardware GPU benchmark.
