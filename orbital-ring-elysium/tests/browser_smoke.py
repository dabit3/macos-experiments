import argparse
import json
import math
from pathlib import Path

from playwright.sync_api import sync_playwright

TRACE = """
globalThis.breachTrace = () => {
  const m = mission;
  const hero = m.hero;
  const target = m.nearest(hero, (e, d) => {
    if (e.control || d >= 535 || !m.clearLine(hero, e)) return false;
    for (let reach = 8; reach < d; reach += 6) {
      if (m.blocked(hero.x + (e.x - hero.x) * reach / d, hero.y + (e.y - hero.y) * reach / d)) return false;
    }
    return true;
  });
  const closer = m.nearest(hero, e => !e.control);
  const goal = m.stage === 1 ? {x: 1080, y: 480} : m.stage === 3 ? m.medbay : closer;
  const next = goal && (m.clearLine(hero, goal) ? goal : m.nextCorner(hero, goal));
  return {
    hero, target, next, view: view.view, stage: m.stage, outcome: m.outcome,
    fx: m.fx.map(f => f.index), hacked: m.enemies.some(e => e.control > 0),
    audio: audio.context?.state, clips: audio.samples.filter(Boolean).length
  };
};
globalThis.sampleControls = () => {
  mission.step(.016, controls.poll(view.view, mission.hero));
  return mission.hero.cooldown[1];
};
globalThis.renderTier = () => {
  const {gl} = view;
  const device = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = device ? gl.getParameter(device.UNMASKED_RENDERER_WEBGL) : null;
  const hardware = view.hdr;
  const supported = !!gl.getExtension('EXT_color_buffer_float');
  if (!supported) return {renderer, hardware, supported};
  if (!view.sceneBuffer) view.preparePost();
  view.hdr = true;
  view.frame(mission, true);
  view.draw(mission);
  const complete = view.hdr;
  const error = gl.getError();
  view.hdr = hardware;
  return {renderer, hardware, supported, complete, error};
};
"""


