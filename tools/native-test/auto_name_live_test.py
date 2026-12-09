"""Auto name, live in headless Chrome: a COPY of a character (Sardar, Rajkumar or Murali) placed in the middle (x 960); sets a name code if it
has none, clears pose 1's names, presses Auto Name, prints what it named (body, then inside the head), checks Undo.
usage: python3 auto_name_live_test.py <dir with ids.json: [project id, scene id]> <character id>"""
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
    def rig(x=950,y=460):
        click(*at(x,y)); click(*at(x,y),button="right"); time.sleep(1.5); m=menu("Auto rig")
        if not m: print("no menu"); shot("nomenu"); return
        click(*m); time.sleep(4)
    names=lambda: [t[1] for t in tags()]
    pills=lambda: js("document.querySelector('.cb-rig-pills')?.innerText||''").replace("\n"," | ")
    def press(box,label): click(*js("(()=>{const b=[...document.querySelectorAll('[data-testid="+box+"] button')].find(b=>b.textContent==='"+label+"');const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")); time.sleep(2)
    c=lib(); A=c["actions"][0]["id"]
    openp(); rig()
    if has(".cb-rig-code"):
        click(*js("(()=>{const b=[...document.querySelectorAll('.cb-rig-code [role=radio]')].find(b=>b.textContent.includes('Auto'));const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"))
        click(*centre(".cb-rig-code .cb-td-ok")); time.sleep(8); wait(".cb-rig-pills",60); time.sleep(5)
    c=lib()
    if c["rig"]["poses"][A].get("names"):
        r=urllib.request.Request("http://localhost:3000/api/assets/character-library?scope=custom",data=json.dumps({"packageId":c["libraryPackageId"],"characterId":c["id"],"actionId":A,"rigNames":{}}).encode(),method="PATCH",headers={"Content-Type":"application/json"}); urllib.request.urlopen(r)
        openp(); rig()
    if has("[data-testid=rig-unused]"): press("rig-unused","Keep")
    while has("[data-testid=rig-ask]"): press("rig-ask","No")
    shot("b1"); print("pills:",pills()); print("before:",tags())
    print("boxes:",js("JSON.stringify([...document.querySelectorAll('.cb-rig-tag')].map(t=>t.dataset.rigKey))"))
    click(*centre("[data-testid=rig-auto-name]")); time.sleep(3); shot("b2")
    print("notice:",notice()); print("pills:",pills()); print("after:",tags())
    print("classes:",js("[...document.querySelectorAll('.cb-rig-tag')].map(t=>(t.classList.contains('named')?'N':'-')+(t.querySelector('.cb-rig-badge.named')?'G':''))"))
    time.sleep(2); c=lib(); print("saved:",json.dumps(c["rig"]["poses"][A]["names"]))
    hb=js("(()=>{const t=[...document.querySelectorAll('.cb-rig-tag')].find(t=>/^Head\\b/.test(t.textContent));const b=t&&t.querySelector('.cb-rig-badge');if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    if hb:
        click(*hb); time.sleep(3); shot("b3"); print("inside head:",tags()); print("hboxes:",js("[...document.querySelectorAll('.cb-rig-tag')].map(t=>t.textContent+' '+t.dataset.rigBox)")); print("pills:",pills()); esc(); time.sleep(1.5)
    if has("[data-testid=rig-auto-named]"):
        press("rig-auto-named","Undo"); time.sleep(2); c=lib(); check("undo puts the names back", not c["rig"]["poses"][A]["names"], c["rig"]["poses"][A]["names"]); print("after undo:",names())
        click(*centre("[data-testid=rig-auto-name]")); time.sleep(3); shot("b4")
except Exception: import traceback; traceback.print_exc()
finally:
    print("errors",errors[:5]); print("FAILED",failed); cmd("Browser.close"); chrome.wait(10)
