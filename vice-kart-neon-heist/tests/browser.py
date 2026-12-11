import os
import statistics
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get("VICE_TEST_URL", "http://127.0.0.1:8765").rstrip("/")
SHOTS = ROOT / "docs/screenshots"

MONITOR = """Object.defineProperty(globalThis, "Vice", {
  configurable: true,
  set(value) {
    Object.defineProperty(globalThis, "Vice", {value, configurable: true});
    const original = value.Race.prototype.update;
    value.Race.prototype.update = function(...args) {
      globalThis.observedRace = this;
      return original.apply(this, args);
    };
  }
});
const stamps = globalThis.frameStamps = [];
const keys = globalThis.trustedKeys = new Set();
addEventListener("keydown", event => { if (event.isTrusted) keys.add(event.code); });
requestAnimationFrame(function sample(t) {
  stamps.push(t);
  requestAnimationFrame(sample);
});"""

STATE = """() => {
  const r = observedRace, p = r.player;
  const aim = Vice.onRoute(r.near.s + 42 + Math.max(p.speed, 0) * .19);
  const delta = Math.atan2(aim.y - p.y, aim.x - p.x) - p.angle;
  return {mode: r.mode, t:r.t, angle: Math.atan2(Math.sin(delta),Math.cos(delta)),
    s:r.near.s, distance:r.near.distance, speed:p.speed, lap:r.lap, gate:r.gate,
    inventory:r.inventory, boost:r.boost, jam:r.jam, hull:r.hull, slicks:r.slicks.length,
    effects:r.effects.map(e => e.kind), enemies:r.enemies.map(e => ({id:e.id, stun:e.stun}))};
}"""


def screenshot(page, name):
    page.screenshot(path=SHOTS / (name + ".png"), timeout=10000)


def begin(page):
    page.goto(BASE)
    page.locator("#play:enabled").wait_for()
    page.locator("#play").click()
    page.wait_for_function("window.observedRace")


def assert_fresh_run(page):
    page.wait_for_function("""() => observedRace.t < .8 &&
      observedRace.lap === 1 && observedRace.gate === 1 && observedRace.hull === 100 &&
      observedRace.remaining > 71 && observedRace.player.speed === 0 &&
      observedRace.enemies.length === 0 && observedRace.effects.length === 0 &&
      observedRace.inventory.every(n => n === 1)""")
    assert page.evaluate("localStorage.getItem('vice-kart-best')") is None


def hud_layout(browser):
    for touch in (False, True):
        page = browser.new_page(has_touch=touch)
        page.goto(BASE)
        overlaps = page.evaluate("""async () => {
          const frame = document.createElement("iframe");
          frame.style.cssText = "position:absolute;inset:0;border:0;height:720px";
          frame.src = location.href;
          const loaded = new Promise(resolve => frame.onload = resolve);
          document.body.append(frame);
          await loaded;
          const doc = frame.contentDocument;
          doc.body.dataset.mode = "race";
          const actions = doc.querySelector("#race-actions"), gear = doc.querySelector(".gear");
          const failures = [];
          for (let width = 320; width <= 1920; width++) {
            frame.style.width = width + "px";
            const a = actions.getBoundingClientRect(), b = gear.getBoundingClientRect();
            if (Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
                Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) failures.push(width);
          }
          return failures;
        }""")
        assert not overlaps, {"touch": touch, "overlaps": overlaps}
        page.close()
    print("HUD: Recover/Restart do not overlap gear at any width from 320px to 1920px, with mouse or touch.",
          flush=True)


