# fpack.py KEY id : front.py's passes -> car/<id>-front.jpg, -front-lights.jpg and car/paint/<id>-front.jpg.
# Eight lights: four side by side in each blade, counted from left to right as you look at the bike. They sit at the top of the
# blade and shine down it, so they are clearly apart there and run into each other further down.
import sys,json,numpy as np
from PIL import Image
sys.path.insert(0,"/tmp/claude-0/s/462911085653/scratchpad/paint");from comp import up
A="/home/user/RGB-controller-app/car/";OUT="/tmp/claude-0/s/462911085653/scratchpad/drl/out/";LEDS=4;SPILL=.8;UNDER=.42
def blur(a,r):
    x=np.arange(-3*r,3*r+1);k=np.exp(-x*x/(2.*r*r));k/=k.sum()
    for ax in (0,1): a=np.apply_along_axis(lambda q:np.convolve(q,k,"same"),ax,a)
    return a
def blade(v):                                           # how much of each spot is blade, and where on it: u across, v down
    c=np.clip(v/9,0,1);ys,xs=np.nonzero(c>.5);seen=set();best=None;S=set(zip(ys.tolist(),xs.tolist()))
    while S:                                            # the biggest bright patch; small ones are mirrored in chrome
        st=[S.pop()];p=[]
        while st:
            y,x=st.pop();p.append((y,x))
            for q in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
                if q in S: S.remove(q);st.append(q)
        if best is None or len(p)>len(best): best=p
    P=np.array(best);m=np.zeros(c.shape,bool);m[P[:,0],P[:,1]]=True;y0,y1=P[:,0].min(),P[:,0].max();near=m.copy()
    for _ in range(4): n=near.copy();n[1:]|=near[:-1];n[:-1]|=near[1:];n[:,1:]|=near[:,:-1];n[:,:-1]|=near[:,1:];near=n
    H,W=c.shape;L=np.zeros(H);R=np.ones(H);rows=np.arange(y0,y1+1);l=np.array([np.nonzero(m[y])[0].min() for y in rows]);r=np.array([np.nonzero(m[y])[0].max() for y in rows])+1
    L=np.interp(np.arange(H),rows,l);R=np.interp(np.arange(H),rows,r);u=(np.arange(W)[None]+.5-L[:,None])/np.maximum(4,(R-L))[:,None];v_=np.repeat(((np.arange(H)-y0)/(y1-y0))[:,None],W,1);print("blade",y0,y1,"width",int((r-l).max()));return c*near,near,u,v_
def layers(v,LEDS=4,glow=1.):
    c,near,u,d=blade(v);d=np.clip(d,0,1);s=.078+.10*d;C=(np.arange(LEDS)+.5)/LEDS;w=np.stack([np.exp(-((u-q)/s)**2/2) for q in C]);w/=np.maximum(w.sum(0),1e-6)
    hot=np.stack([np.exp(-((u-q)/.075)**2-((d-.24)/.075)**2) for q in C]);spill=np.where(near,0,np.minimum(v,.45))*SPILL/LEDS;out=[]
    for i in range(LEDS):
        g=c*(w[i]*(.78-.30*d)+.30*hot[i]);out.append(g+spill+glow*(.22*blur(g,4)+.55*blur(g,20)+.80*blur(g,60)))
    return out
