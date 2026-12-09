"""Auto rig Move up, live: after move_up_live_test.py — right-click the moved part › Put back (the fixes file goes, the scene looks the
same after a reload), then inside the torso right-click the shirt › Move up out of Torso (by hand), and the scene still looks the same.
usage: python3 move_up_put_back_live_test.py <dir with ids.json> <character id>   (the character's package id is in the find commands: edit it)"""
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
try:
    def rig(x=950,y=460):
        click(*at(x,y)); click(*at(x,y),button="right"); time.sleep(1.5); click(*menu("Auto rig")); time.sleep(4)
    openp(); click(*at(1700,1000)); time.sleep(1); before=stage("p0")
    rig()
    pt=js("(()=>{const tags=[...document.querySelectorAll('.cb-rig-tag')];const i=tags.findIndex(t=>t.textContent.startsWith('Neck'));const l=document.querySelectorAll('.cb-rig-lines line')[i];const o=document.querySelector('.cb-rig').getBoundingClientRect();return [o.left+ +l.getAttribute('x2'),o.top+ +l.getAttribute('y2')]})()")
    print("neck point",pt)
    esc(); time.sleep(1.5)
    print("still in pose?", has("[data-testid=native-editor]"))
    click(*pt); time.sleep(1); click(*pt,button="right"); time.sleep(1.2)
    items=js("[...document.querySelectorAll('.cb-symbol-menu button')].map(b=>b.textContent)"); print(items)
    check("right-click offers Put back", any(i.startswith("Put back into") for i in items or []), items)
    b=js("(()=>{const b=[...document.querySelectorAll('.cb-symbol-menu button')].find(b=>b.textContent.startsWith('Put back'));if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    if b: click(*b); time.sleep(3)
    print("notice:",notice())
    r=urllib.request.Request("http://localhost:3000/api/assets/character-library?scope=custom")
    out=subprocess.run(["docker","exec","characterbazaarstudio_mvp_v112-backend-1","sh","-c","find /app/media/character_libraries/a76fbef7* -name cb-fixes.json"],capture_output=True,text=True).stdout
    check("the fixes file is gone", out.strip()=="", out)
    esc(); time.sleep(1); esc(); time.sleep(1)
    openp(); click(*at(1700,1000)); time.sleep(1); after=stage("p1")
    d=differ(before,after); check("the scene looks the same after Put back and a reload", d<60, d)
    rig(); time.sleep(2); tg=[t[1]+"·"+t[2] for t in tags()]; print(tg)
    check("no Neck part; the torso holds 5 again", not any(t.startswith("Neck") for t in tg) and any(t.startswith("Torso") and t.endswith("5") for t in tg), tg)
    # manual Move up: inside the torso, right-click the shirt piece
    tb=js("(()=>{const t=[...document.querySelectorAll('.cb-rig-tag')].find(t=>/^Torso/.test(t.textContent));const b=t.querySelector('.cb-rig-badge');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    click(*tb); time.sleep(3)
    p31=js("(()=>{const tags=[...document.querySelectorAll('.cb-rig-tag')];const i=tags.findIndex(t=>t.textContent.startsWith('Symbol 31'));const l=document.querySelectorAll('.cb-rig-lines line')[i];const o=document.querySelector('.cb-rig').getBoundingClientRect();return [o.left+ +l.getAttribute('x2'),o.top+ +l.getAttribute('y2')]})()")
    # leave rigging mode but stay inside the torso
    click(*centre(".cb-rig-mode")); time.sleep(1.5)
    print("crumbs:", js("[...document.querySelectorAll('[class*=crumb]')].map(e=>e.textContent).join('|')")[:200])
    click(*p31); time.sleep(1); click(*p31,button="right"); time.sleep(1.2)
    items=js("[...document.querySelectorAll('.cb-symbol-menu button')].map(b=>b.textContent)"); print(items)
    check("right-click inside the torso offers Move up", any(i.startswith("Move up out of") for i in items or []), items)
    b=js("(()=>{const b=[...document.querySelectorAll('.cb-symbol-menu button')].find(b=>b.textContent.startsWith('Move up'));if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    if b:
        click(*b); time.sleep(8); print("notice:",notice()); shot("p2")
        out=subprocess.run(["docker","exec","characterbazaarstudio_mvp_v112-backend-1","sh","-c","find /app/media/character_libraries/a76fbef7* -name cb-fixes.json -exec cat {} \\;"],capture_output=True,text=True).stdout
        print("file:",out); check("moved up by hand", '"moveUp"' in out)
        esc(); time.sleep(1); esc(); time.sleep(1); openp(); click(*at(1700,1000)); time.sleep(1); after2=stage("p3")
        d=differ(before,after2); check("the scene looks the same after the hand Move up", d<60, d)
except Exception: import traceback; traceback.print_exc()
finally:
    print("errors",errors[:5]); print("FAILED",failed); cmd("Browser.close"); chrome.wait(10)