def desktop(browser, url, save, errors):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.add_init_script("delete Array.prototype.findLast")
    page.add_init_script("""(() => {
      const buttons = Array.from({length: 16}, () => ({pressed: false}));
      globalThis.padButton = (button, pressed) => { buttons[button].pressed = pressed; };
      navigator.getGamepads = () => [{axes: [0, 0, 0, 0], buttons}];
    })()""")
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.route("**/main.js", lambda route: route.fulfill(
        response=(response := route.fetch()), body=response.text() + TRACE))
    page.goto(url)
    launch = page.get_by_role("button", name="Start")
    page.wait_for_function("!document.querySelector('#launch').disabled")
    assert page.locator("#menu-hint").is_visible()
    save(page, "title")
    menu = page.get_by_role("button", name="Controls")
    menu.hover()
    assert menu.get_attribute("data-selected") is not None
    page.keyboard.press("ArrowUp")
    assert launch.get_attribute("data-selected") is not None
    page.evaluate("padButton(13, true)")
    page.wait_for_function("document.querySelector('#controls-menu').hasAttribute('data-selected')")
    page.evaluate("padButton(13, false)")
    page.keyboard.press("Enter")
    assert page.locator("#bindings").is_visible()
    save(page, "controls")
    page.keyboard.press("Escape")
    assert launch.is_visible()
    launch.click()
    state = lambda: page.evaluate("breachTrace()")
    page.wait_for_function("breachTrace().audio === 'running' && breachTrace().clips === 4")
    assert page.evaluate("localStorage.getItem('orbital-ring-elysium.best')") is None
    save(page, "start")
    tier = page.evaluate("renderTier()")
    if tier["supported"]:
        assert tier["complete"] and tier["error"] == 0, tier
    print(f"WebGL renderer: {tier}", flush=True)
    quick_click(page)
    point_blank(page)
    locomotion(page)

    def aim(unit, view):
        bounds = page.viewport_size
        x = (unit["x"] - view["x"]) * bounds["width"] / view["width"]
        y = (unit["y"] - view["y"]) * bounds["height"] / view["height"]
        page.mouse.move(max(1, min(bounds["width"] - 1, x)), max(1, min(bounds["height"] - 1, y)))

    def ability(index, key, label):
        if key:
            page.keyboard.press(key)
        else:
            page.mouse.down()
        page.wait_for_function(f"breachTrace().fx.includes({index})", timeout=2000)
        save(page, label)
        if not key:
            page.mouse.up()

    ability(2, "q", "shield")
    assert int(page.locator(".dome").get_attribute("aria-valuenow")) > 0
    page.wait_for_function("breachTrace().target?.type === 'scout'", timeout=8000)
    save(page, "scout")
    s = state()
    aim(s["target"], s["view"])
    ability(3, "e", "hack")
    assert state()["hacked"]
    ability(0, "Space", "punch")
    ability(1, None, "rail")
    refresh = page.evaluate("""new Promise(resolve => {
      const start = performance.now();
      let frames = 0;
      function update(time) {
        if (time - start >= 1250) resolve(frames * 1000 / (time - start));
        else { frames++; requestAnimationFrame(update); }
      }
      requestAnimationFrame(update);
    })""")

    held = set()
    firing = False
    fought = False
    ward = False
    seen = {"scout"}
    for _ in range(420):
        s = state()
        if s["outcome"]:
            break
        if s["stage"] >= 2 and not ward:
            save(page, "ward")
            ward = True
        wanted = set()
        if s["target"] and s["stage"] in (0, 2):
            kind = s["target"]["type"]
            if kind not in seen:
                save(page, kind)
                seen.add(kind)
            aim(s["target"], s["view"])
            if not firing:
                page.mouse.down()
                firing = True
            if not fought:
                page.wait_for_function("breachTrace().fx.includes(1)", timeout=1500)
                save(page, "fight")
                fought = True
            if not s["hero"]["cooldown"][2]:
                page.keyboard.press("q")
            d = math.hypot(s["target"]["x"] - s["hero"]["x"], s["target"]["y"] - s["hero"]["y"])
            if d < 91 and not s["hero"]["cooldown"][0]:
                page.keyboard.press("Space")
        else:
            if firing:
                page.mouse.up()
                firing = False
            if s["next"]:
                dx = s["next"]["x"] - s["hero"]["x"]
                dy = s["next"]["y"] - s["hero"]["y"]
                if abs(dx) > 8:
                    wanted.add("d" if dx > 0 else "a")
                if abs(dy) > 8:
                    wanted.add("s" if dy > 0 else "w")
        for key in held - wanted:
            page.keyboard.up(key)
        for key in wanted - held:
            page.keyboard.down(key)
        held = wanted
        page.wait_for_timeout(80)
    for key in held:
        page.keyboard.up(key)
    if firing:
        page.mouse.up()
    assert state()["outcome"] == "won", json.dumps(state(), default=str)
    assert seen == {"scout", "turret", "warden"}, seen
    assert page.locator("#result-title").inner_text() == "MED-BAY SECURED"
    best = page.evaluate("Number(localStorage.getItem('orbital-ring-elysium.best'))")
    assert best > 0
    save(page, "win")
    page.get_by_role("button", name="Redeploy").click()
    assert state()["hero"]["hp"] == 100
    page.keyboard.down("w")
    page.wait_for_function("breachTrace().hero.y < 367", timeout=8000)
    page.keyboard.up("w")
    page.keyboard.down("d")
    page.wait_for_function("breachTrace().hero.x > 421", timeout=8000)
    page.keyboard.up("d")
    page.wait_for_function("breachTrace().outcome === 'lost'", timeout=45000)
    page.locator("#result-title").wait_for(state="visible")
    assert page.locator("#result-title").inner_text() == "SIGNAL LOST"
    assert page.evaluate("Number(localStorage.getItem('orbital-ring-elysium.best'))") == best
    save(page, "loss")
    page.get_by_role("button", name="Redeploy").click()
    focused_shortcuts(page)
    print(f"Desktop: keyboard, mouse, four abilities, audio, win and loss; {refresh:.1f} observed RAF FPS; best {best}")
    page.close()


