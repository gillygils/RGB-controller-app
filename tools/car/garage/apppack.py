# The app's pictures: car/<id>.jpg (and <id>-rear), car/<id>-lights.jpg (nine lights), car/small/<id>.jpg, and the list in garage.js.
import json,os,re,subprocess,sys,numpy as np
from PIL import Image,ImageFilter
from concurrent.futures import ProcessPoolExecutor
A="/home/user/RGB-controller-app/";F="/tmp/claude-0/s/462911085653/scratchpad/fleet/";S="/tmp/claude-0/s/462911085653/scratchpad/garage/"
lin=lambda a:np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
bl=lambda a,r:np.asarray(Image.fromarray((np.clip(a,0,1)*255).astype("uint8")).filter(ImageFilter.GaussianBlur(r)))/255.
D=[d for d in json.load(open(S+"data.json")) if d["k"]=="golf" or os.path.exists(F+f"out/{d['k']}_n3.png") or os.path.exists(F+f"out/{d['k']}_a9.png")];roof={l.split()[1]:l.split()[2:4] for l in open(F+"roof.txt")}
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
def rd(p): return np.asarray(Image.open(p).convert("RGB").resize((760,646),3))/255.
sys.path.insert(0,'/tmp/claude-0/s/462911085653/scratchpad/paint');import spots
PATCH={"r_z32d":[(322,242,400,274)],"s_e34":[(365,242,403,280)],"s_r81":[(295,310,465,379)],"s_c992a":[(288,272,474,298)],"s_c993b":[(270,258,500,302)],"s_octavia":[(358,211,403,250)],"s_sierra":[(536,250,592,278)],"5":[(361,265,399,303)],"1":[(369,289,393,310)],"141":[(348,236,403,282)],"56":[(342,273,415,294)],"42":[(350,216,415,276),(182,226,246,244)]}      # lettering and badge marks on the back: filled from both sides
def rb(n,j):
    a=rd(f"{F}out/{n}_b{j}.png").copy()
    for x0,y0,x1,y1 in PATCH.get(n,[]): t=np.linspace(0,1,x1-x0)[None,:,None];a[y0:y1,x0:x1]=a[y0:y1,x0-3:x0].mean(1)[:,None]*(1-t)+a[y0:y1,x1:x1+3].mean(1)[:,None]*t
    for b in spots.CAR["back"].get(n,[]): a=spots.fill(a,b)
    return a
def one(d):
    n=d["k"];full=os.path.exists(f"{F}out/{n}_a9.png")
    if n=="golf": base=rd(A+"car/front.jpg");at=np.asarray(Image.open(A+"car/front-lights.jpg").convert("L"))/255.;P=[at[r*646:r*646+646,c*760:c*760+760]**2*1.6 for r in range(3) for c in range(3)]
    elif full: base=rd(f"{F}out/{n}_a0.png");P=[lin(rd(f"{F}out/{n}_a{j}.png")).max(2) for j in range(1,10)]
    else: base=rd(f"{F}out/{n}_n0.png");P=[lin(rd(f"{F}out/{n}_n{j}.png")).max(2)/3 for j in (1,1,1,2,2,2,3,3,3)]
    for b in spots.CAR["front"].get(n,[]): base=spots.fill(base,b);P=[spots.fill(g,b) for g in P]
    id="front" if n=="golf" else d.get("id") or slug(d)
    if n!="golf":
        at=np.zeros((646*3,760*3))
        for k,g in enumerate(P): g=g+.35*bl(g,9)+.22*bl(g,30);r,c=divmod(k,3);at[r*646:r*646+646,c*760:c*760+760]=np.sqrt(np.clip(g/1.6,0,1))
        Image.fromarray((base*255).astype("uint8")).save(f"{A}car/{id}.jpg",quality=88);Image.fromarray((at*255).astype("uint8")).save(f"{A}car/{id}-lights.jpg",quality=80)
    # small picture for the list: the car in soft violet and blue light
    c=lin(base)*.9;col=[(.35,.10,.9)]*3+[(.12,.35,1)]*3+[(.5,.10,.8)]*3
    for g,q in zip(P,col): c=c+g[...,None]*np.array(q)*.9
    c=np.clip(1-np.exp(-c*1.4),0,1)**(1/2.2);ro,fl=map(float,roof.get(n,(.29,.72)));mid=(ro+fl)/2;h=.62;y0=min(max(0,mid-h/2),1-h)
    os.makedirs(A+"car/small",exist_ok=True);Image.fromarray((c*255).astype("uint8")).crop((20,int(y0*646),760,int((y0+h)*646))).resize((222,120),3).save(f"{A}car/small/{id}.jpg",quality=80)
    back="rear" if n=="golf" else None
    if n!="golf" and os.path.exists(f"{F}out/{n}_b8.png"):                       # the back: six blinker steps, brake light, underglow
        back=id+"-rear";Image.fromarray((rb(n,0)*255).astype("uint8")).save(f"{A}car/{back}.jpg",quality=88);at=np.zeros((646*3,760*3))
        for k in range(8): g=lin(rb(n,k+1)).max(2)*(1.5 if k==7 else 1);g=g+.35*bl(g,9)+.22*bl(g,30);r,c_=divmod(k,3);at[r*646:r*646+646,c_*760:c_*760+760]=np.sqrt(np.clip(g/1.6,0,1))
        Image.fromarray((at*255).astype("uint8")).save(f"{A}car/{back}-lights.jpg",quality=80)
    return dict(id=id,make=d["make"],name=d["name"],years=d["years"],roof=round(ro,3),floor=round(fl,3),by=d["by"],model=d["model"],uid=d["uid"],**({"back":back} if back else {}),**({"cc0":1} if d.get("lic")=="cc0" else {}),**({"at":d["lic"]} if d.get("lic") in ("bk","std","sa","bs","bsa","3w") else {}),**({"gone":1} if d.get("gone") else {}),**({"was":d["was"]} if d.get("was") else {}),**({"note":d["note"]} if d.get("note") else {})),full
if __name__=="__main__":
    with ProcessPoolExecutor(int(sys.argv[1]) if len(sys.argv)>1 else 2) as ex: R=list(ex.map(one,D))
    L=[r for r,_ in R]
    open(A+"garage.js","w").write('/* Cars people can choose in Settings. Made by tools/car/garage/apppack.py.\n * id: the picture in car/. roof, floor: where the car sits in it, 0-1 down.\n * back: the picture of its back, for the Driving page.\n * by, model, uid: who made the 3D model, for the Credits page. On Sketchfab under CC BY 4.0,\n * or CC0 where it says cc0, its Free Standard license where at is "std",\n * or CC BY-SA 4.0 where at is "sa"; on BlenderKit where at is "bk", on 3D Warehouse where at is "3w".\n * On Blend Swap where at is "bs" (CC BY 4.0) or "bsa" (CC BY-SA 4.0). gone: no longer online.\n * was: the id of a car this one took the place of, so a saved pick moves over. */\nvar GARAGE = [\n'+",\n".join("  "+json.dumps(r,ensure_ascii=False) for r in L)+"\n];\n")
    print(len(L),"cars, sharp:",sum(f for _,f in R))
