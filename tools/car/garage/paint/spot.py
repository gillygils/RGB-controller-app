# spot.py out scale key:side:cx,cy ... : base picture (left, brightened) and white paint (right) around a point
import sys,json,re,numpy as np
from PIL import Image,ImageDraw
import comp
S="/tmp/claude-0/s/462911085653/scratchpad/";slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
ID={d["k"]:d.get("id") or slug(d) for d in json.load(open(S+"garage/data.json"))};L=[a.split(":") for a in sys.argv[2:]];w,h=110,74;z=3;C=3
I=Image.new("RGB",(C*w*2*z+0,-(-len(L)//C)*h*z));dr=ImageDraw.Draw(I)
for i,(k,s,p) in enumerate(L):
    x,y=map(int,p.split(","));v=ID[k]+("" if s=="front" else "-rear");B=np.asarray(Image.open(comp.A+v+".jpg").convert("RGB"))/255.
    W=comp.car(k,v,s,["#eceded"],[np.array((.3,.3,.3))]*9 if s=="front" else [np.zeros(3)]*7+[np.array((.1,.1,.1))])[0]
    for j,q in enumerate((np.clip(B*2.2,0,1),np.clip(W*1.4,0,1))):
        c=Image.fromarray((q*255).astype("uint8")).crop((x-w//2,y-h//2,x+w//2,y+h//2)).resize((w*z,h*z),3);X,Y=i%C*w*2*z+j*w*z,i//C*h*z;I.paste(c,(X,Y));
        for t in range(0,w,10): dr.line((X+t*z,Y,X+t*z,Y+(6 if (x-w//2+t)%50 else 14)),fill="red")
        for t in range(0,h,10): dr.line((X,Y+t*z,X+(6 if (y-h//2+t)%50 else 14),Y+t*z),fill="red")
    dr.text((i%C*w*2*z+20,i//C*h*z+4),f"{k} {s} x{x-w//2} y{y-h//2}",fill="yellow")
I.save(out:=sys.argv[1],quality=90)