def main(key,id):
    rd=lambda p:np.load(f"{OUT}{key}_{p}.npy").astype("f")
    Image.fromarray((np.clip(rd("0"),0,1)**(1/2.2)*255).round().astype("uint8")).save(f"{A}{id}-front.jpg",quality=90)
    H,W=rd("0").shape[:2];at=np.zeros((H*3,W*3));
    for i,g in enumerate(layers(rd("r").max(2))+layers(rd("l").max(2))): r,c=divmod(i,3);at[r*H:r*H+H,c*W:c*W+W]=np.sqrt(np.clip(g/1.6,0,1))
    Image.fromarray((at*255).round().astype("uint8")).save(f"{A}{id}-front-lights.jpg",quality=84,optimize=True)
    # the small picture for the list, lit white
    c=np.clip(rd("0"),0,1)*.75
    for i in range(8): r,k=divmod(i,3);c=c+(at[r*H:r*H+H,k*W:k*W+W]**2*1.6)[...,None]*np.array((.55,.85,1.1))
    c=(1-np.exp(-c*1.35))**(1/2.2);Image.fromarray((c*255).astype("uint8")).crop((70,60,690,395)).resize((222,120),3).save(f"{A}small/{id}-front.jpg",quality=82)
    gain=lambda p:np.clip((rd(p)[...,1]-rd(p)[...,0])*2,0,None);paint(rd("m"),[gain("0p")]+[gain("rp")*SPILL/LEDS]*4+[gain("lp")*SPILL/LEDS]*4,f"{A}paint/{id}-front.jpg")
def paint(mask,G,file):                                 # the paint, as tools/car/garage/paint/pack.py does it
    M=(np.clip(mask[...,0],0,1)*255).astype("uint8");half=lambda a:np.asarray(Image.fromarray(a.astype("f")).resize((380,323),Image.BOX));a=np.zeros((1312,1536),"f");a[:656,:768]=np.pad(M,((0,10),(0,8)),mode="edge")
    for g,(c,r) in zip(G,[(2,0),(3,0),(2,1),(3,1),(0,2),(1,2),(2,2),(3,2),(0,3),(1,3)]): h=np.pad(half(up(half(g),M)),((0,5),(0,4)),mode="edge");a[r*328:r*328+328,c*384:c*384+384]=np.sqrt(np.clip(h/2,0,1))*255
    Image.fromarray(a.round().astype("uint8")).save(file,quality=82,optimize=True)
def both(key,id):
    """front.py with SEE=both: the LEDs two by two (0-3), then the light strips below in five parts, front to back (4-8)."""
    rd=lambda p:np.load(f"{OUT}{key}_both_{p}.npy").astype("f");own=.3                      # the bike's own blue sends back this much
    H,W=rd("0").shape[:2];gain=lambda p:np.clip((rd(p)[...,1]-rd(p)[...,0])*2,0,None);lit=lambda p:rd(p)[...,0]+own*gain(p)
    Image.fromarray((np.clip(rd("0"),0,1)**(1/2.2)*255).round().astype("uint8")).save(f"{A}{id}-both.jpg",quality=90)
    P=[g*1.75 for g in layers(lit("rp"),2,3.2)+layers(lit("lp"),2,3.2)]+[g+.35*blur(g,9)+.22*blur(g,30) for g in (np.clip(lit(f"{i}p"),0,2)*UNDER for i in range(1,6))]
    at=np.zeros((H*3,W*3))
    for i,g in enumerate(P): r,c=divmod(i,3);at[r*H:r*H+H,c*W:c*W+W]=np.sqrt(np.clip(g/1.6,0,1))
    Image.fromarray((at*255).round().astype("uint8")).save(f"{A}{id}-both-lights.jpg",quality=82,optimize=True)
    c=np.clip(rd("0"),0,1)*.75
    for i,g in enumerate(P): c=c+g[...,None]*(np.array((.55,.85,1.1)) if i<4 else np.array((.45,.12,1.)))
    c=(1-np.exp(-c*1.35))**(1/2.2);Image.fromarray((c*255).astype("uint8")).crop((40,70,740,449)).resize((222,120),3).save(f"{A}small/{id}-both.jpg",quality=82)
    paint(rd("m"),[gain("0p")]+[gain("rp")*SPILL/2]*2+[gain("lp")*SPILL/2]*2+[gain(f"{i}p")*UNDER for i in range(1,6)],f"{A}paint/{id}-both.jpg")
if __name__=="__main__": (both if sys.argv[3:]==["both"] else main)(*sys.argv[1:3])
