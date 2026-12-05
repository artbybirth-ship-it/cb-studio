"""Stage C, phase C0: the safety net — what the scene looks like now, and how fast it is, before the one-engine rewrite.

Every later phase runs the same capture and compares against this baseline, so a change in looks or speed shows at once.

usage:
  python3 c0_baseline.py seed    <out dir>             copy the test scenes into new throwaway projects (originals are only read)
  python3 c0_baseline.py capture <out dir> [names…]    editor frames + render-harness (MP4) frames + speed, for each copy
  python3 c0_baseline.py mp4     <out dir> [names…]    real MP4 exports through the worker, timed
  python3 c0_baseline.py compare <baseline dir> <new dir>   per-frame pixel differences, editor and MP4 frames
  python3 c0_baseline.py report  <out dir>             report.md from what was captured
  python3 c0_baseline.py engine  <baseline dir> <new dir> [names…]   Stage C2: the one engine's frames (/stage-c/render), compared
                                                        with the baseline's MP4 frames, with its load and per-frame draw times

The editor runs on http://localhost:3000 (the Docker stack); headless Chrome is driven over the DevTools protocol.
Speed numbers come from headless Chrome on this Mac: compare them run to run, not with what a person feels on screen.
"""
import base64, io, json, math, os, subprocess, sys, time, urllib.request, websocket

BASE = os.environ.get("CB_BASE", "http://localhost:3000")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FPS = 30

# The test set: real scenes chosen to cover what projects hold today (source project id, why it is in the set).
SOURCES = [
    ("native-drawings", "257a181a-8e36-4eaa-8a31-6f99e9390cb5", "a character with native pose edits and 21 drawings on the scene"),
    ("native-text", "3ed8087f", "a character with native pose edits and 2 text layers"),
    ("two-native", "296469dc", "two characters, both with native pose edits"),
    ("two-player", "33b90e22", "two characters still drawn by the Animate player"),
    ("player-background", "dc38a6fb", "an Animate-player character over a background picture"),
    ("player-old-edits", "943609ca", "a real project with old pose-view edits (player)"),
    ("player-keys", "a72c7ef1", "an Animate-player character with scene keyframes"),
]


def get(url):
    return json.load(urllib.request.urlopen(BASE + url))


def send(url, method, body):
    req = urllib.request.Request(BASE + url, method=method, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req))


def load_set(out):
    with open(os.path.join(out, "set.json")) as f:
        return json.load(f)


# ---------------------------------------------------------------- seed

def seed(out):
    os.makedirs(out, exist_ok=True)
    projects = get("/api/projects")
    made = []
    for name, prefix, why in SOURCES:
        src = next(p for p in projects if p["id"].startswith(prefix))
        scene = sorted(src["scenes"], key=lambda s: s.get("order", 0))[0]
        copy = send("/api/projects", "POST", {"title": f"ZZ Stage C baseline · {name} (safe to delete)", "width": src["width"], "height": src["height"]})
        full = get(f"/api/projects/{copy['id']}")
        target = full["scenes"][0] if full.get("scenes") else send(f"/api/projects/{copy['id']}/add_scene", "POST", {})
        send(f"/api/scenes/{target['id']}", "PATCH", {"editor_data": scene["editor_data"], "duration_seconds": scene["duration_seconds"], "name": scene.get("name", "Scene 1")})
        made.append({"name": name, "why": why, "source_project": src["id"], "source_scene": scene["id"], "project": copy["id"], "scene": target["id"],
                     "width": src["width"], "height": src["height"], "duration": scene["duration_seconds"],
                     "objects": [o.get("type") for o in scene["editor_data"].get("objects", [])]})
        print("copied", name, "->", copy["id"])
    with open(os.path.join(out, "set.json"), "w") as f:
        json.dump(made, f, indent=1)


# ---------------------------------------------------------------- browser

