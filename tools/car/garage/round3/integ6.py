# adds the second batch of Blend Swap cars to the garage list
import json,os,re,shutil,glob
S="/tmp/claude-0/s/462911085653/scratchpad/";D=[d for d in json.load(open(S+"garage/data.json")) if not d["k"].startswith("b2_")]
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
M={d["k"]:d for d in json.load(open(S+"r2/miss.json"))};SA="picture shared under the same license"
N=dict(a4s=("Audi","A4 (B8)","2008-2016","amogh","Audi A4","8638","bs",""),
a4av=("Audi","A4 Avant (B8)","2008-2016","Neubi","Audi A4 2010","3696","bsa","wheels by tahseen, "+SA),
s5sb=("Audi","S5 Sportback (B8)","2009-2016","BlenderCentral","Audi S5 Rigged","3286","bsa",SA),
e92=("BMW","3 Series Coupe (E92)","2006-2013","ctdabomb","2011+ BMW 3 Series Coupe","10383","bsa","wheels by mikepan, "+SA),
b1m=("BMW","1M Coupe (E82)","2011-2012","mikepan","BMW 1 Series M In Cycles","4066","bsa",SA),
prel=("Honda","Prelude (5th gen)","1996-2001","GGCU","Honda Prelude V 3D model","22047","bsa",SA),
focus=("Ford","Focus (Mk3)","2011-2018","Ruff","Ford Focus","13780","bs",""))
R={l.split()[0]:l.split()[1:3] for l in open("conv/roofs6.txt")}
rf=[l for l in open(S+"fleet/roof.txt").read().splitlines() if not l.startswith("ROOF b2_")]
for k,(mk,nm,yr,by,mo,uid,at,note) in N.items():
    assert os.path.exists(f"conv/out/{k}_b8.png") and os.path.exists(f"conv/out/{k}_a9.png"),k
    for f in glob.glob(f"conv/out/{k}_[ab]?.png"): shutil.copy(f,S+"fleet/out/b2_"+os.path.basename(f))
    e=dict(k="b2_"+k,make=mk,name=nm,years=yr,by=by,model=mo,uid=uid,lic=at,id=slug(dict(make=mk,name=nm)))
    if note: e["note"]=note
    rf.append(f"ROOF b2_{k} {R[k][0]} {R[k][1]}")
    i=next((i for i,d in enumerate(D) if d["make"]!="Bikes" and (d["make"].lower(),d["name"].lower())>(mk.lower(),nm.lower()) or d["make"]=="Bikes"),len(D));D.insert(i,e)
assert len({d.get("id") or slug(d) for d in D})==len(D);json.dump(D,open(S+"garage/data.json","w"),ensure_ascii=False,indent=0);open(S+"fleet/roof.txt","w").write("\n".join(rf)+"\n");print(len(D))
