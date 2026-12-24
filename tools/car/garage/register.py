# hands finished models to the garage: register.py key...
import json,shutil,sys
sys.path.insert(0,".");import glob,importlib;from sheets import CARS
for f in sorted(glob.glob("more_*.py")): importlib.import_module(f[:-3])
F="../fleet/";G="../garage/data.json"
c=json.load(open(F+"cars.json"));x=json.load(open(F+"fix.json"));d=json.load(open(G));have={e["k"] for e in d}
for k in sys.argv[1:]:
    s=CARS[k];shutil.copy(f"glb/{k}.glb",F+f"glb/{k}.glb");c[k]=[s["make"],s["name"],s["years"],s["size"][0],"-y"];x[k]={"paint":["paint"]}
    if s["size"][2]>1.7: x[k]["z"]=.36
    e=dict(k=k,make=s["make"],name=s["name"],years=s["years"],model="",by="Claude",uid="",lic="")
    if k not in have: d.append(e)
bike=[e for e in d if e["make"]=="Bikes"];d=sorted([e for e in d if e["make"]!="Bikes"],key=lambda e:(e["make"].lower(),e["name"].lower()))+bike
json.dump(c,open(F+"cars.json","w"));json.dump(x,open(F+"fix.json","w"));json.dump(d,open(G,"w"),ensure_ascii=False)
