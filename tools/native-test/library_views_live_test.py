"""The Library (⌘L): a part picked in a pose is ticked, the preview plays, list and grid views, live on the scratch project with a real mouse and keys in headless Chrome.
usage: python3 library_views_live_test.py <out dir> <scene backup json>   (the scene is put back from the backup at the end)"""
import base64, json, math, subprocess, sys, time, urllib.request, websocket
D, BACKUP = sys.argv[1], sys.argv[2]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9591
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-lv", "--window-size=1900,1060", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

    cid = char["id"]
    on = lambda: js("[...document.querySelectorAll('.cb-lib-row.on')].map(r=>r.dataset.libId)")
    seen = lambda: js("(()=>{const r=document.querySelector('.cb-lib-row.on'),l=document.querySelector('.cb-lib-list');if(!r)return false;const a=r.getBoundingClientRect(),b=l.getBoundingClientRect();return a.top>=b.top-2&&a.bottom<=b.bottom+2})()")
    note = lambda: js("document.querySelector('.cb-lib-stage-note')?.textContent")
    frame = lambda: js("document.querySelector('.cb-lib-stage canvas')?.dataset.frame||'0'")
    ink = lambda: js("(()=>{const c=document.querySelector('.cb-lib-stage canvas');if(!c)return 0;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>8)n++;return n/(c.width*c.height)})()")
    H_ = "[data-testid=handle-rotate-nw]"
    def pose():
        # After a reload the editor opens the pose it was in by itself.
        if not js("!!document.querySelector('[data-testid=native-timeline-host] *')"): key("v"); click(*at(1850, 1050)); click(*at(960, 560), count=2)
        for _ in range(60):
            if js("!!document.querySelector('[data-testid=native-timeline-host] *')"): break
            time.sleep(.5)
        time.sleep(7)
    # 1. the scene's Library
    key("v"); click(*at(1850, 1050)); key("l", "meta"); time.sleep(1.5); check("⌘L opens the Library", has(".cb-symbol-library")); check("the preview, empty", note() == "Pick a symbol to see it here", note()); shot("scene-library")
    check("Play is off with nothing picked", js("document.querySelector('.cb-lib-play').disabled"))
    key("l", "meta"); time.sleep(.5)
    # 2. inside a pose: a part picked before the Library opens
    c0 = saved()[cid]; pose(); click(*at(960, 560)); time.sleep(.6); check("a part is picked", has(H_)); key("l", "meta"); time.sleep(1.5)
    first = on(); check("opened with a part picked: its symbol is ticked", len(first or []) == 1, first); check("and scrolled to", seen()); check("the preview shows it", ink() > .02, (ink(), note())); shot("picked-one")
    g = rect(".cb-symbol-library"); print("panel", g, note())
    # the panel out of the way
    drag((g[0]+120, g[1]+18), (at(1300, 0)[0]+120, at(0, 40)[1]+18))
    g2 = rect(".cb-symbol-library"); check("the title bar moves the panel as far as the mouse", near(g2[0], at(1300, 0)[0], 2) and near(g2[1], at(0, 40)[1], 2), g2)
    # 3. other parts
    got = {}
    for p in ((960, 900), (880, 620), (1040, 620), (960, 330), (960, 480), (930, 1000)):
        click(*at(*p)); time.sleep(.6)
        if has(H_):
            t = on(); k = js("document.querySelector('.cb-lib-stage canvas')?.dataset.kind"); got[p] = (t, k, note()); print(p, got[p])
            if not seen() or len(t) != 1: check(f"part at {p} ticked and in sight", False, t)
    check("several different parts, each ticked and scrolled to", len({tuple(v[0]) for v in got.values()}) >= 3, len(got))
    # the timeline's own name for the picked part says the same symbol
    # 4. play
    moving = next((p for p, v in got.items() if v[1] in ("pose", "self")), None); check("a part that moves", moving is not None)
    click(*at(*moving)); time.sleep(.6); click(*centre(".cb-lib-play")); time.sleep(.6); a = frame(); time.sleep(.5); b = frame(); check("Play: the frames run", a != b, (a, b)); shot("playing"); check("the pose itself does not play", js("document.querySelector('.cb-head-play').getAttribute('aria-label')") == "Play")
    other = next((p for p, v in got.items() if p != moving and v[1] in ("pose", "self")), None)
    if other: click(*at(*other)); time.sleep(.8); a = frame(); time.sleep(.5); check("it goes on playing with the next part", frame() != a); shot("playing-next")
    click(*centre(".cb-lib-play")); time.sleep(.3); a = frame(); time.sleep(.5); check("Stop", frame() == a)
    # 5. two parts
    ps = [p for p in got][:2]; click(*at(*ps[0])); click(*at(*ps[1]), "shift"); time.sleep(.6); want = {t for p in ps for t in got[p][0]}; check("two parts: both ticked", set(on() or []) == want, on())
    # 6. a pick in the Library is left alone
    r = js("(()=>{const r=[...document.querySelectorAll('.cb-lib-row:not(.on)')].find(r=>{const a=r.getBoundingClientRect(),b=document.querySelector('.cb-lib-list').getBoundingClientRect();return a.top>=b.top&&a.bottom<=b.bottom});if(!r)return null;const b=r.querySelector('.cb-lib-thumb').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2,r.dataset.libId]})()")
    if r: click(r[0], r[1]); time.sleep(.5); check("a click in the Library picks there", on() == [r[2]], on())
    click(*at(*ps[0])); time.sleep(.6); check("a press on a part that is still picked: back to it in the Library", set(on() or []) == want and seen(), on())
    click(*at(1850, 1050)); time.sleep(.5); check("nothing picked on the stage: the Library keeps its place", has(".cb-lib-row.on"))
    # 7. grid and list, sizes
    tw = lambda: rect(".cb-lib-row.on .cb-lib-thumb")[2]
    click(*at(*ps[0])); time.sleep(.6); check("one part again", on() == got[ps[0]][0], on()); t0 = tw(); check("list thumbnails start as before", near(t0, 39), t0)
    sl = rect(".cb-lib-views input"); drag((sl[0]+sl[2]*(39-24)/116+1, sl[1]+sl[3]/2), (sl[0]+sl[2]*.9, sl[1]+sl[3]/2)); time.sleep(.6); check("list: the slider makes them bigger", near(tw(), 95, 1), tw()); check("with room for the name", js("(()=>{const e=document.querySelector('.cb-lib-row.on .cb-lib-name');return e.scrollWidth<=e.clientWidth+1})()"), js("[...document.querySelectorAll('.cb-lib-row.on .cb-lib-name')].map(e=>[e.scrollWidth,e.clientWidth])")); shot("list-big")
    click(*centre("[aria-label='Grid view']")); time.sleep(.8); check("Grid view", has(".cb-lib-list.grid .cb-lib-grid") and js("(()=>{const r=[...document.querySelectorAll('.cb-lib-grid')].find(g=>g.children.length>2);if(!r)return false;const a=r.children[0].getBoundingClientRect(),b=r.children[1].getBoundingClientRect();return Math.abs(a.top-b.top)<2&&b.left>a.left+20})()")); g1 = tw(); check("grid has its own size", near(g1, 92), g1); shot("grid")
    sl = rect(".cb-lib-views input"); drag((sl[0]+sl[2]*(92-56)/164+1, sl[1]+sl[3]/2), (sl[0]+sl[2]*.85, sl[1]+sl[3]/2)); time.sleep(.8); check("grid: bigger", tw() > 150, tw()); shot("grid-big")
    check("still in sight after the change of view and size", seen()); check("tiles can be dragged", js("document.querySelector('.cb-lib-list.grid .cb-lib-row').draggable"))
    click(*at(*ps[1])); time.sleep(.6); check("grid: the picked part is ticked and in sight", on() == got[ps[1]][0] and seen(), on())
    # 8. rename from here
    idn = on()[0]; c = centre(".cb-lib-row.on .cb-lib-name"); click(*c, count=2); time.sleep(.4); check("double-click the name: rename", has(".cb-lib-rename")); key("a", "meta"); typed("testpart"); key("Enter"); time.sleep(1); t = on(); check("renamed, and still ticked", len(t or []) == 1 and t[0].endswith("testpart"), t); shot("renamed"); time.sleep(.5); key("z", "meta"); time.sleep(1.2); check("undo: the old name, ticked again", on() == [idn], on())
    # 9. remembered
    v = js("localStorage.getItem('cb-library-view')"); check("view and sizes remembered", '"view":"grid"' in v, v); cmd("Page.reload"); time.sleep(14); pose(); click(*at(*ps[0])); time.sleep(.6); key("l", "meta") if not has(".cb-symbol-library") else None; time.sleep(1.5); shot("reload"); print("after reload", has(H_), on(), note()); check("after a reload: still the grid, same size", has(".cb-lib-list.grid") and tw() > 150, has(".cb-lib-list.grid")); click(*centre("[aria-label='List view']")); time.sleep(.5); check("back to the list", not has(".cb-lib-list.grid"))
    check("nothing in the pose changed", saved()[cid].get("nativePose") == c0.get("nativePose"))
    # 9b. a part inside a part
    click(*at(960, 560), count=2); time.sleep(2); click(*at(1850, 1050)); click(*at(960, 480)); time.sleep(.8); check("inside Symbol 9, a plain drawing: nothing ticked, and it says so", not on() and note() == "The part picked is a drawing, not a symbol", (on(), note())); shot("drawing"); click(*at(960, 330)); time.sleep(.8); check("inside Symbol 9: its part is ticked", on() and on() != ["Symbol 9"] and seen(), on()); shot("nested"); check("still nothing changed", saved()[cid].get("nativePose") == c0.get("nativePose"))
    # 10. the character's library seen from the scene
    for _ in range(5): key("Escape"); time.sleep(.4)
    time.sleep(1); key("v"); click(*at(1850, 1050)); click(*at(960, 560)); time.sleep(4); shot("scene-character"); rows = js("[...document.querySelectorAll('.cb-lib-row')].length"); r = js("(()=>{const r=document.querySelector('.cb-lib-row');if(!r)return null;const b=r.querySelector('.cb-lib-thumb').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()"); check("the scene's Library lists the character's poses", bool(r), rows)
    if r: click(*r); time.sleep(1); check("a pose shows in the preview", ink() > .02, note()); click(*centre(".cb-lib-play")); time.sleep(.6); a = frame(); time.sleep(.5); check("a pose plays there", frame() != a, (a, frame())); shot("scene-pose-playing")
    check("no page errors", not errors, "; ".join(errors[:3])); cmd("Page.navigate", url="about:blank"); time.sleep(2)
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
