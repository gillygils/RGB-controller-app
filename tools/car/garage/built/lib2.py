# Short way to write a sheet: D(base,key,make,name,years,size,fo,wb,wr,(cowl,windscreen top,back-window top,boot start),"""parts""",...)
# parts text, one per line:  kind  x.44,.69 x.42,.63 d.36,.64 X.4,.9  name=value       x = front, X = back, d = along the side
#                            lens .60,.672,.024 [colour]      a round lamp (negative = on the back)      plate .8     under .31,4.0
from sheets import CARS,derive,plate,under
import re
_b=dict(CARS["jzx90"]);_b.update(roof=[(1.42,.915),(1.60,1.020),(1.80,1.145),(2.00,1.262),(2.14,1.325),(2.34,1.370),(2.7,1.388),(3.1,1.384),(3.34,1.358),(3.52,1.290),(3.74,1.165),(3.96,1.045),(4.14,.965)],glass=(2.12,3.42,3.98),
 dlo=[(1.76,.925),(1.96,1.075),(2.12,1.200),(2.26,1.285),(2.6,1.312),(3.1,1.308),(3.32,1.278),(3.50,1.165),(3.62,1.030),(3.56,.950),(2.6,.930)],cabr=[.82,.87,.92,.955,.985,1.],tumble=.38,crown=.36,cab=.768,dr=.022,offf=[.07,.03,.01,.0,.002,.012,.030,.055,.11],pillars=[([(2.62,.90),(2.64,1.34)],.030),([(3.36,.90),(3.32,1.34)],.012)])
CARS["box4"]=_b
PIN={k:(c["roof"][0][0],c["glass"][0],c["glass"][1],c["roof"][-1][0]) for k,c in CARS.items()}
def num(v):
    try: return float(v)
    except ValueError: return v
def parse(t):
    P=[];L=[]
    for l in t.strip().splitlines():
        l=l.strip()
        if not l or l[0]=="#": continue
        w=l.split();k=w[0];kw={};pts=[]
        for a in w[1:]:
            if "=" in a: n,v=a.split("=");kw[n]=num(v)
            elif k in("lens","plate","under"): pts+=[num(q) for q in a.split(",")]
            else: v,z=a[1:].split(",");pts.append((a[0],float(v),float(z)))
        if k=="lens": L.append(tuple(pts))
        elif k=="plate": P.append(plate(*pts))
        elif k=="under": P.append(under(*pts))
        else: P.append((k,pts,kw))
    return P,L
def D(base,key,make,name,years,size,fo,wb,wr,pins,text,belt=None,nz=0,tz=0,**o):
    b=CARS[base];at=[(p,q) for p,q in zip(PIN[base],pins) if q];q=sorted([(0,0),(b["fo"],fo),(b["fo"]+b["wb"],fo+wb),(b["size"][0],size[0])]+at)
    bad=[(x,y) for x,y in zip(q,q[1:]) if y[1]<=x[1] or y[0]-x[0]<.012]
    for x,y in bad:                                          # two marks at the same spot: keep the axle or the end
        for z in (x,y):
            if z in at: at.remove(z);break
    n=derive(base,key,make,name,years,size,fo,wb,wr,at=at,**{k:v for k,v in o.items()});P,L=parse(text)
    n.update(parts=P,lens=L);n.setdefault("wings",[])
    if "wings" not in o: n["wings"]=[]
    if not n.get("hatch"):
        if "cabr" in n: n["cabr"]=n["cabr"][:6]
        if b.get("hatch") and "frr" not in o: n.pop("frr",None)
    H=size[2];kz=H/b["size"][2];sh=lambda c:sorted(c["shoulder"],key=lambda p:abs(p[0]-c["size"][0]/2))[0][1];B=sh(n)
    if belt or nz or tz:
        N=belt or B;f=lambda z:z*N/B if z<=B else N+(z-B)*(H-N)/(H-B)
        def g(d,z): w=max(0,1-d/1.4);v=max(0,(d-(size[0]-1.1))/1.1);return round(f(z)+(nz*w*w*(3-2*w) if w>0 else 0)+tz*v*v*(3-2*v),3)
        for k in("shoulder","hood","handles"): 
            if k not in o: n[k]=[(d,g(d,z)) for d,z in n[k]]
        for k in("roof",):
            if k not in o: n[k]=[(d,round(f(z)+tz*min(1,max(0,(d-(size[0]-1.1))/1.1))**2*(1 if d>pins[2] else 0),3)) for d,z in n[k]]
        if "dlo" not in o: n["dlo"]=[[(d,round(f(z),3)) for d,z in w] for w in n["dlo"]] if isinstance(n["dlo"][0],list) else [(d,round(f(z),3)) for d,z in n["dlo"]]
        if "gaps" not in o: n["gaps"]=[[(d,round(f(z),3)) for d,z in w] for w in n["gaps"]]
        if "pillars" not in o: n["pillars"]=[([(d,round(f(z),3)) for d,z in w],t) for w,t in n["pillars"]]
        if "creases" not in o: n["creases"]=[([(d,round(f(z),3)) for d,z in w],a,t) for w,a,t in n["creases"]]
        if "seams" not in o: n["seams"]=[[(a,v,round(f(z),3)) for a,v,z in w] for w in n["seams"]]
    PIN[key]=(n["roof"][0][0],n["glass"][0],n["glass"][1],n["roof"][-1][0]);return n
def lip(d,z,w=.60,c=.14,t=.018,a=.14): return [("paint",[(0,d,z,c,t,a),(w*.65,d-.015,z-.002,c,t,a),(w,d-.06,z-.018,c,t+.004,a*.7)])]
def wing(d,z,w=.66,drop=.10,c=.18,m="paint"): return [(m,[(0,d,z,c,.026,.10),(w*.66,d-.01,z-.002,c,.026,.10),(w*.94,d-.04,z-.02,c+.01,.030,.06),(w,d-.08,z-drop,c+.04,.034,0)])]
def roofspoil(d,z,w=.56,c=.22): return [("paint",[(0,d,z,c,.030,.18),(w*.7,d-.005,z-.006,c,.030,.18),(w,d-.02,z-.034,c,.034,.16)])]
def bigwing(d,z,w=.72,post=.55,h=.20,c=.24,m="paint"): return [(m,[(0,d,z,c,.026,.12),(w*.6,d,z,c,.026,.12),(w,d,z-.01,c,.026,.12)]),(m,[(post,d+.01,z,h+.07,.13,"post")])]      # the post goes down into the body
