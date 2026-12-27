# comp.py out.jpg key:id:style:rimcolour:paint ...
import sys,numpy as np,org;sys.path.insert(0,"/tmp/claude-0/s/462911085653/scratchpad/paint");import os;os.environ.setdefault("KB","2.2")
from PIL import Image,ImageDraw
import importlib.util as iu;P=iu.spec_from_file_location("pc","/tmp/claude-0/s/462911085653/scratchpad/paint/comp.py");pc=iu.module_from_spec(P);P.loader.exec_module(pc)
A="/home/user/RGB-controller-app/car/";T0=np.array((.8,.88,1));L=[(.35,.10,.9)]*3+[(.12,.35,1)]*3+[(.9,.15,.45)]*3;L=[np.array(l)*.8 for l in L]
def tone(x): x=np.maximum(x,0);p=x.max(2,keepdims=True);x=x+(p-x)*np.clip((p-1.1)*.22,0,.55);return (1-np.exp(-x*1.25))**(1/2.2)
def one(key,id,sty,rc,pt,front="front"):
    b=(np.asarray(Image.open(A+id+".jpg").convert("RGB"))/255.)**2.2*.62;at=np.asarray(Image.open(A+id+"-lights.jpg").convert("L"))/255.;H,W=b.shape[:2];x=b
    for i,l in enumerate(L): r,q=divmod(i,3);s=at[r*H:r*H+H,q*W:q*W+W]**2*1.6;x=x+s[...,None]*l
    if pt:
        z=np.load(f"/tmp/claude-0/s/462911085653/scratchpad/paint/out/{key}_front.npz");M=z["mask"];d=pc.lin(pc.srgb(pt))-pc.C0;m=(M/255.)[...,None]
        for i,g in enumerate(z["gain"]): x=x+m*d*pc.up(g.astype("f"),M)[...,None]*(.62*T0*2.2 if i==0 else L[i-1])
    if sty:
        z=np.load(f"out/{key}.npz");(x0,y0,x1,y1),_=org.org(z["org"],z["mask"].shape);c=pc.lin(pc.srgb(rc));K=z[sty+"_K"].astype("f");G=z[sty+"_G"].astype("f");w=0
        for i in range(len(K)): w=w+(K[i][...,None]+c*G[i][...,None])*(.62*T0 if i==0 else L[i-1])
        a=(z["mask"]/255.)[...,None];x=x.copy();x[y0:y1,x0:x1]=x[y0:y1,x0:x1]*(1-a)+w*a
    return tone(x)
if __name__=="__main__":
    I=sys.argv[2:];n=3;w,h=640,420;S=Image.new("RGB",(n*w,-(-len(I)//n)*h));d=ImageDraw.Draw(S)
    for i,q in enumerate(I):
        k,id,s,r,p=(q.split(":")+["","",""])[:5];im=Image.fromarray((one(k,id,s,r or "#c4c6ca",p)*255).astype("uint8")).crop((40,150,750,616)).resize((w,h),3);S.paste(im,(i%n*w,i//n*h));d.text((i%n*w+6,i//n*h+6),q,fill="white")
    S.save(sys.argv[1],quality=90)
