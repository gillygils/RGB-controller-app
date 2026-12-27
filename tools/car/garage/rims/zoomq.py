# zoomq.py out key:style... : both wheels at 3x
import sys,json,re;sys.path.insert(0,".")
import numpy as np
from PIL import Image,ImageDraw
import comp
S="/tmp/claude-0/s/462911085653/scratchpad/";slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
ID={d["k"]:"front" if d["k"]=="golf" else d.get("id") or slug(d) for d in json.load(open(S+"garage/data.json"))}
T=[]
for a in sys.argv[2:]:
    k,s=a.split(":");z=np.load(f"out/{k}.npz");im=Image.fromarray((comp.one(k,ID[k],s,"#f0f1f2" if s!="stock" else "#c08a2c","")*255).astype("uint8"));t=Image.new("RGB",(620,300))
    for i,b in enumerate(z["box"]):
        c=im.crop((b[0]-8,b[1]-8,b[2]+8,b[3]+8));f=min(300/c.width,300/c.height);t.paste(c.resize((int(c.width*f),int(c.height*f)),3),(i*310,0))
    ImageDraw.Draw(t).text((4,4),a,fill="yellow");T.append(t)
W=int(__import__('os').environ.get('W',3));I=Image.new("RGB",(620*W,300*-(-len(T)//W)))
for i,t in enumerate(T): I.paste(t,(i%W*620,i//W*300))
z=float(__import__('os').environ.get('Z',1));I.resize((int(I.width*z),int(I.height*z)),3).save(sys.argv[1],quality=88)
