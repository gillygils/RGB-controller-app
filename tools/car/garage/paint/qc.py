# qc.py out.jpg side from count : cars in white, to spot what did not take the paint
import sys,json,re,os,numpy as np
from PIL import Image,ImageDraw
import comp
S="/tmp/claude-0/s/462911085653/scratchpad/";out,side,a,n=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4])
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
L=[(d["k"],"front" if d["k"]=="golf" else d.get("id") or slug(d)) for d in json.load(open(S+"garage/data.json")) if os.path.exists(f"out/{d['k']}_{side}.npz") and (d["k"]!="golf")][a:a+n];w,h=316,232;C=6;I=Image.new("RGB",(C*w,-(-len(L)//C)*h));dr=ImageDraw.Draw(I)
for i,(k,id) in enumerate(L):
    v=id if side=="front" else id+"-rear"
    try: x=comp.car(k,v,side,["#eceded"],[np.array(l)*.25 for l in ([(.35,.10,.9)]*3+[(.12,.35,1)]*3+[(.9,.15,.45)]*3)] if side=="front" else [np.zeros(3)]*7+[np.array((.1,.05,.25))])[0]
    except Exception as e: print(k,repr(e)[:80]);continue
    I.paste(Image.fromarray((x*255).astype("uint8")).crop((20,110,760,640)).resize((w-2,h-4),3),(i%C*w,i//C*h));dr.text((i%C*w+4,i//C*h+3),k,fill="yellow")
I.save(out,quality=88);print(len(L))
