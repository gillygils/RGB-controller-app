# pack.py [key...] : out/<key>.npz -> car/rims/<car>-<style>.jpg, and wheels.json (where the wheels are, for garage.js)
# One gray picture per style. Top row, full size: where the wheels show, what they look like with black rims, what a unit
# of rim colour adds. Below, half size: the same two for each of the nine lamps. All but the first as sqrt(v / 2).
import sys,json,re,os,numpy as np
import org
from PIL import Image
A="/home/user/RGB-controller-app/car/";S="/tmp/claude-0/s/462911085653/scratchpad/";os.makedirs(A+"rims",exist_ok=True)
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
r8=lambda x:-(-int(x)//16)*16
DROP={"n3_q50","s_passat","s_g82"}                    # their own rims cannot be coloured on their own (a flat lid, or only half of the rim)
def one(k,id):
    z=np.load(f"{S}rims/out/{k}.npz");M=z["mask"];(x0,y0,x1,y1),ok=org.org(z["org"],M.shape);assert ok,k;B=[[max(b[0],x0),max(b[1],y0),min(b[2],x1),min(b[3],y1)] for b in z["box"]];wa,wb=B[0][2]-B[0][0],B[1][2]-B[1][0];h=max(b[3]-b[1] for b in B);cw,ch=r8(wa+wb),r8(h)
    def cell(a):
        c=np.zeros((ch,cw),"f")
        for b,o in zip(B,(0,wa)): p=a[b[1]-y0:b[3]-y0,b[0]-x0:b[2]-x0];c[:p.shape[0],o:o+p.shape[1]]=p
        return c
    half=lambda a:np.asarray(Image.fromarray(a.astype("f")).resize((cw//2,ch//2),Image.BOX));sq=lambda a:np.sqrt(np.clip(a/2,0,1))*255;tot=0;st=[f[:-2] for f in z.files if f.endswith("_K") and not(f=="stock_K" and k in DROP)];m=cell(M.astype("f"))
    for s in st:
        K,G=z[s+"_K"].astype("f"),z[s+"_G"].astype("f");a=np.zeros((ch*5//2,cw*3),"f");a[:ch,:cw]=m;a[:ch,cw:2*cw]=sq(cell(K[0]));a[:ch,2*cw:]=sq(cell(G[0]))
        for i in range(1,len(K)):
            for q,v in enumerate((K[i],G[i])): n=(i-1)*2+q;r,c=divmod(n,6);a[ch+r*ch//2:ch+(r+1)*ch//2,c*cw//2:(c+1)*cw//2]=sq(half(cell(v)))
        p=f"{A}rims/{id}-{s}.jpg";Image.fromarray(a.round().astype("uint8")).save(p,quality=80,optimize=True);tot+=os.path.getsize(p)
    return dict(w=[int(v) for b in B for v in (b[0],b[1],b[2]-b[0],b[3]-b[1])],own=int("stock" in st)),tot,len(st)
if __name__=="__main__":
    f=S+"rims/wheels.json";J=json.load(open(f)) if os.path.exists(f) else {};want=sys.argv[1:];T=N=0
    for d in json.load(open(S+"garage/data.json")):
        k=d["k"];id="front" if k=="golf" else d.get("id") or slug(d)
        if want and k not in want or not os.path.exists(f"{S}rims/out/{k}.npz"): continue
        J[k],t,n=one(k,id);T+=t;N+=n
    json.dump(J,open(f,"w"));print(N,"files",T//1000,"kB",{k:J[k] for k in want})
