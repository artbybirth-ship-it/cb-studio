"""The Stroke panel's Cap and Corner, live on the scratch project with a real mouse and keys in headless Chrome.
usage: python3 stroke_cap_corner_live_test.py <out dir> <scene backup json>   (the scene is put back from the backup at the end)"""
import base64, json, math, subprocess, sys, time, urllib.request, websocket
D, BACKUP = sys.argv[1], sys.argv[2]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9589
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-sk", "--window-size=1900,1060", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
        code, vk = CODES.get(k) or ((f"Digit{k}", 48 + int(k)) if k.isdigit() else ("Minus", 189) if k == "-" else ("Backslash", 220) if k == chr(92) else ("Key" + k.upper(), ord(k.upper())))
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
    P = lambda *pts, closed=False: [{"closed": closed, "anchors": [{"x": x, "y": y, "inX": x, "inY": y, "outX": x, "outY": y} for x, y in pts]}]
    def line(id, x, y, paths, **more): return {"id": id, "type": "drawing", "name": id, "x": x, "y": y, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "layer": "L" + id, "strokeColor": "#000000", "strokeWidth": 60, "paths": paths, **more}
    ed["objects"] = [char, line("S1", 400, 150, P((-150, 0), (150, 0)), strokeCap="butt", strokeJoin="miter"),
        line("C1", 350, 400, P((-100, 100), (-100, -100), (100, -100)), strokeCap="butt", strokeJoin="miter"),
        line("T1", 400, 650, P((-150, 0), (150, 0)), strokeProfile="taperStart", strokeCap="butt", strokeJoin="miter"),
        line("K1", 350, 880, P((-100, 100), (-100, -60), (200, -60)), strokeProfile="taperEnd", strokeCap="butt", strokeJoin="miter", strokeWidth=50),
        line("O1", 1500, 150, P((-150, 0), (150, 0)), strokeCap="round", strokeJoin="miter", strokeRound=0, strokeProfile="uniform"),
        line("O2", 1500, 300, P((-150, 0), (150, 0)), strokeCap="round", strokeJoin="miter", strokeRound=25, strokeProfile="uniform"),
        line("O3", 1500, 450, P((-100, 0), (0, 0), (100, 40)), strokeCap="round", strokeJoin="miter", strokeRound=10, strokeProfile="taperEnd", strokeWidth=30),
        line("B1", 1500, 600, P((-150, 0), (150, 0)), brushKind="marker", brushTip="round", strokeWidth=30),
        line("D1", 1500, 750, P((-200, 0), (200, 0)), strokeCap="butt", strokeJoin="miter", strokeDash=60, strokeGap=90, strokeWidth=30)]
    patch(ed)
    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(15)
    check("editor open", has(".cb-stage-world"))
    o0 = saved(); ids = set(o0); check("seeded", "S1" in ids)

    from PIL import Image
    import io
    def dark(x, y): # is the stage black at this stage point?
        a = at(x, y); im = Image.open(io.BytesIO(base64.b64decode(cmd("Page.captureScreenshot", format="png")["data"]))).convert("RGB")
        k = im.size[0] / js("innerWidth"); r, g, b_ = im.getpixel((round(a[0]*k), round(a[1]*k))); return r + g + b_ < 200
    def clear(): key("v"); click(*at(1850, 1050)); key("Escape"); time.sleep(.3) if False else None
    def opened(): # the panel open (alt+S toggles it)
        if not has(".cb-stroke-panel"): key("s", "alt"); time.sleep(.4)
        return has(".cb-stroke-panel")
    lit = lambda which: js(f"document.querySelector('.cb-ps-choice-{which} [aria-checked=true]')?.getAttribute('aria-label')")
    LABEL = {"butt": "Flat", "square": "Square cap", "miter": "Sharp", "bevel": "Cut-off"}
    def choose(which, what): click(*centre(f".cb-ps-choice-{which} button[aria-label^='{LABEL.get(what) or ('Round cap' if which == 'cap' else 'Round corner')}']"))
    def stage_free(): # the panel out of the way of the test drawings
        b = rect(".cb-stroke-panel > header"); drag((b[0]+60, b[1]+20), (at(960, 0)[0]-60, b[1]+20) if False else (b[0]+60+(at(640, 0)[0]-b[0]), b[1]+20+(at(0, 300)[1]-b[1])))

    # 1. the panel
    clear(); check("alt+S opens Stroke", opened()); stage_free(); b = rect(".cb-stroke-panel"); shot("stroke-panel", (b[0]-23.66*1.4646, b[1]-30.3*1.4646, 284.62*1.4646, 281.79*1.4646))
    check("no Round edge", js("!document.querySelector('.cb-stroke-panel').textContent.includes('Round edge') && !document.querySelector('.cb-stroke-panel input')"))
    check("starts flat and sharp", (lit("cap") or "").startswith("Flat") and (lit("corner") or "").startswith("Sharp"), (lit("cap"), lit("corner")))
    # 2. cap (end at x 250, half the weight 30)
    pick(400, 150); opened()
    check("flat: stops at its end", not dark(240, 162) and dark(262, 166))
    choose("cap", "round"); o = saved()["S1"]; check("round cap saved", o["strokeCap"] == "round" and lit("cap") == "Round cap"); clear(); check("round: past the end, no corners", dark(228, 150) and not dark(224, 126)); shot("cap-round")
    pick(400, 150); choose("cap", "square"); check("square cap saved", saved()["S1"]["strokeCap"] == "square"); clear(); check("square: past the end, with corners", dark(225, 128) and not dark(212, 150)); shot("cap-square")
    pick(400, 150); undo(); time.sleep(.4); check("undo: one step, the panel follows", saved()["S1"]["strokeCap"] == "round" and lit("cap") == "Round cap", lit("cap")); undo(); time.sleep(.4); check("undo again", saved()["S1"]["strokeCap"] == "butt" and (lit("cap") or "").startswith("Flat"))
    # 3. corner (the corner of C1 is at 250, 300)
    pick(250, 420); check("sharp corner", dark(224, 274))
    choose("corner", "round"); check("round corner saved", saved()["C1"]["strokeJoin"] == "round"); clear(); check("round corner", not dark(224, 274) and dark(232, 282)); shot("corner-round")
    pick(250, 420); choose("corner", "bevel"); check("cut-off corner saved", saved()["C1"]["strokeJoin"] == "bevel"); clear(); check("cut-off corner", not dark(231, 281) and dark(240, 290)); shot("corner-bevel"); pick(250, 420); undo(); undo(); check("corner: undone", saved()["C1"]["strokeJoin"] == "miter")
    # 4. pointed strokes: T1 points at 250, is blunt at 550; K1's corner is at 200, 800 (25 half)
    pick(460, 650); check("pointed: flat blunt end", dark(540, 664) and not dark(560, 664)); choose("cap", "square"); clear(); check("pointed: square blunt end", dark(574, 672)); check("pointed: the point stays", not dark(242, 650)); shot("taper-square")
    pick(460, 650); choose("cap", "round"); clear(); check("pointed: round blunt end", dark(572, 650) and not dark(576, 626)); shot("taper-round")
    pick(200, 870); time.sleep(.3); check("pointed: sharp corner", dark(179, 779)); choose("corner", "bevel"); clear(); check("pointed: cut-off corner", not dark(181, 781) and dark(193, 793)); pick(200, 870); choose("corner", "round"); clear(); check("pointed: round corner", not dark(179, 779) and dark(185, 785)); shot("taper-corners")
    # 5. dashes: D1 from 1300, dash 60, gap 90, half 15
    pick(1320, 750); choose("cap", "square"); clear(); check("dashes: each one squared", dark(1370, 750) and dark(1440, 762) and not dark(1400, 750)); pick(1320, 750); choose("cap", "butt"); clear(); check("dashes: each one flat", not dark(1370, 750))
    # 6. older drawings
    pick(1500, 150); check("older, Round edge 0: shown as flat", (lit("cap") or "").startswith("Flat") and (lit("corner") or "").startswith("Sharp"), (lit("cap"), lit("corner")))
    pick(1500, 300); check("older, Round edge 25: no cap lit, unchanged", lit("cap") is None and saved()["O2"] == o0["O2"], lit("cap")); choose("cap", "round"); o = saved()["O2"]; check("picking a cap replaces the Round edge", o.get("strokeCap") == "round" and o.get("strokeRound") is None); undo(); check("undo brings it back", saved()["O2"].get("strokeRound") == 25)
    pick(1450, 450); check("older pointed line: round corner shown", lit("corner") == "Round corner", lit("corner"))
    check("older drawings only looked at are unchanged", all(saved()[k] == o0[k] for k in ("O1", "O3", "B1")))
    pick(1500, 600); check("brush line: Cap and Corner greyed", js("[...document.querySelectorAll('.cb-ps-choice button')].every(b=>b.disabled)")); shot("brush")
    # 7. several at once; stroke shape keeps the cap
    pick(400, 150, (250, 420)); choose("cap", "round"); o = saved(); check("two at once", o["S1"]["strokeCap"] == "round" and o["C1"]["strokeCap"] == "round"); undo(); o = saved(); check("two: one undo", o["S1"]["strokeCap"] == "butt" and o["C1"]["strokeCap"] == "butt")
    pick(400, 150); choose("cap", "round"); click(*centre(".cb-ps-list .cb-ps-tile:nth-child(4)")); o = saved()["S1"]; check("another stroke keeps the cap", o["strokeProfile"] == "taperEnd" and o["strokeCap"] == "round" and o.get("strokeRound") is None, o.get("strokeRound")); check("the tile in use is outlined", js("document.querySelector('.cb-ps-tile:nth-child(4)').getAttribute('aria-selected')") == "true"); undo(); undo()
    # 8. new drawings take the panel's
    clear(); pick(400, 150); choose("cap", "butt"); choose("corner", "miter"); clear(); before = set(saved()); key("m"); time.sleep(.5); shot("rect-tool"); drag(at(1350, 900), at(1500, 1000)); shot("rect-after"); o = saved(); new = [k for k in o if k not in before]; check("new rectangle: sharp and flat", len(new) == 1 and o[new[0]]["strokeJoin"] == "miter" and o[new[0]]["strokeCap"] == "butt" and "strokeRound" not in o[new[0]], new); undo()
    clear(); opened(); choose("cap", "square"); choose("corner", "bevel"); key("n"); drag(at(1150, 900), at(1300, 960)); time.sleep(.4); o = saved(); new = [k for k in o if k not in before]; check("new pencil line: as set with nothing selected", len(new) == 1 and o[new[0]]["strokeJoin"] == "bevel" and o[new[0]]["strokeCap"] == "square", [(o[k].get("strokeCap"), o[k].get("strokeJoin")) for k in new]); undo()
    # 9. Expand
    clear(); pick(400, 150); choose("cap", "square"); key("e", "meta"); time.sleep(.6); check("Expand dialog", has(".cb-expand-dialog")); key("Enter"); time.sleep(.6); o = saved(); made = [x for x in o.values() if x["type"] == "drawing" and x["id"] not in o0 or x["id"] == "S1" and x.get("strokeColor") in (None, "none")]; xs = [a["x"]*1 + m["x"] for m in made for p in m["paths"] for a in p["anchors"]]; check("Expand keeps the square ends", xs and near(min(xs), 220, 1.5) and near(max(xs), 580, 1.5), (min(xs or [0]), max(xs or [0]))); undo(); undo()
    # 10. the options behind the menu
    opened(); click(*centre(".cb-ps-menu-button")); click(*centre(".cb-ps-showcard-head")); time.sleep(.4); check("Show options", has(".cb-ps-weight-input")); b = rect(".cb-stroke-panel"); shot("stroke-expanded", (b[0]-30, b[1]-30, b[2]+60, b[3]+60)); click(*centre(".cb-ps-menu-button")); click(*centre(".cb-ps-showcard-head"))
    # 11. a new line inside a character
    cid = char["id"]; clear(); choose("cap", "square"); choose("corner", "bevel"); key("s", "alt"); time.sleep(.3); key("v"); click(*at(960, 560), count=2)
    for _ in range(60):
        if js("!!document.querySelector('[data-testid=native-timeline-host] *')"): break
        time.sleep(.5)
    time.sleep(7); click(*js("(()=>{const e=[...document.querySelectorAll('[data-testid=native-timeline-host] *')].find(x=>!x.children.length&&x.textContent.trim()==='Symbol_3').getBoundingClientRect();return [e.left+20,e.top+e.height/2]})()")); key("\\"); time.sleep(.5); shot("pose-tool"); drag(at(1120, 300), at(1230, 360)); time.sleep(1); print("notice:", notice()); s_ = json.dumps(saved()[cid].get("nativePose") or {}); check("inside a character: a new line takes them", '"caps": "square"' in s_ and '"joints": "bevel"' in s_, len(s_)); shot("pose-line"); key("z", "meta"); time.sleep(1); saved()
    check("no page errors", not errors, "; ".join(errors[:3])); cmd("Page.navigate", url="about:blank"); time.sleep(2)
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
