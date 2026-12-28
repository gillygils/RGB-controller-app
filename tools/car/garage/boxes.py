# boxes.py : adds to every "spot" in garage.js the part of the picture that holds the car (left, top, right, bottom, 0-1) and
# where its floor begins, from car/crew: the showroom then only draws there.
import json,re,numpy as np
from PIL import Image
A="/home/user/RGB-controller-app/";L=open(A+"garage.js").read().split("\n");n=0
def add(id,s):
    a=np.asarray(Image.open(f"{A}car/crew/{id}.jpg").convert("RGB"));h,w=a.shape[:2];m=a[...,0]>24;x=np.nonzero(m.any(0))[0];y=np.nonzero(m.any(1))[0];f=np.nonzero((a[...,2]>26).mean(1)>.06)[0]
    r=lambda v,q:round(min(1,max(0,v/q)),3);return s[:3]+[r(x[0]-2,w),r(y[0]-2,h),r(x[-1]+3,w),r(y[-1]+3,h),r(f[0]-2,h)]
for i,l in enumerate(L):
    m=re.match(r'(\s*)(\{"id": "([^"]+)".*\})(,?\s*\]?;?)$',l)
    if not m: continue
    d=json.loads(m[2])
    if "spot" in d: d["spot"]=add(d["id"],d["spot"]);n+=1
    if "face" in d and "spot" in d["face"]["both"]: d["face"]["both"]["spot"]=add(d["face"]["both"]["id"],d["face"]["both"]["spot"])
    L[i]=m[1]+json.dumps(d,ensure_ascii=False)+m[4]
t="\n".join(L);a="and how long a metre is there, as a share of the width."
t=t if 'where its floor begins' in t else t.replace(a,a+" Then what the car fills of its picture (left, top, right, bottom) and where its floor begins.")
open(A+"garage.js","w").write(t);print(n)
