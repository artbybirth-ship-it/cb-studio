"""Auto rig, live in headless Chrome: naming parts on a character that has the name code SZ, left/right, Library names, Esc, reload.
usage: python3 auto_rig_live_test.py <dir with ids.json: [project id, scene id]> <character id>   (the project: one placed copy of Sardar, pose 1, unnamed; use a COPY, its names are changed)"""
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
        click(*at(x,y)); click(*at(x,y),button="right"); time.sleep(1.5); click(*menu("Auto rig")); wait(".cb-rig-pills",40); time.sleep(4)
    def tagxy(name): return js(f"(()=>{{const b=[...document.querySelectorAll('.cb-rig-name')].find(b=>b.textContent==={json.dumps(name)});if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    names=lambda: [t[1] for t in tags()]
    openp(); rig(); print(names())
    click(*tagxy("Symbol 3 01SZ")); shot("c1")
    check("input focused, selected", js("document.activeElement?.closest('.cb-rig-tag')!=null && document.activeElement.selectionEnd>0"), js("document.activeElement.value"))
    text("Left Shoulder"); enter(); time.sleep(1); shot("c2")
    check("left named","Left Shoulder 01SZ" in names(),names()); check("right named too","Right Shoulder 01SZ" in names())
    print("notice",notice())
    time.sleep(2); c=lib(); print(c["rig"]["poses"][c["actions"][0]["id"]])
    # duplicates refused
    click(*tagxy("Symbol 4 01SZ")); text("right shoulder"); enter(); check("refused", "already" in (js("document.querySelector('.cb-rig-problem')?.textContent")or""), js("document.querySelector('.cb-rig-problem')?.textContent")); shot("c3")
    esc(); check("esc leaves the box only", has(".cb-rig-pills") and not has(".cb-rig-tag input"))
    # other way: right first; with the code typed as well; click elsewhere keeps
    click(*tagxy("Symbol 8 01SZ") or tagxy([n for n in names() if n.startswith("Symbol 8")][0])); text("Right Hand 01SZ"); click(*at(960,1060)); time.sleep(1)
    check("right -> left",{"Right Hand 01SZ","Left Hand 01SZ"}<=set(names()),names())
    # rename side pair
    click(*tagxy("Left Hand 01SZ")); text("Left Palm"); enter(); time.sleep(.6); check("pair renamed",{"Right Palm 01SZ","Left Palm 01SZ"}<=set(names()),names())
    # click on the part on the stage
    click(*at(700,300)); check("stage click names the head", has(".cb-rig-tag input")); shot("c4"); text("Head"); enter(); time.sleep(.5); check("head","Head 01SZ" in names())
    # legs
    for nm in list(names()):
        print(nm)
    # step inside the head
    b=js("(()=>{const t=[...document.querySelectorAll('.cb-rig-tag')].find(t=>t.textContent.startsWith('Head'));const r=t.querySelector('.cb-rig-badge').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); click(*b); time.sleep(1.5); shot("c5"); print(tags(), js("document.querySelector('.cb-rig-pills').innerText"))
    esc(); time.sleep(.6); check("esc up a level","Head 01SZ" in names(),names())
    key("l","KeyL",76,4); time.sleep(3); shot("c6")
    key("l","KeyL",76,4); esc(); time.sleep(.6); check("esc leaves rig", not has(".cb-rig-pills") and has("[data-testid=native-timeline-host]")); shot("c7")
    esc(); time.sleep(.8); check("esc leaves pose", not has("[data-testid=native-timeline-host]"))
    openp(); rig(); check("names after a reload",{"Left Shoulder 01SZ","Right Palm 01SZ","Head 01SZ"}<=set(names()),names())
    key("v","KeyV",86)
except Exception: import traceback; traceback.print_exc()
finally:
    print("errors",errors[:5]); print("FAILED",failed); cmd("Browser.close"); chrome.wait(10)
