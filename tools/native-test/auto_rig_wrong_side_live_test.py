"""Auto rig step 2, live in headless Chrome: parts named for the wrong side (Murali's front pose uses its right arm on both sides).
usage: python3 auto_rig_wrong_side_live_test.py <dir with ids.json> <character id>   (a COPY of Murali with a name code, Front placed in the middle,
Keep answered for unused symbols, no names given yet)"""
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
    def rig(x=960,y=470):
        click(*at(x,y)); click(*at(x,y),button="right"); time.sleep(1.5); click(*menu("Auto rig")); time.sleep(3)
    names=lambda: [t[1] for t in tags()]
    pills=lambda: js("document.querySelector('.cb-rig-pills')?.innerText||''").replace("\n"," | ")
    def pose():
        c=lib(); return c["rig"]["poses"][c["actions"][0]["id"]] if c.get("rig") else None
    def press(box,label): click(*js("(()=>{const b=[...document.querySelectorAll('[data-testid="+box+"] button')].find(b=>b.textContent==='"+label+"');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")); time.sleep(2.5)
    openp(); rig()
    print("pills:",pills())
    check("no question about unused (Keep was answered before)", not has("[data-testid=rig-unused]"))
    check("asks about a wrong-side part", has("[data-testid=rig-ask]") and "Rename it" in pills(), pills())
    print("asked tag", js("document.querySelector('.cb-rig-tag.asked')?.textContent"))
    code=lib()["rig"]["code"]
    press("rig-ask","Yes"); ns=names(); print(ns)
    check("Yes renames it", "Left Forearm 01"+code in ns, ns)
    nos=0
    while has("[data-testid=rig-ask]"): print("asked:",pills()); press("rig-ask","No"); nos+=1
    check("the others were asked one by one", nos==2, nos)
    shot("m4")
    esc(); time.sleep(1.5); check("left rigging mode", not has(".cb-rig-pills")); rig(); time.sleep(2)
    check("a No is not asked again on the next visit", has(".cb-rig-pills") and not has("[data-testid=rig-ask]"), pills())
    click(*centre(".cb-rig-auto")); time.sleep(2); shot("m5")
    check("the blue button asks about unused first", has("[data-testid=rig-unused]") and not has("[data-testid=rig-ask]"), pills())
    press("rig-unused","Keep")
    check("then the wrong sides again", has("[data-testid=rig-ask]"), pills())
    esc(); time.sleep(1); esc(); time.sleep(1)
    check("Esc skips the questions and stays in rigging mode", has(".cb-rig-pills") and not has("[data-testid=rig-ask]"), pills())
    print("saved",json.dumps(pose().get("names")))
except Exception: import traceback; traceback.print_exc()
finally:
    print("errors",errors[:5]); print("FAILED",failed); cmd("Browser.close"); chrome.wait(10)
