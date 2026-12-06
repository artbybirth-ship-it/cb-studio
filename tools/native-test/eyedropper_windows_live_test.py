"""Colour Dropper live probe on the scratch project (headless Chrome, real mouse + keys)."""
import base64, json, subprocess, sys, time, urllib.request, websocket
D, DPR = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 2
PROJECT, SCENE = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", "e15881e4-c1db-4e32-9e50-d8c1642dc360"
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9571",
    f"--user-data-dir={D}/profile", "--window-size=1600,1000", f"--force-device-scale-factor={DPR}", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
failed = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9571/json")); break
        except Exception: time.sleep(0.2)
    ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=600)
    n = [0]; errors = []
    def cmd(m, **p):
        n[0] += 1; ws.send(json.dumps({"id": n[0], "method": m, "params": p}))
        while True:
            r = json.loads(ws.recv())
            if r.get("method") == "Runtime.exceptionThrown": errors.append(r["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300])
            if r.get("id") == n[0]: return r.get("result", r)
    def js(e):
        r = cmd("Runtime.evaluate", expression=e, returnByValue=True, awaitPromise=True)
        if r.get("exceptionDetails"): print("JS error", r["exceptionDetails"].get("exception", {}).get("description", "")[:300])
        return r.get("result", {}).get("value")
    MOD = {"alt": 1, "ctrl": 2, "meta": 4, "shift": 8}
    def mods(*names): return sum(MOD[x] for x in names)
    def click(x, y, *m):
        cmd("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y, modifiers=mods(*m))
        cmd("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1, modifiers=mods(*m))
        cmd("Input.dispatchMouseEvent", type="mouseReleased", x=x, y=y, button="left", clickCount=1, modifiers=mods(*m)); time.sleep(0.6)
    def key(k, code, vk, *m, kind=("keyDown", "keyUp")):
        for t in kind:
            p = dict(type=t, key=k, code=code, windowsVirtualKeyCode=vk, modifiers=mods(*m))
            if t == "keyDown" and len(k) == 1 and not set(m) & {"meta", "ctrl"}: p["text"] = k
            cmd("Input.dispatchKeyEvent", **p)
        time.sleep(0.4)
    def world():
        return js("(()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    def at(x, y):
        w = world(); return (w[0] + x * w[2] / 1920, w[1] + y * w[3] / 1080)
    def saved():
        time.sleep(2.2)
        ed = json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]
        return {o["id"]: o for o in ed["objects"]}
    def shot(name):
        open(f"{D}/{name}.png", "wb").write(base64.b64decode(cmd("Page.captureScreenshot", format="png")["data"]))
    host = lambda: js("document.querySelector('.studio-stage-host').className")

    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14)
    def charpt():
        cr = js("(()=>{const e=document.querySelector('.cb-stage-character');const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
        return cr[0] + cr[2] * 0.494, cr[1] + cr[3] * 0.384
    def loupe_pick(x, y):
        for _ in range(40):
            if js("document.querySelector('.cb-eyedropper-note')?.textContent?.startsWith('Click')"): break
            time.sleep(0.25)
        cmd("Input.dispatchMouseEvent", type="mouseMoved", x=x - 3, y=y - 3); time.sleep(0.1)
        cmd("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y); time.sleep(0.3)
        hexshown = js("document.querySelector('.cb-eyedropper-loupe b')?.textContent")
        click(x, y)
        return hexshown
    jacket = None
    # Fill/Stroke window (<) for text selected with V, then with A: its dropper picks the character's colour, OK colours the text.
    for tool, code, vk, src in (("v", "KeyV", 86, "character"), ("a", "KeyA", 65, "drawing")):
        key("Escape", "Escape", 27); key(tool, code, vk); click(*at(1500, 520))
        key("<", "Comma", 188, "shift")
        ok = js("!!document.querySelector('.cb-fs-dropper')")
        check(f"{tool}: text selected, < opens Fill/Stroke with its dropper", ok)
        if not ok: continue
        js("document.querySelector('.cb-fs-dropper').click()"); time.sleep(0.3)
        pt = charpt() if src == "character" else at(700, 860)
        shown = loupe_pick(*pt)
        js("document.querySelector('.cb-fs-create').click()"); time.sleep(0.4)
        fill = saved()["tB"].get("fillColor")
        if src == "character": jacket = fill
        want_ok = (fill not in ("#ffffff", "#000000")) if src == "character" else fill == "#77b07f"
        check(f"{tool}: Fill/Stroke dropper on the {src} colours the text", want_ok, f"loupe {shown} -> text {fill}")
    shot("win-fillstroke")
    # Typing in the text: the Text colour palette's dropper picks the character's colour and colours the text at once.
    key("Escape", "Escape", 27); key("v", "KeyV", 86)
    x, y = at(1500, 520)
    cmd("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1); cmd("Input.dispatchMouseEvent", type="mouseReleased", x=x, y=y, button="left", clickCount=1)
    key("t", "KeyT", 84); click(x, y)
    time.sleep(1)
    check("typing: double-click edits the text", bool(js("!!document.querySelector('.cb-stage-text-editing')")))
    js("document.querySelector('[aria-label=\"Text colour\"]')?.click()"); time.sleep(0.5)
    has = js("!!document.querySelector('[aria-label=\"Eyedropper\"]')")
    check("typing: the Text colour palette shows its dropper", has)
    if has:
        js("document.querySelector('[aria-label=\"Eyedropper\"]').click()"); time.sleep(0.3)
        shown = loupe_pick(*at(200, 860))
        time.sleep(0.5)
        key("Escape", "Escape", 27)
        fill = saved()["tB"].get("fillColor")
        check("typing: palette dropper on a drawing colours the text with the colour seen (the box is 80% opaque)", fill == shown and fill == "#edc672", f"loupe {shown} -> text {fill}")
        shot("win-typing")
    print("errors", errors[:3]); check("no page errors", not errors)
finally:
    chrome.kill()
print("FAILED:", failed if failed else "none")
