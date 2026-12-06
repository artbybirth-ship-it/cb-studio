"""Object › Expand live probe: right-click, Stroke ☰ and Text panel; the look must not change on the scratch project (headless Chrome, real mouse + keys).
Restores the scene from <dir>/c33-before-shapes.json at the end."""
import base64, json, subprocess, sys, time, urllib.request, websocket
D, DPR = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 2
PROJECT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d"
import os
# The scratch scene as it was before these tests (kept in the repo's backups/ folder; every run puts it back).
BACKUP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../backups/c33-before-shapes-2026-12-06.json")
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9574",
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
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9574/json")); break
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

    import numpy as np
    from PIL import Image
    def rclick(x, y):
        mouse("mouseMoved", x, y)
        mouse("mousePressed", x, y, button="right", clickCount=1)
        mouse("mouseReleased", x, y, button="right", clickCount=1); time.sleep(0.6)
    def deselect():
        key("v", "KeyV", 86); click(*at(1750, 1040)); key("Escape", "Escape", 27); mouse("mouseMoved", 5, 5); time.sleep(0.8)
    def menu_item(sel, text):
        return js(f"(()=>{{const e=[...document.querySelectorAll({json.dumps(sel)})].find(b=>b.textContent.includes({json.dumps(text)}));if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    def region(name, wx0, wy0, wx1, wy1):
        a, b = at(wx0, wy0), at(wx1, wy1)
        img = Image.open(f"{D}/{name}.png").convert("RGB")
        k = DPR
        return np.asarray(img.crop((int(a[0] * k), int(a[1] * k), int(b[0] * k), int(b[1] * k)))).astype(int)
    def compare(label, box):
        A, B = region("before", *box), region("after", *box)
        # Edges drawn one pixel apart (the browser's text vs the same letters as shapes are smoothed a little differently)
        # do not count: each pixel is compared with the best of its neighbours within one pixel.
        H, W = A.shape[:2]
        Bp = np.pad(B, ((1, 1), (1, 1), (0, 0)), mode="edge")
        diff = np.min([np.abs(A - Bp[1 + dy:1 + dy + H, 1 + dx:1 + dx + W]).max(axis=2) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
        changed = float((diff > 60).mean())
        check(f"{label}: looks the same after Expand", changed < 0.004, f"{changed * 100:.2f}% of pixels changed, mean diff {diff.mean():.2f}")
        Image.fromarray(np.concatenate([A, B, np.clip(diff * 4, 0, 255)[:, :, None].repeat(3, 2)], axis=1).astype("uint8")).save(f"{D}/cmp-{label}.png")
    def objs(): return {o["id"]: o for o in saved()}

    # Seed: a Google font (Poppins) and Hindi text (Mukta, from Google per alphabet), both to be outlined.
    p = json.load(open(BACKUP)); scene = p["scenes"][0]
    ed = json.loads(json.dumps(scene["editor_data"]))
    base = {"scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "fillColor": "#1d4fd8", "fontStyle": "normal", "textAlign": "left", "letterSpacing": 0, "textShadow": False}
    ed["objects"] += [{**base, "id": "tP", "name": "Poppins", "type": "text", "text": "Hello Bazaar", "x": 400, "y": 200, "layer": "LtP", "fontFamily": "Poppins", "fontWeight": 600, "fontSize": 64, "rotation": -8},
                      {**base, "id": "tH", "name": "Hindi", "type": "text", "text": "नमस्ते क्षत्रिय", "x": 400, "y": 420, "layer": "LtH", "fontFamily": "Mukta", "fontWeight": 700, "fontSize": 64, "letterSpacing": 30}]
    req = urllib.request.Request(f"http://localhost:3000/api/scenes/{scene['id']}", data=json.dumps({"editor_data": ed}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req).read()

    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Browser.grantPermissions", permissions=["localFonts"], origin="http://localhost:3000")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14)
    check("editor open", bool(world()))
    o0 = objs()
    # 0. Keys: ⌘E opens Expand for the selection (⇧⌘E is Export); Escape closes it; the menus name the key.
    key("v", "KeyV", 86); click(*at(700, 900 - 40))
    key("e", "KeyE", 69, "meta"); time.sleep(0.6)
    check("⌘E opens Expand", has(".cb-expand-dialog"))
    key("Escape", "Escape", 27); check("Escape closes it", not has(".cb-expand-dialog"))
    key("e", "KeyE", 69, "meta", "alt"); time.sleep(0.6)
    check("⌥⌘E (the old key) does nothing", not has(".cb-expand-dialog") and not has(".cb-export-panel"))
    key("E", "KeyE", 69, "meta", "shift"); time.sleep(0.8)
    check("⇧⌘E opens Export (not Expand)", has(".cb-export-panel") and not has(".cb-expand-dialog"))
    js("document.querySelector('.cb-export-panel .cb-panel-close')?.click()"); key("Escape", "Escape", 27); time.sleep(0.4)
    f = centre('.cb-tool-group-button[aria-label="File"]'); click(*f); time.sleep(0.4)
    check("File menu shows Export ⌘ ⇧ E", "⌘ ⇧ E" in (js("[...document.querySelectorAll('.cb-tool-flyout-item')].find(b=>b.textContent.includes('Export'))?.textContent") or ""))
    key("Escape", "Escape", 27); time.sleep(0.4); key("v", "KeyV", 86); click(*at(700, 900 - 40))
    rclick(*at(700, 900 - 40))
    check("right-click menu shows ⌘E", "⌘E" in (js("document.querySelector('.cb-shape-menu')?.textContent") or ""))
    key("Escape", "Escape", 27)
    deselect(); click(*at(1750, 1040)); key("Escape", "Escape", 27)
    key("e", "KeyE", 69, "meta"); time.sleep(0.6)
    check("⌘E with nothing selected: no dialog, a hint", not has(".cb-expand-dialog"))
    deselect(); shot("before")

    # 1. Right-click a dashed, round-cornered, see-through drawing → Expand… → OK: its fill and its line become shapes.
    key("v", "KeyV", 86); click(*at(200, 900 - 40))
    rclick(*at(200, 900 - 40))
    r = menu_item(".cb-shape-menu button", "Expand"); check("right-click shows Expand…", bool(r))
    m = rect(".cb-shape-menu"); shot("menu", [m[0] - 20, m[1] - 20, m[2] + 40, m[3] + 40]) if m else None
    click(*r)
    d = rect(".cb-expand-dialog"); shot("dialog", d) if d else None
    check("Expand dialog opens", has(".cb-expand-dialog"))
    print("boxes", js("[...document.querySelectorAll('.cb-expand-row')].map(b=>b.textContent+':'+b.getAttribute('aria-checked')+(b.disabled?'(off)':''))"))
    click(*centre(".cb-expand-ok")); time.sleep(1)
    o1 = objs()
    dS = o1.get("dS"); extra = [o for k, o in o1.items() if k not in o0]
    check("source drawing: fill kept as a shape, no line", dS and dS["type"] == "drawing" and dS.get("strokeColor") == "none" and dS.get("fillColor") == o0["dS"]["fillColor"], str(dS and (dS.get("strokeColor"), dS.get("fillColor"))))
    check("its line became a filled shape in the line colour", len(extra) == 1 and extra[0].get("fillColor") == o0["dS"]["strokeColor"] and extra[0].get("strokeColor") == "none", str([(o.get("fillColor"), o.get("strokeColor")) for o in extra]))
    check("same layer and see-through amount", extra and extra[0].get("layer") == (o0["dS"].get("layer") or "dS") and extra[0].get("opacity") == o0["dS"].get("opacity"), str(extra and (extra[0].get("layer"), extra[0].get("opacity"))))

    # 2. Right-click the bold italic outlined text → Expand → OK: letters become shapes (outline under them).
    key("v", "KeyV", 86); click(*at(1500, 250))
    rclick(*at(1500, 250)); click(*menu_item(".cb-shape-menu button", "Expand"))
    print("boxes", js("[...document.querySelectorAll('.cb-expand-row')].map(b=>b.textContent+':'+b.getAttribute('aria-checked')+(b.disabled?'(off)':''))"))
    click(*centre(".cb-expand-ok")); time.sleep(4)
    print("notice:", js("[...document.querySelectorAll('[role=status],.cb-notice,.notice')].map(e=>e.textContent).join(' | ')"))
    o2 = objs()
    tA = o2.get("tA"); extra2 = [o for k, o in o2.items() if k not in o1]
    check("text became outlines (a drawing)", tA and tA["type"] == "drawing" and len(tA.get("paths", [])) > 5, str(tA and (tA["type"], len(tA.get("paths", [])))))
    check("its outline became a shape under the letters", len(extra2) == 1 and extra2[0].get("fillColor") == o0["tA"]["textStrokeColor"], str([(o.get("fillColor"), o["type"]) for o in extra2]))
    ids2 = [o["id"] for o in saved()]
    if extra2: check("outline under the letters", ids2.index(extra2[0]["id"]) < ids2.index("tA"))

    # 3. Stroke panel ☰ › Expand… on a plain drawing.
    deselect(); key("v", "KeyV", 86); click(*at(450, 900 - 40))
    key("s", "KeyS", 83, "alt"); time.sleep(0.6)
    check("Stroke panel open", has(".cb-stroke-panel"))
    click(*centre(".cb-stroke-panel .cb-ps-menu-button"))
    r = menu_item(".cb-ps-showcard-item", "Expand"); check("☰ card has Expand… (⌘E)", bool(r) and bool(menu_item(".cb-ps-showcard-item", "⌘E")))
    click(*r); check("Expand dialog from ☰", has(".cb-expand-dialog"))
    key("Enter", "Enter", 13); time.sleep(1)
    o3 = objs(); extra3 = [o for k, o in o3.items() if k not in o2]
    check("☰ Expand: line became a shape", len(extra3) == 1 and o3["dT"].get("strokeColor") == "none", str(len(extra3)))
    key("s", "KeyS", 83, "alt")

    # 4. Text panel › Create Outlines on plain Arial text.
    deselect(); key("v", "KeyV", 86); click(*at(1500, 520))
    js("document.querySelector('.cb-tool-group-button[aria-label=\"Text\"]') && null")
    r = rect('.cb-tool-group-button[aria-label="Text"]')
    mouse("mouseMoved", r[0] + r[2] / 2, r[1] + r[3] / 2)
    for clicks in (1, 2):
        mouse("mousePressed", r[0] + r[2] / 2, r[1] + r[3] / 2, button="left", clickCount=clicks); mouse("mouseReleased", r[0] + r[2] / 2, r[1] + r[3] / 2, button="left", clickCount=clicks)
    time.sleep(1)
    check("Text panel open", has(".cb-text-panel-float"))
    if not js("document.querySelector('[data-editor-object-id=\"tB\"]')?.classList.contains('selected')"):
        key("v", "KeyV", 86); click(*at(1500, 520))
    check("Create Outlines button is on", js("!!document.querySelector('.cb-text-expand') && !document.querySelector('.cb-text-expand').disabled"))
    click(*centre(".cb-text-expand")); check("Expand dialog from the Text panel", has(".cb-expand-dialog"))
    click(*centre(".cb-expand-ok")); time.sleep(4)
    o4 = objs()
    check("Text panel: text became outlines", o4["tB"]["type"] == "drawing", o4["tB"]["type"])
    js("document.querySelector('.cb-text-panel-float .cb-panel-close')?.click()")

    # 4b. The Google-font and Hindi texts by right-click.
    for tid, (wx, wy) in (("tP", (400, 200)), ("tH", (400, 420))):
        deselect(); key("v", "KeyV", 86); click(*at(wx, wy))
        rclick(*at(wx, wy)); r = menu_item(".cb-shape-menu button", "Expand")
        if r: click(*r); click(*centre(".cb-expand-ok")); time.sleep(5)
        o = objs()
        check(f"{tid}: outlined", o[tid]["type"] == "drawing", o[tid]["type"])
        print(tid, "notice:", js("document.body.innerText.match(/Expanded[^\\n]*/)?.[0] || ''"))

    deselect(); shot("after")
    compare("poppins-turned", (180, 100, 900, 320))
    compare("hindi-mukta", (180, 330, 900, 510))
    compare("dashed-drawing", (90, 810, 310, 990))
    compare("outlined-text", (1150, 160, 1850, 340))
    compare("plain-drawing", (350, 820, 550, 980))
    compare("arial-text", (1300, 470, 1700, 570))

    # 5. Undo: one step per Expand.
    key("z", "KeyZ", 90, "meta"); o5 = objs()
    check("⌘Z brings the last text back (one step per Expand)", o5["tH"]["type"] == "text" and o5["tP"]["type"] == "drawing", o5["tH"]["type"])
    check("no page errors", not errors, "; ".join(errors[:3]))
finally:
    try: restore(); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
