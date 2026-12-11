# Rainrunner 2049

An isometric neo-noir detective game. Scan three fragments of a missing baseline in Sector 09, survive a rogue replicant ambush, then reach the green extraction beacon. The stalker rushes you, the gunner hangs back, and the armored warden takes sustained fire.

![Rainrunner 2049 running at 1280×720 in Chrome](screenshots/desktop.png)

## Play

Download or clone the repository and open `rainrunner-2049/index.html` in a WebGL2-capable browser. No install, network, server, or API key is needed. To test from another device on your local network, run `python3 -m http.server 8080` from this directory and open the computer’s local address on port 8080.

| Action | Keyboard / mouse | Touch |
| --- | --- | --- |
| Move | WASD or arrow keys | Drag the stick |
| Heavy blaster | Aim with the mouse and hold click; F also fires | Hold **Blaster** to aim at the nearest hostile |
| Scan | Q, when within 13 m of an amber signal | Tap **Scan** |
| EMP dash | Space; dashes in the facing direction, stuns nearby hostiles, and briefly protects you | Tap **EMP** |
| Field patch | E; restores up to 36 integrity, twice per run | Tap **Patch** |
| Pause | Escape; choose **Resume** or **Restart case** | Switch away from the tab |

Press M or use the speaker glyph to toggle audio. Touch controls work in portrait and landscape. [Case briefing](screenshots/briefing.png) · [Portrait screenshot](screenshots/portrait.png).

## Development

Run `node --test game/mission.test.cjs` from this directory. The static game has no runtime dependencies. `game/mission.js` owns collisions, abilities and combat; `game/renderer.js` lights paired color/normal textures in WebGL2 and draws the rain and holograms; `game/hud.js` paints the interface in canvas; `game/game.js` binds input and plays decoded spectrogram samples through Web Audio.

Build a single offline file with `python3 pipeline/package_html.py Rainrunner-2049.html`. The original bitmap glyphs in `game/pixel-font.js` are dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

### Regenerate assets

From this directory, create a Python virtual environment and install `pipeline/requirements.txt`. Supply an authorized `FAL_KEY` in the environment, then run:

```sh
python pipeline/build.py style
python pipeline/build.py world
python pipeline/build.py characters
python pipeline/build.py effects
python pipeline/build.py interface
```

Review the style key before moving on. To fetch the selected production key, run `python pipeline/build.py style --style-request 01a26438-2807-7433-84b8-afed5e494859`. The world pass converts the color-coded plan into collision and spawn data, then uses it as the layout for a full-sector landmark painting. Character sheets use a shared turnaround and six pose-guide strips per character. Every direction has eight ground-distance-driven stride frames, breathing and pivot frames, and fire, hit, dash and fall poses. Dense Perception uses each aligned color sheet. Postprocessing snaps world and sprite colors to limited palettes and reconstructs playable WAVs from painted spectrograms. The interface phase uses the selected Fal request IDs in `pipeline/build.py` and generates two mission-result plates from the style key. Raw intermediates are cached under `assets/raw/` and ignored by Git. Dependent edits and normal maps are invalidated by changes to style or reference bytes. Regeneration without those cached intermediates bills your Fal account and can produce different art even with the same seed. Run `python pipeline/build.py package` to refresh the offline texture bundle from the existing assets without issuing Fal requests.
