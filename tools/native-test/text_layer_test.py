"""Text tool: many texts on one layer and keyframe (Animate) live probe on the scratch project (headless Chrome, real mouse + keys).
Restores the scene from <dir>/c33-before-shapes.json at the end."""
import base64, json, subprocess, sys, time, urllib.request, websocket
D, DPR = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 2
PROJECT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d"
import os
# The scratch scene as it was before these tests (kept in the repo's backups/ folder; every run puts it back).
BACKUP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../backups/c33-before-shapes-2026-12-06.json")
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9573",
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
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9573/json")); break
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

    def layer_row(name):
        return js(f"(()=>{{const t=[...document.querySelectorAll('.cb-layer-title')].find(e=>e.textContent.trim()==={json.dumps(name)});if(!t)return null;const r=t.closest('.cb-layer-select').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    def type_text(t):
        cmd("Input.insertText", text=t); time.sleep(0.5)
    texts = lambda objs, before: [o for o in objs if o["type"] == "text" and o["id"] not in {b["id"] for b in before}]
    lk = lambda o: o.get("layer") or o["id"]

    # Seed: a layer with only a blank keyframe ("Blank").
    p = json.load(open(BACKUP)); scene = p["scenes"][0]
    ed = json.loads(json.dumps(scene["editor_data"]))
    ed["objects"].append({"id": "eB", "type": "empty", "name": "Empty layer", "x": 960, "y": 540, "startTime": 0, "layer": "eB", "layerName": "Blank"})
    req = urllib.request.Request(f"http://localhost:3000/api/scenes/{scene['id']}", data=json.dumps({"editor_data": ed}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req).read()

    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14)
    check("editor open", bool(world()))
    o0 = saved()
    layers0 = {lk(o) for o in o0}

    # 1. Three texts in a row: one new layer, one keyframe.
    key("v", "KeyV", 86); click(*at(1700, 1000)); key("Escape", "Escape", 27)   # nothing selected
    key("t", "KeyT", 84)
    click(*at(1000, 150)); type_text("One")
    click(*at(1000, 250)); type_text("Two")
    click(*at(1000, 350)); type_text("Three")
    key("Escape", "Escape", 27)
    o1 = saved(); t1 = texts(o1, o0)
    check("three texts made", [t["text"] for t in t1] == ["One", "Two", "Three"], str([t.get("text") for t in t1]))
    check("all three on one layer", len({lk(t) for t in t1}) == 1, str([lk(t) for t in t1]))
    check("one keyframe (same start, same frames)", len({(t.get("startTime", 0), t.get("actionDurationMs")) for t in t1}) == 1)
    check("only one new layer", len({lk(o) for o in o1} - layers0) == 1, str({lk(o) for o in o1} - layers0))
    shot("t1-three")

    # 2. Undo takes away one text at a time.
    key("z", "KeyZ", 90, "meta")
    ou = saved(); tu = texts(ou, o0)
    check("⌘Z removes only the last text", [t["text"] for t in tu] == ["One", "Two"], str([t.get("text") for t in tu]))
    key("z", "KeyZ", 90, "meta", "shift")
    o1 = saved(); t1 = texts(o1, o0)
    check("⇧⌘Z brings it back", len(t1) == 3, str(len(t1)))

    # 3. Pick Title A's layer on the timeline: the next text goes there.
    key("v", "KeyV", 86)
    r = layer_row("Title A"); check("Title A row found", bool(r))
    click(*r)
    key("t", "KeyT", 84); click(*at(1300, 700)); type_text("Four"); key("Escape", "Escape", 27)
    o3 = saved(); t3 = texts(o3, o1)
    tA = next(o for o in o3 if o["id"] == "tA")
    check("text joins the picked layer (Title A)", t3 and lk(t3[0]) == lk(tA), str(t3 and lk(t3[0])))

    # 4. Pick the Blank layer, click with Text and leave without typing: the blank keyframe comes back.
    key("v", "KeyV", 86)
    click(*layer_row("Blank"))
    key("t", "KeyT", 84); click(*at(300, 150)); key("Escape", "Escape", 27)
    o4 = saved()
    check("empty text: Blank layer keeps its blank keyframe", any(o["id"] == "eB" and o["type"] == "empty" for o in o4) and not texts(o4, o3),
          str([(o["id"], o["type"]) for o in o4 if lk(o) == "eB"]))

    # 5. Pick the Blank layer and type: the text fills its blank keyframe (no new layer).
    key("v", "KeyV", 86)
    click(*layer_row("Blank"))
    key("t", "KeyT", 84); click(*at(300, 150)); type_text("Five"); key("Escape", "Escape", 27)
    o5 = saved(); t5 = texts(o5, o4)
    check("text fills the blank keyframe", t5 and lk(t5[0]) == "eB" and not any(o["id"] == "eB" for o in o5), str(t5 and lk(t5[0])))
    check("no new layer for it", {lk(o) for o in o5} == {lk(o) for o in o4}, str({lk(o) for o in o5} ^ {lk(o) for o in o4}))
    shot("t5-end")
    check("no page errors", not errors, "; ".join(errors[:3]))
finally:
    try: restore(); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
