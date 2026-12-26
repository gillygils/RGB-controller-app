# measured marks of every car on the list, from its drawing (made earlier from photos and published sizes)
import sys,json,os,glob,importlib
S="/tmp/claude-0/s/462911085653/scratchpad/";sys.path.insert(0,S+"kit")
from sheets import CARS
for f in sorted(glob.glob(S+"kit/more_*.py")): importlib.import_module(os.path.basename(f)[:-3])
import numpy as np
PF=[(0,0),(.24,.006),(.45,.038),(.65,.140),(.79,.310),(.875,.486),(.927,.680),(.957,.88)];PB=[(0,0),(.28,.006),(.54,.030),(.73,.083),(.846,.188),(.911,.358),(.949,.608)]
def corners(P,poly=False):
    P=np.array(P,float);x0,x1=P[:,0].min(),P[:,0].max();w=x1-x0;a=P[P[:,0]<=x0+.4*w];b=P[P[:,0]>=x1-.4*w]
    return [[x0,a[:,1].min()],[x0,a[:,1].max()],[x1,b[:,1].max()],[x1,b[:,1].min()]]
T={}
mine=[d["k"].replace("s_p","p") for d in json.load(open(S+"garage/data.json")) if d["by"]=="Claude"]
for k in mine:
    if k not in CARS: print("no sheet",k);continue
    c=CARS[k];L,W,H=c["size"];hw=W/2;nf=c.get("nose",1.);nr=c.get("tail",1.);xf=lambda d:float(np.interp(d,[q[1]*nf for q in PF]+[1.3],[q[0] for q in PF]+[.985]))*hw;xr=lambda d:float(np.interp(L-d,[q[1]*nr for q in PB]+[1.2],[q[0] for q in PB]+[.985]))*hw
    fr=dict(lamp=[],grille=[],intake=[],red=[],plate=[],amber=[],chrome=[],black=[],gap=[],dent=[])
    for p in c["parts"]:
        for a,v,z in p[1]:
            if a=="x": fr[p[0]].append((v,z,"f"))
            elif a=="X": fr[p[0]].append((v,z,"r"))
            elif v<L/2: fr[p[0]].append((xf(v),z,"f"))
            else: fr[p[0]].append((xr(v),z,"r"))
    lens=c.get("lens",[]);LF=[(x,z) for x,z,s in fr["lamp"] if s=="f" and z>.45];LF=LF or [(l[0]+a,l[1]+b) for l in lens if l[0]>0 and l[1]>.45 for a in(-l[2],l[2]) for b in(-l[2],l[2])]
    G=[]                       # the main grille is the highest one that starts at the middle
    for p in c["parts"]:
        if p[0] in("grille","black","intake") and any(a=="x" for a,_,_ in p[1]):
            q=[(v if a=="x" else xf(v),z) for a,v,z in p[1] if a!="X"];zs=[z for _,z in q]
            if min(x for x,_ in q)<.06 and max(zs)-min(zs)>.03: G.append((np.mean(zs),q))
    G.sort(key=lambda g:-g[0]);R=[(x,z) for x,z,s in fr["red"] if s=="r"] or [(abs(l[0])+a,l[1]+b) for l in lens if l[0]<0 for a in(-l[2],l[2]) for b in(-l[2],l[2])]
    r=c["roof"]
    T[k]=dict(L=L,W=W,H=H,fo=c["fo"],wb=c["wb"],wr=c["wr"],pins=[r[0][0],c["glass"][0],c["glass"][1],r[-1][0]],roof=r,hood=c["hood"],lamp=corners(LF) if LF else None,gr=corners(G[0][1]) if G else None,low=corners(G[-1][1]) if len(G)>1 else None,tail=corners(R) if R else None,make=c["make"],name=c["name"],years=c["years"],mir=c.get("mirror"))
json.dump(T,open("targ.json","w"))
f=lambda q:" ".join(f"{x:.2f},{z:.2f}" for x,z in q) if q else "-"
for k,t in T.items(): print(k,t["L"],t["W"],t["H"],"| L",f(t["lamp"]),"| G",f(t["gr"]),"| I",f(t["low"]),"| T",f(t["tail"]))
