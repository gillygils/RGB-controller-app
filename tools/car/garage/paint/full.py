# full.py out key:side ... : each car from its fresh measurement in own colour, white, red, blue, black
import sys,json,re,os,numpy as np
from PIL import Image,ImageDraw
import comp,pack
S="/tmp/claude-0/s/462911085653/scratchpad/";slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
ID={d["k"]:d.get("id") or slug(d) for d in json.load(open(S+"garage/data.json"))};CT=json.load(open("coat.json")) if os.path.exists("coat.json") else {}
L=[a.split(":") for a in sys.argv[2:]];w,h=380,270;COL=[None,"#eceded","#b8101a","#1648b8","#0a0a0c"];I=Image.new("RGB",(w*5,h*len(L)));d=ImageDraw.Draw(I)
for i,(k,s) in enumerate(L):
    v=ID[k]+("" if s=="front" else "-rear");pack.one(k,v,s);comp.COAT=CT.get(k)
    X=comp.car(k,v,s,COL,[np.array(l)*.35 for l in ([(.35,.10,.9)]*3+[(.12,.35,1)]*3+[(.9,.15,.45)]*3)] if s=="front" else [np.zeros(3)]*7+[np.array((.1,.05,.25))])
    for j,x in enumerate(X): I.paste(Image.fromarray((x*255).astype("uint8")).crop((20,110,760,640)).resize((w,h),3),(j*w,i*h))
    d.text((5,i*h+5),k+" "+s,fill="yellow")
I.save(sys.argv[1],quality=88)
