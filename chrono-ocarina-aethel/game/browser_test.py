"""Real Chrome input and screenshot smoke test. Run against a local static server."""
import argparse
from os import environ
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def run(browser, url, evidence):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""(() => {
      let frame, now = 1;
      const fetchFile = window.fetch.bind(window);
      const audioGate = new Promise(resolve => { window.releaseAudio = resolve; });
      window.fetch = async (url, ...args) => {
        if (url.pathname?.endsWith('.wav')) {
          window.audioPending = true;
          await audioGate;
        }
        return fetchFile(url, ...args);
      };
      const decode = AudioContext.prototype.decodeAudioData;
      window.decodedAudio = 0;
      AudioContext.prototype.decodeAudioData = async function(...args) {
        const result = await decode.apply(this, args);
        window.decodedAudio++;
        return result;
      };
      window.requestAnimationFrame = callback => { frame = callback; };
      window.advanceGame = ms => {
        for (let left = ms; left > 0; left -= 40) {
          now += Math.min(40, left);
          const callback = frame;
          frame = undefined;
          callback?.(now);
        }
      };
    })()""")
    page.goto(url)
    page.wait_for_function("window.audioPending", polling=50)
    expect(page.locator("#play")).to_be_disabled()
    page.keyboard.press("Enter")
    page.evaluate("window.releaseAudio()")
    expect(page.locator("#play")).to_be_enabled(timeout=20000)
    page.wait_for_function("window.decodedAudio === 4", polling=50)
    page.screenshot(path=evidence / "title-1280x720.png")

    def pause(ms):
        page.evaluate("ms => window.advanceGame(ms)", ms)

    def key(key, ms):
        page.keyboard.down(key)
        pause(ms)
        page.keyboard.up(key)

    page.keyboard.press("Enter")
    pause(80)
    expect(page.locator("#world")).to_have_attribute("data-renderer", "webgl2")
    expect(page.locator("#area")).to_have_text("Mosslight Courtyard")
    expect(page.locator("#dialog")).to_be_hidden()
    assert page.locator("#hud kbd").count() == 0
    pause(230)
    page.screenshot(path=evidence / "courtyard-1280x720.png")
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog",name="Paused")).to_be_visible()
    expect(page.get_by_role("list",name="Controls")).to_be_visible()
    page.screenshot(path=evidence / "pause-1280x720.png")
    page.keyboard.press("Escape")
    expect(page.locator("#pause")).to_be_hidden()
    page.locator("#pause-button").focus()
    page.keyboard.press("Enter")
    expect(page.locator("#pause")).to_be_visible()
    page.keyboard.press("Space")
    expect(page.locator("#pause")).to_be_hidden()
    page.keyboard.press("e")
    pause(40)
    expect(page.locator("#voice")).to_have_text("Courtyard stele")
    page.screenshot(path=evidence / "inscription-1280x720.png")
    page.keyboard.press("e")
    pause(40)
    expect(page.locator("#dialog")).to_be_hidden()
    page.locator("#read").focus()
    page.keyboard.press("Space")
    pause(1)
    expect(page.locator("#dialog")).to_be_visible()
    page.keyboard.press("e")
    pause(1)
    expect(page.locator("#dialog")).to_be_hidden()
    page.locator("#mute").focus()
    page.keyboard.press("Space")
    expect(page.locator("#mute")).to_have_text("×")
    page.locator("#mute").focus()
    page.keyboard.press("Enter")
    expect(page.locator("#mute")).to_have_text("♪")
    shield_button = page.locator('[data-action="shield"]')
    shield_button.evaluate("button => { window.shieldClicks = 0; button.addEventListener('click', () => window.shieldClicks++); }")
    shield_button.focus()
    page.keyboard.press("Space")
    page.keyboard.press("Enter")
    assert page.evaluate("window.shieldClicks") == 0
    key("d", 670)
    page.keyboard.down("k")
    pause(1250)
    expect(shield_button).to_have_class("active")
    expect(page.locator("#hearts")).to_have_attribute("aria-label", "Health: 5 of 5")
    page.screenshot(path=evidence / "shield-1280x720.png")
    for _ in range(6):
        if page.locator("#keys").inner_text() == "1":
            break
        page.keyboard.press("j")
        pause(380)
    expect(page.locator("#keys")).to_have_text("1")
    page.keyboard.up("k")
    key("d", 2020)
    key("w", 145)
    page.keyboard.press("l")
    expect(page.locator("#area")).to_have_text("Twilight Gallery")
    pause(165)
    page.screenshot(path=evidence / "bow-seal-1280x720.png")
    pause(455)
    pause(270)
    page.keyboard.press("o")
    pause(40)
    expect(page.locator("#notes")).to_be_visible()
    page.screenshot(path=evidence / "shrine-1280x720.png")
    page.keyboard.press("3")
    pause(40)
    expect(page.locator("#notice")).to_contain_text("song falters")
    for glyph in "1321":
        page.keyboard.press(glyph)
    pause(230)
    expect(page.locator("#phase")).to_have_attribute("data-era", "twilight")
    page.screenshot(path=evidence / "twilight-1280x720.png")
    pause(250)
    key("d",280)
    page.keyboard.press("i")
    pause(95)
    page.screenshot(path=evidence / "hookshot-1280x720.png")
    pause(405)
    expect(page.locator("#area")).to_have_text("Inner Sanctum")
    expect(page.locator("#boss")).to_be_visible()
    key("d", 100)
    page.keyboard.down("k")
    pause(450)
    page.screenshot(path=evidence / "warden-1280x720.png")
    # Simulate a higher record saved elsewhere after this tab started the run.
    page.evaluate("localStorage.setItem('aethel.best.v1', '9000')")
    phases = set()
    for _ in range(55):
        if page.locator("#ending").is_visible():
            break
        page.keyboard.press("j")
        pause(425)
        phase = page.locator("#boss").get_attribute("data-phase")
        if phase not in phases:
            page.screenshot(path=evidence / f"warden-phase-{phase}-1280x720.png")
            phases.add(phase)
    assert phases == {"1", "2", "3"}
    expect(page.locator("#result")).to_have_text("Victory", timeout=1500)
    page.keyboard.up("k")
    initial_best = page.locator("#run-best").inner_text()
    pause(1750)
    score=page.locator("#run-score").inner_text()
    minutes,seconds=map(int,page.locator("#run-time").inner_text().split(":"))
    hp = int(page.locator("#hearts").get_attribute("aria-label").split()[1])
    kills = int(page.locator("#rupees").inner_text()) // 5
    assert minutes*60+seconds == (1600 + kills*150 + hp*125 - int(score.replace(",",""))) // 6
    assert initial_best != "9,000"
    best = page.evaluate("Number(localStorage.getItem('aethel.best.v1'))")
    assert best > 0
    assert best == 9000
    expect(page.locator("#run-best")).to_have_text("9,000")
    page.wait_for_timeout(730)
    page.screenshot(path=evidence / "victory-1280x720.png")
    page.wait_for_timeout(430)
    page.locator("#retry").click()
    pause(18000)
    expect(page.locator("#result")).to_have_text("Defeat", timeout=20000)
    page.wait_for_timeout(730)
    assert page.evaluate("Number(localStorage.getItem('aethel.best.v1'))") == best
    page.screenshot(path=evidence / "defeat-1280x720.png")
    assert not errors, errors
    print("Chrome 1280×720: title, early audio decode, focused mute/pause/read and HUD key suppression, inscription, sword/shield, bow seal, melody, era dial, grapple, three Warden phases, victory clock, defeat, and higher best preserved")
    page.close()

    mobile = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
                              device_scale_factor=1)
    mobile.add_init_script("Object.defineProperty(window, 'localStorage', {get(){throw new Error('blocked')}})")
    mobile.goto(url)
    expect(mobile.locator("#play")).to_be_enabled(timeout=20000)
    mobile.screenshot(path=evidence / "title-390x844.png")
    mobile.locator("#play").tap()
    expect(mobile.locator("#world")).to_have_attribute("data-renderer", "webgl2")
    assert mobile.locator("#world").evaluate("c => c.width === 390 && c.height === 844")
    expect(mobile.locator("#minimap")).to_be_visible()
    expect(mobile.locator("#phase")).to_be_visible()
    expect(mobile.locator("#dialog")).to_be_hidden()
    expect(mobile.locator(".loadout")).to_be_visible()
    expect(mobile.locator("#joystick")).to_be_visible()
    shield = mobile.locator('[data-action="shield"]')
    stick = mobile.locator("#joystick").bounding_box()
    button = shield.bounding_box()
    first = {"x": stick["x"]+70, "y": stick["y"]+46, "id": 0}
    second = {"x": button["x"]+20, "y": button["y"]+15, "id": 1}
    cdp = mobile.context.new_cdp_session(mobile)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [first]})
    thumb = mobile.locator("#joystick div")
    expect(thumb).to_have_attribute("style", "transform: translate(22.4px, 0px);")
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [first, second]})
    expect(shield).to_have_class("active")
    moved = dict(first, x=first["x"]+8)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [moved, second]})
    expect(thumb).to_have_attribute("style", "transform: translate(28px, 0px);")
    mobile.screenshot(path=evidence / "two-touch-390x844.png")
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    expect(shield).not_to_have_class("active")
    print("Chrome 390×844: title and HUD visible, 1× canvas, tap start, simultaneous movement + shield, blocked localStorage")
    mobile.close()


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--url", default="http://127.0.0.1:8765/game/")
    args.add_argument("--evidence", type=Path, required=True)
    args.add_argument("--gpu", action="store_true")
    options = args.parse_args()
    options.evidence.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(executable_path=environ.get("CHROME_PATH"), headless=not options.gpu,
                                    args=["--use-angle=gl-egl"] if options.gpu else ["--enable-unsafe-swiftshader"])
        run(chrome, options.url, options.evidence)
