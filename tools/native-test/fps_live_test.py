"""Create new project › FPS: the dialog ("create new project.svg"), and a project's frame rate on the timeline, in playback and in the MP4.
usage: fps_live_test.py <work dir>   (local Docker stack on :3000; makes its own projects and deletes them again)"""
import base64, json, os, subprocess, sys, time, urllib.request, websocket
D = sys.argv[1]; os.makedirs(D, exist_ok=True)
BASE, MARK, DPR = "http://localhost:3000", "ZZ Claude FPS test (safe to delete)", 2
failed, made = [], []
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
def http(method, path, body=None):
    req = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(), method=method, headers={"Content-Type": "application/json"})
    raw = urllib.request.urlopen(req, timeout=60).read()
    return json.loads(raw) if raw else None
sh = lambda *a: subprocess.run(a, capture_output=True, text=True).stdout.strip()
assert sh("docker", "exec", "characterbazaarstudio_mvp_v112-frontend-1", "printenv", "CB_BACKEND_ORIGIN") == "http://backend:8000", "not the local backend"
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--remote-debugging-port=9577",
    f"--user-data-dir={D}/profile", "--window-size=1600,1000", f"--force-device-scale-factor={DPR}", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9577/json")); break
        except Exception: time.sleep(0.2)
    ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=600)
    n, errors = [0], []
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
    def mouse(t, x, y, **kw): cmd("Input.dispatchMouseEvent", type=t, x=x, y=y, **kw)
    def click(x, y):
        mouse("mouseMoved", x, y); mouse("mousePressed", x, y, button="left", clickCount=1); mouse("mouseReleased", x, y, button="left", clickCount=1); time.sleep(0.35)
    def drag(x, y, dx):
        mouse("mouseMoved", x, y); mouse("mousePressed", x, y, button="left", buttons=1, clickCount=1)
        for k in range(1, 11): mouse("mouseMoved", x + dx * k / 10, y, button="left", buttons=1); time.sleep(0.03)
        mouse("mouseReleased", x + dx, y, button="left", clickCount=1); time.sleep(0.35)
    def key(k, code, vk, mods=0):
        for t in ("keyDown", "keyUp"):
            p = dict(type=t, key=k, code=code, windowsVirtualKeyCode=vk, modifiers=mods)
            if t == "keyDown" and len(k) == 1 and not mods: p["text"] = k
            cmd("Input.dispatchKeyEvent", **p)
        time.sleep(0.25)
    def rect(sel): return js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}})()")
    def mid(sel): r = rect(sel); return r[0] + r[2] / 2, r[1] + r[3] / 2
    def shot(name, clip=None):
        p = dict(format="png")
        if clip: p["clip"] = dict(x=clip[0], y=clip[1], width=clip[2], height=clip[3], scale=1)
        open(f"{D}/{name}.png", "wb").write(base64.b64decode(cmd("Page.captureScreenshot", **p)["data"]))
    val = lambda sel: js(f"document.querySelector({json.dumps(sel)})?.value")
    def typed(sel, text):
        click(*mid(sel)); time.sleep(0.2); cmd("Input.insertText", text=text); key("Enter", "Enter", 13)
    W, H, F = ".cb-create-size.width input", ".cb-create-size.height input", ".cb-create-fps input"
    way = lambda: js("document.querySelector('.cb-create-orientation [aria-checked=\"true\"]')?.className")
    preset = lambda: js("document.querySelector('.cb-create-presets .selected')?.textContent")
    cmd("Runtime.enable"); cmd("Page.enable")

    # ---- the dialog
    cmd("Page.navigate", url=f"{BASE}/dashboard?newProject=1"); time.sleep(8)
    check("dialog opens, 1920 x 1080, 30 fps, Horizontal, Full HD", (val(W), val(H), val(F), way(), preset()) == ("1920 px", "1080 px", "30", "horizontal", "Full HD 1920x1080"), str((val(W), val(H), val(F), way(), preset())))
    r = rect(".cb-create-modal"); print("dialog", r)
    js("document.activeElement.blur()"); time.sleep(0.2)
    shot("dialog", [r[0] - 60, r[1] - 60, r[2] + 120, r[3] + 120])
    click(*mid(".cb-create-orientation .vertical")); check("Vertical turns the size", (val(W), val(H), way(), preset()) == ("1080 px", "1920 px", "vertical", None), str((val(W), val(H), way(), preset())))
    click(*mid(".cb-create-presets button:nth-child(3)")); check("4K picks its size, Horizontal", (val(W), val(H), way(), preset()) == ("3840 px", "2160 px", "horizontal", "4K 3840x2160"))
    typed(W, "1280"); typed(H, "720"); check("typing 1280 x 720 lights HDV", preset() == "HDV 1280x720", str(preset()))
    x, y = mid(F); drag(x, y, 60); check("FPS changes by dragging", val(F) not in ("30", None) and 30 < int(val(F)) <= 60, val(F))
    typed(F, "90"); check("FPS stops at 60", val(F) == "60", val(F))
    typed(F, "0"); check("FPS starts at 1", val(F) == "1", val(F))

    def create(fps):
        """A project made through the dialog at this frame rate; its id."""
        cmd("Page.navigate", url=f"{BASE}/dashboard?newProject=1"); time.sleep(6)
        click(*mid(".cb-create-name input")); cmd("Input.insertText", text=f"{MARK} {fps}")
        typed(F, str(fps)); click(*mid(".cb-create-presets button:nth-child(1)")); click(*mid(".cb-create-footer .create"))
        for _ in range(60):
            time.sleep(0.5)
            path = js("location.pathname") or ""
            if path.startswith("/editor/"): break
        pid = path.split("/")[-1]; made.append(pid)
        for _ in range(60):
            if rect(".cb-frame-ruler"): break
            time.sleep(0.5)
        time.sleep(3); return pid
    cell = lambda: rect(".cb-ruler-head")[2]
    head = lambda: js("(()=>{const h=document.querySelector('.cb-ruler-head').getBoundingClientRect(),l=document.querySelector('.cb-ruler-head').parentElement.getBoundingClientRect();return Math.round((h.left-l.left)/h.width)})()")
    COLORS = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff", "#800000", "#008000", "#000080", "#808000", "#800080", "#008080"]
    def block(i, fps, colour):
        c = lambda a, b: {"x": a, "y": b, "inX": a, "inY": b, "outX": a, "outY": b}
        return {"id": f"b{i}", "name": f"Block {i}", "type": "drawing", "layer": "L", "layerName": "Blocks", "x": 640, "y": 360, "scale": 1, "rotation": 0, "opacity": 1, "startTime": i / fps, "actionDurationMs": 1000 / fps,
                "paths": [{"closed": True, "anchors": [c(-640, -360), c(640, -360), c(640, 360), c(-640, 360)]}], "fillColor": colour, "strokeColor": "none", "strokeWidth": 1}
    for fps in (24, 60, 30, 12):
        pid = create(fps); project = http("GET", f"/api/projects/{pid}"); scene = project["scenes"][0]
        check(f"{fps}: the project keeps its FPS", project["fps"] == fps and (project["width"], project["height"]) == (1280, 720), str((project.get("fps"), project["width"], project["height"])))
        # 5 s scene: the ruler, stepping, F6.
        seconds = js("[...document.querySelectorAll('.cb-frame-ruler *')].map(e=>e.children.length?'':e.textContent).filter(t=>/^\\d+s$/.test(t)).slice(0,3)")
        at1 = js("(()=>{const e=[...document.querySelectorAll('.cb-frame-ruler *')].find(e=>!e.children.length&&e.textContent==='1s');if(!e)return null;const h=document.querySelector('.cb-ruler-head'),l=h.parentElement.getBoundingClientRect(),r=e.getBoundingClientRect();return (r.left+r.width/2-l.left)/h.getBoundingClientRect().width})()")
        print(f"  ruler {seconds}, 1s at frame {at1 and round(at1, 2)}")
        check(f"{fps}: the ruler's 1s is at frame {fps}", at1 is not None and abs(at1 - fps) < 1.3, str(at1))
        shot(f"editor-{fps}")
        for _ in range(7): key(".", "Period", 190)
        check(f"{fps}: . steps one frame", head() == 7, str(head()))
        key(",", "Comma", 188); check(f"{fps}: , steps back", head() == 6, str(head()))
        # 12 one-frame colour blocks, drawn and exported at the project's frames.
        ed = scene["editor_data"]; ed["objects"] = [block(i, fps, colour) for i, colour in enumerate(COLORS)]
        http("PATCH", f"/api/scenes/{scene['id']}", {"editor_data": ed, "duration_seconds": len(COLORS) / fps})
        cmd("Page.navigate", url="about:blank"); time.sleep(0.5)
        job = http("POST", f"/api/projects/{pid}/render", {"format": "mp4", "resolution": "hd"})
        for _ in range(240):
            time.sleep(1); job = http("GET", f"/api/renders/{job['id']}")
            if job["status"] in ("complete", "failed"): break
        check(f"{fps}: MP4 exported", job["status"] == "complete", job.get("error", "")[:200])
        if job["status"] == "complete":
            mp4 = f"{D}/out-{fps}.mp4"; open(mp4, "wb").write(urllib.request.urlopen(BASE + job["output_url"]).read())
            sh("docker", "cp", mp4, f"characterbazaarstudio_mvp_v112-worker-1:/tmp/fps-test.mp4")
            rate, frames = sh("docker", "exec", "characterbazaarstudio_mvp_v112-worker-1", "ffprobe", "-v", "error", "-select_streams", "v", "-count_frames", "-show_entries", "stream=r_frame_rate,nb_read_frames", "-of", "csv=p=0", "/tmp/fps-test.mp4").split(",")[:2]
            check(f"{fps}: MP4 is {fps} fps, {len(COLORS)} frames", (rate, frames) == (f"{fps}/1", str(len(COLORS))), f"{rate} {frames}")
            raw = subprocess.run(["docker", "exec", "characterbazaarstudio_mvp_v112-worker-1", "ffmpeg", "-v", "error", "-i", "/tmp/fps-test.mp4", "-map", "0:v", "-fps_mode", "passthrough", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
            got = [tuple(raw[k:k + 3]) for k in range(0, len(raw), 3)]
            want = [tuple(int(c[k:k + 2], 16) for k in (1, 3, 5)) for c in COLORS]
            wrong = [(i, g, w) for i, (g, w) in enumerate(zip(got, want)) if max(abs(a - b) for a, b in zip(g, w)) > 24]
            check(f"{fps}: every MP4 frame shows its own block", len(got) == len(want) and not wrong, str(wrong[:3]))
    # ---- playback keeps real time: 4 s of scene, whole frames at the project's rate.
    for pid, fps in zip(list(made), (24, 60, 30, 12)):
        scene = http("GET", f"/api/projects/{pid}")["scenes"][0]; ed = scene["editor_data"]
        long = block(0, fps, "#ff8800"); long["actionDurationMs"] = 4000; ed["objects"] = [long]
        http("PATCH", f"/api/scenes/{scene['id']}", {"editor_data": ed, "duration_seconds": 4})
        cmd("Page.navigate", url=f"{BASE}/editor/{pid}"); time.sleep(9)
        out = js("""(async()=>{const h=document.querySelector('.cb-ruler-head');const at=()=>Math.round(new DOMMatrix(getComputedStyle(h).transform).e/h.getBoundingClientRect().width);
          const seen=[];let t0=null;const obs=new MutationObserver(()=>{const f=at();if(t0===null)t0=performance.now();seen.push([f,performance.now()-t0])});obs.observe(h,{attributes:true,attributeFilter:['style']});
          document.querySelector('.cb-head-play').click();await new Promise(r=>setTimeout(r,3200));obs.disconnect();return seen})()""")
        if out:
            f0, (fl, tl) = out[0][0], out[-1]; got = (fl - f0) / (tl / 1000)
            check(f"{fps}: plays at {fps} frames a second", abs(got - fps) <= max(0.6, fps * 0.03), f"{got:.2f} a second, {len(out)} redraws in {tl / 1000:.2f} s")
        else: check(f"{fps}: plays", False, str(out))
        saved = http("GET", f"/api/projects/{pid}"); check(f"{fps}: opening it again keeps FPS and length", saved["fps"] == fps and abs(saved["scenes"][0]["duration_seconds"] - 4) < 1e-3)
    # ---- a character keeps its own speed: the player position asked for at 2 s is the same at 12, 24 and 60 fps (lib/partKeyframes resolveSourceSeekMs
    # works in seconds), so the same time of the scene is drawn with the same pose. Filmed as stills at 2 s from the scratch character.
    import hashlib
    src = [o for o in http("GET", "/api/projects/c33fd7e2-b616-4bc5-88ad-d08cc55d179d")["scenes"][0]["editor_data"]["objects"] if o["type"] == "character"][0]
    stills = {}
    for pid, fps in zip(list(made), (24, 60, 30, 12)):
        scene = http("GET", f"/api/projects/{pid}")["scenes"][0]; ed = scene["editor_data"]
        ed["objects"] = [{**src, "x": 640, "y": 360, "startTime": 0, "actionDurationMs": 4000}]
        http("PATCH", f"/api/scenes/{scene['id']}", {"editor_data": ed, "duration_seconds": 4})
        for t in (1, 2):
            job = http("POST", f"/api/projects/{pid}/render", {"format": "png", "time": t, "scene": scene["id"]})
            for _ in range(120):
                time.sleep(1); job = http("GET", f"/api/renders/{job['id']}")
                if job["status"] in ("complete", "failed"): break
            data = urllib.request.urlopen(BASE + job["output_url"]).read() if job["status"] == "complete" else job["error"].encode()
            open(f"{D}/char-{fps}-{t}.png", "wb").write(data); stills.setdefault(t, {})[fps] = hashlib.md5(data).hexdigest()[:8]
    check("a character is at the same pose at 1 s and 2 s whatever the FPS", all(len(set(v.values())) == 1 for v in stills.values()), str(stills))
    check("(and it does move between them)", set(stills[1].values()) != set(stills[2].values()))
    check("no page errors", not errors, "; ".join(errors[:3]))
finally:
    for pid in made:
        try:
            p = http("GET", f"/api/projects/{pid}")
            if p["title"].startswith(MARK): http("DELETE", f"/api/projects/{pid}"); print("deleted", p["title"])
        except Exception as e: print("CLEAN-UP FAILED", pid, e)
    chrome.kill()
print("FAILED:", failed if failed else "none")
