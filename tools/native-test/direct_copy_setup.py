import json, urllib.request, sys
D=sys.argv[1]; B="http://localhost:3000/api"
def call(path, method="GET", body=None):
    r=urllib.request.Request(B+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={"Content-Type":"application/json"})
    return json.load(urllib.request.urlopen(r,timeout=300))
src=call("/projects/c33fd7e2-b616-4bc5-88ad-d08cc55d179d")["scenes"][0]["editor_data"]
char=json.loads(json.dumps(next(o for o in src["objects"] if o["type"]=="character")))
char.update(x=1300,y=600); char.pop("nativePose",None)
A=lambda x,y:{"x":x,"y":y,"inX":x,"inY":y,"outX":x,"outY":y}
def box(id,x,y,w,h,col): return {"id":id,"type":"drawing","name":id,"x":x,"y":y,"scale":1,"rotation":0,"opacity":1,"startTime":0,"layer":"L"+id,
  "paths":[{"closed":True,"anchors":[A(-w/2,-h/2),A(w/2,-h/2),A(w/2,h/2),A(-w/2,h/2)]}],"fillColor":col,"strokeColor":"#111111","strokeWidth":6}
ps=call("/projects"); ps=ps if isinstance(ps,list) else ps.get("results",ps)
p=next((x for x in ps if x["title"].startswith("ZZ Direct copy test")),None) or call("/projects","POST",{"title":"ZZ Direct copy test (safe to delete)","width":1920,"height":1080,"fps":30})
full=call("/projects/"+p["id"]); sc=full["scenes"][0] if full["scenes"] else call(f"/projects/{p['id']}/add_scene","POST",{})
ed=sc["editor_data"] or {"background":"#ffffff"}; ed["objects"]=[char,box("F1",400,400,300,200,"#3f8efc"),box("F2",500,850,200,150,"#e3a33f")]
call(f"/scenes/{sc['id']}","PATCH",{"editor_data":ed})
print(p["id"],sc["id"],char.get("name"))
json.dump({"project":p["id"],"scene":sc["id"],"char":char["id"]},open(D+"/ids.json","w"))
