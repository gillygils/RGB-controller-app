# the RS7 (C7) takes the place of the A6 (C7)
import json,os,re,shutil,glob
S="/tmp/claude-0/s/462911085653/scratchpad/";D=[d for d in json.load(open(S+"garage/data.json")) if d["k"] not in("b_a6c7","n5_rs7")]
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
for f in glob.glob("conv/out/rs7_[ab]?.png"): shutil.copy(f,S+"fleet/out/n5_"+os.path.basename(f))
e=dict(k="n5_rs7",make="Audi",name="RS7 (C7)",years="2013-2018",by="drbanana",model="Audi RS7 2014",uid="384931e3cff9451db310bc74e45b99b6",lic="by",id="audi-rs7-c7")
i=next(i for i,d in enumerate(D) if (d["make"].lower(),d["name"].lower())>("audi","rs7 (c7)"));D.insert(i,e)
r=open(S+"fleet/roof.txt").read()
if "n5_rs7" not in r: open(S+"fleet/roof.txt","a").write("ROOF n5_rs7 0.312 0.67\n")
assert len({d.get("id") or slug(d) for d in D})==len(D);json.dump(D,open(S+"garage/data.json","w"),ensure_ascii=False,indent=0);print(len(D),[d["name"] for d in D if d["make"]=="Audi"])
