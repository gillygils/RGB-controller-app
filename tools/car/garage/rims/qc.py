# qc.py out.jpg key... : per car: as it was, its own rims in gold, mesh in silver, six spoke in white, steelies
import sys,json,re,os;sys.path.insert(0,".")
import numpy as np
from PIL import Image,ImageDraw
import comp
S="/tmp/claude-0/s/462911085653/scratchpad/";slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
ID={d["k"]:"front" if d["k"]=="golf" else d.get("id") or slug(d) for d in json.load(open(S+"garage/data.json"))}
K=sys.argv[2:];w,h=380,196;V=[("",""),("stock","#c08a2c"),("mesh","#c4c6ca"),("six","#f0f1f2"),("deep","#c4c6ca")];I=Image.new("RGB",(w*5,h*len(K)));d=ImageDraw.Draw(I)
for i,k in enumerate(K):
    z=np.load(f"out/{k}.npz")
    for j,(s,c) in enumerate(V):
        if s and s+"_K" not in z.files: d.text((j*w+9,i*h+90),"no "+s,fill="red");continue
        im=Image.fromarray((comp.one(k,ID[k],s,c or "#c4c6ca","")*255).astype("uint8")).crop((70,230,650,528)).resize((w,h),3);I.paste(im,(j*w,i*h))
    d.text((5,i*h+4),k,fill="yellow")
I.save(sys.argv[1],quality=88)
