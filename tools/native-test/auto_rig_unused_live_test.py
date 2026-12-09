"""Auto rig step 2, live in headless Chrome: the symbols a pose does not use (asked once, Remove / Keep / Put back, the blue button asks again).
usage: python3 auto_rig_unused_live_test.py <dir with ids.json: [project id, scene id]> <character id>   (a COPY of Sardar, uncoded, pose 1 placed near x 700)"""
import base64, json, subprocess, sys, time, urllib.request, websocket
D=sys.argv[1]; PROJECT,SCENE=json.load(open(D+"/ids.json")); PORT=9593
chrome = subprocess.Popen(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","--headless=new",f"--remote-debugging-port={PORT}",f"--user-data-dir={D}/profile","--window-size=1900,1060","--force-device-scale-factor=1","about:blank"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
for _ in range(60):
    try: tabs=json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json")); break
    except Exception: time.sleep(.2)
ws=websocket.create_connection([t for t in tabs if t["type"]=="page"][0]["webSocketDebuggerUrl"],timeout=300)
n=[0]; errors=[]; failed=[]
def cmd(m,**p):
    n[0]+=1; ws.send(json.dumps({"id":n[0],"method":m,"params":p}))
    while True:
        r=json.loads(ws.recv())
        if r.get("method")=="Runtime.exceptionThrown": errors.append(r["params"]["exceptionDetails"].get("exception",{}).get("description","")[:400])
        if r.get("id")==n[0]: return r.get("result",r)
def js(e):
    r=cmd("Runtime.evaluate",expression=e,returnByValue=True,awaitPromise=True)
    if r.get("exceptionDetails"): print("JS error",r["exceptionDetails"].get("exception",{}).get("description","")[:300])
    return r.get("result",{}).get("value")
def check(name,ok,d=""):
    print(("PASS " if ok else "FAIL ")+name,d,flush=True)
    if not ok: failed.append(name)
def mouse(t,x,y,**kw): cmd("Input.dispatchMouseEvent",type=t,x=x,y=y,**kw)
def click(x,y,count=1,button="left"):
    mouse("mouseMoved",x,y)
    for i in range(1,count+1): mouse("mousePressed",x,y,button=button,clickCount=i); mouse("mouseReleased",x,y,button=button,clickCount=i)
    time.sleep(.6)
def key(k,code=None,vk=0,mod=0):
    for t in ("keyDown","keyUp"):
        p=dict(type=t,key=k,code=code or k,windowsVirtualKeyCode=vk,modifiers=mod)
        if t=="keyDown" and k=="Enter": p["text"]="\r"
        cmd("Input.dispatchKeyEvent",**p)
    time.sleep(.5)
enter=lambda: key("Enter","Enter",13); esc=lambda: key("Escape","Escape",27)
def text(s): cmd("Input.insertText",text=s); time.sleep(.3)
def rect(sel): return js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}})()")
def centre(sel): r=rect(sel); return (r[0]+r[2]/2,r[1]+r[3]/2)
has=lambda s: bool(rect(s))
def wait(sel,t=40):
    e=time.time()+t
    while time.time()<e:
        if has(sel): return True
        time.sleep(.3)
    return False
def shot(name): open(f"{D}/{name}.png","wb").write(base64.b64decode(cmd("Page.captureScreenshot",format="png")["data"]))
def at(x,y): w=rect(".cb-stage-world"); return (w[0]+x*w[2]/1920,w[1]+y*w[3]/1080)
tags=lambda: js("[...document.querySelectorAll('.cb-rig-tag')].map(t=>[t.dataset.rigKey,t.querySelector('.cb-rig-name')?.textContent||'INPUT '+t.querySelector('input')?.value,t.querySelector('.cb-rig-badge')?.textContent||''])")
notice=lambda: js("document.querySelector('.cb-canvas-notice,[class*=notice]')?.textContent||''")
def menu(label): return js(f"(()=>{{const b=[...document.querySelectorAll('.cb-symbol-menu button')].find(b=>b.textContent.startsWith({json.dumps(label)}));if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
def lib():
    return next(c for c in json.load(urllib.request.urlopen("http://localhost:3000/api/assets/character-library?scope=custom"))["characters"] if c["id"]==sys.argv[2])
def scene():
    return json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]["objects"]
def openp():
    cmd("Page.navigate",url=f"http://localhost:3000/editor/{PROJECT}"); wait(".cb-stage-world",60); time.sleep(8)
