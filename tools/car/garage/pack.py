import json,os,subprocess,numpy as np
from PIL import Image,ImageFilter
F="../fleet/";C=json.load(open(F+"cars.json"));P={str(s["n"]):s for s in json.load(open(F+"pick.json"))};T=json.load(open(F+"triage.json"))
lic={x["uid"]:x["lic"] for v in T.values() for x in v["use"]}
lin=lambda a:np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
bl=lambda a,r:np.asarray(Image.fromarray((np.clip(a,0,1)*255).astype("uint8")).filter(ImageFilter.GaussianBlur(r)))/255.
def save(k,base,zones):
    Image.fromarray((base*255).astype("uint8")).resize((560,476),3).save(f"cars/{k}.jpg",quality=86)
    out=[]
    for g in zones: g=g+.35*bl(g,7)+.22*bl(g,22);out.append(np.sqrt(np.clip(g/1.8,0,1)))
    Image.fromarray((np.dstack(out)*255).astype("uint8")).resize((560,476),3).save(f"cars/{k}-l.jpg",quality=84,subsampling=0)
D=[]
for n,c in C.items():
    fs=[f"{F}out/{n}_n{j}.png" for j in range(4)]
    if not all(map(os.path.exists,fs)): continue
    im=[np.asarray(Image.open(f).convert("RGB"))/255. for f in fs];save(n,im[0],[lin(x).max(2) for x in im[1:]])
    if n.startswith('a6c'): D.append(dict(k=n,make=c[0],name=c[1],years=c[2],model='Audi '+c[1],by='Claude',uid='',lic='made for this app'));continue
    if n=='b1': D.append(dict(k=n,make='Bikes',name='Three-cylinder naked bike',years='In the style of the 2014 to 2016 Yamaha MT-09',model='Three Cylinder Naked Street Bike',by='jamie3d',uid='0897a975845647919728095d117a6255',lic='CC Attribution'));continue
    p=P[n];D.append(dict(k=n,make=c[0],name=c[1],years=c[2],model=p["name"],by=p["user"],uid=p["uid"],lic=lic[p["uid"]]))
def rd(p): return np.frombuffer(subprocess.run(["convert",p,"-depth","16","rgb:-"],capture_output=True).stdout,"<u2").reshape(646,760,3)/65535.
z=[lin(rd(f"../car/hero_p{i}.png")).max(2) for i in range(9)];save("golf",rd("../car/hero_base.png"),[sum(z[0:3]),sum(z[3:6]),sum(z[6:9])])
D.append(dict(k="golf",make="Volkswagen",name="Golf R32 (Mk4)",years="2002-2004",model="Golf R32",by="nickbroad",uid="8171332b39be45e896a7fdf3c3e66354",lic="CC Attribution"))
D.sort(key=lambda d:(d["make"]=="Bikes",d["make"].lower(),d["years"],d["name"]));json.dump(D,open("data.json","w"));print(len(D),{d["lic"] for d in D})
