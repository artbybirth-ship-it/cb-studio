"""Direct Selection (A): the white arrow, the black box over a fill, the double arrow and copy on Option+drag (scene and inside a pose).
usage: python3 direct_copy_setup.py <dir> && python3 direct_copy_live_test.py <dir>   (own scratch project "ZZ Direct copy test")"""
import base64, json, math, subprocess, sys, time, urllib.request, websocket, shutil
D=sys.argv[1]; ids=json.load(open(D+"/ids.json")); PROJECT, CID = ids["project"], ids["char"]; PORT=9591
shutil.rmtree(f"{D}/profile", ignore_errors=True)
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", f"--remote-debugging-port={PORT}",
    f"--user-data-dir={D}/profile", "--window-size=1600,1000", "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
failed=[]
def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name, detail, flush=True)
    if not ok: failed.append(name)
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json")); break
        except Exception: time.sleep(0.2)
    ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=600)
    n=[0]; errors=[]
    def cmd(m, **p):
        n[0]+=1; ws.send(json.dumps({"id": n[0], "method": m, "params": p}))
        while True:
            r=json.loads(ws.recv())
            if r.get("method")=="Runtime.exceptionThrown": errors.append(r["params"]["exceptionDetails"].get("exception", {}).get("description", "")[:300])
            if r.get("id")==n[0]: return r.get("result", r)
    def js(e):
        r=cmd("Runtime.evaluate", expression=e, returnByValue=True, awaitPromise=True)
        if r.get("exceptionDetails"): print("JS error", r["exceptionDetails"].get("exception", {}).get("description", "")[:300])
        return r.get("result", {}).get("value")
    MOD={"alt":1,"ctrl":2,"meta":4,"shift":8}; mods=lambda *a: sum(MOD[x] for x in a)
    def mouse(t,x,y,*m,**kw): cmd("Input.dispatchMouseEvent", type=t, x=x, y=y, modifiers=mods(*m), **kw)
    def hover(p, *m): LAST[:]=p; mouse("mouseMoved", p[0]+3, p[1]+3, *m); time.sleep(.15); mouse("mouseMoved", *p, *m); time.sleep(.4)
    def click(x,y,*m,count=1):
        mouse("mouseMoved",x,y,*m)
        for i in range(1,count+1): mouse("mousePressed",x,y,*m,button="left",clickCount=i); mouse("mouseReleased",x,y,*m,button="left",clickCount=i)
        time.sleep(.5)
    def drag(a,b,*m, mid=None):
        mouse("mouseMoved",*a,*m); mouse("mousePressed",*a,*m,button="left",clickCount=1)
        for i in range(1,11):
            LAST[:]=(a[0]+(b[0]-a[0])*i/10,a[1]+(b[1]-a[1])*i/10); mouse("mouseMoved",*LAST,*m,button="left",buttons=1); time.sleep(.03)
            if i==8 and mid: mid()
        mouse("mouseReleased",*b,*m,button="left",clickCount=1); time.sleep(.6)
    CODES={"Escape":("Escape",27)}
    def key(k,*m):
        code,vk=CODES.get(k) or ("Key"+k.upper(), ord(k.upper()))
        for t in ("keyDown","keyUp"):
            p=dict(type=t,key=k,code=code,windowsVirtualKeyCode=vk,modifiers=mods(*m))
            if t=="keyDown" and len(k)==1 and not set(m)&{"meta","ctrl"}: p["text"]=k
            cmd("Input.dispatchKeyEvent",**p)
        time.sleep(.35)
    def rect(sel): return js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}})()")
    def at(x,y): w=rect(".cb-stage-world"); return (w[0]+x*w[2]/1920, w[1]+y*w[3]/1080)
    def saved():
        time.sleep(2.6)
        return json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]["objects"]
    cur=lambda: js("document.querySelector('.cb-direct-overlay')?.dataset.cursor||null")
    LAST=[0,0]
    poseCur=lambda: js(f"(()=>{{let e=document.elementFromPoint({LAST[0]},{LAST[1]});while(e){{const c=getComputedStyle(e).cursor;if(c&&c!=='auto')return c;e=e.parentElement}}return ''}})()")
    def shot(name): open(f"{D}/{name}.png","wb").write(base64.b64decode(cmd("Page.captureScreenshot",format="png")["data"]))
    cmd("Runtime.enable"); cmd("Page.enable")
    cmd("Page.navigate", url=f"http://localhost:3000/editor/{PROJECT}"); time.sleep(15)
    check("editor open", bool(rect(".cb-stage-world")))
    o0=saved(); check("seeded", len(o0)==3)
    key("a"); time.sleep(.6)
    hover(at(1800,100)); check("empty canvas: plain white arrow", cur()=="direct", cur())
    hover(at(400,400)); check("over a fill: the black box", cur()=="direct-fill", cur())
    click(*at(400,400)); hover(at(250,300)); check("over a point: hollow square", cur()=="direct-point", cur())
    hover(at(400,300)); check("over a line: plain arrow", cur()=="direct-path", cur())
    hover(at(1800,100)); check("back to plain", cur()=="direct", cur())
    css=js("getComputedStyle(document.querySelector('.cb-direct-overlay')).cursor")
    check("the cursor is the white arrow art", "fill%3D%22%23fff%22" in css or "fill=%22%23fff%22" in css or "%23fff" in css, css[:120])
    # plain drag moves, no copy
    drag(at(400,400), at(400,250)); o=saved(); check("plain drag: moves, no copy", len(o)==3 and next(x for x in o if x["id"]=="F1")["y"]<330, [(x["id"],x["x"],x["y"]) for x in o])
    key("z","meta"); time.sleep(.5)
    # Option+drag copies
    seen=[]
    drag(at(400,400), at(700,400), "alt", mid=lambda: seen.append(cur()))
    check("during Option+drag: double arrow", seen==["direct-copy"], seen)
    check("after release: not the double arrow", cur()!="direct-copy", cur())
    o=saved(); f=[x for x in o if x["id"].startswith("F1")]
    check("Option+drag on a fill: a copy", len(o)==4 and len(f)==2, [(x["id"],x["x"],x["y"]) for x in o])
    orig=next((x for x in f if x["id"]=="F1"),None); copy=next((x for x in f if x["id"]!="F1"),None)
    if orig and copy:
        check("the dragged one moved, the copy stays", abs(orig["x"]-700)<3 and abs(copy["x"]-400)<1, (orig["x"],copy["x"]))
        ids=[x["id"] for x in o]; check("copy just below the original", ids.index(copy["id"])==ids.index("F1")-1, ids)
        check("copy has same paths", copy["paths"]==orig["paths"])
    shot("scene-copied")
    key("z","meta"); time.sleep(.6); o=saved(); check("one ⌘Z removes the copy", len(o)==3 and next(x for x in o if x["id"]=="F1")["x"]==400, [(x["id"],x["x"]) for x in o])
    # Option+drag a line (segment): copy with the change, original unchanged
    click(*at(1800,100)); click(*at(500,775)); drag(at(500,775), at(500,700), "alt")
    o=saved(); f=[x for x in o if x["id"].startswith("F2")]
    check("Option+drag a line: a copy", len(f)==2, [x["id"] for x in o])
    if len(f)==2:
        c=next(x for x in f if x["id"]!="F2"); g=next(x for x in f if x["id"]=="F2")
        check("the copy keeps the old shape, the other is reshaped", c["paths"]==next(x for x in o0 if x["id"]=="F2")["paths"] and g["paths"]!=c["paths"])
    key("z","meta"); time.sleep(.6); o=saved(); check("undone", len(o)==3)
    # handle with Option still breaks (no copy): skip; Option drag on a character copies (Selection rule)
    click(*at(1800,100))
    drag(at(1300,600), at(1100,600), "alt"); o=saved()
    check("Option+drag a character with A: a copy (as with V)", len([x for x in o if x["type"]=="character"])==2, [(x["id"],x["type"],x["x"]) for x in o])
    key("z","meta"); time.sleep(.6); o=saved(); check("undone", len(o)==3, len(o))
    # inside the pose
    key("v"); time.sleep(1); click(*at(1800,100)); time.sleep(1)
    for attempt in range(4):
        click(*at(1240,560)); time.sleep(.8); click(*at(1240,560), count=2)
        ok=False
        for _ in range(20):
            if js("!!document.querySelector('[data-testid=native-timeline-host] *')"): ok=True; break
            time.sleep(.5)
        if ok: break
    check("pose opened", ok)
    time.sleep(7); key("a"); time.sleep(1)
    shot("pose-open"); st=rect(".cb-stage-world"); print("   pose stage", st, js("document.querySelector('.cb-direct-overlay')?'overlay':'none'"))
    # find a fill spot inside the pose: scan for direct-fill
    spot=None
    for gy in range(30,100,4):
        for gx in range(60,76,2):
            p=(st[0]+st[2]*gx/100, st[1]+st[3]*gy/100); hover(p)
            if "%23000" in (poseCur() or "") and "4.11" in (poseCur() or ""): spot=p; break
        if spot: break
    check("inside a pose: the black box over a fill", spot is not None, spot)
    hover((st[0]+5, st[1]+5)); pc=poseCur() or ""; check("inside a pose: plain white arrow on empty", "4.11" not in pc and "%23d1d1d1" not in pc, pc[:80])
    if spot:
        c0=next(x for x in saved() if x["id"]==CID).get("nativePose")
        seen=[]
        shot("pose-before"); drag(spot,(spot[0]+220,spot[1])); shot("pose-plain"); PLAIN=next(x for x in saved() if x["id"]==CID).get("nativePose"); key("z","meta"); time.sleep(1); hover(spot); drag(spot,(spot[0]+220,spot[1]),"alt", mid=lambda: seen.append(poseCur() or ""))
        check("inside a pose: double arrow during Option+drag", seen and "d1d1d1" in seen[0], seen[0][:80] if seen else None)
        shot("pose-copied")
        c1=next(x for x in saved() if x["id"]==CID).get("nativePose")
        check("inside a pose: changed", c1!=c0)
        cnt=lambda np: json.dumps(np).count('"k": "shape"') if np else 0
        print("   shapes plain drag / Option+drag:", cnt(PLAIN), cnt(c1)); check("Option+drag has exactly one shape more than a plain drag", cnt(c1)==cnt(PLAIN)+1)
        check("inside a pose: one more shape (the copy)", cnt(c1)==cnt(c0)+1 or (c0 is None and c1 is not None))
        key("z","meta"); time.sleep(.8); c2=next(x for x in saved() if x["id"]==CID).get("nativePose")
        check("inside a pose: one ⌘Z", cnt(c2)==cnt(c0), (cnt(c0),cnt(c2)))
        shot("pose-undone")
    check("no page errors", not errors, "; ".join(errors[:3]))
    js("window.onbeforeunload=null"); cmd("Page.navigate", url="about:blank"); time.sleep(1)
finally:
    chrome.kill()
print("FAILED:", failed if failed else "none")
