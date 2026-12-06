"""Pencil header-shift probe: the Pencil options bar must stay put while the tab's save word changes (headless Chrome)."""
import base64, json, subprocess, sys, time, urllib.request, websocket
D = sys.argv[1]
PROJECT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d"
proj = json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))
SCENE = proj["scenes"][0]["id"]; BACKUP = proj["scenes"][0]["editor_data"]
json.dump(BACKUP, open(f"{D}/editor_data_backup.json", "w"))
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9572",
    f"--user-data-dir={D}/profile", "--window-size=1600,1000", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
failed = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9572/json")); break
        except Exception: time.sleep(0.2)
    ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=600)
    n = [0]
    def cmd(m, **p):
        n[0] += 1; ws.send(json.dumps({"id": n[0], "method": m, "params": p}))
        while True:
            r = json.loads(ws.recv())
            if r.get("id") == n[0]: return r.get("result", r)
    def js(e):
        r = cmd("Runtime.evaluate", expression=e, returnByValue=True, awaitPromise=True)
        return r.get("result", {}).get("value")
    def key(k, code, vk):
        cmd("Input.dispatchKeyEvent", type="keyDown", key=k, code=code, windowsVirtualKeyCode=vk, text=k)
        cmd("Input.dispatchKeyEvent", type="keyUp", key=k, code=code, windowsVirtualKeyCode=vk); time.sleep(0.4)
    def drag(pts):
        cmd("Input.dispatchMouseEvent", type="mouseMoved", x=pts[0][0], y=pts[0][1])
        cmd("Input.dispatchMouseEvent", type="mousePressed", x=pts[0][0], y=pts[0][1], button="left", clickCount=1)
        for x, y in pts[1:]: cmd("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y, buttons=1); time.sleep(0.015)
        cmd("Input.dispatchMouseEvent", type="mouseReleased", x=pts[-1][0], y=pts[-1][1], button="left", clickCount=1)
    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14)
    key("Escape", "Escape", 27); key("n", "KeyN", 78); key("Escape", "Escape", 27)   # Pencil; close its options dialog
    check("pencil options bar shown", js("!!document.querySelector('.cb-tool-props-bar .cb-draw-options')"))
    js("""window.__hs={lefts:new Set(),widths:new Set(),words:new Set()};(function loop(){const b=document.querySelector('.cb-tool-props-bar'),t=document.querySelector('.cb-project-tab.active'),s=document.querySelector('.cb-tab-save-state b')||document.querySelector('.cb-tab-save-state');
      if(b){__hs.lefts.add(Math.round(b.getBoundingClientRect().left*100)/100);__hs.widths.add(Math.round(t.getBoundingClientRect().width*100)/100);__hs.words.add(s.textContent.trim())}requestAnimationFrame(loop)})()""")
    w = js("(()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    for i in range(3):
        y = w[1] + w[3] * (0.3 + 0.15 * i)
        drag([(w[0] + w[2] * (0.25 + 0.02 * k), y + 20 * ((k % 4) - 1.5)) for k in range(20)]); time.sleep(3)
    hs = js("({lefts:[...__hs.lefts],widths:[...__hs.widths],words:[...__hs.words]})")
    print("seen", hs)
    check("save word changed while drawing", len(hs["words"]) >= 2, str(hs["words"]))
    check("tab width never changed", len(hs["widths"]) == 1, str(hs["widths"]))
    check("pencil options bar never moved", len(hs["lefts"]) == 1, str(hs["lefts"]))
    fit = js("""(()=>{const s=document.querySelector('.cb-tab-save-state');const sz=[...s.querySelectorAll('.cb-tab-save-sizer')].map(e=>e.getBoundingClientRect().width);return [s.getBoundingClientRect().width,Math.max(...sz),getComputedStyle(s.querySelector('b')).fontSize,getComputedStyle(s.querySelector('.cb-tab-save-sizer')).visibility]})()""")
    check("slot as wide as widest word, sizers hidden", bool(fit) and abs(fit[0] - fit[1]) < 0.5 and fit[3] == "hidden", str(fit))
    open(f"{D}/after.png", "wb").write(base64.b64decode(cmd("Page.captureScreenshot", format="png", clip={"x": 0, "y": 0, "width": 1600, "height": 80, "scale": 1})["data"]))
finally:
    chrome.kill()
    req = urllib.request.Request(f"http://localhost:3000/api/scenes/{SCENE}", data=json.dumps({"editor_data": BACKUP}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req).read()
    now = json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]
    print("restored" if now == BACKUP else "RESTORE MISMATCH")
print("ALL PASS" if not failed else f"{len(failed)} FAILED")
