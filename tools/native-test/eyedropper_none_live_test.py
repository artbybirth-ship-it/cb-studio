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
    notice = lambda: js("[...document.querySelectorAll('[class*=notice]')].map(e=>e.textContent).filter(t=>t!=='Saved').join(' | ').slice(0,160)")
    rail = lambda: (js("document.querySelector('.cb-colour-rail')?.innerHTML || ''") or "").lower()
    def charpt():
        cr = js("(()=>{const e=document.querySelector('.cb-stage-character');const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
        return cr[0] + cr[2] * 0.494, cr[1] + cr[3] * 0.384
    for tool, code, vk in (("v", "KeyV", 86), ("a", "KeyA", 65)):
        key("Escape", "Escape", 27); key(tool, code, vk); click(*at(1500, 520)); key("i", "KeyI", 73)
        click(*charpt())
        B = saved()["tB"]
        check(f"{tool}: character colour gives the text fill and outline", B.get("fillColor") not in (None, "#000000") and bool(B.get("textStrokeColor")), str((B.get("fillColor"), B.get("textStrokeColor"))))
        check(f"{tool}: rail Stroke ring shows the text outline", (B.get("textStrokeColor") or "#zz").lower() in rail())
        key("x", "KeyX", 88)     # Stroke box to the front
        key("/", "Slash", 191)
        B2 = saved()["tB"]
        check(f"{tool}: / with the Stroke box takes the text outline away", not B2.get("textStrokeColor") and B2.get("textStrokeWidth") is None and B2.get("fillColor") == B.get("fillColor"), str((B2.get("fillColor"), B2.get("textStrokeColor"))))
        key("z", "KeyZ", 90, "meta")
        check(f"{tool}: undo brings the outline back (one step)", saved()["tB"].get("textStrokeColor") == B.get("textStrokeColor"))
        key("x", "KeyX", 88)     # Fill box back to the front
        key("/", "Slash", 191)
        B3 = saved()["tB"]
        check(f"{tool}: / with the Fill box leaves the text as it is", B3.get("fillColor") == B.get("fillColor") and B3.get("textStrokeColor") == B.get("textStrokeColor"), notice())
        # The empty canvas: white fill, no outline.
        click(*at(1100, 150))
        B4 = saved()["tB"]
        check(f"{tool}: dropper on the empty canvas = white fill, no outline", B4.get("fillColor") == "#ffffff" and not B4.get("textStrokeColor"), str((B4.get("fillColor"), B4.get("textStrokeColor"), notice())))
    # A drawing and the empty canvas.
    key("Escape", "Escape", 27); key("v", "KeyV", 86); click(*at(450, 900)); key("i", "KeyI", 73)
    click(*at(1100, 150))
    T = saved()["dT"]
    check("drawing: empty canvas = white fill, no stroke", T.get("fillColor") == "#ffffff" and T.get("strokeColor") == "none", str((T.get("fillColor"), T.get("strokeColor"))))
    # Cursor: the plain dropper over the blank canvas, crossed out only off the stage.
    for (wx, wy, want) in ((1100, 150, "pick-pick"), (-40, 500, "pick-empty")):
        p = at(wx, wy); cmd("Input.dispatchMouseEvent", type="mouseMoved", x=p[0], y=p[1]); time.sleep(0.5)
        check(f"cursor at ({wx},{wy}) is {want}", want in host(), host().split("pick-")[-1][:10])
    print("errors", errors[:3]); check("no page errors", not errors)
finally:
    chrome.kill()
print("FAILED:", failed if failed else "none")