def quick_click(page):
    cooldown = page.evaluate("""() => {
      const canvas = document.querySelector('#arena');
      const event = {pointerType: 'mouse', button: 0, clientX: 400, clientY: 380, bubbles: true};
      canvas.dispatchEvent(new PointerEvent('pointerdown', event));
      canvas.dispatchEvent(new PointerEvent('pointerup', event));
      return sampleControls();
    }""")
    assert cooldown > 0, f"Quick click did not fire the Rail Rifle: cooldown={cooldown}"
    page.wait_for_function("breachTrace().hero.cooldown[1] === 0", timeout=5000)


def point_blank(page):
    hp = page.evaluate("""async () => {
      const { Mission } = await import('./mission.js');
      const edge = Array(5).fill('wall');
      const test = new Mission({tile: 64, tiles: [edge, ['wall', 'turret', 'wall', 'start', 'wall'], edge]});
      const turret = test.enemies[0];
      const idle = {x: 0, y: 0, aim: null, actions: []};
      turret.cooldown = 0;
      test.step(.025, idle);
      if (turret.warning || test.shots.length) throw new Error('Turret aimed through cover');
      test.hero.x = turret.x + 5;
      for (let i = 0; i < 18; i++) {
        test.step(.025, idle);
        if (!turret.warning || test.hero.hp !== 100) throw new Error('Turret skipped its windup after cover');
      }
      test.step(.025, idle);
      return test.hero.hp;
    }""")
    assert hp == 86, f"Expected a point-blank turret hit: integrity={hp}"


def locomotion(page):
    page.evaluate("""async () => {
      const { Mission } = await import('./mission.js');
      const edge = Array(5).fill('wall');
      const test = new Mission({tile: 64, tiles: [edge, ['wall', 'start', 'floor', 'floor', 'wall'], edge]});
      test.stage = 4;
      const h = test.hero;
      const step = (x, y) => test.step(.02, {x, y, aim: null, actions: []});
      const start = h.x;
      step(1, 0);
      if (h.x <= start || h.x >= start + 252 * .02) throw new Error('Movement snaps to full speed');
      for (let i = 0; i < 80; i++) step(1, 0);
      if (Math.abs(h.phase * 20 - (h.x - start)) > .01) throw new Error('Gait did not track ground travel');
      const blockedPhase = h.phase;
      step(1, 0);
      if (h.phase !== blockedPhase || h.moving) throw new Error('Gait advanced against a wall');
      const oldHeading = h.poseFacing;
      step(-1, 0);
      if (h.poseFacing === oldHeading || h.poseFacing === h.facing) throw new Error('Turn was not eased');
    }""")


def focused_shortcuts(page):
    for _ in range(3):
        page.keyboard.press("Tab")
    assert page.locator('[data-ability="2"]').evaluate("(button) => button === document.activeElement")
    page.keyboard.press("Enter")
    page.keyboard.press("Space")
    page.wait_for_function("breachTrace().hero.cooldown[0] > 0", timeout=5000)
    assert page.evaluate("breachTrace().hero.shield") == 0


def touch(browser, url, save, errors):
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.route("**/main.js", lambda route: route.fulfill(
        response=(response := route.fetch()), body=response.text() + TRACE))
    page.goto(url)
    page.get_by_role("button", name="Start").tap()
    pos = page.evaluate("breachTrace().hero.x")
    pad = page.locator("#pad").bounding_box()
    session = page.context.new_cdp_session(page)
    point = {"x": pad["x"] + pad["width"] - 12, "y": pad["y"] + pad["height"] / 2}
    session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
    page.wait_for_function(f"breachTrace().hero.x > {pos + 20}")
    session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.get_by_role("button", name="Shield Dome").tap()
    page.wait_for_function("breachTrace().hero.shield > 0")
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    save(page, "portrait")
    print("Portrait: 390×844 touch movement and ability button, no horizontal overflow")
    page.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://localhost:8088/game/")
    parser.add_argument("--cdp")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)

    def save(page, name):
        if args.screenshots:
            page.screenshot(path=args.screenshots / f"{name}.png", timeout=6000)

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(args.cdp) if args.cdp else p.chromium.launch()
        desktop(browser, args.url, save, errors)
        touch(browser, args.url, save, errors)
    assert not errors, errors
    print("No browser console errors or uncaught exceptions")


if __name__ == "__main__":
    main()
