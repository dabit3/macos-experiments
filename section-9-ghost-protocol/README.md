# Section 9: Ghost Protocol

A cyber-tactical stealth platformer set in the flooded Kowloon server district.
Get to the upper-tier Extraction Core and press **E** to uplink. Stay out of
sight, cloak through danger, or turn nearby security systems against each other.

## Play

From this directory, run:

```sh
python3 -m http.server 8200
```

Open [localhost:8200](http://localhost:8200/). The game runs directly from the
static server, with no install or build. A WebGL2-capable browser is required.

| Input | Action |
| --- | --- |
| A / D or Left / Right | Move |
| Space, W, or Up | Jump; vault near a marked wall |
| S or Down | Drop through a catwalk |
| J or right mouse button | Katana |
| K or left mouse button | SMG; mouse aims |
| L or either Shift | Toggle thermo-optic cloak |
| E | Hack a nearby drone or turret, or extract at the terminal |
| Esc | Pause or resume |
| R | Retry after flatlining |
| M | Toggle sound |

Touch devices have on-screen controls. Cloaking consumes charge and firing
breaks it. Hacking costs 28 charge; cover makes charge replenish faster.

## Development

Run the engine tests with `node --test game/tests/engine.test.mjs`. See the
[asset pipeline guide](pipeline/README.md) to recreate the Nano Banana 3 art,
normal maps, and painted audio. Raw intermediate renders are ignored; the
static game only uses the checked-in assets.
