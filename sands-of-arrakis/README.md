# Sands of Arrakis: Spice Siege

A zero-build browser game. Hold the spice basin against Imperial troopers while you harvest 100 spice before extraction closes. Dashing across deep sand draws Shai-Hulud; plant a thumper and move off the breach lane to turn the worm against your pursuers.

## Play locally

From this folder, start a static server:

```sh
python3 -m http.server 8080
```

Open <http://localhost:8080/> in a modern browser with WebGL2, then select **Start Siege**. There is nothing to install or build, and all game assets load locally. Use HTTP instead of opening the HTML file directly. Audio starts after the first interaction and can be muted in the HUD.

| Action | Controls |
| --- | --- |
| Move | WASD or arrow keys |
| Slow blade | Hold J or left mouse until charged, then release. A quick tap is deflected by an active enemy shield. |
| Holtzman shield bash | K or right mouse; staggers nearby troopers and reflects darts briefly |
| Deploy thumper | E or 1; plants ahead, or snaps to a nearby stone pad |
| Sand-step dash | Space or Shift; briefly avoids damage |
| Harvest | Stand near a glowing spice vein |

On touch screens, use the directional pad and the four ability buttons. The game ends when you fill the quota, lose your health, or run out of time.

Run the simulation tests with Node.js 24 or newer: `node --test game/test/*.test.mjs`. Node is not needed to play.

See [the art pipeline](pipeline/README.md) for source asset generation. Playing does not require a fal account or API key.
