import { loadWorld } from "./world.js";
import { Renderer } from "./renderer.js";
import { AudioBank } from "./audio.js";
import { Game } from "./game.js";
import { HUD } from "./hud.js";
import { bindInput } from "./input.js";

async function boot() {
  const canvas = document.getElementById("scene");
  const loading = document.getElementById("loading");
  const audio = new AudioBank();
  const renderer = new Renderer(canvas, document.getElementById("combat-text"));
  const [world] = await Promise.all([loadWorld(), renderer.load()]);
  const game = new Game(world, audio);
  const clearInput = bindInput(game, renderer, canvas, audio);
  const hud = new HUD(game, audio, () => {
    audio.unlock();
    clearInput();
    game.reset();
    renderer.focus(game.player);
    document.activeElement?.blur();
    hud.update(performance.now() / 1000);
  });
  loading.hidden = true;
  let previous;
  function frame(now) {
    const dt = previous === undefined ? 0 : Math.min(.05, (now - previous) / 1000);
    previous = now;
    game.update(dt);
    renderer.draw(game, dt, now / 1000);
    hud.update(now / 1000);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot().catch((error) => {
  document.getElementById("loading").textContent = error.message;
  console.error(error);
});
