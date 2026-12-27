# zoom.py out side x0 y0 x1 y1 cols from count : close-ups in bright white paint, to spot badges and lettering
import sys,json,re,os,numpy as np
from PIL import Image,ImageDraw
from concurrent.futures import ThreadPoolExecutor
import comp
S="/tmp/claude-0/s/462911085653/scratchpad/";out,side=sys.argv[1:3];x0,y0,x1,y1,C,a,n=map(int,sys.argv[3:10])
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
L=[(d["k"],"front" if d["k"]=="golf" else d.get("id") or slug(d)) for d in json.load(open(S+"garage/data.json")) if os.path.exists(f"out/{d['k']}_{side}.npz") and d["k"]!="golf"][a:a+n]
w,h=x1-x0,y1-y0;I=Image.new("RGB",(C*w,-(-len(L)//C)*h));dr=ImageDraw.Draw(I)
for i,(k,id) in enumerate(L):
    v=id if side=="front" else id+"-rear"
    x=comp.car(k,v,side,["#eceded"],[np.array((.3,.3,.3))]*9 if side=="front" else [np.zeros(3)]*7+[np.array((.1,.1,.1))])[0]
    I.paste(Image.fromarray((np.clip(x*1.5,0,1)*255).astype("uint8")).crop((x0,y0,x1,y1)),(i%C*w,i//C*h));dr.text((i%C*w+4,i//C*h+3),k,fill="yellow")
I.save(out,quality=88)
