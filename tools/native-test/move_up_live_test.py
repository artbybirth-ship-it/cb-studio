"""Auto rig Move up, live in headless Chrome: on a COPY of Sardar (pose 1 placed at x 960) with no fixes yet: name code, Auto Name, the blue
Auto rig button suggests "Neck inside Torso", Move up; the scene looks the same (frames 1 and 21) before, after, and after a reload.
usage: python3 move_up_live_test.py <dir with ids.json: [project id, scene id]> <character id>"""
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
from PIL import Image, ImageChops
import io
def stage(name):
    r=rect(".cb-stage-world"); d=cmd("Page.captureScreenshot",format="png",clip={"x":r[0],"y":r[1],"width":r[2],"height":r[3],"scale":1})["data"]
    b=base64.b64decode(d); open(f"{D}/{name}.png","wb").write(b); return Image.open(io.BytesIO(b)).convert("RGB")
def differ(a,b):
    d=ImageChops.difference(a,b).convert("L").point(lambda v:255 if v>40 else 0); return sum(1 for v in d.getdata() if v)
def seek(n):
    for _ in range(n): key(".","Period",190)
try:
    def rig(x=950,y=460):
        click(*at(x,y)); click(*at(x,y),button="right"); time.sleep(1.5); click(*menu("Auto rig")); time.sleep(4)
    pills=lambda: js("document.querySelector('.cb-rig-pills')?.innerText||''").replace("\n"," | ")
    def press(box,label): click(*js("(()=>{const b=[...document.querySelectorAll('[data-testid="+box+"] button')].find(b=>b.textContent==='"+label+"');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")); time.sleep(2)
    openp(); click(*at(1700,1000)); time.sleep(1)
    s0=stage("s0"); seek(20); time.sleep(1); s20=stage("s20"); print("frame?",js("document.body.innerText.match(/\\d+ ?\\/ ?\\d+/)?.[0]"))
    openp(); rig()
    if has(".cb-rig-code"):
        click(*js("(()=>{const b=[...document.querySelectorAll('.cb-rig-code [role=radio]')].find(b=>b.textContent.includes('Auto'));const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"))
        click(*centre(".cb-rig-code .cb-td-ok")); time.sleep(8); wait(".cb-rig-pills",60); time.sleep(5)
    if has("[data-testid=rig-unused]"): press("rig-unused","Keep")
    while has("[data-testid=rig-ask]"): press("rig-ask","No")
    click(*centre("[data-testid=rig-auto-name]")); time.sleep(3)
    click(*js("(()=>{const b=[...document.querySelectorAll('.cb-rig-auto')].find(b=>b.textContent==='Auto rig');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")); time.sleep(3)
    print("pills:",pills()); shot("m1")
    if has("[data-testid=rig-unused]"): press("rig-unused","Keep")
    check("suggests the neck", has("[data-testid=rig-move-ask]") and "Neck inside Torso" in pills(), pills())
    t0=time.time(); press("rig-move-ask","Move up")
    for _ in range(120):
        if not has("[data-testid=rig-move-ask]"): break
        time.sleep(1)
    print("took",round(time.time()-t0,1),"s"); time.sleep(3); shot("m2")
    print("notice:",notice()); print("pills:",pills())
    print("tags:",[t[1]+"·"+t[2] for t in tags()])
    check("moved: a Neck part at the pose level", any(t[1].startswith("Neck ") for t in tags()), tags())
    c=lib(); fla=[a for a in c["actions"]][0]
    # leave and look at the scene
    esc(); time.sleep(1); esc(); time.sleep(1.5); click(*at(1700,1000)); time.sleep(1)
    s0b=stage("s0b"); print("diff frame 0 after move (same page):",differ(s0,s0b))
    openp(); click(*at(1700,1000)); time.sleep(1)
    s0c=stage("s0c"); seek(20); time.sleep(1); s20c=stage("s20c")
    d0,d20=differ(s0,s0c),differ(s20,s20c); print("after reload diff f0",d0,"f20",d20)
    check("the scene looks the same after a reload (frame 1 and 21)", d0<60 and d20<60, (d0,d20))
    openp(); rig(); time.sleep(2)
    print("after reload tags:",[t[1]+"·"+t[2] for t in tags()])
    check("Neck still there after a reload", any(t[1].startswith("Neck ") for t in tags()))
    shot("m3")
except Exception: import traceback; traceback.print_exc()
finally:
    print("errors",errors[:5]); print("FAILED",failed); cmd("Browser.close"); chrome.wait(10)
