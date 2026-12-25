import json,re,sys
import numpy as np
from donors import DN
T=json.load(open("targ.json"));C=json.load(open("conv/cars.json"));F=json.load(open("conv/fix.json"))
M={}
for l in """a4b5: a4b7 a6c5
a7: a4b8 a4b9 a5 a5b8 a3v g70 sting k5 q50 is3
e60: f10 e39 e38 w211 f30
g20: g30
n13: e87 w204
z4: z3
n9: e31
cam3: camaro4
n75: cobalt civ9 altima elan legacy acc7
n123: c5
f150: silv ram
n106: tacoma
lc200: runner lc80
c300: charger
sierra: escort
s197: sn95 fox
rs6: a3p
fk8: fl5
eg: ef
golf4: ep3 fn2 speed3 clio megane p208 leon sciro golf3 golf5 golf6 golf7 golf8 polo w176 w177 foc2 foc3 fiesta i30n grcor gryaris
golf1n: golf2
passat: jetta6 bora
e34: jzx90 jzx100 ls400 gs300 is300
n27: w201 w140
gt63: w205 w213
f82: rcf gencoupe is2
rz34: lc500 g37 g35 z34
n61: s15
a80: gto z32
prel: t180
celica: ecl
n77: a70 p944
n76: nb nc nd
r82: nsx2
va: vb gr
n82: forester
tt1: tt2
gt86: gr86
n207: r53
tesY: """.splitlines():
    a,b=l.split(":")
    for t in b.split(): M[t]=a
OV=json.load(open("over.json")) if __import__("os").path.exists("over.json") else {}
for k,v in OV.items():
    if k in T: T[k].update({q:w for q,w in v.items() if q not in("donor","fix","soft","f","r","c")});M[k]=v.get("donor",M.get(k))
def mid(q): a,b,c,d=map(np.array,q);return [q[0],q[1],((b+c)/2).tolist(),q[2],q[3],((a+d)/2).tolist()]
W={}
KEEP=dict(json.load(open("conv/fix.json")))
for t,a in M.items():
    if t==a or t in DN: continue
    k=t;s=T[k];d=DN[a];f=[];r=[]
    kx=s["W"]/d["W"];s=dict(s)
    for q in("lamp","tail"):                      # outer corners wrap round the side: do not pull the body out with them
        if s[q] and d[q] and k not in OV.get("free",[]):
            z=[list(p) for p in s[q]]
            for i in(2,3): e=d[q][i][0]*kx;z[i][0]=min(max(z[i][0],e-.06),e+.015)
            s[q]=z
    def hgt(q): return abs(q[1][1]-q[0][1]),(q[1][1]+q[0][1])/2,q[2][0]
    if s["gr"] and d["gr"]:
        (h0,c0,w0),(h1,c1,w1)=hgt(d["gr"]),hgt(s["gr"])
        if abs(h1-h0)>.12 or abs(c1-c0)>.10 or abs(w1-w0)>.24: s["gr"]=None
    if s["low"] and d["low"]:
        (h0,c0,w0),(h1,c1,w1)=hgt(d["low"]),hgt(s["low"])
        if abs(h1-h0)>.12 or abs(c1-c0)>.10: s["low"]=None
        elif abs(w1-w0)>.10: z=[list(p) for p in s["low"]];z[2][0]=z[3][0]=w0*kx+np.sign(w1-w0)*.10;s["low"]=z
    for q in("lamp","tail"):
        if s[q] and d[q]:
            z=[list(p) for p in s[q]]
            for i in(0,1): z[i][0]=d[q][i][0]*kx+float(np.clip(z[i][0]-d[q][i][0]*kx,-.17,.17))
            for i in range(4): z[i][1]=d[q][i][1]+float(np.clip(z[i][1]-d[q][i][1],-.16,.16))
            s[q]=z if z[2][1]-z[3][1]>.05 else None
    if s["lamp"] and d["lamp"]: f+=list(zip(mid(d["lamp"]),mid(s["lamp"])))
    if s["gr"] and d["gr"]: f+=list(zip(d["gr"],[[max(p[0],q[0] if q[0]<.05 and p[0]<.05 else p[0]),p[1]] for p,q in zip(s["gr"],d["gr"])]))
    if s["low"] and d["low"]: f+=list(zip(d["low"],s["low"]))
    if s["tail"] and d["tail"]: r+=list(zip(mid(d["tail"]),mid(s["tail"])))
    o_=OV.get(k,{})
    zi=lambda P,x:float(np.interp(x,[p[0] for p in P],[p[1] for p in P]));pd,pt=d["pins"],s["pins"];X=[]
    segs=[(0,1)] if pd[2] is None or o_.get('pinfix') else [(0,1),(1,2),(2,3)]
    for i,j in segs:
        for q in (0,.33,.66,1) if (i,j)==segs[-1] else (0,.33,.66): b=pt[i]+(pt[j]-pt[i])*q;X.append((pd[i]+(pd[j]-pd[i])*q,(b,zi(s["roof"],b))))
    for q in (.3,.6,.88): X.append((pd[0]*q,(pt[0]*q,zi(s["hood"],pt[0]*q))))
    X.append((d["L"]-.22,(s["L"]-.22,zi(s["hood"],s["L"]-.22))))
    o=OV.get(k,{});W[t]=dict(donor={q:d[q] for q in("W","fo","wb","wr")},target={q:s[q] for q in("L","W","fo","wb","wr")},f=f+o.get("f",[]),r=r+o.get("r",[]),c=X if "c" not in o else o["c"],soft=o.get("soft",.03),sz=s["H"]/(C[a][3] and (d.get("H") or s["H"])))
    C[t]=[s["make"],s["name"],s["years"],C[a][3],C[a][4]];F[t]=dict(F.get(a,{}),glb=F.get(a,{}).get("glb",a),**{})
    F[t].update(o.get("fix",{}))