class Browser:
    def __init__(self, out, port, width=1600, height=1000):
        self.proc = subprocess.Popen([CHROME, "--headless=new", f"--remote-debugging-port={port}", f"--user-data-dir={out}/.profile-{port}",
                                      f"--window-size={width},{height}", "--hide-scrollbars", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json")); break
            except Exception:
                time.sleep(0.2)
        self.ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=300)
        self.n = 0
        self.errors = []
        self.cmd("Page.enable"); self.cmd("Runtime.enable")

    def cmd(self, method, **params):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("method") == "Runtime.exceptionThrown":
                self.errors.append(msg["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300])
            if msg.get("id") == self.n:
                return msg.get("result", msg)

    def js(self, expression):
        r = self.cmd("Runtime.evaluate", expression=expression, returnByValue=True, awaitPromise=True)
        if r.get("exceptionDetails"):
            raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", "")[:400])
        return r.get("result", {}).get("value")

    def mouse(self, kind, x, y, **kw):
        self.cmd("Input.dispatchMouseEvent", type=kind, x=x, y=y, button=kw.pop("button", "left"), **kw)

    def click(self, x, y, count=1):
        self.mouse("mouseMoved", x, y)
        self.mouse("mousePressed", x, y, clickCount=count, buttons=1)
        self.mouse("mouseReleased", x, y, clickCount=count)

    def key(self, key, code, vk, mods=0):
        self.cmd("Input.dispatchKeyEvent", type="keyDown", key=key, code=code, windowsVirtualKeyCode=vk, modifiers=mods, text=key if not mods and len(key) == 1 else "")
        self.cmd("Input.dispatchKeyEvent", type="keyUp", key=key, code=code, windowsVirtualKeyCode=vk, modifiers=mods)

    def png(self, clip=None):
        args = {"format": "png"}
        if clip:
            args["clip"] = {**clip, "scale": 1}
        return base64.b64decode(self.cmd("Page.captureScreenshot", **args)["data"])

    def close(self):
        try: self.ws.close()
        finally: self.proc.kill()


def rect(b, selector):
    return b.js(f"(()=>{{const e=document.querySelector({json.dumps(selector)});if(!e)return null;const r=e.getBoundingClientRect();return {{x:r.x,y:r.y,width:r.width,height:r.height}}}})()")


def wait_stable(b, clip, settle=1.5, limit=60.0):
    """Seconds until the picture in `clip` stops changing (stays the same for `settle` s); None when it never settles."""
    start = time.time(); last = None; same_since = None
    while time.time() - start < limit:
        shot = b.png(clip)
        if shot == last:
            if same_since is None: same_since = time.time()
            if time.time() - same_since >= settle: return round(same_since - start, 2)
        else:
            same_since = None
        last = shot
        time.sleep(0.25)
    return None


FRAME_RECORDER = """(()=>{window.__cbFrames=[];window.__cbRec=true;const f=t=>{window.__cbFrames.push(t);if(window.__cbRec)requestAnimationFrame(f)};requestAnimationFrame(f);})()"""
FRAME_STATS = """(()=>{window.__cbRec=false;const t=window.__cbFrames;const d=[];for(let i=1;i<t.length;i++)d.push(t[i]-t[i-1]);d.sort((a,b)=>a-b);
 const sum=d.reduce((a,b)=>a+b,0);return {frames:d.length,avg_fps:d.length?Math.round(1000*d.length/sum*10)/10:0,p95_ms:d.length?Math.round(d[Math.floor(d.length*0.95)]*10)/10:0,
 worst_ms:d.length?Math.round(d[d.length-1]):0,long_frames:d.filter(x=>x>50).length}})()"""


def sample_frames(duration):
    last = max(0, int(round(duration * FPS)) - 1)
    return sorted(set([0, last // 3, (2 * last) // 3, last]))


# ---------------------------------------------------------------- capture

def capture_editor(b, item, out_dir):
    result = {}
    t0 = time.time()
    b.cmd("Page.navigate", url=f"{BASE}/editor/{item['project']}")
    for _ in range(240):
        if b.js("!!document.querySelector('.cb-stage-world')"): break
        time.sleep(0.25)
    world = rect(b, ".cb-stage-world")
    if not world:
        return {"error": "the editor never showed the canvas"}
    stable = wait_stable(b, world)
    result["open_s"] = round(time.time() - t0 - 1.5, 2) if stable is not None else None
    world = rect(b, ".cb-stage-world")
    host = rect(b, ".studio-stage-host")
    empty = (host["x"] + 6, host["y"] + host["height"] - 6)   # the pasteboard: focuses the stage, selects nothing
    b.click(*empty); time.sleep(0.4)
    # Frames: step with "." from frame 0 (the editor opens there).
    frames = sample_frames(item["duration"]); at = 0; shots = []
    for frame in frames:
        while at < frame:
            b.key(".", "Period", 190); at += 1
        time.sleep(1.2)
        wait_stable(b, world, settle=0.6, limit=8)
        path = os.path.join(out_dir, f"editor_f{frame:04d}.png")
        with open(path, "wb") as f: f.write(b.png(world))
        shots.append(os.path.basename(path))
    result["frames"] = shots
    # Back to frame 0 for the speed checks.
    while at > 0:
        b.key(",", "Comma", 188); at -= 1
    time.sleep(1)
    cx, cy = world["x"] + world["width"] / 2, world["y"] + world["height"] / 2
    # Pan: Space-drag across the canvas.
    b.js(FRAME_RECORDER)
    b.cmd("Input.dispatchKeyEvent", type="keyDown", key=" ", code="Space", windowsVirtualKeyCode=32, text=" "); time.sleep(0.2)
    b.mouse("mouseMoved", cx, cy); b.mouse("mousePressed", cx, cy, clickCount=1, buttons=1)
    for i in range(1, 41):
        b.mouse("mouseMoved", cx + 4 * i, cy + 2 * i, buttons=1); time.sleep(0.016)
    b.mouse("mouseReleased", cx + 160, cy + 80, clickCount=1)
    b.cmd("Input.dispatchKeyEvent", type="keyUp", key=" ", code="Space", windowsVirtualKeyCode=32)
    result["pan"] = b.js(FRAME_STATS)
    # Zoom: ⌘+ five times, ⌘− five times, then ⌘0 fits again.
    b.js(FRAME_RECORDER)
    for _ in range(5): b.key("=", "Equal", 187, 4); time.sleep(0.12)
    for _ in range(5): b.key("-", "Minus", 189, 4); time.sleep(0.12)
    result["zoom"] = b.js(FRAME_STATS)
    b.key("0", "Digit0", 48, 4); time.sleep(1.5)
    # Drag the first character (or the first object) across the canvas, then undo it.
    target = rect(b, ".cb-stage-character") or rect(b, "[data-editor-object-id]")
    if target:
        tx, ty = target["x"] + target["width"] / 2, target["y"] + target["height"] / 2
        b.click(tx, ty); time.sleep(0.6)
        b.js(FRAME_RECORDER)
        b.mouse("mouseMoved", tx, ty); b.mouse("mousePressed", tx, ty, clickCount=1, buttons=1)
        for i in range(1, 31):
            b.mouse("mouseMoved", tx + 3 * i, ty + i, buttons=1); time.sleep(0.016)
        b.mouse("mouseReleased", tx + 90, ty + 30, clickCount=1)
        result["drag"] = b.js(FRAME_STATS)
        time.sleep(0.5); b.key("z", "KeyZ", 90, 4); time.sleep(1)
    # Open the first character's pose (double-click) and step out again.
    character = rect(b, ".cb-stage-character")
    if character:
        px, py = character["x"] + character["width"] / 2, character["y"] + character["height"] * 0.4
        b.click(*empty); time.sleep(0.4)
        t1 = time.time()
        b.click(px, py); b.click(px, py, count=2)
        opened = None
        for _ in range(160):
            if b.js("!!document.querySelector('[data-testid=stage]')"): opened = time.time() - t1; break
            time.sleep(0.1)
        if opened is not None:
            stage = rect(b, "[data-testid=stage]")
            settle = wait_stable(b, stage, settle=1.0, limit=30) if stage else None
            result["pose_open_s"] = round(opened + (settle or 0), 2)
            b.js(FRAME_RECORDER)
            b.cmd("Input.dispatchKeyEvent", type="keyDown", key=" ", code="Space", windowsVirtualKeyCode=32, text=" "); time.sleep(0.2)
            b.mouse("mouseMoved", cx, cy); b.mouse("mousePressed", cx, cy, clickCount=1, buttons=1)
            for i in range(1, 41):
                b.mouse("mouseMoved", cx - 3 * i, cy - i, buttons=1); time.sleep(0.016)
            b.mouse("mouseReleased", cx - 120, cy - 40, clickCount=1)
            b.cmd("Input.dispatchKeyEvent", type="keyUp", key=" ", code="Space", windowsVirtualKeyCode=32)
            result["pose_pan"] = b.js(FRAME_STATS)
            t2 = time.time(); b.key("Escape", "Escape", 27)
            for _ in range(100):
                if not b.js("!!document.querySelector('[data-testid=stage]')"): break
                time.sleep(0.1)
            result["pose_close_s"] = round(time.time() - t2, 2)
        else:
            result["pose_open_s"] = None
            result["pose_note"] = "no native pose editor opened (a player character opens the older pose view)"
    return result


def capture_harness(b, item, out_dir):
    w, h = item["width"], item["height"]
    b.cmd("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
    t0 = time.time()
    b.cmd("Page.navigate", url=f"{BASE}/render-harness.html?scene={item['scene']}&width={w}&height={h}&scale=1")
    ready = None
    for _ in range(600):
        state = b.js("window.__CBS_RENDER_ERROR__ ? 'error:' + window.__CBS_RENDER_ERROR__ : window.__CBS_RENDER_READY__ === true ? 'ready' : ''")
        if state: ready = state; break
        time.sleep(0.1)
    result = {"ready_s": round(time.time() - t0, 2), "state": ready}
    if ready != "ready":
        return result
    shots = []
    for frame in sample_frames(item["duration"]):
        b.js(f"window.__CBS_SET_TIME__({frame / FPS})")
        path = os.path.join(out_dir, f"mp4_f{frame:04d}.png")
        with open(path, "wb") as f: f.write(b.png({"x": 0, "y": 0, "width": w, "height": h}))
        shots.append(os.path.basename(path))
    result["frames"] = shots
    b.cmd("Emulation.clearDeviceMetricsOverride")
    return result


def capture(out, names):
    items = [i for i in load_set(out) if not names or i["name"] in names]
    metrics_path = os.path.join(out, "metrics.json")
    metrics = json.load(open(metrics_path)) if os.path.exists(metrics_path) else {}
    for item in items:
        scene_dir = os.path.join(out, "frames", item["name"]); os.makedirs(scene_dir, exist_ok=True)
        print("capturing", item["name"], flush=True)
        b = Browser(out, 9690)
        try:
            b.cmd("Emulation.setFocusEmulationEnabled", enabled=True)
            entry = {"editor": capture_editor(b, item, scene_dir)}
            entry["mp4_frames"] = capture_harness(b, item, scene_dir)
            entry["page_errors"] = b.errors[:10]
        except Exception as exc:  # one scene failing must not lose the others
            entry = {"error": repr(exc)[:400]}
        finally:
            b.close()
        metrics.setdefault(item["name"], {}).update(entry)
        with open(metrics_path, "w") as f: json.dump(metrics, f, indent=1)
        print(" ", json.dumps(entry)[:600], flush=True)


# ---------------------------------------------------------------- mp4

def mp4(out, names):
    items = [i for i in load_set(out) if not names or i["name"] in names]
    metrics_path = os.path.join(out, "metrics.json")
    metrics = json.load(open(metrics_path)) if os.path.exists(metrics_path) else {}
    for item in items:
        t0 = time.time()
        job = send(f"/api/projects/{item['project']}/render", "POST", {"format": "mp4"})
        while job["status"] in ("queued", "running") and time.time() - t0 < 1800:
            time.sleep(3)
            job = get(f"/api/renders/{job['id']}")
        entry = {"status": job["status"], "seconds": round(time.time() - t0, 1), "output_url": job.get("output_url"), "error": (job.get("error") or "")[:300]}
        metrics.setdefault(item["name"], {})["mp4_export"] = entry
        with open(metrics_path, "w") as f: json.dump(metrics, f, indent=1)
        print("mp4", item["name"], entry, flush=True)


# ---------------------------------------------------------------- engine (C2)

def engine(base, new, names):
    import shutil
    os.makedirs(new, exist_ok=True)
    shutil.copy(os.path.join(base, "set.json"), os.path.join(new, "set.json"))
    items = [i for i in load_set(base) if not names or i["name"] in names]
    out = {}
    for item in items:
        folder = os.path.join(new, "frames", item["name"]); os.makedirs(folder, exist_ok=True)
        b = Browser(new, 9691)
        entry = {}
        try:
            w, h = item["width"], item["height"]
            b.cmd("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
            t0 = time.time()
            page = os.environ.get("CB_ENGINE_PAGE", "/stage-c/render")   # or /scene-harness.html (the static page the MP4 worker films)
            b.cmd("Page.navigate", url=f"{BASE}{page}?scene={item['scene']}&width={w}&height={h}&scale=1")
            state = ""
            for _ in range(900):
                try:
                    state = b.js("window.__CBS_RENDER_ERROR__ ? 'error:' + window.__CBS_RENDER_ERROR__ : window.__CBS_RENDER_READY__ === true ? 'ready' : ''")
                except Exception:
                    state = ""
                if state: break
                time.sleep(0.1)
            entry = {"ready_s": round(time.time() - t0, 2), "state": state, "prepare_ms": b.js("window.__CBS_PREPARE_MS__ || null"), "not_drawn": b.js("window.__CBS_NOT_DRAWN__ || {}")}
            frames = []
            if state == "ready":
                b.js("document.querySelectorAll('nextjs-portal').forEach(e=>e.remove())")   # the dev-mode badge is not part of the picture
                for frame in sample_frames(item["duration"]):
                    b.js(f"window.__CBS_SET_TIME__({frame / FPS})")
                    name = f"engine_f{frame:04d}.png"
                    with open(os.path.join(folder, name), "wb") as f: f.write(b.png({"x": 0, "y": 0, "width": w, "height": h}))
                    ref = os.path.join(base, "frames", item["name"], f"mp4_f{frame:04d}.png")
                    frames.append({"frame": frame, "vs_mp4_pct": diff(ref, os.path.join(folder, name)) if os.path.exists(ref) else None})
                # Draw speed: every frame of the scene once, as playback would.
                b.js("window.__CBS_DRAW_MS__ = []")
                for frame in range(int(round(item["duration"] * FPS))):
                    b.js(f"window.__CBS_SET_TIME__({frame / FPS})")
                times = b.js("window.__CBS_DRAW_MS__") or []
                times.sort()
                entry["draw_ms"] = {"frames": len(times), "median": times[len(times) // 2] if times else None, "p95": times[int(len(times) * 0.95)] if times else None, "worst": times[-1] if times else None}
            entry["frames"] = frames
            entry["page_errors"] = b.errors[:5]
        except Exception as exc:
            entry["error"] = repr(exc)[:300]
        finally:
            b.close()
        out[item["name"]] = entry
        print(item["name"], json.dumps(entry), flush=True)
    with open(os.path.join(new, "engine.json"), "w") as f: json.dump(out, f, indent=1)


# ---------------------------------------------------------------- compare

def diff(a_path, b_path):
    from PIL import Image, ImageChops
    a = Image.open(a_path).convert("RGB"); b = Image.open(b_path).convert("RGB")
    if a.size != b.size: b = b.resize(a.size)
    d = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > 24 else 0)
    changed = sum(1 for v in d.getdata() if v)
    return round(100 * changed / (a.size[0] * a.size[1]), 3)


def compare(base, new):
    rows = []
    for item in load_set(base):
        for kind in ("editor", "mp4"):
            folder_a, folder_b = os.path.join(base, "frames", item["name"]), os.path.join(new, "frames", item["name"])
            for name in sorted(os.listdir(folder_a)) if os.path.isdir(folder_a) else []:
                if not name.startswith(kind + "_"): continue
                other = os.path.join(folder_b, name)
                rows.append((item["name"], name, diff(os.path.join(folder_a, name), other) if os.path.exists(other) else None))
    for row in rows: print(*row)
    return rows


# ---------------------------------------------------------------- report

def report(out):
    items = load_set(out); metrics = json.load(open(os.path.join(out, "metrics.json")))
    lines = ["# Stage C baseline (C0)", "", f"Taken {time.strftime('%Y-%m-%d %H:%M')} on {BASE}. Headless Chrome numbers: compare run to run.", "",
             "| Scene | What it holds | Open (s) | Pose open (s) | Pan fps / p95 ms | Zoom fps | Drag fps / p95 ms | MP4 page ready (s) | MP4 export (s) | Editor vs MP4 frame 0 (% px) |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for item in items:
        m = metrics.get(item["name"], {}); e = m.get("editor", {}); h = m.get("mp4_frames", {}); x = m.get("mp4_export", {})
        gap = None
        folder = os.path.join(out, "frames", item["name"])
        if os.path.exists(os.path.join(folder, "editor_f0000.png")) and os.path.exists(os.path.join(folder, "mp4_f0000.png")):
            gap = diff(os.path.join(folder, "editor_f0000.png"), os.path.join(folder, "mp4_f0000.png"))
        f = lambda d, k: (d or {}).get(k, "—")
        lines.append(f"| {item['name']} | {item['why']} | {e.get('open_s', '—')} | {e.get('pose_open_s', '—')} | {f(e.get('pan'), 'avg_fps')} / {f(e.get('pan'), 'p95_ms')} | "
                     f"{f(e.get('zoom'), 'avg_fps')} | {f(e.get('drag'), 'avg_fps')} / {f(e.get('drag'), 'p95_ms')} | {h.get('ready_s', '—')} | "
                     f"{x.get('seconds', '—') if x.get('status') == 'complete' else x.get('status', '—')} | {gap if gap is not None else '—'} |")
    text = "\n".join(lines) + "\n"
    with open(os.path.join(out, "report.md"), "w") as fh: fh.write(text)
    print(text)


if __name__ == "__main__":
    action, out = sys.argv[1], sys.argv[2]
    rest = sys.argv[3:]
    {"seed": lambda: seed(out), "capture": lambda: capture(out, rest), "mp4": lambda: mp4(out, rest),
     "compare": lambda: compare(out, rest[0]), "report": lambda: report(out), "engine": lambda: engine(out, rest[0], rest[1:])}[action]()
