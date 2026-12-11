import assert from "node:assert/strict";
import test from "node:test";
import { bindInput } from "../src/input.js";

function fixture(t) {
  const window = new EventTarget(), document = new EventTarget(), canvas = new EventTarget();
  Object.assign(globalThis, { window, document });
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  document.querySelectorAll = () => [];
  const calls = [];
  const game = {
    phase: "playing",
    setMove() {},
    press: (ability) => calls.push(["press", ability]),
    release: (ability) => calls.push(["release", ability]),
  };
  bindInput(game, { screenToWorld() {} }, canvas, { unlock() {} });
  return { window, canvas, calls, game };
}

function dispatch(target, type, { timeStamp = 100, ...properties } = {}) {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, "timeStamp", { value: timeStamp });
  target.dispatchEvent(Object.assign(event, properties));
  return event;
}

test("touch compatibility mouse events do not press or release battlefield abilities", (t) => {
  const { window, canvas, calls } = fixture(t);
  const mouse = (target, type, timeStamp, firesTouchEvents) => dispatch(target, type, {
    timeStamp, button: 0,
    sourceCapabilities: firesTouchEvents === undefined ? undefined : { firesTouchEvents },
  });
  mouse(canvas, "mousedown", 100, true);
  mouse(window, "mouseup", 101, true);
  dispatch(window, "touchstart", { timeStamp: 200 });
  mouse(canvas, "mousedown", 201);
  mouse(window, "mouseup", 202);
  dispatch(window, "touchend", { timeStamp: 800 });
  mouse(canvas, "mousedown", 801);
  mouse(window, "mouseup", 802);
  assert.deepEqual(calls, []);

  mouse(canvas, "mousedown", 900, false);
  mouse(window, "mouseup", 901);
  assert.deepEqual(calls, [["press", "blade"]]);
  mouse(window, "mouseup", 902, false);
  mouse(canvas, "mousedown", 1300);
  mouse(window, "mouseup", 1301);
  assert.deepEqual(calls, [["press", "blade"], ["release", "blade"],
    ["press", "blade"], ["release", "blade"]]);
});

test("held Space cannot activate replay, but a fresh press can", (t) => {
  const { window, calls, game } = fixture(t);
  const space = (type, repeat = false) =>
    dispatch(window, type, { code: "Space", repeat }).defaultPrevented;

  game.phase = "title";
  assert.equal(space("keydown"), false);
  assert.equal(space("keyup"), false);

  for (const outcome of ["victory", "defeat"]) {
    game.phase = "playing";
    assert.equal(space("keydown"), true);
    game.phase = outcome;
    assert.equal(space("keydown", true), true);
    assert.equal(space("keyup"), true);
    assert.equal(space("keydown"), false);
    assert.equal(space("keyup"), false);
  }
  assert.deepEqual(calls, [["press", "dash"], ["release", "dash"],
    ["press", "dash"], ["release", "dash"]]);
});
