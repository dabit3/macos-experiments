# Terraforge: Realms of Stone

Mine by day, build a defense, and keep the campfire alive through one night in Ember Valley. The game is a dependency-free WebGL2 and Web Audio sandbox.

## Play

From this folder, run `python3 -m http.server 8134` and open **http://localhost:8134/** in a WebGL2-capable browser. No account, build, or network connection is needed after downloading the files.

To make a single file you can share or double-click without running a server, run `python3 pipeline/package_web.py Terraforge.html`. Open the resulting `Terraforge.html` directly in Chrome, Firefox, or another WebGL2 browser.

| Action | Keyboard / mouse | Touch | Standard gamepad |
| --- | --- | --- | --- |
| Move | WASD or arrows | Virtual thumbstick | Left stick or D-pad |
| Run | Shift + move | — | L3 + move |
| Vault | Q | Vault | B / Circle |
| Select tool | 1–4 or click tool | Tap tool | LB / RB |
| Craft selected item | C | Forge | X / Square |
| Mine, strike, or place | E / Space, or click a tile | Use button or tap a tile | A / Cross or right trigger |
| Call nightfall early | Ring the Bell | Ring the Bell | Start |

The pickaxe mines nearby timber, granite, and iron and can strike enemies at close range. Select a recipe, craft it, then place it on a clear tile. Torches light the ground and slow enemies; walls divert or delay them; bolt turrets automatically shoot nearby enemies. The ridge trail runs east to the iron cavern. Survive until dawn without losing your health or the ember.

## Regenerate art and audio

`python3 -m pip install Pillow numpy scipy requests` installs pipeline-only dependencies. Set `FAL_KEY` in your environment and run `python3 pipeline/build.py`.

Run `python3 pipeline/repaint.py` to regenerate the key art, logotype, interface sprites, undergrowth, and directional builder animations. Cinzel is bundled under the SIL Open Font License. The life and ember orbs and item slots draw from Diablo IV; the inset map, concentrated teal-and-amber lighting, and ray-backed dawn banner draw from Starglade. The cinematic title layout and restrained world-space hints draw from Dark Souls and God of War respectively.

Run `python3 pipeline/wilds.py` for continuous ground, cliff strata, woodland props, enemy animation, and touch controls. Pass `valley`, `cliffs`, `forest`, `controls`, `skitter`, `stalker`, or `golem` to regenerate only those sets. The mobile control layout draws from Diablo Immortal and Genshin Impact.

Run `python3 pipeline/motion.py` for the pose-guided eight-frame cycles and matching normal maps. Builder directions on the left mirror the three right-facing views. Pass `--pack` to rebuild the motion atlas manifest from cached renders.

- `assets/style/style_key.png` is the visual reference; all style-conditioned edits include it. The dense-perception API accepts only one input image, so each normal pass receives the matching style-conditioned painting.
- The semantic PNG and its legend define both runtime terrain/collision and the two overlapping paint guides. The second guide includes the western chunk's finished border. The renderer blends those paintings and normal maps into the tile material layer.
- Four design turnarounds anchor the pose-guided sprite sheets. Painted props, material swatches, and effects are sliced into atlases. WebGL2 uses the paired normals and dynamic colored point lights.
- The four painted spectrogram crops are converted to WAV via Griffin–Lim and played by Web Audio. The VFX and spectrograms come from the same sheet.
- Raw images cache locally under ignored `assets/raw/`; deleting a cached image and its paired normal requests a new result. The configured seed is fixed; model outputs can still change between provider versions.

## Checks

`node --test tests/*.test.mjs` exercises mining, crafting, placement, collision, frame-delta capping, siege outcomes, and terrain picking.

For a Chromium input and screenshot check, serve the folder, open it in Chrome with remote debugging enabled, and run `node tests/chrome.mjs http://127.0.0.1:8134/ <output-directory> <debug-port>` using Node 22 or later.
