"""The Control bar (the selection's options in the top bar), live on the scratch project with a real mouse and keys in headless Chrome.
usage: python3 control_bar_live_test.py <out dir> <scene backup json>   (the scene is put back from the backup at the end)"""
import base64, json, math, subprocess, sys, time, urllib.request, websocket
D, BACKUP = sys.argv[1], sys.argv[2]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9587
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-cb", "--window-size=1900,1060", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
failed = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
backup = json.load(open(BACKUP)); assert backup["id"] == PROJECT
scene = backup["scenes"][0]
def patch(ed):
    req = urllib.request.Request(f"http://localhost:3000/api/scenes/{scene['id']}", data=json.dumps({"editor_data": ed}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req).read()
def rrect(x0, y0, x1, y1, r):
    k = .5522847498 * r; A = lambda x, y, i, o: {"x": x, "y": y, "inX": i[0], "inY": i[1], "outX": o[0], "outY": o[1]}
    pts = []
    for (cx, cy, d1, d2) in [(x0, y0, (0, -1), (1, 0)), (x1, y0, (1, 0), (0, 1)), (x1, y1, (0, 1), (-1, 0)), (x0, y1, (-1, 0), (0, -1))]:
        ax, ay, bx, by = cx - d1[0]*r, cy - d1[1]*r, cx + d2[0]*r, cy + d2[1]*r
        if r == 0: pts.append(A(cx, cy, (cx, cy), (cx, cy))); continue
        pts.append(A(ax, ay, (ax, ay), (ax + d1[0]*k, ay + d1[1]*k))); pts.append(A(bx, by, (bx - d2[0]*k, by - d2[1]*k), (bx, by)))
    return [{"closed": True, "anchors": pts}]
def drawing(id, x, y, w, h, r=0, **more):
    o = {"id": id, "type": "drawing", "name": id, "x": x, "y": y, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "layer": "L" + id, "strokeColor": "#111111", "strokeWidth": 8, "fillColor": "#3f8efc", "paths": rrect(-w/2, -h/2, w/2, h/2, r)}
    if r: o["rect"] = {"box": {"x0": -w/2, "y0": -h/2, "x1": w/2, "y1": h/2}, "radii": [r]*4, "locked": True}
    return {**o, **more}
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json")); break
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
    mods = lambda *names: sum(MOD[x] for x in names)
    def mouse(t, x, y, *m, **kw): cmd("Input.dispatchMouseEvent", type=t, x=x, y=y, modifiers=mods(*m), **kw)
    def click(x, y, *m, count=1):
        mouse("mouseMoved", x, y, *m)
        for i in range(1, count + 1):
            mouse("mousePressed", x, y, *m, button="left", clickCount=i); mouse("mouseReleased", x, y, *m, button="left", clickCount=i)
        time.sleep(0.5)
    def drag(a, b, *m):
        mouse("mouseMoved", *a, *m); mouse("mousePressed", *a, *m, button="left", clickCount=1)
        for i in range(1, 11): mouse("mouseMoved", a[0] + (b[0]-a[0])*i/10, a[1] + (b[1]-a[1])*i/10, *m, button="left", buttons=1); time.sleep(0.03)
        mouse("mouseReleased", *b, *m, button="left", clickCount=1); time.sleep(0.5)
    CODES = {"Enter": ("Enter", 13), "Escape": ("Escape", 27), "Delete": ("Delete", 46), "ArrowUp": ("ArrowUp", 38), "Backspace": ("Backspace", 8)}
    def key(k, *m):
        code, vk = CODES.get(k) or ((f"Digit{k}", 48 + int(k)) if k.isdigit() else ("Minus", 189) if k == "-" else ("Key" + k.upper(), ord(k.upper())))
        for t in ("keyDown", "keyUp"):
            p = dict(type=t, key=k, code=code, windowsVirtualKeyCode=vk, modifiers=mods(*m))
            if t == "keyDown" and len(k) == 1 and not set(m) & {"meta", "ctrl"}: p["text"] = k
            cmd("Input.dispatchKeyEvent", **p)
        time.sleep(0.35)
    def typed(text):
        for ch in str(text): key(ch)
    def rect(sel): return js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}})()")
    def centre(sel):
        r = rect(sel); return (r[0]+r[2]/2, r[1]+r[3]/2)
    has = lambda sel: bool(rect(sel))
    def at(x, y):
        w = rect(".cb-stage-world"); return (w[0] + x*w[2]/1920, w[1] + y*w[3]/1080)
    def saved():
        time.sleep(2.6)
        return {o["id"]: o for o in json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]["objects"]}
    def shot(name, clip=None):
        p = dict(format="png")
        if clip: p.update(clip=dict(x=clip[0], y=clip[1], width=clip[2], height=clip[3], scale=1))
        open(f"{D}/{name}.png", "wb").write(base64.b64decode(cmd("Page.captureScreenshot", **p)["data"]))
    near = lambda a, b, tol=0.6: a is not None and b is not None and abs(a - b) <= tol
    notice = lambda: js("document.querySelector('.cb-canvas-notice,[class*=notice]')?.textContent||''")
    def undo(): key("z", "meta"); time.sleep(0.4)
    def pick(x, y, *more):
        key("v"); click(*at(1850, 1050)); click(*at(x, y))
        for m in more: click(*at(*m), "shift")
    def set_box(cls, value):
        click(*centre("." + cls)); key("a", "meta"); typed(value)
    ok = lambda: click(*centre(".cb-td-ok"))
    cancel = lambda: click(*centre(".cb-td-cancel"))
    def check_box(cls): click(*centre(f".{cls} > span"))

    ed = json.loads(json.dumps(scene["editor_data"]))
    char = next(o for o in ed["objects"] if o["type"] == "character"); char.update(x=960, y=600)
    ed["objects"] = [char, drawing("R1", 300, 250, 240, 140, 30), drawing("A1", 250, 600, 120, 80), drawing("A2", 550, 600, 120, 80), drawing("T1", 300, 880, 200, 100, rotation=30),
        drawing("G1", 1450, 250, 100, 100, group="grp", groupName="Group"), drawing("G2", 1650, 250, 100, 100, group="grp", groupName="Group"),
        drawing("P1", 1500, 800, 160, 100, pivotX=0, pivotY=0),
        {"id": "X1", "type": "text", "name": "X1", "text": "Hello", "x": 1500, "y": 560, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "layer": "LX1", "fillColor": "#e33", "fontSize": 90, "fontFamily": "Arial", "textStrokeColor": "#000000", "textStrokeWidth": 4, "textAlign": "left"}]
    patch(ed)
    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(15)
    check("editor open", has(".cb-stage-world"))
    o0 = saved(); ids = set(o0); check("seeded", "R1" in ids)

    BAR = ".cb-control-bar "
    lab = lambda: js("document.querySelector('.cb-control-bar')?.getAttribute('aria-label').replace('Control bar: ','')")
    sel = lambda name: f".cb-control-bar input[aria-label^='{name}']"
    val = lambda name: js(f"document.querySelector({json.dumps(sel(name))})?.value")
    def put(name, value): click(*centre(sel(name))); key("a", "meta"); typed(value); key("Enter"); time.sleep(.3)
    def bar_shot(name): b = rect(".cb-project-tab-row"); shot(name, (b[0], b[1]-6, b[2], b[3]+12))
    def named(text): # a button of the bar or of an open menu, by its words
        return js("(()=>{const b=[...document.querySelectorAll('.cb-control-bar button,.cb-ctl-menu button,.cb-ctl-card button')].find(b=>b.textContent.trim()===%s&&b.getBoundingClientRect().width);if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()" % json.dumps(text))
    def aria(text): return centre(f"[aria-label='{text}']")
    same = lambda a, b: all((a.get(k) or 0) == (b.get(k) or 0) for k in ("x", "y", "rotation", "flipX", "scale", "stretchX", "stretchY", "strokeWidth", "fontSize")) and (a.get("opacity", 1) == b.get("opacity", 1))
    cid = char["id"]

    # 1. nothing selected
    key("v"); click(*at(1850, 1050)); key("Escape"); time.sleep(.4); check("nothing selected: the document", lab() == "Document" and js("document.querySelector('.cb-ctl-size').textContent").startswith("1920 × 1080"), lab()); bar_shot("bar-document")
    off = lambda q: js(f"document.querySelector({json.dumps('.cb-control-bar ' + q)}).disabled")
    check("nothing selected: Align and Opacity greyed, Stroke on", off(".cb-ctl-align-icon") and off("input[aria-label=Opacity]") and not off(".cb-ctl-stroke input") and not off(".cb-ctl-stroke .cb-ctl-swatch"))
    check("no background colour", js("!document.querySelector('.cb-control-bar').textContent.includes('Background')"))
    w = val("Stroke weight"); put("Stroke weight", 6); check("next drawing's stroke weight", val("Stroke weight") == "6pt" and all(saved()[k] == o0[k] for k in o0), val("Stroke weight")); put("Stroke weight", w.rstrip("pt"))
    click(*centre(".cb-ctl-stroke .cb-ctl-swatch")); check("next drawing's stroke: the colour window", has(".cb-cp-dialog")); key("Escape")
    # the three stay in the same places, from the right corner leftwards, whatever is selected
    places = lambda: js("['.cb-ctl-aligning','.cb-ctl-stroke','.cb-ctl-opacity'].map(q=>Math.round(document.querySelector('.cb-tool-props-bar').getBoundingClientRect().right-document.querySelector(q).getBoundingClientRect().right))")
    spots_ = {}
    for name, q in (("nothing", (1850, 1050)), ("drawing", (300, 250)), ("text", (1430, 560)), ("character", (960, 560))):
        key("v"); click(*at(1850, 1050)); click(*at(*q)); time.sleep(.5); spots_[name] = places()
    check("from the right corner: Align, Stroke, Opacity, always in the same places", len({tuple(v) for v in spots_.values()}) == 1 and spots_["text"] == sorted(spots_["text"]) and spots_["text"][0] < 20, spots_)
    check("character: Stroke greyed, Align and Opacity on", off(".cb-ctl-stroke .cb-ctl-swatch") and off(".cb-ctl-stroke input") and not off(".cb-ctl-align-icon") and not off("input[aria-label=Opacity]"))
    # 2. a drawing
    pick(300, 250); check("drawing", lab() == "Drawing"); time.sleep(.5); bar_shot("bar-drawing"); check("its numbers", [val("X position"), val("Opacity"), val("Stroke weight")] == ["300", "100%", "8pt"], (val("X position"), val("Y position"), val("Width"), val("Height"), val("Stroke weight")))
    put("Opacity", 40); check("opacity typed", saved()["R1"]["opacity"] == .4); shot("opacity-40"); undo(); check("opacity: one undo", saved()["R1"].get("opacity", 1) == 1 and val("Opacity") == "100%")
    c = centre(sel("Opacity")); drag(c, (c[0]-50, c[1])); o = saved()["R1"]["opacity"]; check("opacity dragged", .4 < o < .7, o); undo(); check("a drag: one undo", saved()["R1"].get("opacity", 1) == 1)
    click(*aria("Opacities")); bar_shot("x"); shot("opacity-list"); click(*named("25%")); check("opacity from the list", saved()["R1"]["opacity"] == .25); undo()
    click(*centre(sel("Opacity"))); key("a", "meta"); typed("7"); key("Escape"); check("Escape keeps the number", saved()["R1"].get("opacity", 1) == 1 and val("Opacity") == "100%", val("Opacity"))
    put("Stroke weight", 20); check("stroke weight", saved()["R1"]["strokeWidth"] == 20); undo(); check("weight: undo, the box follows", val("Stroke weight") == "8pt", val("Stroke weight"))
    put("X position", 500); o = saved()["R1"]; check("X", near(o["x"], 500, 1) and o["y"] == 250, o["x"]); undo()
    w0 = float(val("Width")); linked = js("document.querySelector('.cb-ctl-link').getAttribute('aria-pressed')") == "true"
    if not linked: click(*centre(".cb-ctl-link"))
    put("Width", round(w0 * 2)); o = saved()["R1"]; check("W, linked", near(o["scale"], 2, .02) and near(o["x"], 300, 1), o["scale"]); undo()
    click(*centre(".cb-ctl-link")); put("Height", 300); o = saved()["R1"]; check("H alone", o["scale"] == 1 and o.get("stretchY", 1) > 1.5 and o.get("stretchX", 1) == 1, o.get("stretchY")); undo(); click(*centre(".cb-ctl-link"))
    click(*centre(".cb-ctl-fill .cb-ctl-swatch")); check("fill: the colour window", has(".cb-cp-dialog")); key("Escape")
    click(*named("Stroke")); time.sleep(.3); check("the word Stroke opens its panel", has(".cb-pencil-stroke")); click(*named("Stroke")); check("and closes it", not has(".cb-pencil-stroke"))
    # typing, then a press on the canvas: kept for the one it was typed for
    pick(300, 250); click(*centre(sel("Opacity"))); key("a", "meta"); typed("60"); click(*at(250, 600)); o = saved(); check("a press elsewhere keeps the typed number, on the right object", o["R1"].get("opacity") == .6 and o["A1"].get("opacity", 1) == 1, (o["R1"].get("opacity"), o["A1"].get("opacity"))); key("z", "meta"); time.sleep(.5); check("undone", saved()["R1"].get("opacity", 1) == 1)
    # 3. align: the icons, the panel, and with A
    W, H_ = 1920, 1080
    for label, axis, want in (("Align left", "x", 124), ("Align horizontal centre", "x", 960), ("Align right", "x", 1796), ("Align top", "y", 74), ("Align vertical centre", "y", 540), ("Align bottom", "y", 1006)):
        pick(300, 250); click(*centre(f".cb-ctl-aligning [aria-label='{label}']")); o = saved()["R1"]; check(label, near(o[axis], want, 5) and o["y" if axis == "x" else "x"] == (250 if axis == "x" else 300), (o["x"], o["y"])); undo(); check(label + ": one undo", (saved()["R1"]["x"], saved()["R1"]["y"]) == (300, 250))
    pick(300, 250); click(*centre(".cb-ctl-align-more")); check("the arrow opens the Align panel", has(".cb-ctl-align .cb-ap")); shot("align"); click(*centre(".cb-ctl-align [aria-label='Align right']")); check("the panel aligns", near(saved()["R1"]["x"], 1796, 5)); key("Escape"); undo()
    key("v"); click(*at(1850, 1050)); key("a"); click(*at(300, 250)); time.sleep(.5); check("A: the bar is there", lab() == "Drawing" and not off(".cb-ctl-align-icon") and val("Stroke weight") == "8pt", lab()); shot("tool-a")
    put("Stroke weight", 16); check("A: stroke weight", saved()["R1"]["strokeWidth"] == 16); undo()
    put("Opacity", 45); check("A: opacity", saved()["R1"].get("opacity") == .45); undo()
    key("v"); click(*at(1850, 1050)); key("a"); click(*at(300, 250)); time.sleep(.4); click(*centre(".cb-ctl-aligning [aria-label='Align horizontal centre']")); o = saved()["R1"]; check("A: align moves the whole drawing", near(o["x"], 960, 2) and o["paths"] == o0["R1"]["paths"], o["x"]); undo(); check("A: undone", same(saved()["R1"], o0["R1"])); key("v")
    # 4. several
    pick(250, 600, (550, 600)); check("two drawings", lab() == "2 drawings", lab()); bar_shot("bar-two"); put("Opacity", 50); o = saved(); check("opacity of both", o["A1"]["opacity"] == .5 and o["A2"]["opacity"] == .5); undo(); o = saved(); check("both: one undo", same(o["A1"], o0["A1"]) and same(o["A2"], o0["A2"]))
    pick(250, 600); put("Opacity", 30); pick(250, 600, (550, 600)); check("mixed opacity", val("Opacity") == "–", val("Opacity")); put("Opacity", 80); o = saved(); check("mixed: both set", o["A1"]["opacity"] == .8 and o["A2"]["opacity"] == .8); undo(); undo(); check("mixed: undone", same(saved()["A1"], o0["A1"]))
    # 5. text
    pick(1500, 560); check("text", lab() == "Text"); time.sleep(.4); bar_shot("bar-text"); put("Font size", 60); check("font size", saved()["X1"]["fontSize"] == 60); undo(); o = saved()["X1"]; check("font size: undo, and it stays in place", o["fontSize"] == 90 and near(o["x"], 1500) and near(o["y"], 560), (o["x"], o["y"]))
    click(*centre(".cb-ctl-aligns button[title='Align right']")); check("paragraph right", saved()["X1"]["textAlign"] == "right"); undo(); o = saved()["X1"]; check("paragraph: undo, in place", o["textAlign"] == "left" and near(o["x"], 1500), o["x"])
    put("Outline weight", 9); check("outline weight", saved()["X1"]["textStrokeWidth"] == 9); undo()
    click(*centre(".cb-ctl-stroke .cb-ctl-swatch")); check("outline: the colour window", has(".cb-cp-dialog")); key("Enter"); time.sleep(.3); undo()
    click(*centre(".cb-ctl-font")); check("font opens the Text panel", has(".cb-text-panel-float")); click(*centre(".cb-ctl-font")); check("and closes it", not has(".cb-text-panel-float"))
    put("Opacity", 50); shot("text-50"); undo()
    # typing in the text, then the bar: typing goes on
    key("v"); click(*at(1430, 560), count=2); time.sleep(.6); check("typing in the text", has(".cb-stage-text-editing")); click(*centre(".cb-ctl-aligns button[title='Align centre']")); check("the bar does not end typing", has(".cb-stage-text-editing")); key("Escape"); undo()
    # 6. the character
    pick(960, 560); check("character", lab() == char["name"], lab()); time.sleep(.6); bar_shot("bar-character"); click(*aria("Flip horizontal")); o = saved()[cid]; check("flip horizontal", bool(o.get("flipX")) and (o.get("rotation") or 0) % 360 == 0); undo()
    click(*aria("Flip vertical")); o = saved()[cid]; check("flip vertical", bool(o.get("flipX")) and abs(o.get("rotation") or 0) == 180, o.get("rotation")); undo(); check("flips undone", same(saved()[cid], o0[cid]))
    put("Opacity", 50); check("character opacity", saved()[cid]["opacity"] == .5); shot("character-50"); undo()
    pick(1450, 250); check("a group", lab() == "2 drawings", lab())
    # 7. the drawing tools keep their own bar
    key("p"); time.sleep(.3); check("Pen: its own options", has(".cb-draw-options") and not has(".cb-control-bar")); key("v"); time.sleep(.3); check("Selection: the Control bar", has(".cb-control-bar") and not has(".cb-draw-options"))
    click(*at(1850, 1050)); key("t"); time.sleep(.3); check("Text tool: the next text's font", lab() == "Text" and val("Font size") is not None); key("v")
    # 8. narrower windows
    for w in (1600, 1440, 1280, 1100):
        cmd("Emulation.setDeviceMetricsOverride", width=w, height=1060, deviceScaleFactor=2, mobile=False); time.sleep(1.2)
        for name, p in (("drawing", (300, 250)), ("text", (1500, 560)), ("character", (960, 560))):
            pick(*p); time.sleep(.8); check(f"{w}: {name}, the three are there", js("['.cb-ctl-aligning','.cb-ctl-stroke','.cb-ctl-opacity'].every(q=>document.querySelector(q).getBoundingClientRect().width>15)")); q = js("(()=>{const b=document.querySelector('.cb-control-bar');return [b.dataset.squeeze,b.scrollWidth-b.clientWidth]})()"); check(f"{w}: {name} fits", q[1] <= 1, q); bar_shot(f"bar-{name}-{w}")
        q = js("(()=>{const b=document.querySelector('.cb-timeline-toolbar.cb-head');return [b.dataset.squeeze,b.scrollWidth-b.clientWidth]})()"); check(f"{w}: the timeline header fits", q[1] <= 1, q)
    cmd("Emulation.clearDeviceMetricsOverride"); time.sleep(1.2)
    # 9. inside a pose
    key("v"); click(*at(1850, 1050)); time.sleep(.4); c0 = saved()[cid]; click(*at(960, 560), count=2)
    for _ in range(60):
        if js("!!document.querySelector('[data-testid=native-timeline-host] *')"): break
        time.sleep(.5)
    time.sleep(7); key("v"); click(*at(1850, 1050)); time.sleep(.5); check("pose, nothing picked", js("document.querySelector('.cb-ctl-hint')?.textContent") == "Select a part of the pose" and off(".cb-ctl-align-icon") and off("input[aria-label=Opacity]"), lab()); bar_shot("bar-pose-none")
    for p in [(960, 560), (960, 480), (960, 640), (930, 600), (990, 600)]:
        click(*at(*p))
        if has("[data-testid=handle-rotate-nw]"): break
    time.sleep(.5); H = lambda: [centre(f"[data-testid=handle-{k}]") for k in ("nw", "ne", "se", "sw")]
    h0 = H(); before = [val(n) for n in ("X position", "Y position", "Width", "Height", "Rotation")]; check("pose: the part's numbers", None not in before, (lab(), before, val("Opacity"))); bar_shot("bar-pose")
    put("Rotation", round(float(before[4].rstrip("°")) + 30)); time.sleep(.5); h1 = H(); ang = lambda h: math.degrees(math.atan2(h[1][1]-h[0][1], h[1][0]-h[0][0])); check("pose: rotation", near((ang(h1)-ang(h0)+540) % 360-180, 30, 2)); check("pose: saved, the character untouched", saved()[cid].get("nativePose") != c0.get("nativePose") and same(saved()[cid], c0)); undo(); time.sleep(.5); check("pose: one undo, the box follows", math.dist(H()[0], h0[0]) < 1.5 and val("Rotation") == before[4], val("Rotation"))
    put("X position", round(float(before[0]) + 40)); time.sleep(.4); check("pose: X", math.dist(H()[0], h0[0]) > 5); undo(); time.sleep(.5)
    c = centre(sel("Y position")); drag(c, (c[0]+30, c[1])); time.sleep(.5); check("pose: Y dragged", math.dist(H()[0], h0[0]) > 4); undo(); time.sleep(.5); check("pose: a drag is one undo", math.dist(H()[0], h0[0]) < 1.5)
    if val("Opacity"): put("Opacity", 40); time.sleep(.5); shot("pose-40"); check("pose: opacity", val("Opacity") == "40%"); undo(); time.sleep(.5); check("pose: opacity undone", val("Opacity") == "100%", val("Opacity"))
    else: print("NOTE: the part picked has no opacity of its own")
    check("pose: back as it was", saved()[cid].get("nativePose") == c0.get("nativePose") or not (saved()[cid].get("nativePose") or {}), None)
    check("no page errors", not errors, "; ".join(errors[:3])); cmd("Page.navigate", url="about:blank"); time.sleep(2)
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
