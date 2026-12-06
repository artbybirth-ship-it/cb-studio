"""Shapes dialog + Polygon / Star / Rectangle Grid / Line live probe on the scratch project (headless Chrome, real mouse + keys).
Restores the scene from <dir>/c33-before-shapes.json at the end."""
import base64, json, subprocess, sys, time, urllib.request, websocket
D, DPR = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 2
PROJECT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d"
import os
# The scratch scene as it was before these tests (kept in the repo's backups/ folder; every run puts it back).
BACKUP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../backups/c33-before-shapes-2026-12-06.json")
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9572",
    f"--user-data-dir={D}/profile", "--window-size=1600,1000", f"--force-device-scale-factor={DPR}", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
failed = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
def restore():
    p = json.load(open(BACKUP)); scene = p["scenes"][0]
    req = urllib.request.Request(f"http://localhost:3000/api/scenes/{scene['id']}", data=json.dumps({"editor_data": scene["editor_data"]}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req).read()
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9572/json")); break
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
    def mouse(t, x, y, *m, **kw): cmd("Input.dispatchMouseEvent", type=t, x=x, y=y, modifiers=mods(*m), **kw)
    def click(x, y, *m):
        mouse("mouseMoved", x, y, *m)
        mouse("mousePressed", x, y, *m, button="left", clickCount=1)
        mouse("mouseReleased", x, y, *m, button="left", clickCount=1); time.sleep(0.6)
    def drag(a, b, *m):
        mouse("mouseMoved", *a, *m); mouse("mousePressed", *a, *m, button="left", clickCount=1)
        for i in range(1, 11):
            mouse("mouseMoved", a[0] + (b[0] - a[0]) * i / 10, a[1] + (b[1] - a[1]) * i / 10, *m, buttons=1); time.sleep(0.03)
        mouse("mouseReleased", *b, *m, button="left", clickCount=1); time.sleep(0.7)
    def key(k, code, vk, *m):
        for t in ("keyDown", "keyUp"):
            p = dict(type=t, key=k, code=code, windowsVirtualKeyCode=vk, modifiers=mods(*m))
            if t == "keyDown" and len(k) == 1 and not set(m) & {"meta", "ctrl"}: p["text"] = k
            cmd("Input.dispatchKeyEvent", **p)
        time.sleep(0.4)
    def rect(sel): return js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}})()")
    def centre(sel):
        r = rect(sel); return (r[0] + r[2] / 2, r[1] + r[3] / 2)
    def has(sel): return bool(js(f"!!document.querySelector({json.dumps(sel)})"))
    def world(): return rect(".cb-stage-world")
    def at(x, y):
        w = world(); return (w[0] + x * w[2] / 1920, w[1] + y * w[3] / 1080)
    def saved():
        time.sleep(2.2)
        ed = json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]
        return ed["objects"]
    def newest(objs, before):
        ids = {o["id"] for o in before}; fresh = [o for o in objs if o["id"] not in ids]
        return fresh[-1] if fresh else None
    def shot(name, clip=None):
        p = dict(format="png")
        if clip: p.update(clip=dict(x=clip[0], y=clip[1], width=clip[2], height=clip[3], scale=1), captureBeyondViewport=False)
        open(f"{D}/{name}.png", "wb").write(base64.b64decode(cmd("Page.captureScreenshot", **p)["data"]))
    def tile(label): return f"//button[.//span[@class='cb-shapes-label' and text()='{label}']]"
    def click_tile(label):
        r = js(f"(()=>{{const e=[...document.querySelectorAll('.cb-shapes-grid button')].find(b=>b.textContent.trim()==={json.dumps(label)});if(!e)return null;const r=e.querySelector('.cb-shapes-tile').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
        check(f"tile {label} found", bool(r)); click(*r)
    def open_shapes():
        click(*centre('.cb-tool-group-button[aria-label="Draw"]'))
        r = js("(()=>{const e=[...document.querySelectorAll('.cb-tool-flyout-item')].find(b=>b.textContent.includes('Shapes'));const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
        click(*r)
    def set_field(panel_sel, index, value):
        r = js(f"(()=>{{const e=document.querySelectorAll({json.dumps(panel_sel + ' input')})[{index}];const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
        click(*r); key("a", "KeyA", 65, "meta")
        for ch in str(value): key(ch, f"Digit{ch}", 48 + int(ch))
        key("Enter", "Enter", 13)

    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14); js("localStorage.clear()")
    check("editor open", bool(world()), str(world()))
    o0 = saved()

    # 1. Draw › Shapes opens the dialog (no submenu), Rectangle not active yet.
    open_shapes()
    check("Shapes dialog opens", has(".cb-shapes-dialog"))
    check("no old submenu", not has(".cb-tool-submenu"))
    labels = js("[...document.querySelectorAll('.cb-shapes-label')].map(e=>e.textContent)")
    check("six tiles in order", labels == ["Circle (L)", "Rectangle (M)", "Polygon", "Line (\\)", "Rectangle Grid", "Star"], str(labels))
    click_tile("Rectangle (M)"); open_shapes()
    shot("dialog-rect-active", rect(".cb-shapes-dialog"))
    print("dialog rect", rect(".cb-shapes-dialog"))
    check("Rectangle tile shows active", js("document.querySelector('.cb-shapes-grid button.active .cb-shapes-label')?.textContent") == "Rectangle (M)")
    key("Escape", "Escape", 27)
    check("Escape closes the dialog", not has(".cb-shapes-dialog"))

    # 2. Polygon: tile → panel; drag draws a 6-sided shape; Sides box reshapes the selected one.
    open_shapes(); click_tile("Polygon")
    check("Polygon tile closes the dialog", not has(".cb-shapes-dialog"))
    check("Polygon panel opens", has(".cb-polygon-panel"))
    drag(at(900, 150), at(1100, 350))
    o1 = saved(); p = newest(o1, o0)
    check("polygon drawn", bool(p and p.get("polygon")), str(p and p.get("name")))
    check("polygon has 6 points", p and len(p["paths"][0]["anchors"]) == 6, str(p and len(p["paths"][0]["anchors"])))
    set_field(".cb-polygon-panel", 0, 8)
    o1b = saved(); pb = next(o for o in o1b if o["id"] == p["id"])
    check("Sides 8 reshapes the selected polygon", len(pb["paths"][0]["anchors"]) == 8 and pb["polygon"]["sides"] == 8, str(len(pb["paths"][0]["anchors"])))
    shot("2-polygon")

    # 3. A click (no drag) with Polygon: Radius / Sides box; Return draws it.
    click(*at(1300, 250))
    check("click opens the Polygon numbers box", has(".cb-shape-numbers"))
    key("Enter", "Enter", 13)
    o2 = saved(); q = newest(o2, o1b)
    check("Return draws the typed polygon", bool(q and q.get("polygon")), str(q and q.get("name")))
    if q:
        xs = [a["x"] for a in q["paths"][0]["anchors"]]; ys = [a["y"] for a in q["paths"][0]["anchors"]]
        check("typed polygon radius 50 → about 100 wide", 90 <= max(xs) - min(xs) <= 110, f"{max(xs)-min(xs):.1f} x {max(ys)-min(ys):.1f}")

    # 4. Star by the dialog: 5 points → 10 anchors; Points box → 7.
    open_shapes(); click_tile("Star")
    check("Star panel opens", has(".cb-star-panel"))
    drag(at(1500, 150), at(1700, 350), "shift")
    o3 = saved(); s = newest(o3, o2)
    check("star drawn with 10 points", bool(s and s.get("star")) and len(s["paths"][0]["anchors"]) == 10, str(s and len(s["paths"][0]["anchors"])))
    set_field(".cb-star-panel", 0, 7)
    o3b = saved(); sb = next(o for o in o3b if o["id"] == s["id"])
    check("Points 7 reshapes the star (14 points)", len(sb["paths"][0]["anchors"]) == 14, str(len(sb["paths"][0]["anchors"])))

    # 5. Rectangle Grid: frame + 5 + 5 dividers.
    open_shapes(); click_tile("Rectangle Grid")
    check("Grid panel opens", has(".cb-grid-panel"))
    drag(at(900, 450), at(1200, 650))
    o4 = saved(); g = newest(o4, o3b)
    check("grid drawn: 11 paths, frame closed", bool(g and g.get("grid")) and len(g["paths"]) == 11 and g["paths"][0]["closed"], str(g and len(g["paths"])))
    set_field(".cb-grid-panel", 0, 2)
    o4b = saved(); gb = next(o for o in o4b if o["id"] == g["id"])
    check("Rows 2 reshapes the grid (8 paths)", len(gb["paths"]) == 8, str(len(gb["paths"])))
    shot("5-grid")

    # 6. Line by \ : Shift drag snaps to 45°; stroke only.
    key("v", "KeyV", 86); key("\\", "Backslash", 220)
    check("\\ shows the options bar with no panel", not has(".cb-shapes-dialog") and not has(".cb-polygon-panel"))
    drag(at(1300, 500), at(1520, 540), "shift")
    o5 = saved(); ln = newest(o5, o4b)
    if ln:
        a, b = ln["paths"][0]["anchors"]
        check("line: open 2-point path", not ln["paths"][0]["closed"] and len(ln["paths"][0]["anchors"]) == 2)
        check("Shift snaps the line flat", abs(a["y"] - b["y"]) < 0.5, f"dy {a['y']-b['y']:.2f}")
        check("line has a stroke and no fill", ln.get("strokeColor") not in (None, "none") and not ln.get("fillColor"), f"{ln.get('strokeColor')} / {ln.get('fillColor')}")
    else: check("line drawn", False)

    # 7. Line click: Length / Angle box.
    click(*at(1600, 700))
    check("Line click opens the numbers box", has(".cb-shape-numbers"))
    key("Escape", "Escape", 27)
    check("Escape cancels it", not has(".cb-shape-numbers"))

    # 8. alt+B brings back the shape used last (Line → no panel; then Star).
    open_shapes(); click_tile("Star"); key("v", "KeyV", 86)
    key("b", "KeyB", 66, "alt")
    check("alt+B brings back Star", has(".cb-star-panel"))
    # A key while the dialog is open closes it and shows that tool's panel.
    open_shapes(); key("l", "KeyL", 76)
    check("L with the dialog open: dialog closes, Circle panel shows", not has(".cb-shapes-dialog") and has(".cb-circle-panel"))
    shot("8-end")
    key("v", "KeyV", 86)
    check("no page errors", not errors, "; ".join(errors[:3]))
finally:
    try: restore(); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
