"""Bounding-box handles probe: the little squares must have a full-blue outline at least 1 CSS px (2 device px) thick at every zoom (headless Chrome, DPR 2)."""
import base64, io, json, subprocess, sys, time, urllib.request, websocket
from PIL import Image
D = sys.argv[1]
PROJECT = "c33fd7e2-b616-4bc5-88ad-d08cc55d179d"
proj = json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))
SCENE = proj["scenes"][0]["id"]; BACKUP = proj["scenes"][0]["editor_data"]
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9576",
    f"--user-data-dir={D}/profile", "--window-size=1600,1000", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
BLUE = (79, 128, 255)
failed = []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9576/json")); break
        except Exception: time.sleep(0.2)
    ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=300)
    n = [0]
    def cmd(m, **p):
        n[0] += 1; ws.send(json.dumps({"id": n[0], "method": m, "params": p}))
        while True:
            r = json.loads(ws.recv())
            if r.get("id") == n[0]: return r.get("result", r)
    js = lambda e: cmd("Runtime.evaluate", expression=e, returnByValue=True, awaitPromise=True).get("result", {}).get("value")
    def key(k, code, vk, m=0):
        p = dict(key=k, code=code, windowsVirtualKeyCode=vk, modifiers=m)
        cmd("Input.dispatchKeyEvent", type="keyDown", **p, **({} if m else {"text": k})); cmd("Input.dispatchKeyEvent", type="keyUp", **p); time.sleep(0.6)
    def click(x, y):
        for ty in ("mouseMoved", "mousePressed", "mouseReleased"): cmd("Input.dispatchMouseEvent", type=ty, x=x, y=y, button="left", clickCount=1)
        time.sleep(0.8)
    def handle(sel):
        return js(f"""(()=>{{const c=document.querySelector('.cb-canvas-wrap').getBoundingClientRect();const hs=[...document.querySelectorAll('{sel}')].map(h=>h.getBoundingClientRect())
          .filter(r=>r.width>0&&r.left>c.left+50&&r.right<c.right-70&&r.top>c.top+30&&r.bottom<c.bottom-30);if(!hs.length)return null;const r=hs[0];return [r.left,r.top,r.width,r.height]}})()""")
    def measure(name, r):
        # Device-pixel crop of the handle; walk the middle row inwards from the left edge and count full-blue pixels.
        x, y, w, h = r
        img = Image.open(io.BytesIO(base64.b64decode(cmd("Page.captureScreenshot", format="png", clip={"x": x - 2, "y": y - 2, "width": w + 4, "height": h + 4, "scale": 1})["data"]))).convert("RGB")
        img.resize((img.width * 10, img.height * 10), Image.NEAREST).save(f"{D}/{name}.png")
        # Blue coverage across the left edge: each pixel counts by how far its red channel moved from white (255) to the blue (79).
        mid = img.height // 2
        row = [img.getpixel((i, mid)) for i in range(img.width)]
        cover = lambda px: max(0.0, min(1.0, (255 - px[0]) / (255 - BLUE[0])))
        first = next((i for i, px in enumerate(row) if cover(px) > 0.15), None)
        run, total, full = 0, 0.0, 0
        if first is not None:
            while first + run < len(row) and cover(row[first + run]) > 0.15:
                total += cover(row[first + run]); full += cover(row[first + run]) > 0.9; run += 1
        inner = row[img.width // 2]
        check(f"{name}: outline has >= 1.5 device px of blue, one pixel full blue", total >= 1.5 and full >= 1, f"blue={total:.2f}px over {run}px, full={full}, size={w:.2f}x{h:.2f}")
        check(f"{name}: inside stays white", min(inner) >= 235, str(inner))
    cmd("Runtime.enable"); cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(14)
    key("Escape", "Escape", 27); key("v", "KeyV", 86)
    click(*js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left+r.width*.5,r.top+r.height*.4]})()"))
    for step in range(4):
        z = js("document.querySelector('.cb-canvas-zoom-value')?.textContent.replace('Canvas ','')")
        r = handle(".cb-transform-box-character .cb-transform-handle")
        if r: measure(f"character {z}", r)
        else: print("no on-screen handle at", z)
        key("=", "Equal", 187, 4)
    key("0", "Digit0", 48, 4); key("a", "KeyA", 65, 4)
    r = handle(".cb-group-box .cb-group-scale")
    check("group box shown after select all", bool(r))
    if r: measure("group", r)
finally:
    chrome.kill()
    urllib.request.urlopen(urllib.request.Request(f"http://localhost:3000/api/scenes/{SCENE}", data=json.dumps({"editor_data": BACKUP}).encode(), method="PATCH", headers={"Content-Type": "application/json"})).read()
    now = json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]
    print("restored" if now == BACKUP else "RESTORE MISMATCH")
print("ALL PASS" if not failed else f"{len(failed)} FAILED")
