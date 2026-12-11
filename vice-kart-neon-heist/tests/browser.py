import os
import statistics
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get("VICE_TEST_URL", "http://127.0.0.1:8765").rstrip("/")
SHOTS = ROOT / "docs/screenshots"
HARDWARE = os.environ.get("VICE_GPU") == "1"
MONITOR = """Object.defineProperty(globalThis, "Vice", {
  configurable: true,
  set(value) {
    Object.defineProperty(globalThis, "Vice", {value, configurable: true});
    const original = value.Race.prototype.update;
    value.Race.prototype.update = function(...args) {
      globalThis.observedRace = this;
      const old = this.events.length;
      original.apply(this,args);
      for (const event of this.events.slice(old)) window.seenEvents.add(event.kind);
    };
  }
});
window.seenEvents = new Set();
window.frameStamps = [];
window.trustedKeys = new Set();
window.podiumFrames = 0;
window.releaseTextures = new Set();
window.renderedKartSkins = new Set();
Object.defineProperty(globalThis, "ViceKartMeshes", {
  configurable: true,
  set(meshes) {
    Object.defineProperty(globalThis, "ViceKartMeshes", {value:meshes, configurable:true});
    const draw = meshes.prototype.draw;
    meshes.prototype.draw = function(car,...args) {
      window.renderedKartSkins.add(car.skin);
      return draw.call(this,car,...args);
    };
  }
});
Object.defineProperty(globalThis, "ViceRenderer", {
  configurable: true,
  set(renderer) {
    Object.defineProperty(globalThis, "ViceRenderer", {value:renderer, configurable:true});
    const awards = renderer.prototype.awards;
    const finishFrame = renderer.prototype.finishFrame;
    const bind = renderer.prototype.bind;
    renderer.prototype.finishFrame = function(...args) {
      window.sceneSamples = this.gl.getParameter(this.gl.SAMPLES);
      return finishFrame.apply(this,args);
    };
    renderer.prototype.bind = function(unit,key) {
      window.releaseTextures.add(key);
      return bind.call(this,unit,key);
    };
    renderer.prototype.awards = function(...args) {
      const stage = awards.apply(this,args);
      if (this.awardKarts.length===3) window.podiumFrames++;
      return stage;
    };
  }
});
addEventListener("keydown", e => { if (e.isTrusted) trustedKeys.add(e.code); });
requestAnimationFrame(function sample(t) {
  frameStamps.push(t);
  requestAnimationFrame(sample);
});"""
STATE = """() => {
  const r = observedRace, p = r.player;
  const aim = Vice.onRoute(r.near.s + 45 + Math.max(p.speed,0)*.14);
  const delta = Math.atan2(aim.y-p.y,aim.x-p.x)-p.angle;
  return {mode:r.mode,t:r.t,angle:Math.atan2(Math.sin(delta),Math.cos(delta)),
    speed:p.speed,lap:r.lap,gate:r.gate,item:r.item,roll:r.roll,police:r.police.length,
    boost:r.boost,position:r.position};
}"""


def shot(page, name):
    if os.environ.get("VICE_SCREENSHOTS") == "1":
        page.screenshot(path=SHOTS / (name + ".png"), timeout=20000)


def load(page):
    page.add_init_script(MONITOR)
    page.goto(BASE + "/?seed=832")
    page.locator("#play:enabled").wait_for()
    assert "ocean-edition.webp" in page.locator(".tour").evaluate("(el) => getComputedStyle(el).backgroundImage")


def fresh(page):
    page.wait_for_function("""window.observedRace && observedRace.countdown > 2 &&
      observedRace.lap === 1 && observedRace.gate === 1 && observedRace.item < 0 &&
      observedRace.rivals.length === 7 && observedRace.player.speed === 0""")
    assert page.evaluate("localStorage.getItem('vice-kart-v2-best')") is None


