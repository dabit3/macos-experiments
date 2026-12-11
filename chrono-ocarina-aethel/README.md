# Chrono Ocarina: Ruins of Aethel

A short top-down storybook adventure. Clear the Mosslight Courtyard, wake the ruined temple's shrine with a bow shot, and play the Twilight Melody to cross the chasm. In the inner sanctum, block the Stone Warden's slam and strike while its core is exposed.

## Play

From this directory, run `python3 -m http.server 8000` and open [localhost:8000/game/](http://localhost:8000/game/) in Chrome or any modern browser. No account, network services, or dependencies are needed at runtime. If WebGL2 is unavailable, the game uses a Canvas 2D fallback without dynamic normals.

For an offline, double-clickable build, run `python3 pipeline/package_game.py` and open or share `dist/index.html`.

| Action | Keyboard | Standard gamepad |
|---|---|---|
| Move | WASD / arrows | Left stick or D-pad |
| Sword | J / Space | A |
| Hold shield | K | B / LB |
| Bow | L | X |
| Hookshot | I | Y |
| Ocarina | O | RB |
| Play highlighted notes | 1, 2, 3 | A, X, Y |
| Read an inscription | E | Back |
| Pause / resume | Esc | Start |

On touchscreens, drag the left joystick and tap the item buttons. You can hold the joystick and Shield at the same time. Tap the game or use the keyboard to unlock sound; browser autoplay policy can leave gamepad-only play muted until that gesture. Bow shots favor targets roughly in the direction you're facing. The best score is saved only after winning and is retained in memory if storage is blocked.

## Art and audio

The pixel-art revision uses `assets/style/pixel_key.png` as its style key. Generate the locked-palette temple, logo, controls, and hero atlases with `python3 pipeline/pixel_assets.py all`, then the three enemies, painted minimap, props, and VFX with `python3 pipeline/pixel_assets.py chapter`. Run `python3 pipeline/pixel_assets.py motion` after those builds to generate the extended animation cycles and the victory, defeat and pause artwork. Use `python3 pipeline/pixel_assets.py style` only if the style key is missing. The temple, actors, scenery and VFX use paired dense-perception normals. The standalone packager embeds the art and the SIL OFL-licensed Pixelify Sans font with its license.

`assets/style/style_key.png` is the canonical 2K fal Nano Banana 3 painting. The pipeline conditions each subsequent paint edit on that key and uses the semantic color plan to derive both the temple painting and the collision / spawn grid. The entire temple fits in one generation, so it does not need stitched chunks. Per-character turnarounds and procedural pose strips guide the directional walking atlases; dense-perception outputs supply paired surface normals. The four VFX atlases were painted from tiled static references. Their lower spectrogram strips are cropped and rebuilt into WAVs with seeded Griffin–Lim phase reconstruction.

The processed PNGs, normal maps, and WAVs are checked in, so only **regeneration** needs Python packages and a fal credential. Raw production files are cached locally in `assets/raw/`.

```sh
python3 -m pip install pillow numpy scipy
# Export FAL_KEY through your secret manager first.
python3 pipeline/fal_client.py
python3 pipeline/build_assets.py
npm test
```

The browser smoke test uses `pip install playwright` and `playwright install chromium` (or set `CHROME_PATH` to an installed Chrome). With the static server running, use `python3 game/browser_test.py --url http://localhost:8000/game/ --evidence ./screenshots`. On a Linux NVIDIA display, add `--gpu` to use headed Chrome with ANGLE GL/EGL.
