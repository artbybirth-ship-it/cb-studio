"""Pictures dropped on the canvas from the computer, live on the scratch project: real file drops in headless Chrome.
usage: python3 drop_picture_live_test.py <out dir> <project backup json> <folder of test pictures>   (the scene is put back at the end)"""
import base64, io, json, math, subprocess, sys, time, urllib.request, websocket
from PIL import Image
D, BACKUP, PICS = sys.argv[1:4]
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

    ed = json.loads(json.dumps(scene["editor_data"]))
    char = next(o for o in ed["objects"] if o["type"] == "character"); char.update(x=960, y=600); cid = char["id"]
    BASE = {cid, "D1", "D2"}
    ed["objects"] = [char, drawing("D1", 300, 250, 240, 140), drawing("D2", 600, 250, 100, 100, locked=True)]
    patch(ed)
    cmd("Runtime.enable"); cmd("Page.enable"); cmd("DOM.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(15)
    check("editor open", has(".cb-stage-world")); check("seeded", set(saved()) == BASE)
    def drop(x, y, *names, wait=2.5):
        data = {"items": [], "files": [f"{PICS}/{n}" for n in names], "dragOperationsMask": 1}
        for t in ("dragEnter", "dragOver", "dragOver", "drop"): cmd("Input.dispatchDragEvent", type=t, x=x, y=y, data=data); time.sleep(.15)
        time.sleep(wait)
    new = lambda: {k: o for k, o in saved().items() if k not in BASE}
    def one():
        n_ = new(); return list(n_.values())[0] if len(n_) == 1 else {}
    def wipe():
        for _ in range(6):
            if not new(): return
            undo()
    nothing = lambda: click(*at(1880, 1060))
    tool = lambda: js("(()=>{const b=document.querySelector('.cb-control-bar');return b&&b.getAttribute('aria-label')})()")
    def colour(x, y):
        im = Image.open(io.BytesIO(base64.b64decode(cmd("Page.captureScreenshot", format="png")["data"]))).convert("RGB"); p = at(x, y); k = im.width / js("innerWidth"); return im.getpixel((round(p[0]*k), round(p[1]*k)))
    like = lambda c, want: max(abs(a-b) for a, b in zip(c, want)) < 45
    said = lambda: js("[...document.querySelectorAll('[class*=notice]')].map(e=>e.textContent).join(' | ')") or ""
    dialog = lambda: js("document.querySelector('.cb-large-picture')?.innerText") or ""
    def press(word): r = js(f"(()=>{{const b=[...document.querySelectorAll('.cb-large-picture .cb-cp-foot button')].find(b=>b.textContent==={json.dumps(word)}).getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]}})()"); click(*r)

    # 1. one PNG, nothing selected, another tool active
    bg = colour(1500, 300); key("p"); nothing(); key("Escape"); key("Escape"); key("p")
    drop(*at(1500, 300), "red.png"); o = one()
    check("PNG placed, its middle where it was dropped", near(o.get("x"), 1500, 2) and near(o.get("y"), 300, 2), (o.get("x"), o.get("y")))
    check("real size", o.get("scale") == 1 and o.get("sourceWidth") == 400 and o.get("sourceHeight") == 200)
    check("drawn", like(colour(1400, 300), (230, 30, 40)), colour(1400, 300)); check("see-through corner", like(colour(1306, 206), bg), (colour(1306, 206), bg)); shot("png")
    check("still the editor", js("location.pathname").startswith("/editor/")); drag(at(1400, 300), at(1400, 400)); check("selected with V: a drag moves it", near(one().get("y"), 400, 4), one().get("y"))
    undo(); check("undo the move", near(one().get("y"), 300, 2)); undo(); check("one undo removes it", not new())
    # 2. zoomed and panned
    p = at(1500, 300); key("v"); mouse("mouseMoved", *p)
    for _ in range(4): cmd("Input.dispatchMouseEvent", type="mouseWheel", x=p[0], y=p[1], deltaX=0, deltaY=-240, modifiers=4); time.sleep(.2)
    z = rect(".cb-stage-world")[2]; spot = (p[0]-60, p[1]+50); w = rect(".cb-stage-world"); want = ((spot[0]-w[0])*1920/w[2], (spot[1]-w[1])*1080/w[3])
    drop(*spot, "green.jpg"); o = one(); check("zoomed: where it was dropped", near(o.get("x"), want[0], 2) and near(o.get("y"), want[1], 2), (z, want, o.get("x"), o.get("y"))); undo()
    for k in ("0",): key(k, "meta")
    time.sleep(1); print("stage width now", rect(".cb-stage-world")[2])
    # 3. bigger than the canvas
    drop(*at(960, 540), "blue big.jpg"); o = one(); check("bigger than the canvas: shrunk to fit", near(o.get("scale"), .5, .001), o.get("scale")); wipe()
    # 4. layers
    nothing(); click(*at(300, 250)); drop(*at(400, 700), "red.png"); o = one(); check("on the selected drawing's layer", o.get("layer") == "LD1", o.get("layer")); undo(); check("undone", not new())
    nothing(); click(*at(960, 560)); drop(*at(400, 700), "red.png"); o = one(); s_ = saved(); check("a character selected: a new layer", o.get("layer") not in (None, "LD1", "LD2", s_[cid].get("layer"), cid), o.get("layer")); wipe()
    nothing(); click(*at(600, 250)); drop(*at(400, 700), "red.png"); o = one(); check("a locked layer: not on it", o and o.get("layer") != "LD2", o.get("layer")); wipe()
    # 5. several, with bad ones among them
    nothing(); drop(*at(1300, 300), "red.png", "art.psd", "green.jpg", "star.svg"); m = said(); n_ = list(new().values())
    check("several: the pictures come in", sorted(o["name"] for o in n_) == ["green.jpg", "red.png", "star.svg"], [o["name"] for o in n_])
    check("offset", all(near(a, b, 2) for a, b in zip(sorted(o["x"] for o in n_), (1300, 1320, 1340))), [o["x"] for o in n_]); check("one layer", len({o.get("layer") for o in n_}) == 1)
    shot("several"); drag(at(1300, 300), at(1300, 400)); check("all selected: they move together", sorted(round(o["y"]/5) for o in new().values()) == [80, 84, 88], [o["y"] for o in new().values()]); undo(); undo(); check("one undo removes them all", not new())
    drop(*at(1300, 300), "art.psd", wait=.6); check("a PSD: told, nothing added", "art.psd" in said() and not new(), said())
    drop(*at(1300, 300), "broken.png", wait=1); check("a broken PNG: told, nothing added", "broken.png" in said() and not new(), said())
    # 6. size limit
    drop(*at(1300, 300), "Huge.png", wait=.8); check("over 200 MB: told, no dialog", "240 MB" in said() and "200 MB" in said() and not dialog(), said()); shot("huge"); check("not added", not new())
    drop(*at(1300, 300), "Forest.png", wait=1); t = dialog(); check("over 50 MB: asked first", "Forest.png" in t and "58.5 MB" in t and "50 MB" in t and "200 MB" in t, t); shot("dialog")
    press("Cancel"); time.sleep(2); check("Cancel: closed, nothing added", not dialog() and not new())
    drop(*at(1300, 300), "Forest.png", "red.png", wait=1); key("Escape"); time.sleep(2); check("Escape: only the small one", [o["name"] for o in new().values()] == ["red.png"], list(new())); wipe()
    nothing(); click(*at(300, 250)); drop(*at(1300, 300), "Forest.png", wait=1); js("document.activeElement.blur()"); key("Delete"); key("p"); check("keys don't reach the editor behind the dialog", bool(dialog()) and "D1" in saved()); key("Escape"); check("Escape with no focus", not dialog() and not new())
    nothing(); drop(*at(1300, 300), "Forest.png", wait=1); press("Import"); time.sleep(8); o = one(); check("Import: added", o.get("name") == "Forest.png", o.get("name")); shot("forest"); wipe()
    # 7. dropped elsewhere
    t = rect(".cb-timeline-toolbar.cb-head"); drop(t[0]+t[2]/2, t[1]+120, "red.png", wait=2); check("on the timeline: nothing, the project stays", js("location.pathname").startswith("/editor/") and has(".cb-stage-world") and not new())
    # 8. kept after a reload, and exported
    nothing(); drop(*at(1500, 300), "red.png"); drop(*at(1500, 600), "star.svg"); check("two in the scene", len(new()) == 2); time.sleep(2)
    cmd("Page.reload"); time.sleep(14); check("after a reload", len(new()) == 2 and like(colour(1400, 300), (230, 30, 40)) and like(colour(1500, 600), (255, 0, 255)), (colour(1400, 300), colour(1500, 600)))
    def api(path, body=None):
        r = urllib.request.Request("http://localhost:3000/api" + path, data=json.dumps(body).encode() if body is not None else None, headers={"Content-Type": "application/json"}); return json.load(urllib.request.urlopen(r))
    for fmt, body in (("png", {"format": "png", "time": .5, "scene": scene["id"]}), ("mp4", {"format": "mp4"})):
        job = api(f"/projects/{PROJECT}/render", body)
        for _ in range(150):
            job = api(f"/renders/{job['id']}")
            if job["status"] not in ("queued", "running"): break
            time.sleep(2)
        url = job.get("output_url") or job.get("url") or job.get("file_url") or ""; out = f"{D}/export.{fmt}"
        check(f"{fmt} export finished", job["status"] in ("done", "completed", "complete", "succeeded") and url, {k: job.get(k) for k in ("status", "error")} if not url else url)
        if not url: print(job); continue
        open(out, "wb").write(urllib.request.urlopen("http://localhost:3000" + url if url.startswith("/") else url).read())
        if fmt == "mp4":
            subprocess.run(["docker", "cp", out, "characterbazaarstudio_mvp_v112-worker-1:/tmp/drop.mp4"], check=True, capture_output=True); subprocess.run(["docker", "exec", "characterbazaarstudio_mvp_v112-worker-1", "ffmpeg", "-y", "-ss", "0.5", "-i", "/tmp/drop.mp4", "-frames:v", "1", "/tmp/drop.png"], check=True, capture_output=True); out = f"{D}/export-mp4.png"; subprocess.run(["docker", "cp", "characterbazaarstudio_mvp_v112-worker-1:/tmp/drop.png", out], check=True, capture_output=True)
        im = Image.open(out).convert("RGB"); k = im.width/1920; g = lambda x, y: im.getpixel((round(x*k), round(y*k))); check(f"{fmt}: the pictures are in it", like(g(1400, 300), (230, 30, 40)) and like(g(1500, 600), (255, 0, 255)), (g(1400, 300), g(1500, 600), g(1306, 206)))
    ids = list(new())
    # 9. inside a pose
    key("v"); nothing(); c0 = saved()[cid]; click(*at(960, 560), count=2)
    for _ in range(60):
        if js("!!document.querySelector('[data-testid=native-timeline-host] *')"): break
        time.sleep(.5)
    time.sleep(7); view = lambda: js("document.querySelector('[data-testid=native-editor]')?.dataset.picked") or ""
    drop(*at(960, 300), "green.jpg", wait=4); shot("pose-jpg"); p = json.loads(view() or "{}"); check("pose: added and picked", bool(p), p); check("pose: the JPG is where it was dropped", like(colour(1000, 340), (20, 160, 60)) and like(colour(920, 260), (20, 160, 60)), colour(1000, 340))
    check("pose: its size as on the canvas", like(colour(960-130, 300), (20, 160, 60)) and not like(colour(960-165, 300), (20, 160, 60)) and like(colour(960, 300-130), (20, 160, 60)), (colour(830, 300), colour(795, 300)))
    s_ = saved(); check("pose: saved in the pose, not as a scene layer", s_[cid].get("nativePose") != c0.get("nativePose") and set(s_) == BASE | set(ids)); undo(); time.sleep(.5); check("pose: one undo", not like(colour(1000, 340), (20, 160, 60)), colour(1000, 340))
    drop(*at(500, 800), "green.jpg", "star.svg", wait=5); shot("pose-two"); p = json.loads(view() or "{}"); check("pose: two, both picked", p.get("count") == 2, p); check("pose: the SVG on top, offset", like(colour(540, 840), (255, 0, 255)) and like(colour(400, 800), (20, 160, 60)), (colour(520, 820), colour(400, 800)))
    check("pose: the SVG's size", like(colour(520+50, 820), (255, 0, 255)) and not like(colour(520+68, 820), (255, 0, 255))); undo(); time.sleep(.6); check("pose: one undo for both", not like(colour(400, 800), (20, 160, 60)))
    drop(*at(500, 800), "art.psd", wait=.6); check("pose: a PSD is told", "art.psd" in said(), said())
    drop(*at(500, 800), "Forest.png", wait=1); check("pose: over 50 MB asks", "Forest.png" in dialog()); key("Escape"); time.sleep(1); check("pose: Escape closes only the dialog", not dialog() and has("[data-testid=native-editor]")); check("pose: Escape adds nothing", not dialog() and not (saved()[cid].get("nativePose") or {}) or saved()[cid].get("nativePose") == c0.get("nativePose"))
    check("no page errors", not errors, "; ".join(errors[:3])); cmd("Page.navigate", url="about:blank"); time.sleep(2)
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