def drive(page):
    page.locator("#callout").get_by_text("1", exact=True).wait_for()
    page.keyboard.down("KeyW")
    steer = None
    seen = []
    deployed = set()
    captured = set()
    last = None
    deadline = time.monotonic() + 200
    while time.monotonic() < deadline:
        state = page.evaluate(STATE)
        if state["mode"] != "race":
            break
        gate = (state["lap"],state["gate"])
        if gate != last:
            seen.append(gate)
            last = gate
        angle = state["angle"]
        desired = None if abs(angle) < .09 else "KeyD" if angle > 0 else "KeyA"
        if steer != desired:
            if steer:
                page.keyboard.up(steer)
            if desired:
                page.keyboard.down(desired)
            steer = desired
        if state["roll"] > 0 and "roulette" not in captured:
            assert page.locator("#item-label").text_content() == ""
            shot(page,"roulette")
            captured.add("roulette")
        if state["police"] and "gameplay" not in captured:
            shot(page,"gameplay")
            captured.add("gameplay")
        if state["lap"] == 3 and "final-lap" not in captured:
            shot(page,"final-lap")
            captured.add("final-lap")
        if state["item"] >= 0:
            deployed.add(state["item"])
            page.keyboard.press("KeyE")
        time.sleep(.018)
    page.keyboard.up("KeyW")
    if steer:
        page.keyboard.up(steer)
    assert state["mode"] == "results", (state,seen)
    assert seen == [(lap,gate) for lap in (1,2,3) for gate in (1,2,3,4,0)], seen
    return state,deployed


def desktop(browser):
    page = browser.new_page(viewport={"width":1920,"height":1080} if HARDWARE else {"width":1280,"height":720})
    errors,external = [],[]
    page.on("pageerror",lambda error: errors.append(str(error)))
    page.on("request",lambda req: external.append(req.url) if not req.url.startswith((BASE+"/","data:")) else None)
    load(page)
    if HARDWARE:
        gpu = page.evaluate("""() => {
          const canvas = document.querySelector("#world"), gl = canvas.getContext("webgl2");
          const info = gl.getExtension("WEBGL_debug_renderer_info");
          return [gl.getParameter(info.UNMASKED_RENDERER_WEBGL), !!gl.getExtension("EXT_color_buffer_float")];
        }""")
        assert "Tesla T4" in gpu[0] and gpu[1],gpu
        print("Hardware:",gpu[0],"with float render targets",flush=True)
    shot(page,"title")
    page.locator("#guide").click()
    assert page.get_by_role("heading",name="Getaway school").is_visible()
    page.keyboard.press("Escape")
    page.locator("#play").click()
    fresh(page)
    page.locator("#pause").click()
    page.locator("#sound").click()
    assert page.locator("#sound").get_attribute("aria-pressed") == "false"
    page.keyboard.press("Escape")
    page.locator("#item").focus()
    page.keyboard.press("Space")
    assert page.locator("body").get_attribute("data-mode") == "race"
    page.keyboard.press("KeyR")
    fresh(page)
    callout = page.locator("#callout.countdown")
    callout.get_by_text("3",exact=True).wait_for()
    assert callout.evaluate("el => parseFloat(getComputedStyle(el).fontSize)") >= 90
    assert callout.evaluate("""el => {
      const r=el.getBoundingClientRect();
      return Math.abs(r.x+r.width/2-innerWidth/2)<1 && Math.abs(r.y+r.height/2-innerHeight/2)<1;
    }""")
    shot(page,"grid")
    page.evaluate("trustedKeys.clear(); frameStamps.length = 0")
    state,deployed = drive(page)
    page.locator("#finish").wait_for()
    assert page.locator("#standings li").count() == 8
    assert page.locator("#standings li time").count() == 8
    assert all(":" in result for result in page.locator("#standings time").all_text_contents())
    page.wait_for_function("window.podiumFrames > 1")
    assert {"stage","stageNormals","street"} <= set(page.evaluate("[...releaseTextures]"))
    assert set(page.evaluate("[...renderedKartSkins]")) == set(range(5))
    assert page.locator("#world").evaluate("(canvas) => canvas.getContext('webgl2').getError()") == 0
    if HARDWARE:
        samples = page.evaluate("window.sceneSamples")
        assert samples in (2,4),samples
        print(f"HDR scene: {samples}× MSAA.",flush=True)
    assert "ocean-roulette.webp" in page.locator(".item-dial").evaluate("(el) => getComputedStyle(el).backgroundImage")
    assert "Personal best" in page.locator("#record").text_content()
    assert int(page.locator("#standings .you strong").inner_text()) == state["position"]
    assert page.evaluate("Number(localStorage.getItem('vice-kart-v2-best'))") == state["t"]
    assert deployed and state["police"] == 2
    events = set(page.evaluate("[...seenEvents]"))
    assert {"count","go","rocket","roulette","finalLap","pursuit"} <= events, events
    keys = set(page.evaluate("[...trustedKeys]"))
    assert {"KeyW","KeyE"} <= keys and keys & {"KeyA","KeyD"} and not keys & {"KeyC","KeyR"}
    stamps = page.evaluate("frameStamps.slice(10,-4)")
    if os.environ.get("VICE_SCREENSHOTS") == "1":
        page.evaluate("() => Promise.all(document.getAnimations().filter(a => "
                      "a.effect.target.closest('.results-page')).map(a => a.finished))")
        shot(page,"results")
    intervals = [b-a for a,b in zip(stamps,stamps[1:])]
    fps = 1000/statistics.median(intervals)
    average = 1000/statistics.mean(intervals)
    p95 = sorted(intervals)[int(len(intervals)*.95)]
    print(f"Desktop: {state['position']}/8, {state['t']:.2f}s, all 15 gates via trusted keys, "
          f"items {sorted(deployed)}, both police, final lap and results; {average:.1f} mean / {fps:.1f} median FPS, "
          f"{p95:.1f}ms p95 frame interval ({'T4, 1080p' if HARDWARE else 'SwiftShader'}).",flush=True)
    page.set_viewport_size({"width":844,"height":200})
    page.locator("#retry").click(trial=True)
    page.locator("#home").click()
    assert page.locator("body").get_attribute("data-mode") == "title"
    print("Short landscape 844×200: both results buttons reachable.",flush=True)
    assert not errors and not external,(errors,external)
    page.close()


