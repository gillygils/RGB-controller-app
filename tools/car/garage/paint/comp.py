# comp.py out.jpg key:id:side ... : the app's own arithmetic, with paint, in a grid (one row per car, one column per colour)
import sys,numpy as np
from PIL import Image,ImageDraw
A="/home/user/RGB-controller-app/car/"
srgb=lambda h:np.array([int(h[i:i+2],16)/255. for i in(1,3,5)])
lin=lambda c:np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
PAL=[("Graphite",None),("Black","#0a0a0c"),("White","#e8e9ea"),("Silver","#a9adb2"),("Red","#b8101a"),("Blue","#1648b8"),("Yellow","#e8b40a"),("Green","#1f6b3a"),("Purple","#5a2a9a"),("Orange","#e2570f")]
import os
KB=float(os.environ.get("KB","2.2"))
C0=np.array((.07,.073,.08));T0=np.array((.8,.88,1))
from PIL import ImageFilter
def bx(a,r):
    for ax in (0,1):
        p=np.pad(a,[(r+1,r) if q==ax else (0,0) for q in (0,1)],mode="edge").cumsum(ax);n=a.shape[ax];a=(np.take(p,range(2*r+1,2*r+1+n),ax)-np.take(p,range(0,n),ax))/(2*r+1)
    return a
def up(g,m):                                            # half-size gain -> full size: fill in around the paint first, so edges stay clean
    ml=np.asarray(Image.fromarray(m).resize((g.shape[1],g.shape[0]),Image.BOX))/255.;w=ml.copy();n=g.copy()
    f=np.where(ml>.5,g/np.maximum(ml,.5),0);w=(ml>.5).astype(float)
    a=f*w;b=w
    for r in (1,2,4,8,16):
        ga=bx(a.astype("f8"),r);gb=bx(b.astype("f8"),r);k=b<1e-3;a=np.where(k,ga,a);b=np.where(k,gb,b)
    f=np.where(w>0,f,a/np.maximum(b,1e-6));return np.asarray(Image.fromarray(f.astype("f")).resize((m.shape[1],m.shape[0]),Image.BICUBIC)).clip(0)
COAT=None
def car(key,id,side,cols,lights):
    if os.path.exists(A+f"paint/{id}.jpg"):             # what the app itself reads
        a=np.asarray(Image.open(A+f"paint/{id}.jpg").convert("L")).astype("f")/255.;M=np.clip((a[:646,:760]-.03)/.94,0,1);m=M[...,None]
        G=[np.asarray(Image.fromarray((a[r*328:r*328+323,c*384:c*384+380]).astype("f")).resize((760,646),Image.BILINEAR))**2*2 for c,r in [(2,0),(3,0),(2,1),(3,1),(0,2),(1,2),(2,2),(3,2),(0,3),(1,3)]]
    else: z=np.load(f"out/{key}_{side}.npz");M=z["mask"];G=[up(g.astype("f"),M) for g in z["gain"]];m=(M/255.)[...,None]
    b=(np.asarray(Image.open(A+id+".jpg").convert("RGB"))/255.)**2.2*.62;at=np.asarray(Image.open(A+id+"-lights.jpg").convert("L"))/255.;H,W=b.shape[:2];O=[]
    for c in cols:
        d=0 if c is None else lin(srgb(c))-(C0 if COAT is None else COAT[3]);d0=0 if c is None else lin(srgb(c))-(C0 if COAT is None else np.array(COAT[:3]));x=b+m*d0*G[0][...,None]*.62*T0*KB
        for i,l in enumerate(lights):
            if i+1>=len(G): break
            r,q=divmod(i,3);s=at[r*H:r*H+H,q*W:q*W+W]**2*1.6;x=x+s[...,None]*l+m*d*G[i+1][...,None]*l
        x=np.maximum(x,0);p=x.max(2,keepdims=True);x=x+(p-x)*np.clip((p-1.1)*.22,0,.55);x=1-np.exp(-x*1.25);O.append(x**(1/2.2))
    return O
if __name__=="__main__":
    out=sys.argv[1];rows=[a.split(":") for a in sys.argv[2:]];L=[(.35,.10,.9)]*3+[(.12,.35,1)]*3+[(.9,.15,.45)]*3;w,h=380,250;S=Image.new("RGB",(w*len(PAL)//2,h*2*len(rows)));d=ImageDraw.Draw(S)
    for i,(k,id,side) in enumerate(rows):
        LL=[np.array(l)*.8 for l in L] if side=="front" else [np.zeros(3)]*6+[np.array((1,.03,.02))]+[np.array((.35,.1,.9))]
        for j,(nm,x) in enumerate(zip(PAL,car(k,id,side,[c for _,c in PAL],LL))):
            im=Image.fromarray((x*255).astype("uint8")).crop((30,120,760,600)).resize((w,h),3);X,Y=j%5*w,(i*2+j//5)*h;S.paste(im,(X,Y));d.text((X+6,Y+6),nm[0],fill="white")
    S.save(out,quality=90)