LM=json.load(open("conv/lamps.json"))
for t,a in M.items():
    if t==a or t in DN or not T[t]["tail"] or not DN[a]["tail"]: continue
    r=[q for _,q in W[t]["r"][:6]] if W[t]["r"] else None
    if not r: continue
    x=[q[0] for q in r];z=[q[1]+.099 for q in r];base=LM.get(a,{});LM[t]=dict(boxes=[[round(min(x)-.05,3),round(max(x)+.06,3),round(min(z)-.05,3),round(max(z)+.05,3)]],mats=base.get("mats") or ["*"],zm=round((min(z)+max(z))/2+.02,3))
    if base.get("test"): LM[t]["test"]=base["test"]
L_=dict(e39d=([.4,.9,.78,1.05],["Material.010","Material.009"],.93),golf2d=([.42,.85,.76,1.06],["phong5SG","phong6SG","phong7SG"],.92),tacomad=([.75,1.0,.85,1.35],["rear_lights","brake_lights"],1.1),jzx100d=([.2,.92,.78,1.0],["red1","red2"],.90),w212d=([.42,.95,.84,1.12],["mat_lights_glass","mat_lights_glass2"],.985),z32d=([.1,.88,.70,.95],["ztail"],.83))
for k,(b,m_,z) in L_.items(): LM[k]=dict(boxes=[b],mats=m_,zm=z)
D_=dict(a7=["Glass Transpearant Green Tint.002","Material.015","Material.028","Material.025"],gt63=["back headlight","back healight"],a4b5=["Glass_-_Red","Glass_-_Clear","Glass_-_Red_-_Rough_0.001","glass-white-bump","Glass_-_Clear_-_Bumps"],rs6=["taillight"],golf4=["GlassTaillight","GlassTaillightAmber","TaillightRedDeep","TaillightAmber"],tt1=["Glass"],e34=["headlight_signal_lights"],velo=["*"])
for t,a in M.items():
    if t in LM and a in D_ and t not in DN: LM[t]["mats"]=D_[a]
json.dump(LM,open("conv/lamps.json","w"))
json.dump(W,open("conv/warps.json","w"));json.dump(C,open("conv/cars.json","w"));json.dump(F,open("conv/fix.json","w"));json.dump(M,open("donmap.json","w"));print(len(W))
mine=set(T);print("not covered:",mine-set(M))
