# puts the 23 new real models in the list and takes out every car that is still one of ours
import json,os,re,shutil,glob
S="/tmp/claude-0/s/462911085653/scratchpad/";D=json.load(open(S+"garage/data.json"));json.dump(D,open(S+"garage/data.before113.json","w"),ensure_ascii=False,indent=0)
B=json.load(open("bk_all.json"));W=json.load(open("bkwant.json"));src=json.load(open("src.json"))
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
sk={}
for f in ("th2.json","ths.json"):
    for _,u in json.load(open(f)): sk[u["uid"]]=u
def bk(k):
    n,a=W[k];i,v=next((i,v) for i,v in B.items() if v["name"].strip().startswith(n[:14]) and v["by"].startswith(a));return dict(by=v["by"].strip(),model=v["name"].strip(),uid=i,lic="bk")
def s(uid,lic="by"): u=sk.get(uid) or next(v for v in src.values() if v["uid"]==uid);return dict(by=u["by"].strip(),model=u["name"].strip(),uid=uid,lic=lic)
# old key: (new key, source, name, years, note)
M=dict(r82=("r82",bk("r82")),g20=("g20",bk("g20")),e60=("e60",bk("e60")),f82=("f82",bk("f82")),s550=("s550b",bk("s550b")),s650=("s650",bk("s650")),
 f150=("f150",bk("f150"),"F-150 Raptor (14th gen)","2021-2026"),velo=("velo",bk("velo"),"Veloster (1st gen)","2011-2018"),camry=("camry",bk("camry"),"Camry (XV50)","2011-2014"),tesS=("tesS",bk("tesS")),a90=("a90",bk("a90")),
 evox=("evox",s("8d23e1aabcf740f295c9cfcb3140c5f2")),char69=("char69",s("acd309e99b6144a2b10b389ea94e06c9")),crown=("cvpi",s("9f30d360cee343efb5a441978ddb57bd")),tt1=("tt1",s("00485115ec44468b82cec1b587160a5f","std")),cam1=("cam69",s("523cd491be494b76a665029c20000336")),
 e39=("e39d",s("113469cb9f184bfd9b8d43f8c9fed4e1")),golf2=("golf2d",s("next") if 0 else None),z32=("z32d",s("d02f9b17ec68470389d058dc52f0aec5")),tacoma=("tacomad",s("f13b2c73a13147a69a6d2a83f72b2505")),
 jzx100=("jzx100d",s("383483429d0e43378b7e049804b08fc4"),"Mark II (JZX100)","1996-2000"),w211=("w212d",s("119c5e10733142b197aa53b86f6aeb04"),"E-Class (W212)","2009-2016"),prel=("prel",s("f2d1ef9e746746fcb78cc63e2fcb1b0e"),"Prelude (4th gen)","1991-1996"))
g=[u for u in list(sk.values()) if "teofels" in (u["by"]+str(u.get("user"))).lower()]
if not g: 
    A=json.load(open("all.json"));g=[u for v in A.values() for u in v.values() if "teofels" in (u["by"]+u.get("user","")).lower() and "olf" in u["name"]]
print("golf2",[(u["name"],u["by"],u["uid"],u["lic"]) for u in g]);M["golf2"]=("golf2d",dict(by=g[0]["by"],model=g[0]["name"],uid=g[0]["uid"],lic="by"))
out=[]
for d in D:
    if d["k"] in M:
        m=M[d["k"]];k=m[0];assert d["by"]=="Claude" and os.path.exists(f"conv/out/{k}_b8.png"),k
        for f in glob.glob(f"conv/out/{k}_[ab]?.png"): shutil.copy(f,S+"fleet/out/r_"+os.path.basename(f))
        e=dict(d,id=d.get("id") or slug(d),k="r_"+k,**m[1]);e.pop("note",None)
        if len(m)>2: e["name"],e["years"]=m[2:4]
        out.append(e)
    elif d["by"]=="Claude": continue
    else: out.append(d)
json.dump(out,open(S+"garage/data.json","w"),ensure_ascii=False,indent=0);print(len(out),[ (d["make"],d["name"],d["years"],d["by"],d["model"],d["lic"]) for d in out if d["k"].startswith("r_")])
