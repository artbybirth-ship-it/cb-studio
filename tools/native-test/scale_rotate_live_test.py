"""Scale dialog (S, Return) and Rotate dialog (R, Return), live on the scratch project with a real mouse and keys in headless Chrome.
usage: python3 scale_rotate_live_test.py <out dir> <scene backup json>   (the scene is put back from the backup at the end)"""
import base64, json, math, subprocess, sys, time, urllib.request, websocket
D, BACKUP = sys.argv[1], sys.argv[2]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9581
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-sr", "--window-size=1600,1000", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
    near = lambda a, b, tol=0.6: abs(a - b) <= tol
    notice = lambda: js("document.querySelector('.cb-canvas-notice,[class*=notice]')?.textContent||''")
    def undo(): key("z", "meta"); time.sleep(0.4)
    def forget(kind): # the numbers remembered from the last OK (the ticks stay)
        js("{ const k = 'cb-" + kind + "-dialog'; const v = JSON.parse(localStorage.getItem(k) || '{}'); for (const n of ['uniform','size','across','down','angle']) delete v[n]; localStorage.setItem(k, JSON.stringify(v)); }")
    def open_dialog(kind, recall=False):
        if not recall: forget(kind)
        key("s" if kind == "scale" else "r"); key("Enter"); time.sleep(0.4); return has(f".cb-td-{kind}")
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

    # 1. nothing selected; the menu
    key("v"); click(*at(1850, 1050)); key("Escape")
    check("nothing selected: no dialog", not open_dialog("scale"), js("[...document.querySelectorAll('div')].some(d=>d.textContent==='Select a character or object first')"))
    key("v"); click(*centre('.cb-tool-group-button[aria-label="Edit"]'))
    items = js("[...document.querySelectorAll('.cb-edit-flyout .cb-tool-flyout-item')].map(b=>b.textContent.trim())"); print(items)
    check("Edit menu: Rotate below Scale", bool(items) and next((i for i, t in enumerate(items) if t.startswith("Rotate")), -1) == next((i for i, t in enumerate(items) if t.startswith("Scale")), -9) + 1)
    shot("menu"); key("Escape")

    # 2. Scale: look, preview, cancel, OK, undo
    pick(300, 250); check("Scale dialog opens", open_dialog("scale")); time.sleep(0.5)
    b = rect(".cb-td-dialog"); shot("scale-dialog", (b[0]-35, b[1]-32, b[2]+70, b[3]+64)); shot("scale-full")
    typed("200"); time.sleep(0.3)
    check("typing goes to the Uniform box", js("document.querySelector('.cb-td-uniform').value") == "200")
    shot("scale-preview")
    for k in ("v", "Delete"):
        js("document.activeElement.blur()"); key(k)
    check("keys stay in the dialog", has(".cb-td-scale"))
    key("Escape"); o = saved()
    check("Escape puts it back", not has(".cb-td-scale") and o["R1"] == o0["R1"] and set(o) == ids)
    open_dialog("scale"); typed("200"); key("Enter"); o = saved()
    check("Uniform 200 %", near(o["R1"].get("scale"), 2, .001) and near(o["R1"]["x"], 300) and near(o["R1"]["y"], 250), (o["R1"]["scale"], o["R1"]["x"], o["R1"]["y"]))
    undo(); o = saved(); check("one undo step", o["R1"]["scale"] == 1 and o["R1"]["x"] == 300)
    # strokes off, corners off
    open_dialog("scale"); check_box("cb-td-strokes"); check_box("cb-td-corners"); set_box("cb-td-uniform", 200); ok(); o = saved()["R1"]
    xs = [a["x"] for a in o["paths"][0]["anchors"]]
    check("Strokes off + Corners off: size in the points, weight 8, radius 30", o["scale"] == 1 and o["strokeWidth"] == 8 and o["rect"]["radii"][0] == 30 and near(max(xs), 240) and near(o["rect"]["box"]["x1"], 240), (o["scale"], o["strokeWidth"], o["rect"]))
    shot("strokes-off"); undo()
    open_dialog("scale"); check("ticks are remembered", js("document.querySelector('.cb-td-strokes').getAttribute('aria-checked')") == "false")
    check_box("cb-td-strokes"); set_box("cb-td-across", 200); set_box("cb-td-down", 50); ok(); o = saved()["R1"]
    check("Non uniform, Corners off only: radius stays, line scales", o["rect"]["radii"][0] == 30 and near(o["rect"]["box"]["x1"], 240) and near(o["rect"]["box"]["y1"], 35), (o["rect"], o["strokeWidth"])); undo()
    open_dialog("scale"); check_box("cb-td-corners"); set_box("cb-td-both", 150); check("Non Uniform box sets both", js("['across','down'].map(k=>document.querySelector('.cb-td-'+k).value).join()") == "150%,150%"); cancel()
    # the number box scrubs
    open_dialog("scale"); check_box("cb-td-corners"); c = centre(".cb-td-uniform"); drag(c, (c[0] + 50, c[1])); v = js("document.querySelector('.cb-td-uniform').value"); check("drag on the number", v not in ("100%", None), v)
    ok(); s1 = saved()["R1"]["scale"]; check("scrubbed value kept", s1 > 1.1, s1); undo(); check("scrub: one undo", saved()["R1"]["scale"] == 1)
    # the preview tick
    open_dialog("scale"); set_box("cb-td-uniform", 300); w1 = rect('[data-editor-object-id="R1"]')[2]; check_box("cb-td-preview"); time.sleep(.4); w0 = rect('[data-editor-object-id="R1"]')[2]
    check("Preview tick", w1 > w0 * 2.5, (w1, w0)); check_box("cb-td-preview"); cancel()
    # move by the title
    open_dialog("scale"); b0 = rect(".cb-td-dialog"); c = centre(".cb-td-dialog > header"); drag((c[0]+60, c[1]), (c[0]+260, c[1]+90)); b1 = rect(".cb-td-dialog")
    check("title bar moves it", near(b1[0]-b0[0], 200, 8) and near(b1[1]-b0[1], 90, 8)); c = centre(".cb-td-dialog > header"); drag((c[0]+60, c[1]), (c[0]-140, c[1]-90)); cancel()

    # 3. registration point in the corner
    pick(1500, 800); open_dialog("scale"); typed("200"); ok(); o = saved()["P1"]
    check("registration point stays (its top-left corner, line included)", near(o["x"]-1500, 80, 6) and near(o["y"]-800, 50, 6), (o["x"], o["y"])); undo()
    # 4. a turned layer scales along its own axes
    pick(300, 880); open_dialog("scale"); set_box("cb-td-across", 200); ok(); o = saved()["T1"]
    check("turned layer: own axes", near(o.get("stretchX", 1), 2, .001) and near(o.get("stretchY", 1), 1, .001) and o["rotation"] == 30 and near(o["x"], 300, 1), o.get("stretchX")); undo()
    # 5. several layers
    pick(250, 600, (550, 600)); open_dialog("scale"); typed("50"); ok(); o = saved()
    check("two layers about the middle", near(o["A1"]["x"], 325, 1) and near(o["A2"]["x"], 475, 1) and o["A1"]["scale"] == .5, (o["A1"]["x"], o["A2"]["x"])); undo()
    open_dialog("scale"); set_box("cb-td-across", 200); ok(); o = saved()
    check("two layers, across only", near(o["A1"]["x"], 100, 1) and near(o["A2"]["x"], 700, 1) and near(o["A1"].get("stretchX", 1), 2, .01) and near(o["A1"].get("stretchY", 1), 1, .01)); undo()
    open_dialog("rotate"); typed("90"); ok(); o = saved()
    check("two layers turn clockwise about the middle", near(o["A1"]["x"], 400, 1) and near(o["A1"]["y"], 450, 1) and near(o["A2"]["y"], 750, 1) and o["A1"]["rotation"] == 90, (o["A1"]["x"], o["A1"]["y"], o["A1"]["rotation"])); undo()
    # 6. text: effects stay
    pick(1500, 560); open_dialog("scale"); check_box("cb-td-strokes"); set_box("cb-td-uniform", 200); ok(); o = saved()["X1"]
    check("text, effects off", o["fontSize"] == 180 and o["textStrokeWidth"] == 4 and o["scale"] == 1, (o["fontSize"], o["scale"])); undo(); open_dialog("scale"); check_box("cb-td-strokes"); ok()

    # 7. Rotate dialog
    pick(300, 250); check("Rotate dialog opens", open_dialog("rotate")); time.sleep(.4)
    b = rect(".cb-td-dialog"); shot("rotate-dialog", (b[0]-35, b[1]-32, b[2]+70, b[3]+64))
    s = rect(".cb-td-steps"); click(s[0]+12, s[1]+5); click(s[0]+12, s[1]+5); click(s[0]+12, s[1]+19)
    check("the arrows", js("document.querySelector('.cb-td-angle').value") == "1°", js("document.querySelector('.cb-td-angle').value"))
    dr = rect(".cb-td-dial"); c = (dr[0]+dr[2]/2, dr[1]+dr[3]/2); drag((c[0]+15, c[1]), (c[0], c[1]+16)); check("dial: down is 90° clockwise", js("document.querySelector('.cb-td-angle').value") == "90°", js("document.querySelector('.cb-td-angle').value"))
    drag((c[0]+15, c[1]), (c[0]+14, c[1]+6), "shift"); check("dial with Shift: 15° steps", js("document.querySelector('.cb-td-angle').value") in ("15°", "30°"))
    click(*centre(".cb-td-more")); shot("rotate-menu"); check("menu opens", has(".cb-td-menu")); key("Escape"); check("Escape closes only the menu", not has(".cb-td-menu") and has(".cb-td-rotate"))
    click(*centre(".cb-td-more")); r = js("(()=>{const r=[...document.querySelectorAll('.cb-td-menu button')].find(b=>b.textContent==='45°').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); click(*r); key("Enter"); o = saved()
    check("45° from the menu, Return", o["R1"]["rotation"] == 45 and near(o["R1"]["x"], 300), o["R1"]["rotation"]); undo(); check("one undo", saved()["R1"]["rotation"] == 0)
    open_dialog("rotate"); typed("-30"); ok(); check("-30 is anticlockwise", saved()["R1"]["rotation"] == -30); undo()
    # the R tool by hand
    key("r"); check("R lights Rotate", js("document.querySelector('.cb-rotate-held')!==null")); drag(at(420, 250), at(300, 400)); o = saved()["R1"]; check("R drag turns", near(o["rotation"], 90, 12), o["rotation"]); undo()
    key("s"); check("S turns R off", not js("document.querySelector('.cb-rotate-held')!==null")); key("r"); key("Escape"); check("Escape leaves R", not js("document.querySelector('.cb-rotate-held')!==null"))
    # 8. group
    pick(1450, 250); open_dialog("rotate"); typed("90"); ok(); o = saved()
    check("a ⌘G group turns as one", near(o["G1"]["x"], 1550, 1) and near(o["G1"]["y"], 150, 1) and near(o["G2"]["y"], 350, 1), (o["G1"]["x"], o["G1"]["y"])); undo()
    # 9. the whole character
    pick(960, 560); sel = js("document.querySelector('.cb-transform-box-character')!==null"); check("character picked", sel)
    cid = char["id"]; c0 = saved()[cid]; open_dialog("scale"); check("strokes can be kept", js("!document.querySelector('.cb-td-strokes').disabled")); typed("50"); ok(); c1 = saved()[cid]; check("character 50 %", near(c1["scale"], c0["scale"]/2, .001)); undo()
    open_dialog("rotate"); typed("20"); ok(); check("character 20°", saved()[cid]["rotation"] == 20); undo()
    key("v"); key("Enter"); time.sleep(.4); check("Return with the Selection tool: nothing", not has(".cb-td-dialog") and js("document.querySelector('.cb-head-play').getAttribute('aria-label')") == "Play")
    key("s"); key("Enter", "shift"); check("Shift+Return opens it too", has(".cb-td-scale")); key("Escape"); key("v")

    # 9b. the last OK'd values come back (Illustrator)
    R = lambda: rect('[data-editor-object-id="A1"]'); val = lambda c: js(f"document.querySelector('.cb-td-{c}').value")
    pick(250, 600); w0 = R()[2]; open_dialog("scale"); typed("150"); key("Enter"); undo()
    pick(550, 600); open_dialog("scale", True); check("Scale opens with the last %", val("uniform") == "150%", val("uniform"))
    typed("300"); key("Escape"); pick(250, 600); open_dialog("scale", True); time.sleep(.4); check("Cancel remembers nothing new; the preview shows the last %", val("uniform") == "150%" and near(R()[2] / w0, 1.5, .03), R()[2] / w0)
    key("Enter"); check("Return, Return repeats it", saved()["A1"]["scale"] == 1.5); undo()
    open_dialog("scale", True); typed("9"); typed("0"); check("a number typed first replaces the remembered one", val("uniform") == "90"); set_box("cb-td-across", 200); set_box("cb-td-down", 50); ok(); undo()
    open_dialog("scale", True); check("Non Uniform comes back", js("document.querySelector('.cb-td-r2').getAttribute('aria-checked')") == "true" and [val("across"), val("down")] == ["200%", "50%"], [val("uniform"), val("across"), val("down")]); cancel()
    open_dialog("rotate"); typed("-30"); ok(); undo(); open_dialog("rotate", True); check("Rotate opens with the last angle", val("angle") == "-30°", val("angle")); cancel(); check("cancelled: nothing turned", saved()["A1"]["rotation"] == 0)
    cmd("Page.reload"); time.sleep(14); pick(250, 600); open_dialog("rotate", True); check("Rotate: still there after a reload", val("angle") == "-30°", val("angle")); cancel()
    open_dialog("scale", True); check("Scale: still there after a reload", [val("across"), val("down")] == ["200%", "50%"]); cancel(); c0 = saved()[cid]

    # 10. inside the pose
    key("v")
    click(*at(960, 560), count=2)
    for _ in range(60):
        if has("[data-testid=handle-rotate-nw]") or js("!!document.querySelector('[data-testid=native-timeline-host] *')"): break
        time.sleep(.5)
    time.sleep(6); shot("pose-open")
    key("s"); key("Enter"); check("pose, no part picked: no dialog", not has(".cb-td-dialog")); key("v")
    spots = [(960, 560), (960, 480), (960, 640), (960, 400), (930, 600), (990, 600)]
    for p in spots:
        click(*at(*p))
        if has("[data-testid=handle-rotate-nw]"): break
    check("a part is picked", has("[data-testid=handle-rotate-nw]"))
    H = lambda: [centre(f"[data-testid=handle-{k}]") for k in ("nw", "ne", "se", "sw")]
    dist = lambda a, b: math.hypot(a[0]-b[0], a[1]-b[1])
    h0 = H(); check("pose: Rotate dialog", open_dialog("rotate")); typed("30"); time.sleep(.6); shot("pose-rotate"); h1 = H()
    ang = lambda h: math.degrees(math.atan2(h[1][1]-h[0][1], h[1][0]-h[0][0]))
    check("pose: preview turns clockwise", near((ang(h1)-ang(h0)+540) % 360-180, 30, 2), ang(h1)-ang(h0))
    key("Escape"); h2 = H(); check("pose: Escape puts it back", max(dist(a, b) for a, b in zip(h0, h2)) < 1 and c0.get("nativePose") == saved()[cid].get("nativePose"))
    open_dialog("rotate"); typed("30"); key("Enter"); h3 = H(); check("pose: OK keeps it", max(dist(a, b) for a, b in zip(h1, h3)) < 2); check("pose: saved", saved()[cid].get("nativePose") != c0.get("nativePose"))
    undo(); time.sleep(.6); h4 = H() if has("[data-testid=handle-nw]") else None; check("pose: one undo", h4 is not None and max(dist(a, b) for a, b in zip(h0, h4)) < 1.5)
    check("pose: Scale dialog", open_dialog("scale")); check("pose: corners and strokes are greyed", js("document.querySelector('.cb-td-strokes').disabled && document.querySelector('.cb-td-corners').disabled"))
    set_box("cb-td-across", 200); time.sleep(.5); h5 = H(); shot("pose-scale"); check("pose: across 200 %", near(dist(h5[0], h5[1])/dist(h0[0], h0[1]), 2, .06) and near(dist(h5[0], h5[3])/dist(h0[0], h0[3]), 1, .06), (dist(h5[0], h5[1])/dist(h0[0], h0[1]), dist(h5[0], h5[3])/dist(h0[0], h0[3])))
    key("Enter"); undo(); time.sleep(.5); h6 = H(); check("pose: scale undone", max(dist(a, b) for a, b in zip(h0, h6)) < 1.5)
    check("no page errors", not errors, "; ".join(errors[:3]))
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
