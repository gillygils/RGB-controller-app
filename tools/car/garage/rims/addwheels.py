# puts where the wheels are (rims/wheels.json) into garage.js: wheels: x, y, w, h of the front and the rear one in the picture; own: its own rims can take a color
import json,re
S="/tmp/claude-0/s/462911085653/scratchpad/";G="/home/user/RGB-controller-app/garage.js";W=json.load(open(S+"rims/wheels.json"));D=json.load(open(S+"garage/data.json"))
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
I={("front" if d["k"]=="golf" else d.get("id") or slug(d)):W[d["k"]] for d in D if d["k"] in W};out=[];n=0
for l in open(G).read().split("\n"):
    m=re.match(r'(\s*)(\{"id": "([^"]+)".*\})(,?)$',l)
    if m:
        e=json.loads(m[2]);e.pop("wheels",None);e.pop("own",None)
        if e["id"] in I:
            e["wheels"]=I[e["id"]]["w"];n+=1
            if I[e["id"]]["own"]: e["own"]=1
        l=m[1]+json.dumps(e,ensure_ascii=False)+m[4]
    out.append(l)
t="\n".join(out);note=" * wheels: where the front and the rear wheel are in the picture (x, y, width, height). own: its own rims can take a color."
if "wheels: where" not in t: t=t.replace(" so a saved pick moves over. */"," so a saved pick moves over.\n"+note+" */")
open(G,"w").write(t);print(n,"cars with wheels")
