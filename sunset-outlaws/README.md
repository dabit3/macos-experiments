# Sunset Outlaws — Ocean Drive

Eight karts, three laps, and one golden-hour sprint from Ocean Drive through Solar Causeway and the Neon District. Cut across the pack for question-mark boxes, collect chips, and chain drifts for blue, orange, and purple mini-turbos.

## Play

Open **`game/index.html`** in a modern browser with WebGL2 enabled. Everything is local. Alternatively:

```sh
python3 -m http.server 8069 --directory game
python3 pipeline/package.py sunset-outlaws.html
```

The first command serves [localhost:8069](http://localhost:8069/). The second creates a portable, offline HTML file.

| Action | Keyboard | Standard gamepad |
|---|---|---|
| Accelerate / brake | ↑ / ↓ or W / S | RT / LT (or A / B) |
| Steer | ← / → or A / D | Left stick or D-pad |
| Hop / hold to drift / air trick | Space or Shift | LB or RB |
| Use item | X or E | X |

Touch controls support simultaneous presses. Turn while holding drift to charge a mini-turbo and release to boost. Tap hop again after hitting a ramp to land with a trick boost. Boxes can roll a straight green shell, homing red shell, Jet Soda boost, oil slick, or protective Sun Star.

## Art and audio

Nano Banana 3 generated the key art and title mark, sky, art-deco facade and ground material atlases, prop, item and VFX atlases, kart turnaround, and painted spectrograms. Dense Perception supplied normal maps for the road, sidewalks, sand, sea, and buildings. The game uses a procedural 3D kart mesh based on the turnaround so every angle stays consistent in motion. The circuit spline in `game/race.js` is the shared geometry source for the track, race rules, minimap, and AI. Web Audio layers the reconstructed Griffin–Lim samples and music loop with a synthesized engine and countdown.

To regenerate assets, make a Fal key available as `FAL_KEY` and run:

```sh
python3 -m pip install -r pipeline/requirements.txt
python3 pipeline/racer_art.py
```

Endpoint IDs are in `pipeline/config.json`. Cached generations in `assets/raw/racer/` are ignored by Git. `python3 pipeline/racer_art.py bundle` packs the current race assets into the runtime script for offline loading. Font and renderer licenses are included in `game/assets/`.

Run the race tests with `node --test game/sim.test.cjs`.
