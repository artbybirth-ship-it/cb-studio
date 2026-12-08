"""Direct Selection (A) at 100 % to 6400 %: lines, handles, the drag box, thick lines, fills, and inside a character (headless Chrome, real mouse).
usage: python3 direct_select_live_test.py <out dir> <scene backup json>   (the scene is put back from the backup at the end)"""
import base64, json, math, os, subprocess, sys, time, urllib.request, websocket
D, BACKUP = sys.argv[1], sys.argv[2]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9587
import shutil; shutil.rmtree(f"{D}/profile-ds", ignore_errors=True)  # a kept profile reopens the pose it was left in
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-ds", "--window-size=1600,1000", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

    def line(id, x, y, w=6, **more):
        P = lambda px, py, ix, iy, ox, oy: {"x": px, "y": py, "inX": ix, "inY": iy, "outX": ox, "outY": oy}
        return {"id": id, "type": "drawing", "name": id, "x": x, "y": y, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "layer": "L" + id, "strokeColor": "#111111", "strokeWidth": w, "fillColor": "none",
            "paths": [{"closed": False, "anchors": [P(-150, 30, -150, 30, -50, -50), P(150, 30, 50, -50, 150, 30)]}], **more}
    def on_line(o, t, side=0): # a spot of the line's curve on the stage, `side` units off it across the line
        b = lambda p, q, r, s: (1-t)**3*p + 3*(1-t)**2*t*q + 3*(1-t)*t*t*r + t**3*s
        e = lambda p, q, r, s: 3*(1-t)**2*(q-p) + 6*(1-t)*t*(r-q) + 3*t*t*(s-r)
        a, c = o["paths"][0]["anchors"]
        x, y = b(a["x"], a["outX"], c["inX"], c["x"]), b(a["y"], a["outY"], c["inY"], c["y"])
        dx, dy = e(a["x"], a["outX"], c["inX"], c["x"]), e(a["y"], a["outY"], c["inY"], c["y"]); l = math.hypot(dx, dy)
        x, y = x - dy/l*side, y + dx/l*side
        g = math.radians(o.get("rotation", 0)); x, y = x*o.get("stretchX", 1), y*o.get("stretchY", 1)
        return (o["x"] + x*math.cos(g) - y*math.sin(g), o["y"] + x*math.sin(g) + y*math.cos(g))
    ed = json.loads(json.dumps(scene["editor_data"]))
    char = next(o for o in ed["objects"] if o["type"] == "character"); char.update(x=960, y=640); cid = char["id"]
    C1, TH, ST = line("C1", 300, 250, 1), line("TH", 300, 600, 80), line("ST", 1600, 250, 6, stretchX=.6, stretchY=2.2, rotation=30)
    ed["objects"] = [char, C1, TH, ST, drawing("F1", 300, 880, 240, 120), drawing("B1", 1600, 700, 240, 240, fillColor="none", strokeWidth=4),
        line("H1", 1300, 950), drawing("H2", 1225, 950, 150, 200), line("OFF", 700, 250, startTime=2), line("UT", 700, 950),
        {"id": "X1", "type": "text", "name": "X1", "text": "i    i", "x": 700, "y": 940, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "layer": "LX1", "fillColor": "#e33", "fontSize": 120, "fontFamily": "Arial", "textAlign": "left"}]
    H1, OFF, UT = [next(o for o in ed["objects"] if o["id"] == i) for i in ("H1", "OFF", "UT")]
    # H1 runs under the filled H2 for its left half; a second line runs behind the character
    ed["objects"].insert(0, line("BC", 960, 640, 4)); BC = ed["objects"][0]
    patch(ed)
    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(15)
    check("editor open", has(".cb-stage-world"))
    o0 = saved(); check("seeded", {"C1", "TH", "ST", "F1", "B1"} <= set(o0))
    # what A shows: filled points, hollow points, handle lines
    marks = lambda: js("(()=>{const s=document.querySelector('.cb-direct-overlay');if(!s)return null;const r=[...s.querySelectorAll('g rect')];return {filled:r.filter(e=>e.getAttribute('fill')!=='#fff').length,hollow:r.filter(e=>e.getAttribute('fill')==='#fff').length,handles:s.querySelectorAll('line').length,marquee:!!s.querySelector('[stroke-dasharray]')}})()")
    ends = lambda: js("[...document.querySelectorAll('.cb-direct-overlay line')].map(l=>{const c=l.nextElementSibling.getBoundingClientRect();return [c.left+c.width/2,c.top+c.height/2]})")
    scale = lambda: rect(".cb-stage-world")[2] / 1920
    M = lambda f, h, hd: {"filled": f, "hollow": h, "handles": hd, "marquee": False}
    anch = lambda o: [(a["x"] + o["x"], a["y"] + o["y"]) for a in o["paths"][0]["anchors"]]
    same = lambda a, b: all(math.dist(p, q) < .3 for p, q in zip(a, b))
    fit = scale()
    def zoom_to(x, y, z): # the spot (x, y) of the stage under the middle of the canvas at z times
        for _ in range(200):
            s = scale() / fit
            if abs(math.log(z / s)) < .06: break
            px = at(x, y)
            if not (100 < px[0] < 1100 and 110 < px[1] < 640): px = (px[0] if 100 < px[0] < 1100 else 750, px[1] if 110 < px[1] < 640 else 400)
            mouse("mouseMoved", *px); cmd("Input.dispatchMouseEvent", type="mouseWheel", x=px[0], y=px[1], deltaX=0, deltaY=-40 if z > s else 40, modifiers=0); time.sleep(.06)
        for _ in range(150): # Space + drag pans
            px = at(x, y); dx, dy = 750 - px[0], 400 - px[1]
            if math.hypot(dx, dy) < 3: break
            k = min(1, 300 / max(abs(dx), abs(dy))); dx, dy = dx*k, dy*k
            cmd("Input.dispatchKeyEvent", type="keyDown", key=" ", code="Space", windowsVirtualKeyCode=32); time.sleep(.1)
            a, b = (750 - dx/2, 400 - dy/2), (750 + dx/2, 400 + dy/2)
            mouse("mouseMoved", *a); mouse("mousePressed", *a, button="left", clickCount=1)
            for q in range(1, 4): mouse("mouseMoved", a[0] + dx*q/3, a[1] + dy*q/3, button="left", buttons=1); time.sleep(.03)
            mouse("mouseReleased", *b, button="left", clickCount=1); cmd("Input.dispatchKeyEvent", type="keyUp", key=" ", code="Space", windowsVirtualKeyCode=32); time.sleep(.15)
        return round(scale() / fit, 1)
    key("a"); time.sleep(.5)
    for z in (1, 4, 16, 64) if not os.environ.get("ONLY_PICK") else (64,):
        for t in (.137, .5, .71):
            spot = on_line(C1, t); got = zoom_to(*spot, z); p = at(*spot)
            off = (p[0], p[1] + 130); click(*off); check(f"{z}x t={t}: empty canvas lets go", marks() == M(0, 0, 0), (got, marks()))
            click(*p); m = marks(); check(f"{z}x ({got}) t={t}: a click on the line picks its segment, with both handles", m == M(0, 2, 2), m)
            click(*off); drag((p[0] - 60, p[1] - 90), (p[0] + 60, p[1] + 90)); m = marks(); check(f"{z}x t={t}: the drag box across the line picks it", m == M(0, 2, 2) or (z == 1 and m == M(1, 1, 2)), m)
            c = saved()["C1"]; check(f"{z}x t={t}: unmoved", c["paths"] == o0["C1"]["paths"], (c["x"], c["y"], c["paths"])); shot(f"c1-{z}-{t}")
    shot("box-64x")
    now = saved(); check("nothing moved by picking", now["C1"]["paths"] == o0["C1"]["paths"] and (now["C1"]["x"], now["C1"]["y"]) == (o0["C1"]["x"], o0["C1"]["y"]))
    if os.environ.get('ONLY_PICK'): raise SystemExit
    # bending it at 16x
    spot = on_line(C1, .5); zoom_to(*spot, 16); p = at(*spot); drag(p, (p[0] + 3, p[1] - 160)); c = saved()["C1"]
    check("16x: dragging the curve bends it, its points stay", same(anch(c), anch(o0["C1"])) and c["paths"] != o0["C1"]["paths"], c["paths"])
    undo(); c = saved()["C1"]; check("one undo", c["paths"] == o0["C1"]["paths"], c["paths"])
    # a quick flick: down, one move, up
    p = at(*spot); mouse("mouseMoved", *p); mouse("mousePressed", *p, button="left", clickCount=1); mouse("mouseMoved", p[0], p[1] - 120, button="left", buttons=1); mouse("mouseReleased", p[0], p[1] - 120, button="left", clickCount=1); time.sleep(.5)
    c = saved()["C1"]; check("a quick flick counts", c["paths"] != o0["C1"]["paths"]); undo(); saved()
    # a handle
    zoom_to(300, 250, 1); p = at(*on_line(C1, .5)); click(p[0], p[1] + 130); click(*p); h = ends(); check("two handle dots", len(h) == 2, h)
    drag((h[0][0] + 4, h[0][1] + 3), (h[0][0] + 44, h[0][1] - 37)); c = saved()["C1"]; a, b = c["paths"][0]["anchors"], o0["C1"]["paths"][0]["anchors"]
    w = lambda o, n: (o["paths"][0]["anchors"][0]["out" + "X"] + o["x"], o["paths"][0]["anchors"][0]["outY"] + o["y"])
    d = (w(c, 0)[0] - w(o0["C1"], 0)[0], w(c, 0)[1] - w(o0["C1"], 0)[1]); s = scale(); check("a handle moves exactly as far as the pointer (no jump)", near(d[0]*s, 40, 1.5) and near(d[1]*s, -40, 1.5) and same(anch(c), anch(o0["C1"])), (d, s))
    check("its handles still show", marks() == M(0, 2, 2), marks()); undo(); saved()
    # a thick line, off its middle
    for z in (1, 8):
        for side in (-32, 33):
            spot = on_line(TH, .4, side); zoom_to(*spot, z); p = at(*spot); click(*at(*on_line(TH, .4, 120 if z == 1 else 50 if side > 0 else -50))) if z == 1 else None
            click(*p); m = marks(); check(f"thick line {z}x {side}: its segment, not the whole line", m == M(0, 2, 2), m)
            drag(p, (p[0], p[1] - 50)); c = saved()["TH"]; check(f"thick line {z}x {side}: a drag bends it, its points stay", same(anch(c), anch(o0["TH"])) and c["paths"] != o0["TH"]["paths"]); undo(); saved()
    # a line squashed and turned on the scene
    for z in (1, 16):
        spot = on_line(ST, .3); zoom_to(*spot, z); p = at(*spot); click(p[0] + 140, p[1] - 60) ; click(*p); m = marks(); check(f"stretched line {z}x: found where it is painted", m == M(0, 2, 2), m)
        shot(f"stretched-{z}")
    # a filled shape: the fill is the whole shape and moves it; its line is a segment
    zoom_to(300, 880, 1); click(*at(300, 880)); m = marks(); check("the fill picks the whole shape", m == M(4, 0, 0), m)
    drag(at(300, 880), at(340, 860)); c = saved()["F1"]; check("a drag on the fill moves it", near(c["x"], 340, 1) and near(c["y"], 860, 1) and c["paths"] == o0["F1"]["paths"], (c["x"], c["y"])); undo(); saved()
    click(*at(700, 1000)); click(*at(300, 820)); m = marks(); check("its edge is one segment", m == M(0, 4, 0), m)
    # several segments by one box, moved and deleted together
    zoom_to(1600, 700, 1); click(*at(1400, 520)); drag(at(1570, 540), at(1630, 860)); m = marks(); check("a box through two sides of a square", m == M(0, 4, 0), m)
    key("ArrowUp"); c = saved()["B1"]; check("the arrow keys move both", near(c["y"], o0["B1"]["y"] - 1, .01), c["y"]); undo(); saved()
    key("Delete"); c = saved()["B1"]; check("Delete takes both: two lines left", [len(x["anchors"]) for x in c["paths"]] == [2, 2] and not any(x["closed"] for x in c["paths"]), c["paths"]); undo(); c = saved()["B1"]; check("undo", len(c["paths"]) == 1)
    click(*at(1400, 520)); drag(at(1400, 560), at(1600, 720)); m = marks(); check("a box round one corner", m["filled"] == 1 and m["hollow"] == 3, m)
    click(*at(1400, 520)); click(*at(1600, 580)); click(*at(1600, 820), "shift"); m = marks(); drag(at(1600, 820), at(1600, 870)); c = saved()["B1"]; check("two sides picked with Shift move together", near(c["y"], o0["B1"]["y"] + 50, 1.5) and m == M(0, 4, 0), (c["x"], c["y"], m)); undo(); saved()
    # a round-cornered drawing: several points picked keep their handles
    zoom_to(300, 250, 1); click(*at(500, 420)); drag(at(120, 250), at(200, 310)); m = marks(); check("one end picked: the handles show", m == M(1, 1, 2), m)
    # lines hidden behind other art
    zoom_to(1300, 950, 2); off = at(1300, 800); click(*off)
    click(*at(*on_line(H1, .75))); m = marks(); check("a line beside a filled shape: picked", m == M(0, 2, 2), m); click(*off)
    for side in (0, 3): click(*at(*on_line(H1, .25, side))); m = marks(); check(f"where the shape hides it (side {side}): the shape, not the line", m == M(4, 0, 0), m); click(*off)
    drag(at(1200, 1060), at(1420, 900)); m = marks(); check("a box still takes hidden lines (Illustrator)", m["hollow"] + m["filled"] == 6, m); click(*off)
    zoom_to(700, 950, 2); off = at(700, 820); click(*off); click(*at(*on_line(UT, .5))); m = marks(); check("a line seen through the gap in a text: picked", m == M(0, 2, 2), m); click(*off)
    zoom_to(700, 250, 2); off = at(700, 400); click(*off); click(*at(*on_line(OFF, .5))); m = marks(); check("a drawing on a later frame: not picked by a click", m == M(0, 0, 0), m)
    drag(at(500, 150), at(900, 350)); m = marks(); check("nor by a box", m == M(0, 0, 0), m)
    zoom_to(960, 640, 2); click(*at(700, 500)); click(*at(*on_line(BC, .5))); m = marks(); check("a line behind a character: not picked", m["hollow"] == 0 and m["filled"] == 0, m)
    click(*at(700, 500)); click(*at(*on_line(BC, .03, 0))); m = marks(); check("where it shows beside the character: picked", m["hollow"] + m["filled"] == 2, m)
    now = saved(); check("picking hidden lines moved nothing", all(now[i]["paths"] == o0[i]["paths"] and now[i]["x"] == o0[i]["x"] and now[i]["y"] == o0[i]["y"] for i in ("H1", "H2", "UT", "OFF", "BC")) and now[cid]["x"] == o0[cid]["x"], [(now[i]["x"], now[i]["y"]) for i in ("H1", "H2", "UT", "OFF", "BC")])
    # inside the character
    zoom_to(960, 540, 1); key("v"); click(*at(1850, 1050)); c0 = saved()[cid]; click(*at(960, 600), count=2)
    for _ in range(60):
        if js("!!document.querySelector('[data-testid=native-timeline-host] *')"): break
        time.sleep(.5)
    time.sleep(7); key("a"); time.sleep(1); shot("pose-A"); check("inside: the A tool", marks() is not None, marks())
    # A's outlines are read by picking everything: a box over the character
    tl, br = at(700, 60), at(1220, 1070); drag(tl, br); m = marks(); print("   picked everything:", m); check("inside: a box picks points", m["filled"] > 20, m)
    # the curves on screen: one roomy segment of a painted outline, found from the picked outlines' path data
    js("""window.__curves=()=>{const s=document.querySelector('.cb-direct-overlay');const k=s.getScreenCTM?0:0;const out=[];for(const p of s.querySelectorAll('g > path')){const m=p.getScreenCTM();const d=p.getAttribute('d');const nums=d.match(/[MLCZ]|-?[\\d.]+(?:e-?\\d+)?/g)||[];let i=0,at=null;while(i<nums.length){const c=nums[i++];const n=()=>Number(nums[i++]);if(c==='M'){at=[n(),n()]}else if(c==='L'){at=[n(),n()]}else if(c==='C'){const q=[at[0],at[1],n(),n(),n(),n(),n(),n()];const t=.43,u=.57;const x=u*u*u*q[0]+3*u*u*t*q[2]+3*u*t*t*q[4]+t*t*t*q[6],y=u*u*u*q[1]+3*u*u*t*q[3]+3*u*t*t*q[5]+t*t*t*q[7];const P=(a,b)=>{const v=new DOMPoint(a,b).matrixTransform(m);return [v.x,v.y]};const a=P(q[0],q[1]),b=P(q[6],q[7]);out.push([...P(x,y),Math.hypot(a[0]-b[0],a[1]-b[1])]);at=[q[6],q[7]]}}}return out}""")
    curves = js("window.__curves()"); w0 = rect(".cb-stage-world"); curves = sorted([c for c in curves if 150 < c[0] < 1080 and 130 < c[1] < 620], key=lambda c: -c[2]); print("   curves:", len(curves), curves[:3])
    stage = lambda c: ((c[0] - w0[0]) / w0[2] * 1920, (c[1] - w0[1]) / w0[3] * 1080)
    far = []
    for c in curves:
        if all(math.dist(c[:2], f[:2]) > 25 for f in far): far.append(c)
        if len(far) == 4: break
    good = {}
    HIDDEN = lambda p, m: [n_] if m["hollow"] == 0 and m["handles"] == 0 else [] # behind other art: the shape in front, whole
    for n_, c in enumerate(far):
        for z in (4, 24):
            spot = stage(c); got = zoom_to(*spot, z); p = at(*spot); click(*p); m = marks()
            good[(n_, z)] = m; check(f"inside, curve {n_} at {z}x ({got}): a click picks one segment or point, not the whole shape", (m["filled"] <= 1 and m["handles"] <= 4 and m["hollow"] > 0) or n_ in HIDDEN(p, m), m)
            shot(f"pose-curve{n_}-{z}x")
    # every line A picks by a click must be one that shows: bending it changes the picture there
    picks = []
    for c in curves:
        if all(math.dist(c[:2], f[:2]) > 45 for f in picks): picks.append(c)
        if len(picks) == int(os.environ.get('SPOTS', 14)): break
    seen = 0
    def clip(p): return base64.b64encode(base64.b64decode(cmd("Page.captureScreenshot", format="png", clip=dict(x=p[0]-30, y=p[1]-30, width=60, height=60, scale=1))["data"])).decode()
    for n_, c in enumerate(picks):
        spot = stage(c); zoom_to(*spot, 4); p = at(*spot)
        blank = next((b for b in [(130, 130), (1080, 130), (130, 600), (1080, 600), (130, 360), (1080, 360), (600, 130), (600, 620)] if (click(*b), marks() == M(0, 0, 0))[1]), None)
        if not blank: print("   no blank spot", n_); continue
        mouse("mouseMoved", *blank); time.sleep(.3); before = clip(p); click(*p); m = marks()
        if m["filled"]: # a point, or a fill (the whole shape): looked at by eye
            click(*blank); mouse("mouseMoved", *blank); time.sleep(.3); shot(f"fill-{n_}-{m['filled']}", (p[0]-60, p[1]-60, 120, 120)); continue
        seen += 1; mid = saved()[cid].get("nativePose"); drag(p, (p[0] + 12, p[1] + 12)); click(*blank); mouse("mouseMoved", *blank); time.sleep(.4); after = clip(p); changed = saved()[cid].get("nativePose") != mid
        check(f"inside, spot {n_}: the line picked is one that shows", changed and after != before, m); undo(); time.sleep(.5); check(f"inside, spot {n_}: undone", saved()[cid].get("nativePose") == mid)
    print("   lines picked and bent:", seen, "of", len(picks))
    check("inside: picking changed nothing", saved()[cid].get("nativePose") == c0.get("nativePose"))
    spot = stage(far[0]); zoom_to(*spot, 8); p = at(*spot); click(*p); before = marks(); drag(p, (p[0] + 20, p[1] - 40)); after = marks(); c = saved()[cid]; shot("pose-bent")
    check("inside: a drag bends the curve", c.get("nativePose") != c0.get("nativePose")); print("   inside, marks before / after a bend:", before, after); check("inside: handles still show after it", after["handles"] >= 2 and after["filled"] == 0, after)
    undo(); time.sleep(.6); c = saved()[cid]; check("inside: one undo", c.get("nativePose") == c0.get("nativePose"))
    check("no page errors", not errors, "; ".join(errors[:3])); js("window.onbeforeunload=null"); cmd("Page.navigate", url="about:blank"); time.sleep(2)
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
