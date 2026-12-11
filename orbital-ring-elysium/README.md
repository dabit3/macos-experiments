# Orbital Ring: Elysium Break

A single-player, top-down exo-suit shooter. Clear the scrapyard, cross the eastern bulkhead, take out the ring's security units, and reach the medical beacon. Cross-marked field patches restore damaged suits.

## Play

From this folder, run `python3 -m http.server 8088` and open **http://localhost:8088/game/** in a WebGL 2 browser. No package install, API token, or external service is needed to play.

For a portable, offline copy, run `python3 pipeline/standalone.py elysium-break.html` and open the generated HTML directly in your browser. The script embeds the art, shaders, sound, and geometry.

| Action | Keyboard & mouse | Standard gamepad |
| --- | --- | --- |
| Move | WASD / arrows | Left stick |
| Aim | Mouse | Right stick |
| Rail Rifle | Left mouse (hold to repeat) | RT or X / Square |
| Exo-Punch | Space | A / Cross |
| Shield Dome | Q | LB or B / Circle |
| Drone Hack | E | RB or Y / Triangle |

On touch, drag the left thumbstick and tap the ability buttons on the right. Touch and gamepad without manual aim target the nearest visible hostile. Drone Hack temporarily converts a nearby scout or turret in front of you; wardens are immune. Shield Dome buys a short window to advance or retreat.

## Art and sound pipeline

Set `FAL_KEY` in your environment and install `pipeline/requirements.txt` into a Python environment, then run `python3 pipeline/build.py`. It caches high-resolution generations in `assets/raw/`; remove specific cached outputs if you want to ask fal to regenerate them. You can run individual phases: `style`, `world`, `characters`, or `effects`.

- The canonical painting in `assets/style/style_key.png` anchors every edit. The dense-perception endpoint accepts only one source image, so it receives the corresponding style-anchored painting directly to preserve alignment.
- The semantic PNG and its color legend drive collisions, pathfinding, gates, and spawns. Two overlapping edits paint the layout; the second gets a pasted strip from the first. The paired maps are feathered identically.
- After generating the base assets, run `python3 pipeline/edition.py ui`, `python3 pipeline/edition.py world`, and `python3 pipeline/edition.py motion` for the playable edition's menu art, arena textures, and animation atlases. Its four turnarounds anchor four-direction locomotion and idle, attack, hit, and defeat poses with paired normals.
- Four effect designs become one animation sheet with four painted spectrograms. Seeded Griffin–Lim reconstruction turns them into short Web Audio clips. The renderer combines the sheets with gameplay indicators, moving lights, and beams. A separate low Web Audio drone changes tone after breaching the ring.

The bundled Rajdhani font is licensed under the [SIL Open Font License](assets/fonts/OFL.txt).

On hardware WebGL 2 renderers with float color-buffer support, the lighting pass uses an HDR target with bloom, tonemapping, and zone grading. Higher quality tiers add instanced ambient dust, soft shadows, and light shafts. Software renderers use a direct normal-mapped pass and the same adaptive resolution scaler.

The committed WebP textures and WAV clips are the runtime assets. Fresh model outputs can vary even with the same seed; processing a fixed set of source images is deterministic.

## Browser smoke test

With a static server running as above, install Playwright and its Chromium browser or pass `--cdp http://localhost:9222` to connect to a running Chrome. Run `python3 tests/browser_smoke.py` (add `--screenshots <directory>` to save the game states).
