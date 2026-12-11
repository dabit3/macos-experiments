# Dropzone Zero

Dropzone Zero is a solo first-person arena shooter. Eliminate eight hostiles before the shrinking storm overwhelms you. Troopers strafe and fire bursts, Breachers rush into shotgun range, and elevated Snipers telegraph powerful shots with a violet laser.

## Run locally

Requires Node.js 22.12+ and a desktop browser with WebGL 2.

```sh
cd dropzone-zero/game
npm install
npm run dev
```

Open the local URL printed by Vite (usually <http://localhost:5173>) and click **Play**. To serve a production build instead, run `npm run build` then `npm run preview` (usually <http://localhost:4173>). The self-contained `game/dist/` directory can also be served by a static web server. Serve it over HTTP; opening the HTML directly from the filesystem is not supported.

| Action | Input |
| --- | --- |
| Move / sprint / jump | WASD / Shift / Space |
| Aim / fire | Mouse / left click |
| Aim down sights | Hold right click, or toggle V / C |
| Aim / fire without pointer lock | Arrow keys / F or Enter |
| Select assault rifle, shotgun, or railgun | 1 / 2 / 3 |
| Reload | R |
| Deploy tactical cover | Q or E |

Cover stops incoming shots and movement until destroyed. You start with two cover charges, recharging one every nine seconds. The radar shows the safe ring and remaining hostiles. The storm bypasses your shield; keep inside the ring. Press Escape to release the mouse.

## Assets and checks

The arena reads the exact RGB cells from `assets/plan/map_plan.png` using `surface_legend.json` for world dimensions, materials, cover heights, and spawns. Vite bundles the checked-in plan, albedo and normal maps, and WAV audio; running the game requires no keys or external asset service.

See [the asset pipeline](pipeline/README.md) for the optional fal.ai generation workflow, pose references, sprite matting, and spectrogram-to-audio conversion. In `game/`, run `npm run lint` for linting and `npm test` for the simulation rule tests.
