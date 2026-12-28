# pack.py [key...] : out/<key>.npz -> car/crew/<picture>.jpg (red: the outline, green: the shadow, blue: where its light may fall),
# the rooms (room.py) -> car/crew/room2..4.jpg, and "spot" for every car in garage.js: where its middle stands in its own picture
# (0-1) and how long a metre is there, as a share of the picture's width.
import sys,os,json,re,numpy as np
from PIL import Image
A="/home/user/RGB-controller-app/";S="/tmp/claude-0/s/462911085653/scratchpad/";os.makedirs(A+"car/crew",exist_ok=True);want=sys.argv[1:]
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
ID={d["k"]:"front" if d["k"]=="golf" else d.get("id") or slug(d) for d in json.load(open(S+"garage/data.json"))};ID["s_mt07_both"]="yamaha-mt-07-both";SPOT={};T=0
for k,id in ID.items():
    f=f"{S}crew/out/{k}.npz"
    if not os.path.exists(f): continue
    z=np.load(f);SPOT[id]=[round(float(z["spot"][0]),4),round(float(z["spot"][1]),4),round(float(z["spot"][2])/760,4)]
    if want and k not in want and not (want==["new"] and not os.path.exists(f"{A}car/crew/{id}.jpg")): continue
    M=z["mask"];h,w=M.shape;sh=np.asarray(Image.fromarray(z["shadow"]).resize((w,h),Image.BICUBIC));ln=np.interp(np.linspace(0,1,w),np.linspace(0,1,9),z["line"]);yy=(np.arange(h)+.5)/h;xx=(np.arange(w)+.5)/w
    bike=id=="three-cylinder-naked-bike" or id.endswith("-both");e=lambda t:np.clip(t,0,1)**2*(3-2*np.clip(t,0,1));b=e((yy[:,None]-ln[None]-.010)/.055)*(e(xx/(.30 if bike else .16))*e((1-xx)/(.30 if bike else .15)))[None]*e((1-yy)/(.30 if bike else .24))[:,None]
    a=np.stack([M,sh,(b*255).round().astype("uint8")],2);p=f"{A}car/crew/{id}.jpg";Image.fromarray(a).resize((w,h)).save(p,quality=78,subsampling=0,optimize=True);T+=os.path.getsize(p)
for n in (2,3,4):
    f=f"{S}crew/room{n}.npy"
    if os.path.exists(f): r=np.load(f).astype("f");Image.fromarray((np.clip(r/2.5,0,1)**(1/2.2)*255).round().astype("uint8")).resize((1170,780),Image.LANCZOS).save(f"{A}car/crew/room{n}.jpg",quality=88)
L=open(A+"garage.js").read().split("\n");n=0
for i,l in enumerate(L):
    m=re.match(r'(\s*)(\{"id": "([^"]+)".*\})(,?\s*\]?;?)$',l)
    if not m: continue
    d=json.loads(m[2]);
    if d["id"] in SPOT: d["spot"]=SPOT[d["id"]];n+=1
    if "face" in d and d["face"]["both"]["id"] in SPOT: d["face"]["both"]["spot"]=SPOT[d["face"]["both"]["id"]]
    L[i]=m[1]+json.dumps(d,ensure_ascii=False)+m[4]
t="\n".join(L)
if " * spot:" not in t: t=t.replace("\n * face: its headlight","\n * spot: for the showroom: where the middle of the car stands in its picture (0-1 across and down), and how long a metre is there, as a share of the width.\n * face: its headlight",1)
open(A+"garage.js","w").write(t);P={n:json.load(open(f"{S}crew/places{n}.json")) for n in (2,3,4) if os.path.exists(f"{S}crew/places{n}.json")}
c=open(A+"car.js").read();c=re.sub(r"var PLACES = .*?, ROOM = 1\.5;","var PLACES = "+json.dumps(P).replace('"','')+", ROOM = 1.5;",c);open(A+"car.js","w").write(c);print(n,"cars with a spot,",T//1000,"kB")