def portrait(browser):
    page = browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True)
    load(page)
    assert page.evaluate("""() => {
      const player = {x: Vice.track.width/2, y: Vice.track.height/2, angle: 0};
      const zoom = speed => ViceRenderer.camera(1280,720,{...player,speed}).zoom;
      if (zoom(0) !== zoom(365) || zoom(510) >= zoom(365)) return false;
      const { width, height, route } = Vice.track;
      const points = [...route, [0,0], [width,0], [0,height], [width,height]];
      return [[390,844],[1280,720],[320,960],[2560,560]].every(([w,h]) =>
        points.every(([x,y]) => Array.from({length:16},(_,i) => i*Math.PI/8).every(angle => {
          const v = ViceRenderer.camera(w,h,{x,y,angle,speed:513},angle,70);
          return [-.5,.5].every(i => [-.5,.5].every(j => {
            const x = v.x+i*v.rx*v.width+j*v.dx*v.height;
            const y = v.y+i*v.ry*v.width+j*v.dy*v.height;
            return x >= -1e-6 && y >= -1e-6 && x <= width+1e-6 && y <= height+1e-6;
          }));
        })));
    }""")
    page.locator("#play").tap()
    fresh(page)
    session = page.context.new_cdp_session(page)

    def target(name,identifier):
        box = page.locator("[data-drive=" + name + "]").bounding_box()
        return dict(x=box["x"]+box["width"]/2,y=box["y"]+box["height"]/2,id=identifier)

    go,turn = target("go",1),target("left",2)
    assert page.locator("[data-drive=go]").evaluate("(el) => getComputedStyle(el).borderTopWidth") == "0px"
    session.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[go]})
    page.wait_for_function("observedRace.player.speed > 80")
    angle = page.evaluate("observedRace.player.angle")
    session.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[go,turn]})
    page.wait_for_function("a => Math.abs(a-observedRace.player.angle) > .13",arg=angle)
    session.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
    shot(page,"portrait")
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    page.locator("#pause").tap()
    page.locator("#restart").tap()
    fresh(page)
    print("Portrait 390×844: simultaneous real touch steering and throttle, touch restart, no overflow; "
          "rotated camera covers all route samples and map corners at four aspect ratios.",flush=True)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROME_PATH","/home/ubuntu/.local/bin/google-chrome"),
            headless=not HARDWARE,
            args=["--use-gl=angle","--use-angle=gl-egl","--disable-software-rasterizer"] if HARDWARE else
                ["--enable-unsafe-swiftshader","--use-angle=swiftshader"],
        )
        print("Chrome",browser.version,flush=True)
        desktop(browser)
        portrait(browser)
