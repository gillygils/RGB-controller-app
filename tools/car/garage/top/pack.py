# pack.py : out/<key>.npz -> car/top/<picture>.webp, with see-through around the car
import os,json,re,numpy as np
from PIL import Image
A="/home/user/RGB-controller-app/";S="/tmp/claude-0/s/462911085653/scratchpad/";os.makedirs(A+"car/top",exist_ok=True)
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-");n=T=0
for d in json.load(open(S+"garage/data.json")):
    k=d["k"];id="front" if k=="golf" else d.get("id") or slug(d);f=f"{S}top/out/{k}.npz"
    if not os.path.exists(f): print("missing",k,end=" "); continue
    p=f"{A}car/top/{id}.webp";z=np.load(f)["rgba"].copy();m=np.median(z[z[...,3]>200][:,:3].max(1))/255        # white cars would outshine the lights: as dark as the rest
    if m>.30: z[...,:3]=(z[...,:3]*(.30/m)**.85).astype("uint8")
    Image.fromarray(z,"RGBA").save(p,quality=82,alpha_quality=90,method=6);T+=os.path.getsize(p);n+=1
print();print(n,"pictures",T//1000,"kB")
