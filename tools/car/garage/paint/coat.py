# coat.py : cars whose picture isn't graphite: what their own colour sends back, so that another paint can replace it. -> coat.json
import json,re,os,numpy as np
from PIL import Image
import comp,pack
from comp import up
S="/tmp/claude-0/s/462911085653/scratchpad/";slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
ID={d["k"]:d.get("id") or slug(d) for d in json.load(open(S+"garage/data.json"))}
OWN={"1":(.0031,.0072,.0245),"121":None,"130":None,"42":None,"133":(.002,.002,.002),"r_char69":(.018,.015,.022),"r_cvpi":(.02,.02,.02),"s_mus67":(.004,.004,.004),"s_gnx":(.006,.006,.012),"s_mt07":(.012,.03,.3),"s_s197":(.143,.141,.141)}
J={}
for k,c in OWN.items():
    if not os.path.exists(f"out/{k}_front.npz"): print("waiting for",k);continue
    z=np.load(f"out/{k}_front.npz");M=z["mask"];G=[up(g.astype("f"),M) for g in z["gain"]];b=(np.asarray(Image.open(comp.A+ID[k]+".jpg").convert("RGB"))/255.)**2.2;at=np.asarray(Image.open(comp.A+ID[k]+"-lights.jpg").convert("L"))/255.;H,W=b.shape[:2]
    m=(M>250)&(G[0]>np.percentile(G[0][M>250],40));B=[float(np.percentile((b[...,i]/(G[0]*comp.T0[i]))[m],35)) for i in range(3)];L=[]
    for i in range(9):
        r,q=divmod(i,3);s=at[r*H:r*H+H,q*W:q*W+W]**2*1.6;mm=(M>250)&(G[i+1]>max(.02,np.percentile(G[i+1][M>250],85)))
        if mm.sum()>200: L.append(float(np.percentile((s/G[i+1])[mm],30)))
    print(k,"measured",np.round(B,3),"lamps",np.round(L,2),"known",c)
    if c is None: q=pack.SCALE.get(k,1);J[k]=[round(x/2.2/q,4) for x in B]+[round(max(B)/q*1.5,4)]           # the lamps' pictures have a soft glow on top: half as much again
    else: J[k]=[round(x/2.2,4) for x in c]+[max(c)]
json.dump(J,open("coat.json","w"));print(J)
