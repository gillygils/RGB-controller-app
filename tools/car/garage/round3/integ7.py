# adds the last batch of Blend Swap cars to the garage list
import json,os,re,shutil,glob
S="/tmp/claude-0/s/462911085653/scratchpad/";D=[d for d in json.load(open(S+"garage/data.json")) if not d["k"].startswith("b3_")]
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
M={d["k"]:d for d in json.load(open(S+"r2/miss.json"))};SA="picture shared under the same license"
N=dict(cobalt=("Chevrolet","Cobalt Coupe","2005-2010","londonleistone","Chevy Cobalt LT","21551","bs",""),
fiesta=("Ford","Fiesta (Mk6)","2008-2013","orbistertius","Ford Fiesta KD","9315","bsa",SA),
jcw=("Mini","Coupe John Cooper Works (R58)","2011-2015","MrChimp2313","John Cooper Works Mini","10318","bs",""))
R={l.split()[0]:l.split()[1:3] for l in open("conv/roofs7.txt")}
rf=[l for l in open(S+"fleet/roof.txt").read().splitlines() if not l.startswith("ROOF b3_")]
for k,(mk,nm,yr,by,mo,uid,at,note) in N.items():
    assert os.path.exists(f"conv/out/{k}_b8.png") and os.path.exists(f"conv/out/{k}_a9.png"),k
    for f in glob.glob(f"conv/out/{k}_[ab]?.png"): shutil.copy(f,S+"fleet/out/b3_"+os.path.basename(f))
    e=dict(k="b3_"+k,make=mk,name=nm,years=yr,by=by,model=mo,uid=uid,lic=at,id=slug(dict(make=mk,name=nm)))
    if note: e["note"]=note
    rf.append(f"ROOF b3_{k} {R[k][0]} {R[k][1]}")
    i=next((i for i,d in enumerate(D) if d["make"]!="Bikes" and (d["make"].lower(),d["name"].lower())>(mk.lower(),nm.lower()) or d["make"]=="Bikes"),len(D));D.insert(i,e)
assert len({d.get("id") or slug(d) for d in D})==len(D);json.dump(D,open(S+"garage/data.json","w"),ensure_ascii=False,indent=0);open(S+"fleet/roof.txt","w").write("\n".join(rf)+"\n");print(len(D))
