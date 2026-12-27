# pack.py [key...] : out/<key>_front|back.npz -> car/paint/<picture>.jpg, one gray picture that car.js reads:
# the paint's outline full size in the corner (768 x 656), then twelve half-size cells: what the paint sends back of
# the base light and of each lamp, per unit of colour, as sqrt(gain / 2).
import sys,json,re,os,numpy as np
from PIL import Image
from comp import up,bx
import spots
A="/home/user/RGB-controller-app/car/";S="/tmp/claude-0/s/462911085653/scratchpad/";os.makedirs(A+"paint",exist_ok=True)
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
SCALE={"130":1.48}                                     # its own white sends back more than was measured
CELL=[(2,0),(3,0),(2,1),(3,1),(0,2),(1,2),(2,2),(3,2),(0,3),(1,3)]
def one(k,id,side):
    f=f"{S}paint/out/{k}_{side}.npz"
    if not os.path.exists(f): return 0
    z=np.load(f);M=z["mask"];B=spots.COAT[side].get(k,[])
    for b in B: M=spots.fill(M,b).round().clip(0,255).astype("uint8")
    a=np.zeros((1312,1536),"f");m=np.pad(M,((0,10),(0,8)),mode="edge");a[:656,:768]=m
    for g,(c,r) in zip(z["gain"],CELL):
        u=up(g.astype("f"),M)*SCALE.get(k,1)
        for b in B: u=spots.fill(u,b)
        h=np.asarray(Image.fromarray(u.astype("f")).resize((380,323),Image.BOX));h=np.pad(h,((0,5),(0,4)),mode="edge")
        a[r*328:r*328+328,c*384:c*384+384]=np.sqrt(np.clip(h/2,0,1))*255
    p=f"{A}paint/{id}.jpg";Image.fromarray(a.round().astype("uint8")).save(p,quality=82,optimize=True);return os.path.getsize(p)
if __name__=="__main__":
    want=sys.argv[1:];tot=n=0
    for d in json.load(open(S+"garage/data.json")):
        k=d["k"]
        if want and k not in want: continue
        id="front" if k=="golf" else d.get("id") or slug(d)
        for side,i in (("front",id),("back","rear" if k=="golf" else id+"-rear")):
            s=one(k,i,side);tot+=s;n+=s>0
            if want: print(i,s)
    print(n,"files",tot//1000,"kB")
