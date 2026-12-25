# swaps finished Sketchfab models into the garage list. old key -> new key, plus new name/years where the car differs
import json,os,re,shutil,glob
S="/tmp/claude-0/s/462911085653/scratchpad/";U=json.load(open(S+"sf/use.json"));P=json.load(open(S+"sf/puse.json"));D=json.load(open(S+"garage/data.json"))
same="r81 e34 z4 cam3 c3 s197 eg fk8 s2k evo6 beetle g82 hura rx8 r35 r32 rz34 va gnx c300 celica mr2 a80 octavia ae86 brz gc8 gt86 ek9 passat s30 taycan sierra dc5 mus67".split()
M={k:(k,None,None) for k in same};M.update(golf1=("golf1n",None,None),fgt=("fgt","GT (2nd gen)","2017-2022"),dc2=("dc2","Integra Type R (DB8)","1995-2001"),p996=("p996",None,None),
 s197=("s197","Mustang (S197)","2005-2009"),gc8=("gc8","Impreza 22B STI (GC8)","1992-2000"),p992=("c992a","911 Turbo S (992)","2020-2026"),p991=("c991","911 Turbo S (991)","2013-2019"),p997=("c997",None,None),p993=("c993b","911 RWB (993)","1994-1998"),p964=("c964","911 Singer style (964)","1989-1994"),cayman=("c718a","718 Cayman GT4","2019-2025"),c300=("c300","300C SRT8","2005-2010"))
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
src=lambda k:{"c997":U["p996"],"c991":P["c992a"]}.get(k) or P.get(k) or U[k]
out=[]
def bring(k):
    for f in glob.glob(S+f"sf/out/{k}_[ab]?.png"): shutil.copy(f,S+f"fleet/out/s_{os.path.basename(f)}")
for d in D:
    if d["k"] in M and os.path.exists(S+f"sf/out/{M[d['k']][0]}_b8.png"):
        k,nm,yr=M[d["k"]];x=src(k);d=dict(d,id=d.get("id") or slug(d),k="s_"+k,name=nm or d["name"],years=yr or d["years"],by=x["by"].strip(),model=x["name"].strip(),uid=x["uid"],lic="cc0" if k=="golf1n" else "by");bring(k)
        if k in("c997","c991"): d["note"]="reshaped for this app"
        if k=="ek9": d["note"]="based on a Civic by Louweee"
    elif d["k"]=="p944": bring("p944");d=dict(d,k="s_p944") if os.path.exists(S+"sf/out/p944_b8.png") else d
    out.append(d)
if os.path.exists(S+"sf/out/mt07_b8.png") and not any(d["k"]=="s_mt07" for d in out):
    bring("mt07");out.append(dict(k="s_mt07",make="Bikes",name="Yamaha MT-07",years="2021-2024",model="Motorcycle Yamaha - MT 07 2024",by="Nell_A4",uid="5dc9fd1a7d81449e853c12f4f8858972",lic="by"))
json.dump(out,open(S+"garage/data_new.json","w"),ensure_ascii=False,indent=0)
n=[d["k"] for d in out if d["k"].startswith("s_")];print(len(out),len(n),"waiting:",[k for k,v in M.items() if not os.path.exists(S+f"sf/out/{v[0]}_b8.png")])
