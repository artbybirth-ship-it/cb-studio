import json, sys, urllib.request, copy
D = sys.argv[1]
p = json.load(open(f"{D}/c33-backup.json")); scene = p["scenes"][0]
ed = copy.deepcopy(scene["editor_data"])
char = ed["objects"][0]
def c(x, y): return {"x": x, "y": y, "inX": x, "inY": y, "outX": x, "outY": y}
def rect(id, name, x, y, **style):
    o = {"id": id, "name": name, "type": "drawing", "layer": "L" + id, "layerName": name, "x": x, "y": y, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0,
         "paths": [{"closed": True, "anchors": [c(-80, -60), c(80, -60), c(80, 60), c(-80, 60)]}], "strokeColor": "#000000", "strokeWidth": 1}
    o.update(style); return o
S = rect("dS", "Source", 200, 900, fillColor="#e8b84f", strokeColor="#8a5a12", strokeWidth=12, strokeJoin="round", strokeDash=14, strokeGap=6, opacity=0.8)
T = rect("dT", "Target", 450, 900, fillColor="#6aa3e0", strokeColor="#2a5ca8", strokeWidth=3)
U = rect("dU", "Other", 700, 900, fillColor="#77b07f", strokeColor="#2e5b3a", strokeWidth=2)
V = rect("dV", "NoStroke", 950, 900, fillColor="#cc3366", strokeColor="none", strokeWidth=1)
L = rect("dL", "Locked", 1200, 900, fillColor="#4040ff", strokeColor="#000000", strokeWidth=5, locked=True)
H = rect("dH", "Hidden", 1450, 900, fillColor="#ff00ff", strokeColor="#00ff00", strokeWidth=5, hidden=True)
TA = {"id": "tA", "name": "Title A", "type": "text", "text": "SOURCE", "x": 1500, "y": 250, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "layer": "LtA",
      "fontSize": 90, "fillColor": "#ff8800", "fontFamily": "Georgia", "fontWeight": 700, "fontStyle": "italic", "textAlign": "center", "letterSpacing": 40,
      "textStrokeColor": "#000000", "textStrokeWidth": 3, "textShadow": False}
TB = {"id": "tB", "name": "Title B", "type": "text", "text": "target", "x": 1500, "y": 520, "scale": 1, "rotation": 0, "opacity": 1, "startTime": 0, "layer": "LtB",
      "fontSize": 40, "fillColor": "#000000", "fontFamily": "Arial", "fontWeight": 400, "fontStyle": "normal", "textAlign": "left", "letterSpacing": 0, "textShadow": False}
ed["objects"] = [char, S, T, U, V, L, H, TA, TB]
ed["background"] = "#ffffff"
req = urllib.request.Request(f"http://localhost:3000/api/scenes/{scene['id']}", data=json.dumps({"editor_data": ed}).encode(), method="PATCH", headers={"Content-Type": "application/json"})
urllib.request.urlopen(req).read()
print("scene", scene["id"], "set up")
