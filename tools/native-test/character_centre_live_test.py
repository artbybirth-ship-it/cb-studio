"""A character from the library, dragged or clicked: its artwork in the middle of the canvas. Live on the scratch project in headless Chrome.
usage: python3 character_centre_live_test.py <out dir> <project backup json>   (the scene is put back at the end)"""
import base64, io, json, math, subprocess, sys, time, urllib.request, websocket
from PIL import Image
D, BACKUP = sys.argv[1:3]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9591
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-drop", "--window-size=1900,1060", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

    lib = json.load(urllib.request.urlopen("http://localhost:3000/api/assets/character-library"))["characters"]
    ed = json.loads(json.dumps(scene["editor_data"])); ed["objects"] = []; patch(ed)
    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(15)
    check("editor open, empty scene", has(".cb-stage-world") and not saved())
    def carry(x, y, c, act):
        data = {"items": [{"mimeType": "application/x-cb-reference-character", "data": json.dumps({"characterId": c["id"], "actionId": act["id"]})}], "dragOperationsMask": 1}
        for t in ("dragEnter", "dragOver", "dragOver", "drop"): cmd("Input.dispatchDragEvent", type=t, x=x, y=y, data=data); time.sleep(.15)
    def settled(wait=25): # the one character, once it has been painted and stopped moving
        seen = None
        for _ in range(wait):
            time.sleep(1); o = list(saved().values())
            if len(o) == 1 and seen == (o[0]["x"], o[0]["y"]): return o[0]
            seen = (o[0]["x"], o[0]["y"]) if len(o) == 1 else None
    GRID = {"fill": None}
    def gaps(): # the empty space around the ink on the canvas, in canvas px, from the screen itself (nothing selected)
        key("v"); w = rect(".cb-stage-world"); click(w[0]+w[2]-8, w[1]+w[3]-8); time.sleep(.8); im = Image.open(io.BytesIO(base64.b64decode(cmd("Page.captureScreenshot", format="png")["data"]))).convert("L"); k = im.width/js("innerWidth")
        q = im.crop((round(w[0]*k)+4, round(w[1]*k)+4, round((w[0]+w[2])*k)-4, round((w[1]+w[3])*k)-4)); bb = q.point(lambda v: 255 if v < 235 else 0).getbbox()
        if not bb: return None
        f = 1920/(w[2]*k); return [round(v*f, 1) for v in (bb[0], q.width-bb[2], bb[1], q.height-bb[3])]
    even = lambda g, tol=4: bool(g) and abs(g[0]-g[1]) <= tol and abs(g[2]-g[3]) <= tol
    def clear():
        for _ in range(4):
            if not saved(): return True
            undo()
        return not saved()
    byname = lambda n: next(c for c in lib if c["name"].startswith(n))
    sardar, raj, murali = byname("Sardar"), byname("Rajkumar"), byname("Murali")
    # 1. dropped in different places
    for name, p in (("top left", (60, 60)), ("bottom right", (1860, 1020)), ("middle", (960, 540))):
        carry(*at(*p), sardar, sardar["actions"][0]); o = settled(); g = gaps(); check(f"dropped {name}: centred (left, right, top, bottom)", even(g), (g, o and (o["x"], o["y"]))); undo(); check("one undo removes it", not saved())
    # 2. every pose of two characters, some of Murali's (its artwork is not in the middle of its box in several)
    for c, acts in ((sardar, sardar["actions"]), (raj, raj["actions"]), (murali, murali["actions"][-4:])):
        for act in acts:
            carry(*at(300, 300), c, act); o = settled(); time.sleep(1.5); g = gaps(); check(f"{c['name']} {act['actionName']}: centred", even(g), (g, o and (round(o["x"], 1), round(o["y"], 1)))); clear()
    # 3. zoomed in, dropped on a corner; then looked at unzoomed
    p = at(1500, 300); mouse("mouseMoved", *p)
    for _ in range(4): cmd("Input.dispatchMouseEvent", type="mouseWheel", x=p[0], y=p[1], deltaX=0, deltaY=-240, modifiers=4); time.sleep(.2)
    z = rect(".cb-stage-world")[2]; carry(*p, raj, raj["actions"][1]); o = settled(); key("0", "meta"); time.sleep(1.5); g = gaps(); check("dropped while zoomed in: centred", even(g), (z, g)); shot("centred")
    # 4. moved, saved, reloaded: it stays where it was put
    click(*at(1880, 1060)); time.sleep(1); drag(at(960, 540), at(1260, 540)); m = list(saved().values())[0]; time.sleep(2); m2 = list(saved().values())[0]; check("moved away: it stays there", m["x"] > 1200 and m["x"] == m2["x"], (m["x"], m2["x"]))
    cmd("Page.reload"); time.sleep(14); check("and after a reload", list(saved().values())[0]["x"] == m["x"]); ed["objects"] = []
    # 5. clicked in the library: the same place
    cmd("Page.navigate", url="about:blank"); time.sleep(2); patch(ed); cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14)
    js("[...document.querySelectorAll('aside.cb-library-panel button')].find(b=>/^\\s*Characters/.test(b.textContent)||b.getAttribute('aria-label')==='Characters')?.click()"); time.sleep(3)
    js("[...document.querySelectorAll('.cb-character-tool')].find(b=>/My/i.test(b.textContent))?.click()"); time.sleep(2); js("[...document.querySelectorAll('.cb-character-card')].find(b=>/Rajkumar/.test(b.textContent))?.click()"); time.sleep(3)
    r = js("(()=>{const b=[...document.querySelectorAll('.cb-visual-card[draggable=true]')][1];b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); click(*r); o = settled(); time.sleep(1); g = gaps(); check("clicked: centred", even(g), (g, o and (o["x"], o["y"]))); undo(); check("clicked: one undo removes it", not saved())
    r = js("(()=>{const b=[...document.querySelectorAll('.cb-visual-card[draggable=true]')][1];const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    t = at(200, 900); mouse("mouseMoved", *r); mouse("mousePressed", *r, button="left", clickCount=1)
    for i in range(1, 25): mouse("mouseMoved", r[0]+(t[0]-r[0])*i/24, r[1]+(t[1]-r[1])*i/24, button="left", buttons=1); time.sleep(.03)
    mouse("mouseReleased", *t, button="left", clickCount=1); o = settled(); time.sleep(1); g = gaps(); check("a real drag from the card: centred", even(g), g); shot("dragged")
    check("no page errors", not errors, "; ".join(errors[:3])); cmd("Page.navigate", url="about:blank"); time.sleep(2)
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