cmd("Runtime.enable"); cmd("Page.enable")
try:
    def rig(x=690,y=460):
        click(*at(x,y)); click(*at(x,y),button="right"); time.sleep(1.5); click(*menu("Auto rig")); time.sleep(3)
    names=lambda: [t[1] for t in tags()]
    pills=lambda: js("document.querySelector('.cb-rig-pills')?.innerText||''")
    librows=lambda: js("document.querySelectorAll('.cb-lib-row').length")
    def pose():
        c=lib(); return c["rig"]["poses"][c["actions"][0]["id"]] if c.get("rig") else None
    openp(); rig()
    if has(".cb-rig-code"):
        click(*js("(()=>{const b=[...document.querySelectorAll('.cb-rig-code [role=radio]')].find(b=>b.textContent.includes('Auto'));const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"))
        click(*centre(".cb-rig-code .cb-td-ok")); time.sleep(8); wait(".cb-rig-pills",60); time.sleep(5)
    shot("a1"); print("pills:",pills())
    check("asks about unused", has("[data-testid=rig-unused]"), pills())
    check("no wrong-side question at the same time", not has("[data-testid=rig-ask]"))
    p=pose(); check("not asked yet: nothing saved", p and "removed" not in p, p and p.get("removed"))
    # the Library before
    key("l","KeyL",76,4); time.sleep(3); before=librows(); print("library rows before",before); shot("a2"); key("l","KeyL",76,4); time.sleep(1)
    import re
    m=re.search(r"does not use (\d+)",pills()); count=int(m.group(1)) if m else -1
    click(*js("(()=>{const b=[...document.querySelectorAll('[data-testid=rig-unused] button')].find(b=>b.textContent==='Remove');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")); time.sleep(3); shot("a3")
    print("notice",notice()); print("pills:",pills())
    check("question gone", not has("[data-testid=rig-unused]"))
    check("removed pill with put back", has("[data-testid=rig-removed]") and str(count) in pills(), pills())
    p=pose(); check("saved with the character", p and len(p.get("removed") or [])==count, (count, len((p or {}).get("removed") or [])))
    key("l","KeyL",76,4); time.sleep(3); after=librows(); print("library rows after",after); shot("a4")
    check("Library has fewer rows (whole folders went)", after<before, (before,after,count))
    key("l","KeyL",76,4); time.sleep(1)
    # the walk pose's Library is not changed (its own pose)
    # leave and come back: not asked again
    esc(); time.sleep(1); esc(); time.sleep(1.5)
    openp(); rig(); time.sleep(2); shot("a5")
    check("after reload: not asked again", not has("[data-testid=rig-unused]") and has("[data-testid=rig-removed]"), pills())
    # outside rigging mode the Library still has them out
    esc(); time.sleep(1); key("l","KeyL",76,4); time.sleep(3); check("Library without them outside rigging mode too", librows()==after, librows()); key("l","KeyL",76,4); time.sleep(.5)
    esc(); time.sleep(1); rig(); time.sleep(1)
    # put back
    click(*centre("[data-testid=rig-removed] button")); time.sleep(3); shot("a6")
    p=pose(); check("put back: saved empty", p and p.get("removed")==[], p and p.get("removed"))
    check("put back: pill gone", not has("[data-testid=rig-removed]") and not has("[data-testid=rig-unused]"), pills())
    key("l","KeyL",76,4); time.sleep(3); check("Library full again", librows()==before, librows()); key("l","KeyL",76,4); time.sleep(.5)
    # blue button asks again; Keep keeps
    click(*centre(".cb-rig-auto")); time.sleep(1.5); shot("a7")
    check("blue button asks again", has("[data-testid=rig-unused]"), pills())
    click(*js("(()=>{const b=[...document.querySelectorAll('[data-testid=rig-unused] button')].find(b=>b.textContent==='Keep');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")); time.sleep(2)
    check("keep: question gone, nothing removed", not has("[data-testid=rig-unused]") and (pose() or {}).get("removed")==[], pills())
    # Esc on the question = Keep, and does not leave rigging mode
    click(*centre(".cb-rig-auto")); time.sleep(1.5); esc(); time.sleep(1)
    check("esc answers Keep and stays in rigging mode", has(".cb-rig-pills") and not has("[data-testid=rig-unused]"), pills())
    shot("a8")
except Exception: import traceback; traceback.print_exc()
finally:
    print("errors",errors[:5]); print("FAILED",failed); cmd("Browser.close"); chrome.wait(10)
