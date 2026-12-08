"""Reflect dialog (O, then Shift+Return or Return), live on the scratch project with a real mouse and keys in headless Chrome.
usage: python3 reflect_live_test.py <out dir> <scene backup json>   (the scene is put back from the backup at the end)"""
import base64, json, math, subprocess, sys, time, urllib.request, websocket
D, BACKUP = sys.argv[1], sys.argv[2]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9583
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-rf", "--window-size=1600,1000", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
    def open_dialog(recall=False, *m):
        if not recall: forget("reflect"); js("localStorage.removeItem('cb-reflect-last')")
        key("o"); key("Enter", *m); time.sleep(0.4); return has(".cb-td-reflect")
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

    val = lambda: js("document.querySelector('.cb-td-angle').value")
    lit = lambda: js("['horizontal','vertical'].filter(k=>document.querySelector('.cb-td-'+k).getAttribute('aria-checked')==='true').join()")
    flipped = lambda o: bool(o.get("flipX"))
    turn = lambda o: round((o.get("rotation") or 0) % 360, 2)
    H_ = lambda: click(*centre(".cb-td-horizontal")); V_ = lambda: click(*centre(".cb-td-vertical"))
    def seeded(a, b): # the same but for what undo leaves behind
        return all((a.get(k) or 0) == (b.get(k) or 0) for k in ("x", "y", "rotation", "flipX", "scale"))

    # 1. opening
    key("v"); click(*at(1850, 1050)); key("Escape"); check("nothing selected: no dialog", not open_dialog())
    pick(300, 250); check("O, Shift+Return", open_dialog(False, "shift")); time.sleep(.4)
    b = rect(".cb-td-dialog"); shot("reflect-dialog", (b[0]-31.13, b[1]-34.05, 369, 299)); shot("reflect-full")
    check("first time: Vertical, 90 degrees", lit() == "vertical" and val() == "90°", (lit(), val()))
    key("Escape"); check("O, Return", open_dialog()); H_(); check("Horizontal is 0", lit() == "horizontal" and val() == "0°", val())
    key("Escape"); o = saved(); check("Escape puts it back", seeded(o["R1"], o0["R1"]) and set(o) == ids)
    # 2. one layer
    open_dialog(); V_(); key("Enter"); o = saved()["R1"]; check("Vertical", flipped(o) and turn(o) == 0 and near(o["x"], 300) and near(o["y"], 250), (o.get("flipX"), turn(o), o["x"], o["y"])); undo(); check("one undo", seeded(saved()["R1"], o0["R1"]))
    open_dialog(); H_(); ok(); o = saved()["R1"]; check("Horizontal", flipped(o) and turn(o) == 180 and near(o["x"], 300) and near(o["y"], 250), turn(o)); undo()
    open_dialog(); typed("45"); check("typed angle: no radio lit", lit() == ""); key("Enter"); o = saved()["R1"]; check("45 degrees", flipped(o) and turn(o) == 90, turn(o)); undo()
    pick(300, 880); open_dialog(); ok(); o = saved()["T1"]; check("a turned layer", flipped(o) and turn(o) == 330 and near(o["x"], 300), turn(o)); undo()
    pick(1500, 800); open_dialog(); ok(); o = saved()["P1"]; check("about a moved registration point", near(o["x"], 1340, 9) and near(o["y"], 800) and flipped(o), (o["x"], o["y"])); undo()
    pick(1500, 560); open_dialog(); ok(); o = saved()["X1"]; check("text", flipped(o) and turn(o) == 0); shot("text"); undo()
    # 3. several, a group, the character
    pick(250, 600, (550, 600)); open_dialog(); ok(); o = saved(); check("two layers swap about the middle", near(o["A1"]["x"], 550, 1) and near(o["A2"]["x"], 250, 1) and flipped(o["A1"]) and flipped(o["A2"])); undo(); check("two: one undo", all(seeded(saved()[k], o0[k]) for k in ("A1", "A2")))
    open_dialog(); typed("45"); ok(); o = saved(); check("two layers, 45", near(o["A1"]["x"], 400, 1) and near(o["A1"]["y"], 750, 1) and near(o["A2"]["y"], 450, 1), (o["A1"]["x"], o["A1"]["y"])); undo()
    pick(1450, 250); open_dialog(); ok(); o = saved(); check("a group mirrors as one", near(o["G1"]["x"], 1650, 1) and near(o["G2"]["x"], 1450, 1) and flipped(o["G1"]), (o["G1"]["x"], o["G2"]["x"])); undo()
    cid = char["id"]; pick(960, 560); open_dialog(); ok(); o = saved()[cid]; check("the character", flipped(o) and turn(o) == 0); shot("character"); undo(); check("the character: undo", not flipped(saved()[cid]))
    # 4. the controls
    pick(300, 250); open_dialog(); s = rect(".cb-td-steps"); click(s[0]+12, s[1]+5); check("up arrow", val() == "91°", val()); click(s[0]+12, s[1]+19); check("down arrow", val() == "90°" and lit() == "vertical")
    dr = rect(".cb-td-dial"); c = (dr[0]+dr[2]/2, dr[1]+dr[3]/2); drag((c[0]+15, c[1]), (c[0]+12, c[1]-12)); check("dial: up-right is 45", val() == "45°", val())
    drag((c[0]+15, c[1]), (c[0], c[1]+16)); check("dial: down is -90", val() == "-90°" and lit() == "vertical", val())
    c = centre(".cb-td-angle"); drag(c, (c[0]+30, c[1])); check("the number drags", val() != "-90°", val())
    click(*centre(".cb-td-more")); check("list opens", has(".cb-td-menu")); shot("reflect-menu"); key("Escape"); check("Escape closes only the list", not has(".cb-td-menu") and has(".cb-td-reflect"))
    click(*centre(".cb-td-more")); click(*js("(()=>{const r=[...document.querySelectorAll('.cb-td-menu button')].find(b=>b.textContent==='30°').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")); check("30 from the list", val() == "30°")
    time.sleep(.3); tilt = rect('[data-editor-object-id="R1"]'); check_box("cb-td-preview"); time.sleep(.4); flat = rect('[data-editor-object-id="R1"]'); check("Preview tick", abs(tilt[3] - flat[3]) > 5, (tilt, flat)); check_box("cb-td-preview"); cancel()
    # 5. memory, as Illustrator
    open_dialog(); typed("60"); key("Enter"); undo(); pick(250, 600); open_dialog(True); check("opens with the last OK'd angle", val() == "60°", val())
    typed("10"); key("Escape"); open_dialog(True); check("Escape remembers nothing", val() == "60°", val()); H_(); cancel(); open_dialog(True, "shift"); check("Cancel remembers nothing", val() == "60°", val())
    H_(); check_box("cb-td-preview"); ok(); undo(); cmd("Page.reload"); time.sleep(14); pick(550, 600); open_dialog(True, "shift")
    check("after a reload: Horizontal, Preview off", lit() == "horizontal" and js("document.querySelector('.cb-td-preview').getAttribute('aria-checked')") == "false"); check_box("cb-td-preview"); ok(); undo()
    js("localStorage.removeItem('cb-reflect-dialog'); localStorage.setItem('cb-reflect-last', JSON.stringify({axis:'angle',angle:'25',preview:true}))"); open_dialog(True); check("the old dialog's value carries over", val() == "25°", val()); cancel()
    # 6. Option: Copy
    pick(300, 250); before = saved(); open_dialog(); alt = dict(key="Alt", code="AltLeft", windowsVirtualKeyCode=18)
    cmd("Input.dispatchKeyEvent", type="keyDown", modifiers=1, **alt); time.sleep(.2); check("Option: Copy", js("document.querySelector('.cb-td-ok').textContent") == "Copy")
    cmd("Input.dispatchKeyEvent", type="keyUp", modifiers=0, **alt); time.sleep(.2); check("let go: OK", js("document.querySelector('.cb-td-ok').textContent") == "OK")
    click(*centre(".cb-td-ok"), "alt"); o = saved(); new = [k for k in o if k not in before]
    check("Copy: one new, the original kept below", len(new) == 1 and seeded(o[new[0]], before["R1"]) and flipped(o["R1"]), new); undo(); o = saved(); check("Copy: one undo", set(o) == set(before) and seeded(o["R1"], before["R1"]))
    pick(250, 600, (550, 600)); open_dialog(); key("Enter", "alt"); o = saved(); check("Option+Return copies both", len(set(o) - set(before)) == 2); undo(); check("both: one undo", set(saved()) == set(before))

    # 7. inside the pose: only the picked part, as seen on screen
    H = lambda: [centre(f"[data-testid=handle-{k}]") for k in ("nw", "ne", "se", "sw")]
    def pose(tag):
        key("v"); c0 = saved()[cid]; click(*at(960, 560), count=2)
        for _ in range(60):
            if js("!!document.querySelector('[data-testid=native-timeline-host] *')"): break
            time.sleep(.5)
        time.sleep(7); 
        key("v"); click(*at(1850, 1050)); check(tag + ": no part picked, no dialog", not open_dialog()); key("Escape") if has(".cb-td-dialog") else None; key("v")
        for p in [(960, 560), (960, 480), (960, 640), (960, 400), (930, 600), (990, 600)]:
            click(*at(*p))
            if has("[data-testid=handle-rotate-nw]"): break
        check(tag + ": a part is picked", has("[data-testid=handle-rotate-nw]"))
        h0 = H(); shot(tag + "-before"); check(tag + ": the dialog", open_dialog(False, "shift")); typed("90"); time.sleep(.6); h1 = H(); shot(tag + "-preview")
        sums = [a[0]+b[0] for a, b in zip(h0, h1)]
        check(tag + ": mirrored left to right on screen", max(sums)-min(sums) < 2.5 and max(abs(a[1]-b[1]) for a, b in zip(h0, h1)) < 2.5 and max(abs(a[0]-b[0]) for a, b in zip(h0, h1)) > 3, (h0, h1))
        check(tag + ": no Copy inside a pose", js("document.querySelector('.cb-td-ok').title") == ""); key("Escape"); time.sleep(.4); h2 = H(); check(tag + ": Escape puts it back", max(math.dist(a, b) for a, b in zip(h0, h2)) < 1 and saved()[cid].get("nativePose") == c0.get("nativePose"))
        open_dialog(); H_(); time.sleep(.5); h3 = H(); sums = [a[1]+b[1] for a, b in zip(h0, h3)]; check(tag + ": Horizontal", max(sums)-min(sums) < 2.5 and max(abs(a[0]-b[0]) for a, b in zip(h0, h3)) < 2.5); ok(); c1 = saved()[cid]
        check(tag + ": saved in the pose; the character itself is untouched", c1.get("nativePose") != c0.get("nativePose") and seeded(c1, c0)); undo(); time.sleep(.6)
        h4 = H() if has("[data-testid=handle-nw]") else None; check(tag + ": one undo", h4 is not None and max(math.dist(a, b) for a, b in zip(h0, h4)) < 1.5); saved()
    pose("pose")
    js("window.onbeforeunload=null"); cmd("Page.navigate", url="about:blank"); time.sleep(2)
    ed2 = json.loads(json.dumps(ed)); next(o for o in ed2["objects"] if o["id"] == cid).update(flipX=True, rotation=20); patch(ed2)
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14); pose("turned-pose")
    check("no page errors", not errors, "; ".join(errors[:3])); cmd("Page.navigate", url="about:blank"); time.sleep(2)
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
