"""Auto rig for a character drawn in CB Studio (DrawnRig), live in headless Chrome: a simple figure drawn as 17 pieces (drawn_rig_setup.py
makes the project "ZZ Drawn rig test": eyes and mouth drawn on the face, the thighs merged in one layer, one piece named "shoulder");
select all, right-click › Auto rig, layers split, Auto Name, the face inside the head, left/right renaming, Esc.
usage: python3 drawn_rig_setup.py <dir>; python3 drawn_rig_live_test.py <dir> x"""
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
def drag(a,b):
    mouse("mouseMoved",*a); mouse("mousePressed",*a,button="left",clickCount=1)
    for k in range(1,11): mouse("mouseMoved",a[0]+(b[0]-a[0])*k/10,a[1]+(b[1]-a[1])*k/10,button="left")
    mouse("mouseReleased",*b,button="left",clickCount=1); time.sleep(.8)
pills=lambda: js("document.querySelector('.cb-rig-pills')?.innerText||''").replace("\n"," | ")
note=lambda: js("document.querySelector('.cb-drawn-rig-note')?.textContent||''")
def objs():
    return json.load(urllib.request.urlopen(f"http://localhost:3000/api/projects/{PROJECT}"))["scenes"][0]["editor_data"]["objects"]
try:
    openp(); shot("d0")
    drag(at(700,140),at(1230,930)); print("selected:", js("document.querySelectorAll('.cb-stage-drawing.selected').length"))
    click(*at(960,430),button="right"); time.sleep(1)
    items=js("[...document.querySelectorAll('.cb-shape-menu button')].map(b=>b.textContent)"); print(items)
    b=js("(()=>{const b=[...document.querySelectorAll('.cb-shape-menu button')].find(b=>b.textContent==='Auto rig');if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    check("drawing menu has Auto rig", bool(b), items)
    click(*b); time.sleep(2); shot("d1")
    print("notice:",notice()); print("pills:",pills()); print("tags:",[t[1]+"·"+t[2] for t in tags()])
    check("rigging screen with 14 parts + 3 micro", "(14 parts) + 3 micro parts" in pills(), pills())
    time.sleep(2); o=objs(); check("merged layer split", not any(x.get("layer") for x in o), [x.get("layer") for x in o])
    click(*centre("[data-testid=rig-auto-name]")); time.sleep(2); shot("d2")
    print("note:",note()); print("tags:",[t[1]+"·"+t[2] for t in tags()])
    want={"Head","Torso","Left Shoulder","Right Shoulder","Left Wrist","Right Wrist","Left Hand","Right Hand","Left Thigh","Right Thigh","Left Leg","Right Leg","Left Feet","Right Feet"}
    check("Auto Name named the body", want<=set(t[1] for t in tags()), sorted(set(t[1] for t in tags())))
    time.sleep(2); o=objs(); print("saved names:", sorted(x["name"] for x in o))
    # character's left on the viewer's right
    lh=[x for x in o if x["name"]=="Left Hand"]; check("Left Hand is on the viewer's right", lh and lh[0]["x"]>960, lh and lh[0]["x"])
    hb=js("(()=>{const t=[...document.querySelectorAll('.cb-rig-tag')].find(t=>/^Head/.test(t.textContent));const b=t&&t.querySelector('.cb-rig-badge');if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    check("head badge (3 inside, green)", bool(hb) and js("document.querySelector('.cb-rig-badge.named')!=null"))
    click(*hb); time.sleep(1.5); shot("d3"); print("inside head:",[t[1] for t in tags()], pills())
    check("face named", {"Left Eye","Right Eye","Mouth"}<=set(t[1] for t in tags()), [t[1] for t in tags()])
    esc(); time.sleep(.8); check("Esc steps out of the head", any(t[1]=="Torso" for t in tags()))
    # rename with the other side
    def tagxy(name): return js(f"(()=>{{const b=[...document.querySelectorAll('.cb-rig-name')].find(b=>b.textContent==={json.dumps(name)});if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    click(*tagxy("Left Wrist")); text("Left Forearm"); enter(); time.sleep(1.5)
    print("note:",note()); ns=[t[1] for t in tags()]
    check("renaming one side names the other", "Left Forearm" in ns and "Right Forearm" in ns, ns)
    click(*tagxy("Torso")); text("Head"); enter(); time.sleep(.5)
    check("a name twice is refused", "already" in (js("document.querySelector('.cb-rig-problem')?.textContent") or ""))
    esc(); time.sleep(.5)
    # Undo of Auto Name
    if has("[data-testid=rig-auto-named]"): print("undo pill shown")
    # click a part on the stage
    click(*at(960,800)); time.sleep(.3); click(*at(925,860)); time.sleep(.8)
    check("a click on a part opens its name", has(".cb-rig-tag input"), js("document.activeElement?.value"))
    esc(); time.sleep(.5); esc(); time.sleep(.8)
    check("Esc leaves rigging", not has("[data-testid=drawn-rig]"))
    # undo with cmd+Z
    key("z","KeyZ",90,4); time.sleep(1.5); print("after ⌘Z:", sorted(x["name"] for x in objs())[:6])
except Exception: import traceback; traceback.print_exc()
finally:
    print("errors",errors[:5]); print("FAILED",failed); cmd("Browser.close"); chrome.wait(10)