def desktop(browser):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    external = []
    page.on("request", lambda request: external.append(request.url)
            if not request.url.startswith((BASE + "/", "data:")) else None)
    page.add_init_script(MONITOR)
    page.goto(BASE)
    page.locator("#play:enabled").wait_for()
    screenshot(page, "title")
    page.locator("#play").click()
    page.wait_for_function("window.observedRace")
    sound = page.locator("#sound")
    sound.click()
    assert sound.get_attribute("aria-pressed") == "false"
    page.keyboard.press("Space")
    assert sound.get_attribute("aria-pressed") == "false"
    page.keyboard.press("Enter")
    assert sound.get_attribute("aria-pressed") == "true"
    print("Focused HUD button: Space does not activate Sound; Enter still does.", flush=True)
    page.keyboard.down("KeyW")
    page.keyboard.press("Digit1")
    page.wait_for_function("observedRace.inventory[0] === 0 && observedRace.player.speed > 60")
    page.keyboard.press("KeyR")
    assert_fresh_run(page)
    page.keyboard.up("KeyW")
    page.evaluate("trustedKeys.clear()")
    print("Keyboard restart: cleared held throttle, restored charges and timer, and saved no best.", flush=True)
    page.keyboard.down("KeyW")
    steer = None
    drifting = False
    deployed = set()
    seen = set()
    checkpoints = []
    last = None
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        state = page.evaluate(STATE)
        if state["mode"] != "race":
            break
        gate = (state["lap"], state["gate"])
        if gate != last:
            print("  lap/gate:", gate, "hull:", state["hull"], flush=True)
            checkpoints.append(gate)
            last = gate
        seen.update(car["id"] for car in state["enemies"])
        if seen and 0 not in deployed:
            screenshot(page, "gameplay")
            page.keyboard.press("Digit1")
            page.wait_for_function("observedRace.boost > 0")
            screenshot(page, "nitro")
            deployed.add(0)
        if seen and 1 not in deployed and state["t"] > 4.5:
            page.keyboard.press("Digit2")
            page.wait_for_function("observedRace.effects.some(e => e.kind === 1)")
            screenshot(page, "emp")
            deployed.add(1)
        if 3 not in deployed and state["t"] > 12:
            page.keyboard.press("Digit3")
            page.wait_for_function("observedRace.slicks.length > 0")
            screenshot(page, "oil")
            deployed.add(3)
        if 4 not in deployed and len(seen) == 3:
            page.keyboard.press("Digit4")
            page.wait_for_function("observedRace.jam > 0")
            screenshot(page, "jammer")
            deployed.add(4)
        angle = state["angle"]
        desired = None if abs(angle) < .105 else ("KeyD" if angle > 0 else "KeyA")
        next_drift = abs(angle) > .42 and state["speed"] > 120
        if drifting != next_drift:
            (page.keyboard.down if next_drift else page.keyboard.up)("Space")
            drifting = next_drift
        if desired != steer:
            if steer:
                page.keyboard.up(steer)
            if desired:
                page.keyboard.down(desired)
            steer = desired
        time.sleep(.028)
    assert state["mode"] == "win", state
    assert checkpoints == [(lap, gate) for lap in (1, 2) for gate in (1, 2, 3, 4, 0)], checkpoints
    keys = set(page.evaluate("[...trustedKeys]"))
    assert {"KeyW", "Digit1", "Digit2", "Digit3", "Digit4"} <= keys
    assert keys & {"KeyA", "KeyD"} and not keys & {"KeyC", "KeyR"}
    assert seen == {0, 1, 2} and len(deployed) == 4, (seen, deployed)
    assert page.get_by_role("heading", name="CLEAN GETAWAY").is_visible()
    assert page.locator("#record").inner_text() == "NEW PERSONAL BEST"
    screenshot(page, "win")
    intervals = page.evaluate("frameStamps.slice(170, -60)")
    fps = 1000 / statistics.median(b-a for a,b in zip(intervals, intervals[1:]))
    average_fps = 1000 * (len(intervals)-1) / (intervals[-1]-intervals[0])
    print(f"Desktop 1280×720: won in {state['t']:.1f}s with all four abilities and all three types; "
          f"{average_fps:.1f} FPS mean, {fps:.1f} FPS median frame interval (SwiftShader).", flush=True)
    print("Verified all 10 gates in order using trusted keyboard events; no recovery or position changes by the test.",
          flush=True)

    page.locator("#retry").click()
    page.keyboard.down("KeyW")
    page.wait_for_function("observedRace.player.speed > 150")
    page.keyboard.up("KeyW")
    page.locator("body[data-mode=lose]").wait_for(timeout=180000)
    assert page.get_by_role("heading", name="INTERCEPTED").is_visible() or +        page.get_by_role("heading", name="TIME EXPIRED").is_visible()
    screenshot(page, "lose")
    print("Loss via driving then stopping:", page.locator("#result").inner_text(), flush=True)
    page.set_viewport_size({"width": 844, "height": 200})
    page.locator("#retry").scroll_into_view_if_needed()
    page.locator("#retry").click(trial=True)
    page.locator("#home").click()
    assert page.locator("body[data-mode=title]").count() == 1
    print("Short landscape 844×200: both result buttons are reachable.", flush=True)
    assert not errors and not external, (errors, external)
    page.close()


def portrait(browser):
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    page.add_init_script(MONITOR)
    begin(page)
    assert page.evaluate("""() => {
      const { width, height, route } = Vice.track;
      const points = [...route, [0, 0], [width, 0], [0, height], [width, height]];
      const angles = [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2];
      const epsilon = 1e-6;
      return [[390, 844], [1280, 720], [320, 960], [2560, 560]].every(([w, h]) =>
        points.every(([x, y]) => angles.every(angle => {
          const view = ViceRenderer.camera(w, h, { x, y, angle, speed: 382 });
          return view.x - view.width / 2 >= -epsilon &&
            view.y - view.height / 2 >= -epsilon &&
            view.x + view.width / 2 <= width + epsilon &&
            view.y + view.height / 2 <= height + epsilon;
        })));
    }""")
    session = page.context.new_cdp_session(page)

    def target(name, identifier):
        box = page.locator("[data-drive=" + name + "]").bounding_box()
        return dict(x=box["x"] + box["width"]/2, y=box["y"] + box["height"]/2, id=identifier)

    go, turn = target("go", 1), target("left", 2)
    session.send("Input.dispatchTouchEvent", {"type":"touchStart", "touchPoints":[go]})
    page.wait_for_function("observedRace.player.speed > 105")
    angle = page.evaluate("observedRace.player.angle")
    session.send("Input.dispatchTouchEvent", {"type":"touchStart", "touchPoints":[go, turn]})
    page.wait_for_function("a => Math.abs(a - observedRace.player.angle) > .18", arg=angle)
    session.send("Input.dispatchTouchEvent", {"type":"touchEnd", "touchPoints":[]})
    page.locator("[data-ability='3']").tap()
    page.wait_for_function("observedRace.jam > 0")
    screenshot(page, "portrait")
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    actions = page.locator("#race-actions").bounding_box()
    gear = page.locator(".gear").bounding_box()
    assert actions["y"] + actions["height"] <= gear["y"]
    print("Portrait 390×844: simultaneous touch steering and throttle, touch power-up, no overflow.", flush=True)
    print("Camera: whole viewport remains inside the map at every route sample and map corner, across four aspect ratios.",
          flush=True)
    page.locator("#restart").tap()
    assert_fresh_run(page)
    print("Touch restart: the HUD starts a fresh run and saves no best.", flush=True)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROME_PATH", "/home/ubuntu/.local/bin/google-chrome"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        print("Chrome", browser.version, flush=True)
        hud_layout(browser)
        desktop(browser)
        portrait(browser)
