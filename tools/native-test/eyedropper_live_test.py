"""Colour Dropper live probe on the scratch project (headless Chrome, real mouse + keys)."""
import base64, json, subprocess, sys, time, urllib.request, websocket
D, DPR = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 2
PROJECT, SCENE = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d", "e15881e4-c1db-4e32-9e50-d8c1642dc360"
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9571",
    f"--user-data-dir={D}/profile", "--window-size=1600,1000", f"--force-device-scale-factor={DPR}", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
failed = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9571/json")); break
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
    def click(x, y, *m):
        cmd("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y, modifiers=mods(*m))
        cmd("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1, modifiers=mods(*m))
        cmd("Input.dispatchMouseEvent", type="mouseReleased", x=x, y=y, button="left", clickCount=1, modifiers=mods(*m)); time.sleep(0.6)
    def key(k, code, vk, *m, kind=("keyDown", "keyUp")):
        for t in kind:
            p = dict(type=t, key=k, code=code, windowsVirtualKeyCode=vk, modifiers=mods(*m))
            if t == "keyDown" and len(k) == 1 and not set(m) & {"meta", "ctrl"}: p["text"] = k
            cmd("Input.dispatchKeyEvent", **p)
        time.sleep(0.4)
    def world():
        return js("(()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    def at(x, y):
        w = world(); return (w[0] + x * w[2] / 1920, w[1] + y * w[3] / 1080)
    def saved():
        time.sleep(2.2)
        ed = json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]
        return {o["id"]: o for o in ed["objects"]}
    def shot(name):
        open(f"{D}/{name}.png", "wb").write(base64.b64decode(cmd("Page.captureScreenshot", format="png")["data"]))
    host = lambda: js("document.querySelector('.studio-stage-host').className")

    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14)
    check("editor open", bool(world()), str(world()))
    o0 = saved()
    S0 = o0["dS"]
    LOOK = ["fillColor", "strokeColor", "strokeWidth", "strokeJoin", "strokeDash", "strokeGap", "opacity"]

    # 1. click: the selected target takes the source's whole look, keeps its geometry; source unchanged.
    key("v", "KeyV", 86); click(*at(450, 900))
    key("i", "KeyI", 73)
    check("i turns on the Colour Dropper", "color-pick-active" in host(), host()[-80:])
    click(*at(200, 900 - 40))   # inside the source's fill
    o1 = saved()
    T1 = o1["dT"]
    check("click: target took the source look", all(T1.get(k) == S0.get(k) for k in LOOK), str({k: T1.get(k) for k in LOOK}))
    check("click: target geometry kept", T1["x"] == 450 and T1["y"] == 900 and T1["paths"] == o0["dT"]["paths"])
    check("click: source unchanged", o1["dS"] == S0)
    check("click: tool stays on", "color-pick-active" in host())
    shot("1-click")

    # 2. Shift+click on the character: only the colour seen, into the Fill box; stroke unchanged.
    cr = js("(()=>{const e=document.querySelector('.cb-stage-character, [data-editor-object-id^=html5]');const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    for fx, fy in ((0.5, 0.35), (0.5, 0.2), (0.45, 0.5), (0.5, 0.6), (0.55, 0.3), (0.5, 0.45)):
        click(cr[0] + cr[2] * fx, cr[1] + cr[3] * fy, "shift")
        o2 = saved(); T2 = o2["dT"]
        if T2.get("fillColor") not in ("#ffffff", S0["fillColor"]): break
    check("Shift+click: fill changed to the colour seen", T2.get("fillColor") not in (None, S0["fillColor"]), T2.get("fillColor"))
    check("Shift+click: stroke, width, dash unchanged", all(T2.get(k) == T1.get(k) for k in ["strokeColor", "strokeWidth", "strokeDash", "opacity"]))
    check("Shift+click: the character is not selected / changed", o2[[k for k in o2 if k.startswith("html5")][0]] == o0[[k for k in o0 if k.startswith("html5")][0]])

    # 3. Undo: one step back.
    key("z", "KeyZ", 90, "meta")
    o3 = saved()
    check("Undo restores the previous fill (one step)", o3["dT"].get("fillColor") == S0["fillColor"], o3["dT"].get("fillColor"))
    key("z", "KeyZ", 90, "meta", "shift")
    o3b = saved()
    check("Redo puts it back", o3b["dT"].get("fillColor") == T2.get("fillColor"), o3b["dT"].get("fillColor"))

    # 4. Option+click: the loaded look onto an object that is not selected.
    click(*at(700, 900 - 40), "alt")
    o4 = saved()
    check("Option+click: other object took the loaded look", all(o4["dU"].get(k) == S0.get(k) for k in LOOK), str({k: o4["dU"].get(k) for k in LOOK}))
    check("Option+click: the selected target untouched", o4["dT"] == o3b["dT"])

    # 5. Cursor follows the keys at once.
    cmd("Input.dispatchMouseEvent", type="mouseMoved", x=at(200, 860)[0], y=at(200, 860)[1]); time.sleep(0.3)
    key("Alt", "AltLeft", 18, "alt", kind=("keyDown",)); c1 = host()
    key("Shift", "ShiftLeft", 16, "alt", "shift", kind=("keyDown",)); c2 = host()
    key("Alt", "AltLeft", 18, "shift", kind=("keyUp",)); c3 = host()
    key("Shift", "ShiftLeft", 16, kind=("keyUp",)); c4 = host()
    check("cursor: Option = apply, +Shift = add, Shift = colour, none = pick", "pick-apply" in c1 and "pick-add" in c2 and "pick-colour" in c3 and "pick-pick" in c4, " / ".join(x.split("pick-")[-1].split()[0] for x in (c1, c2, c3, c4)))
    e = at(-40, 500)   # off the stage (the blank canvas itself gives its colour and no stroke)
    cmd("Input.dispatchMouseEvent", type="mouseMoved", x=e[0], y=e[1]); time.sleep(0.5)
    check("cursor: off the stage = crossed out", "pick-empty" in host(), host().split("pick-")[-1][:12])

    # 6. Shift+Option+click: a fill-only drawing gets only the stroke.
    key("v", "KeyV", 86); click(*at(950, 900)); key("i", "KeyI", 73)
    click(*at(200, 860), "shift", "alt")
    o6 = saved(); V6 = o6["dV"]
    check("Shift+Option: own fill kept, stroke added", V6.get("fillColor") == "#cc3366" and V6.get("strokeColor") == S0["strokeColor"] and V6.get("strokeWidth") == 12, str({k: V6.get(k) for k in LOOK}))

    # 7. Locked objects can be sampled, hidden ones cannot.
    click(*at(1200, 900 - 40))
    o7 = saved()
    check("locked source sampled", o7["dV"].get("fillColor") == "#4040ff" and o7["dL"] == o0["dL"], o7["dV"].get("fillColor"))
    click(*at(1450, 900 - 40))
    o7b = saved()
    check("hidden object not sampled (the spot counts as empty canvas: white, no stroke)", o7b["dV"].get("fillColor") == "#ffffff" and o7b["dV"].get("strokeColor") == "none" and o7b["dH"] == o0["dH"], str((o7b["dV"].get("fillColor"), o7b["dV"].get("strokeColor"))))

    # 8. Text from text: colour, outline, font, size, tracking, alignment; words kept.
    key("v", "KeyV", 86); click(*at(1500, 520)); key("i", "KeyI", 73)
    click(*at(1500, 250))
    o8 = saved(); B = o8["tB"]; A = o0["tA"]
    keys = ["fillColor", "fontSize", "fontFamily", "fontWeight", "fontStyle", "textAlign", "letterSpacing", "textStrokeColor", "textStrokeWidth"]
    check("text: style copied", all(B.get(k) == A.get(k) for k in keys), str({k: B.get(k) for k in keys}))
    check("text: words kept (its anchor point stays, as with the Text panel)", B["text"] == "target", str((B["x"], B["y"])))

    # 9. Nothing selected: the look becomes the next drawing's Fill / Stroke.
    key("Escape", "Escape", 27); key("v", "KeyV", 86); click(*at(1100, 150)); key("i", "KeyI", 73)
    before_objs = saved()
    click(*at(450, 900 - 40))
    rail = js("document.querySelector('.cb-colour-rail')?.innerHTML || ''")
    after_objs = saved()
    check("nothing selected: nothing on the canvas changes", before_objs == after_objs)
    check("nothing selected: rail Fill/Stroke shows the picked look", T2.get("fillColor", "").lower() in rail.lower() or S0["strokeColor"] in rail.lower(), rail[:200])

    # 10. Options: i then Return opens; untick Fill under Picks Up; OK; a click then leaves the fill alone.
    key("Enter", "Enter", 13)
    check("i + Return opens Eyedropper Options", bool(js("!!document.querySelector('[aria-label=\"Eyedropper Options\"]')")))
    shot("10-options")
    js("[...document.querySelectorAll('[aria-label=\"Eyedropper Picks Up: Fill\"]')][0].click()")
    time.sleep(0.2)
    mixed = js("document.querySelector('[aria-label=\"Eyedropper Picks Up: Appearance\"]').getAttribute('aria-checked')")
    check("group box shows mixed", mixed == "mixed", mixed)
    js("[...document.querySelectorAll('.cb-eyedropper-options button')].find(b=>b.textContent==='OK').click()"); time.sleep(0.3)
    check("prefs kept", '"fill":false' in (js("localStorage.getItem('cb-eyedropper-prefs')") or ""))
    key("v", "KeyV", 86); click(*at(700, 900)); key("i", "KeyI", 73)
    fill_before = saved()["dU"]["fillColor"]
    click(*at(950, 900 - 40))
    o10 = saved()
    check("Picks Up Fill off: fill not copied, stroke still copied", o10["dU"]["fillColor"] == fill_before and o10["dU"]["strokeColor"] == o10["dV"]["strokeColor"], str((o10["dU"]["fillColor"], o10["dU"]["strokeColor"])))
    key("Enter", "Enter", 13)
    js("[...document.querySelectorAll('.cb-eyedropper-options button')].find(b=>b.textContent==='Reset').click()"); time.sleep(0.2)
    js("[...document.querySelectorAll('.cb-eyedropper-options button')].find(b=>b.textContent==='OK').click()"); time.sleep(0.3)
    check("Reset + OK ticks everything again", '"fill":false' not in (js("localStorage.getItem('cb-eyedropper-prefs')") or ""))

    # 11. Zoomed in: the tip still hits the stroke exactly.
    key("=", "Equal", 187, "meta"); key("=", "Equal", 187, "meta"); time.sleep(0.8)
    key("v", "KeyV", 86); click(*at(450, 900)); key("i", "KeyI", 73)
    click(*at(700 + 80, 900 + 20))  # on U's right edge stroke
    o11 = saved()
    check("zoomed: click on an edge picks that object", o11["dT"]["strokeColor"] == o10["dU"]["strokeColor"], o11["dT"]["strokeColor"])
    shot("11-zoom")
    # 12. Inside the character's pose (nothing picked): a click chooses the box colour; Option+click recolours what is clicked; undo.
    key("-", "Minus", 189, "meta"); key("-", "Minus", 189, "meta"); time.sleep(0.8)
    key("Escape", "Escape", 27); key("v", "KeyV", 86)
    cid = [k for k in o0 if k.startswith("html5")][0]
    cr = js("(()=>{const e=document.querySelector('.cb-stage-character');const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    print("char rect now", cr)
    jx, jy = cr[0] + cr[2] * (587 - 404.16) / 370.09, cr[1] + cr[3] * (312 - 122.7) / 493.46
    fx, fy = cr[0] + cr[2] * (584 - 404.16) / 370.09, cr[1] + cr[3] * (190 - 122.7) / 493.46
    cmd("Input.dispatchMouseEvent", type="mouseMoved", x=jx, y=jy)
    cmd("Input.dispatchMouseEvent", type="mousePressed", x=jx, y=jy, button="left", clickCount=1); cmd("Input.dispatchMouseEvent", type="mouseReleased", x=jx, y=jy, button="left", clickCount=1)
    cmd("Input.dispatchMouseEvent", type="mousePressed", x=jx, y=jy, button="left", clickCount=2); cmd("Input.dispatchMouseEvent", type="mouseReleased", x=jx, y=jy, button="left", clickCount=2)
    time.sleep(4)
    shot("12-after-dbl")
    inpose = js("!!document.querySelector('.cb-symbol-overlay')")
    check("double-click opens the pose", inpose)
    if inpose:
        key("i", "KeyI", 73)
        rules0 = saved()[cid].get("colorReplacements") or []
        click(jx, jy)
        rules1 = saved()[cid].get("colorReplacements") or []
        check("pose: click with nothing picked changes nothing (chooses the box colour)", rules1 == rules0, str(len(rules1)))
        click(fx, fy, "alt")
        rules2 = saved()[cid].get("colorReplacements") or []
        added = [r for r in rules2 if r not in rules1]
        check("pose: Option+click recolours the colour clicked with the colour picked up", len(added) == 1, json.dumps(added)[:200])
        shot("12-pose")
        key("z", "KeyZ", 90, "meta")
        rules3 = saved()[cid].get("colorReplacements") or []
        check("pose: undo takes it away", rules3 == rules1, str(len(rules3)))
        # A part picked (the jacket), then a click on the face: the part's fill takes the face colour (scoped to the part), one step.
        key("v", "KeyV", 86); click(jx, jy); time.sleep(0.6)
        key("i", "KeyI", 73)
        cr2 = js("(()=>{const e=document.querySelector('.cb-stage-character');const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
        click(cr2[0] + cr2[2] * 0.47, cr2[1] + cr2[3] * 0.80)
        rules4 = saved()[cid].get("colorReplacements") or []
        new4 = [r for r in rules4 if r not in rules3]
        check("pose: part picked + click elsewhere gives the part that colour", len(new4) >= 1 and all(r.get("scope") not in (None, "*") for r in new4), json.dumps(new4)[:300])
        shot("12b-part")
        key("z", "KeyZ", 90, "meta")
        check("pose: one undo takes it all away", (saved()[cid].get("colorReplacements") or []) == rules3)
    print("errors:", errors[:5])
    check("no page errors", not errors)
finally:
    chrome.kill()
print("FAILED:", failed if failed else "none")
