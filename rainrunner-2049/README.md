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

The top-right control toggles audio. Touch controls work in portrait and landscape. [Case briefing](screenshots/briefing.png) · [Portrait screenshot](screenshots/portrait.png).

## Development

Run `node --test game/mission.test.cjs` from this directory. The static game has no runtime dependencies. `game/mission.js` owns collisions, abilities and combat; `game/renderer.js` lights paired color/normal textures in WebGL2 and draws the rain, holograms, and targeting HUD; `game/game.js` binds input and plays decoded spectrogram samples through Web Audio.

### Regenerate assets

From this directory, create a Python virtual environment and install `pipeline/requirements.txt`. Supply an authorized `FAL_KEY` in the environment, then run:

```sh
python pipeline/build.py style
python pipeline/build.py world
python pipeline/build.py characters
python pipeline/build.py effects
```

Review the style key before moving on. All subsequent paint requests reference it. The world pass converts the color-coded plan into collision and spawn data and passes the completed west tile’s border into the east edit. Character strips use turnaround and pose guides; effects repeat one canonical prop into numbered animation cells above a painted spectrogram. Dense Perception takes a single source image, so each normal request uses its aligned color sheet or tile. Locally the pipeline keys and slices atlases, stitches world tiles, and converts the four spectrograms to PCM with Griffin–Lim phase reconstruction. The shipped files include the canonical style key, plan, atlases, normal maps, spectrograms, and playable WAVs. Raw render intermediates are cached under `assets/raw/` and ignored by Git. Re-running phases reuses cached images; regeneration without the cache bills your Fal account and can produce different art even with the same seed.
