# slim.py [test] : packs a car's gray pictures three to one, into the red, green and blue of a single picture. A third of
# the graphics memory and of the look-ups per dot, and iPhones don't take color pictures for HDR.
#   car/<id>-lights.jpg  3 x 3 lamps       -> car/glow/<id>.jpg       3 cells of 760 x 646: lamps 1-3, 4-6, 7-9
#                                          -> car/glow/half/<id>.jpg  the same at half the size, for the showroom (cells of 384 x 328)
#   car/paint/<id>.jpg   mask + 10 gains   -> car/coat/<id>.jpg       the mask (768 x 656), then 2 x 2 cells of 384 x 328: lamps 1-3, 4-6, 7-9, the light that is always there
#   car/rims/<id>-*.jpg  3 full + 18 half  -> car/rim/<id>-*.jpg      a full cell: mask, black rims, what a rim color adds; then 3 x 2 half cells:
#                                             black rims by lamps 1-3, 4-6, 7-9, and below what a rim color adds to those
import sys,os,glob,numpy as np
from PIL import Image
from concurrent.futures import ProcessPoolExecutor
A="/home/user/RGB-controller-app/car/";Q=[16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99]
def table(q): s=5000/q if q<50 else 200-2*q;return [max(1,min(255,int((v*s+50)/100))) for v in Q]
def save(a,p,q):
    # the same fine table for all three: here red, green and blue are three pictures, not a color
    os.makedirs(os.path.dirname(p),exist_ok=True);t=table(q);Image.fromarray(a.round().clip(0,255).astype("uint8")).save(p,qtables=[t,t],subsampling=0,optimize=True);return os.path.getsize(p)
g=lambda p:np.asarray(Image.open(p).convert("L")).astype("f")
def err(p,a): b=np.asarray(Image.open(p)).astype("f");return float(np.sqrt(((a-b)**2).mean()))
def lamps(f):
    a=g(f);id=os.path.basename(f)[:-11];h,w=a.shape[0]//3,a.shape[1]//3;o=np.zeros((h,3*w,3),"f")
    for i in range(9): o[:,i//3*w:(i//3+1)*w,i%3]=a[i//3*h:(i//3+1)*h,i%3*w:(i%3+1)*w]
    n=save(o,A+f"glow/{id}.jpg",80);s=np.concatenate([np.asarray(Image.fromarray(o[:,k*w:(k+1)*w].round().astype("uint8")).resize((384,328),Image.BOX if 0 else Image.LANCZOS)) for k in range(3)],1).astype("f");m=0
    if not id.endswith("rear"): m=save(s,A+f"glow/half/{id}.jpg",80)
    return "lights",os.path.getsize(f),n,m,err(A+f"glow/{id}.jpg",o)
CELL=[(2,0),(3,0),(2,1),(3,1),(0,2),(1,2),(2,2),(3,2),(0,3),(1,3)]
def paint(f):
    a=g(f);id=os.path.basename(f)[:-4];o=np.zeros((656,1536,3),"f");o[:,:768]=a[:656,:768,None]
    c=[a[r*328:r*328+328,q*384:q*384+384] for q,r in CELL]
    for k,(x,y) in enumerate(((768,0),(1152,0),(768,328),(1152,328))):
        t=(c[1:4],c[4:7],c[7:10],[c[0]]*3)[k]
        for j in range(3): o[y:y+328,x:x+384,j]=t[j]
    n=save(o,A+f"coat/{id}.jpg",82);return "paint",os.path.getsize(f),n,0,err(A+f"coat/{id}.jpg",o)
def rims(f):
    a=g(f);cw,ch=a.shape[1]//3,a.shape[0]*2//5;hw,hh=cw//2,ch//2;o=np.zeros((ch,cw+3*hw,3),"f")
    for j in range(3): o[:,:cw,j]=a[:ch,j*cw:(j+1)*cw]
    for i in range(9):
        for q in range(2): n=i*2+q;r,c=divmod(n,6);x=cw+i//3*hw;o[q*hh:(q+1)*hh,x:x+hw,i%3]=a[ch+r*hh:ch+(r+1)*hh,c*hw:(c+1)*hw]
    p=A+"rim/"+os.path.basename(f);n=save(o,p,84);return "rims",os.path.getsize(f),n,0,err(p,o)
def go(j): return j[0](j[1])
if __name__=="__main__":
    L=sorted(glob.glob(A+"*-lights.jpg"));P=sorted(glob.glob(A+"paint/*.jpg"));R=sorted(glob.glob(A+"rims/*.jpg"))
    if sys.argv[1:]: L,P,R=L[::30],P[::30],R[::200]
    J=[(lamps,f) for f in L]+[(paint,f) for f in P]+[(rims,f) for f in R]
    with ProcessPoolExecutor(4) as t: O=list(t.map(go,J,chunksize=4))
    for k in ("lights","paint","rims"):
        o=[x for x in O if x[0]==k];print(k,len(o),"was",sum(x[1] for x in o)//1000,"kB now",sum(x[2] for x in o)//1000,"kB, half",sum(x[3] for x in o)//1000,"kB, off by",round(np.mean([x[4] for x in o]),2),"of 255, worst",round(max(x[4] for x in o),2))
