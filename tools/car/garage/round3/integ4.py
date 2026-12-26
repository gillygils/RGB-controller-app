# adds the Blend Swap cars to the garage list
import json,os,re,shutil,glob
S="/tmp/claude-0/s/462911085653/scratchpad/";D=[d for d in json.load(open(S+"garage/data.json")) if not d["k"].startswith("b_")]
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
M={d["k"]:d for d in json.load(open(S+"r2/miss.json"))};SA="picture shared under the same license"
N=dict(a6c6=("Audi","A6 (C6)","2004-2011","CVETKO","Audi A6","17880","bs",""),
a6c7=("Audi","A6 (C7)","2011-2018","carlospanganiban","Audi A6","13003","bsa","wheels by tahseen, tail lights by Claude, "+SA),
a5b8=("Audi","A5 Coupe (B8)","2007-2016","tahseen","Audi A5","2376","bsa",SA),
ep3=("Honda","Civic Type R (EP3)","2001-2005","heraSK","Honda Civic Type-R EP3 2005","13791","bsa",SA),
gr=("Subaru","Impreza WRX STI (GR)","2007-2014","lubomircenovsky","Subaru Impreza WRX STI","5738","bsa",SA),
charger=("Dodge","Charger (LD)","2011-2014","MAC2001","Dodge Charger 2011","19941","bsa","brakes by FuzzyPeachApple, "+SA))
R={l.split()[0]:l.split()[1:3] for l in open("conv/roofs4.txt")}
rf=[l for l in open(S+"fleet/roof.txt").read().splitlines() if not l.startswith("ROOF b_")]
for k,(mk,nm,yr,by,mo,uid,at,note) in N.items():
    assert os.path.exists(f"conv/out/{k}_b8.png") and os.path.exists(f"conv/out/{k}_a9.png"),k
    for f in glob.glob(f"conv/out/{k}_[ab]?.png"): shutil.copy(f,S+"fleet/out/b_"+os.path.basename(f))
    e=dict(k="b_"+k,make=mk,name=nm,years=yr,by=by,model=mo,uid=uid,lic=at,id=slug(M[k]))
    if note: e["note"]=note
    rf.append(f"ROOF b_{k} {R[k][0]} {R[k][1]}")
    i=next((i for i,d in enumerate(D) if d["make"]!="Bikes" and (d["make"].lower(),d["name"].lower())>(mk.lower(),nm.lower()) or d["make"]=="Bikes"),len(D));D.insert(i,e)
assert len({d.get("id") or slug(d) for d in D})==len(D);json.dump(D,open(S+"garage/data.json","w"),ensure_ascii=False,indent=0);open(S+"fleet/roof.txt","w").write("\n".join(rf)+"\n");print(len(D))
