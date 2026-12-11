const DIRECTIONS = new Map([
  ["KeyW", "up"], ["ArrowUp", "up"], ["KeyS", "down"], ["ArrowDown", "down"],
  ["KeyA", "left"], ["ArrowLeft", "left"], ["KeyD", "right"], ["ArrowRight", "right"],
]);
const ABILITY_KEYS = new Map([
  ["KeyJ", "blade"], ["KeyK", "bash"], ["KeyE", "thumper"], ["Digit1", "thumper"],
  ["Space", "dash"], ["ShiftLeft", "dash"], ["ShiftRight", "dash"],
]);

export function bindInput(game, renderer, canvas, audio) {
  const directions = new Map(), abilities = new Map();
  let lastTouch = -Infinity;
  const markTouch = (event) => { lastTouch = event.timeStamp; };
  const fromTouch = (event) =>
    event.sourceCapabilities?.firesTouchEvents ?? (event.timeStamp - lastTouch < 500);
  const updateMove = () => {
    const held = new Set(directions.values());
    game.setMove(+held.has("right") - +held.has("left"), +held.has("down") - +held.has("up"));
  };
  function press(id, ability, target) {
    if (abilities.has(id)) return;
    const active = [...abilities.values()].includes(ability);
    abilities.set(id, ability);
    if (!active) game.press(ability, target);
  }
  function release(id, cancel = false) {
    const ability = abilities.get(id);
    abilities.delete(id);
    if (ability && ![...abilities.values()].includes(ability)) game.release(ability, cancel);
  }
  function clear() {
    directions.clear();
    abilities.clear();
    updateMove();
    game.release("blade", true);
  }
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clear(); });
  window.addEventListener("keydown", (event) => {
    const { code } = event;
    if (code.startsWith("Arrow") || (code === "Space" && (game.phase === "playing" || event.repeat))) {
      event.preventDefault();
    }
    if (event.repeat || game.phase !== "playing" || event.metaKey || event.ctrlKey || event.altKey) return;
    if (DIRECTIONS.has(code)) {
      directions.set(code, DIRECTIONS.get(code));
      updateMove();
    }
    if (ABILITY_KEYS.has(code)) {
      audio.unlock();
      press(code, ABILITY_KEYS.get(code));
    }
  });
  window.addEventListener("keyup", (event) => {
    const { code } = event;
    if (code.startsWith("Arrow") || (code === "Space" && (game.phase === "playing" || abilities.has(code)))) {
      event.preventDefault();
    }
    if (directions.delete(code)) updateMove();
    release(code);
  });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  for (const type of ["touchstart", "touchend"]) {
    window.addEventListener(type, markTouch, { capture: true, passive: true });
  }
  canvas.addEventListener("mousedown", (event) => {
    if (game.phase !== "playing" || fromTouch(event) || ![0, 2].includes(event.button)) return;
    event.preventDefault();
    audio.unlock();
    press(`mouse-${event.button}`, event.button === 0 ? "blade" : "bash",
      renderer.screenToWorld(event.clientX, event.clientY));
  });
  window.addEventListener("mouseup", (event) => {
    if (!fromTouch(event)) release(`mouse-${event.button}`);
  });
  for (const button of document.querySelectorAll("[data-move], [data-ability]")) {
    button.addEventListener("pointerdown", (event) => {
      if (game.phase !== "playing") return;
      event.preventDefault();
      audio.unlock();
      button.setPointerCapture(event.pointerId);
      const id = `touch-${event.pointerId}`;
      if (button.dataset.move) {
        directions.set(id, button.dataset.move);
        updateMove();
      } else press(id, button.dataset.ability);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      button.addEventListener(type, (event) => {
        const id = `touch-${event.pointerId}`;
        if (directions.delete(id)) updateMove();
        release(id, type !== "pointerup");
      });
    }
  }
  return clear;
}
