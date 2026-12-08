"""A tap of Space plays and pauses (the scene, a pose); held it is the Hand tool; Enter opens the tools' dialogs. Live on the scratch project.
usage: python3 space_play_live_test.py <out dir> <scene backup json>   (the scene is put back from the backup at the end)"""
import base64, json, math, subprocess, sys, time, urllib.request, websocket
D, BACKUP = sys.argv[1], sys.argv[2]
PROJECT, PORT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", 9583
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile-space", "--window-size=1600,1000", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

    # Loop on, so playback does not end by itself (3.3 s) while it is checked.
    js("{ const k = 'cb-timeline-head'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), loop: true })); window.dispatchEvent(new Event(k)); }")
    LABEL = "document.querySelector('button.cb-head-play')?.getAttribute('aria-label')"
    playing = lambda: js(LABEL) == "Pause"
    dialogs = lambda: js("document.querySelectorAll('[role=dialog]').length")
    def space(t, *m): cmd("Input.dispatchKeyEvent", type=t, key=" ", code="Space", windowsVirtualKeyCode=32, modifiers=mods(*m), **({"text": " "} if t == "keyDown" and not m else {}))
    def tap(hold=.06, *m): space("keyDown", *m); time.sleep(hold); space("keyUp", *m); time.sleep(.35)
    def stop():
        if playing(): tap()
    blur = lambda: js("document.activeElement && document.activeElement.blur()")
    world = lambda: rect(".cb-stage-world")
    check("the Play button says Space", js("document.querySelector('button.cb-head-play').title") == "Play / Stop (Space)")

    def common(where):
        blur(); check(where + ": starts stopped", not playing())
        tap(); check(where + ": Space plays", playing()); time.sleep(.4)
        tap(); check(where + ": Space pauses", not playing())
        for tool in ("v", "a", "z", "m"):
            key(tool); key("Enter"); check(f"{where}: Enter with {tool} does not play", not playing())
            tap(); on = playing(); tap(); check(f"{where}: Space with {tool} plays and pauses", on and not playing())
        key("v")
        tap(.8); check(where + ": Space held long does not play", not playing())
        w = world(); space("keyDown"); time.sleep(.1); a = (hx, hy); mouse("mouseMoved", *a); mouse("mousePressed", *a, button="left", buttons=1, clickCount=1)
        for i in range(1, 5): mouse("mouseMoved", a[0] + 15*i, a[1], button="left", buttons=1)
        mouse("mouseReleased", a[0] + 60, a[1], button="left", clickCount=1); space("keyUp"); time.sleep(.5)
        check(where + ": quick Space-drag moves the canvas", near(world()[0] - w[0], 60, 2), world()[0] - w[0]); check(where + ": ...and does not play", not playing())
        for m in ("meta", "shift", "alt", "ctrl"): tap(.06, m); check(f"{where}: {m}+Space does not play", not playing())
        # The button clicked last keeps the focus.
        click(*centre("button.cb-head-play")); check(where + ": a click plays", playing())
        check(where + ": the button has the focus", js("document.activeElement.classList.contains('cb-head-play')"))
        tap(); check(where + ": Space then pauses once", not playing()); js("document.querySelector('button.cb-head-play').focus()")
        tap(); check(where + ": Space then plays once", playing()); tap(); js("document.querySelector('button.cb-head-play').focus()"); key("Enter"); check(where + ": Enter does not press it", not playing())
        # A mouse button held (a drag in progress).
        blur(); mouse("mousePressed", hx, hy, button="left", buttons=1, clickCount=1); tap(); mouse("mouseReleased", hx, hy, button="left", clickCount=1); time.sleep(.3); check(where + ": Space during a drag does not play", not playing())
    sh = rect(".studio-stage-host"); hx, hy = sh[0] + sh[2]*.12, sh[1] + sh[3]*.85
    key("v"); click(*at(1850, 1050)); common("scene")

    # Typing
    key("v"); click(*at(1850, 1050))
    js("(()=>{const i=document.createElement('input');i.id='zz-type';i.style.cssText='position:fixed;left:0;top:0;z-index:99999';document.body.appendChild(i);i.focus()})()")
    tap(); check("a space goes into a text box", js("document.querySelector('#zz-type').value") == " " and not playing()); js("document.querySelector('#zz-type').remove()")
    key("t"); click(*at(700, 100)); typed("a"); tap(); typed("b"); check("a space goes into text on the canvas", not playing()); key("Escape"); undo(); key("v"); click(*at(1850, 1050))
    o = saved(); extra = [v.get("text") for k, v in o.items() if k not in ids]; print("text left", extra)

    # Enter for the tools
    for kind, tool in (("scale", "s"), ("rotate", "r")):
        pick(300, 250); key(tool); key("Enter"); check(f"{tool} then Enter: the {kind} dialog", has(f".cb-td-{kind}") and not playing())
        tap(); blur(); tap(); check(f"{kind} dialog: Space does not play", not playing() and has(f".cb-td-{kind}")); key("Escape"); check("Escape closes it", not has(".cb-td-dialog"))
        key("Enter", "shift"); check(f"{tool} then Shift+Enter too", has(f".cb-td-{kind}")); key("Escape")
        tap(); check(f"{tool}: Space plays", playing()); tap()
    for tool, label in (("n", "Pencil Tool Options"), ("i", "Eyedropper Options")):
        key("v"); key(tool); key("Enter"); check(f"{tool} then Enter: {label}", has(f'[aria-label="{label}"]')); blur(); tap(); check(f"{label}: Space does not play", not playing()); key("Escape")
        if has(f'[aria-label="{label}"]'): js(f"document.querySelector('[aria-label=\"{label}\"]').focus()"); key("Escape")
        check(f"{label} closed", not has(f'[aria-label="{label}"]'))
    pick(300, 250); key("o"); key("Enter"); check("o then Enter: Reflect", has(".cb-td-reflect")); tap(); check("Reflect: Space does not play", not playing()); key("Escape")
    # Expand's Enter is its own with the Scale tool on.
    pick(300, 250); key("s"); key("e", "meta"); ex = has('[aria-label="Expand"]'); check("Expand opens", ex); key("Enter"); check("Enter in Expand does not open Scale", not has(".cb-td-dialog") and not has('[aria-label="Expand"]')); undo(); key("v")

    # Inside the pose
    click(*at(1850, 1050)); key("v"); click(*at(960, 560), count=2)
    for _ in range(60):
        if has("[data-testid=native-stage-host] [data-testid=stage]"): break
        time.sleep(.5)
    time.sleep(6); check("pose open", has("[data-testid=native-stage-host] [data-testid=stage]"))
    print("play buttons", js("document.querySelectorAll('button.cb-head-play').length"))
    common("pose")
    key("v"); click(*at(960, 560)); check("pose: a part is picked", has("[data-testid=handle-rotate-nw]"))
    key("r"); key("Enter"); check("pose: r then Enter: Rotate", has(".cb-td-rotate")); key("Escape"); key("s"); key("Enter"); check("pose: s then Enter: Scale", has(".cb-td-scale")); key("Escape"); key("v")
    check("no page errors", not errors, "; ".join(errors[:3]))
finally:
    try: patch(scene["editor_data"]); print("scene restored")
    except Exception as e: print("RESTORE FAILED", e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
