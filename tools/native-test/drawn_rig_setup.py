import json, urllib.request, sys
D=sys.argv[1]; B="http://localhost:3000/api"
def call(path, method="GET", body=None):
    r=urllib.request.Request(B+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={"Content-Type":"application/json"})
    return json.load(urllib.request.urlopen(r,timeout=300))
K=0.5523
def rect(w,h): return [{"x":x,"y":y,"inX":x,"inY":y,"outX":x,"outY":y} for x,y in [(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]]
def oval(w,h):
    a,b=w/2,h/2
    return [{"x":0,"y":-b,"inX":-a*K,"inY":-b,"outX":a*K,"outY":-b},{"x":a,"y":0,"inX":a,"inY":-b*K,"outX":a,"outY":b*K},{"x":0,"y":b,"inX":a*K,"inY":b,"outX":-a*K,"outY":b},{"x":-a,"y":0,"inX":-a,"inY":b*K,"outX":-a,"outY":-b*K}]
parts=[("head",960,250,120,140,"oval","#f2c9a0"),("eye",935,240,18,12,"oval","#222"),("eye",985,240,18,12,"oval","#222"),("mouth",960,290,40,10,"oval","#a33"),
 ("torso",960,430,170,250,"rect","#3a6ea5"),("shoulder",855,370,40,110,"rect","#3a6ea5"),("s",1065,370,40,110,"rect","#3a6ea5"),("w",850,480,36,100,"rect","#f2c9a0"),("w",1070,480,36,100,"rect","#f2c9a0"),
 ("h",848,560,34,40,"oval","#f2c9a0"),("h",1072,560,34,40,"oval","#f2c9a0"),("t",925,620,60,140,"rect","#333"),("t",995,620,60,140,"rect","#333"),("l",925,760,50,140,"rect","#333"),("l",995,760,50,140,"rect","#333"),
 ("f",915,860,70,30,"oval","#5a3a1a"),("f",1005,860,70,30,"oval","#5a3a1a")]
objs=[]
for i,(n,x,y,w,h,kind,col) in enumerate(parts):
    o={"id":f"dr{i}","type":"drawing","name":"shoulder" if i==5 else "Drawing","x":x,"y":y,"scale":1,"rotation":0,"opacity":1,"startTime":0,
       "paths":[{"anchors":rect(w,h) if kind=="rect" else oval(w,h),"closed":True}],"fillColor":col,"strokeColor":"#000000","strokeWidth":2}
    if n=="t": o["layer"]="Lmerge"; o["layerName"]="Legs"
    objs.append(o)
# drawing order: torso behind arms etc.: put torso first (bottom)? objects later = on top
order=[4,11,12,13,14,15,16,5,6,7,8,9,10,0,1,2,3]
objs=[objs[i] for i in order]
ps=call("/projects"); ps=ps if isinstance(ps,list) else ps.get("results",ps)
p=next((x for x in ps if x["title"].startswith("ZZ Drawn rig test")),None) or call("/projects","POST",{"title":"ZZ Drawn rig test (safe to delete)","width":1920,"height":1080,"fps":30})
full=call("/projects/"+p["id"]); sc=full["scenes"][0] if full["scenes"] else call(f"/projects/{p['id']}/add_scene","POST",{})
ed=sc["editor_data"] or {"background":"#ffffff"}; ed["objects"]=objs
call(f"/scenes/{sc['id']}","PATCH",{"editor_data":ed})
print(p["id"],sc["id"]); json.dump([p["id"],sc["id"]],open(D+"/ids.json","w"))
