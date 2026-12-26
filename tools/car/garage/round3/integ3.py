# adds the finished cars of this round to the garage list
import json,os,re,shutil,glob
S="/tmp/claude-0/s/462911085653/scratchpad/";D=json.load(open(S+"garage/data.json"));D=[d for d in D if not d["k"].startswith("n3_")]
slug=lambda d:re.sub(r"[^a-z0-9]+","-",((d["make"]+" " if d["make"]!="Bikes" else "")+d["name"]).lower()).strip("-")
M={d["k"]:d for d in json.load(open(S+"r2/miss.json"))};SA="picture shared under the same license"
N=dict(rs5=("a5","Audi","RS5 Coupe (B9)","2017-2024","WillisChiejina","Audi RS5","75d636ab26b1423ca61ffd0fd758fd0a","by"),ttrs=("tt2","Audi","TT RS (8J)","2009-2014","TGRRRR","AUDI TT RS 2013 [low-poly]","94a30eec8f2b4ec6bf8c570ee80123e0","by"),
a3trim=(None,"Audi","A3 Sedan (8Y)","2020-2026","WillisChiejina","Audi A3 2021 trim","bb52322182cb47848a6b6ffd7b03bf87","by"),m5f10=("f10","BMW","M5 (F10)","2011-2016","Blueky","BMW M5 2012","b767bf3e6faf46d6b4919254996cb163","by"),
bora=("bora","Volkswagen","Jetta / Bora (Mk4)","1998-2005","lazercar","Volkwagen Jetta","171e82763aa34b9bb7b8c97ab8f85b61","sa"),e31=("e31","BMW","8 Series (E31)","1989-1999","Danik Semyvolos","BMW E31","64351cab0b9248c1b317618c48517b00","by"),
w201=("w201","Mercedes-Benz","190E (W201)","1982-1993","lazercar","Mercedes Benz 190","814e05995f544c5a89b3cb592c31b32b","sa"),ecl=("ecl","Mitsubishi","Eclipse (2G)","1995-1999","Dasins","Mitsubishi Eclipse","f55e11aec9de415190c92e41574a31b4","by"),
gto=("gto","Mitsubishi","3000GT / GTO","1990-2000","Tony","1991 Mitsubishi GTO/3000GT lowpoly","32e21554868f4f9eabed91087fa856b2","std"),q50=("q50","Infiniti","Q50","2013-2024","Tony","Infiniti Q50 Low Poly","8725ff2fa75d43b6875de818f3dddfb7","by"),
cl7=("acc7","Honda","Accord Euro R (CL7)","2002-2008","Carz_s13","Honda Accord Euro R CL7","776b467012554b22a2c5134a9a884645","sa"),s15=("s15","Nissan","Silvia (S15)","1999-2002","Dasins","Nissan Silvia S15 Remake","041574f8d2d04894b1ebda57d8faf354","by"),
bmw4=(None,"BMW","4 Series (F32)","2013-2020","Abang Asyraaf","BMW 4","e2b5c8cdee764e1cadca5a7d6b1f4126","by"),civ22=(None,"Honda","Civic Sedan (11th gen)","2021-2026","Ricy","Honda Civic 2022 (Free Download)","d5ca29a5d2f341b691118ffb5560b19b","by"),
polo=("polo","Volkswagen","Polo R WRC","2013-2017","NDesigns","Polo Volkswagen WRC Edition","36e056ed543b425c9e3c08a7376dfce3","by"),mini=("r53","Mini","Cooper S (R53)","2001-2006","popup_0509","mini cooper","1d4b375df33a4bd4b2ad226c69951219","by"),
maz3=(None,"Mazda","3 Hatchback","2013-2018","Antonis_zks","Mazda 3 Hatchback vector","4a169a5dec9f4407a47aa9b74f6bf5e4","by"),f01=(None,"BMW","7 Series (F01)","2008-2015","bharathsrk13","BMW 750d","75cf6cb2fb4540c4b5ee4e15a87b24d4","by"))
SKIP=set(os.environ.get("SKIP","w201").split());gone={"776b467012554b22a2c5134a9a884645","1d4b375df33a4bd4b2ad226c69951219"}|set(os.environ.get("GONE","").split())
for k,(old,mk,nm,yr,by,mo,uid,lic) in N.items():
    if k in SKIP or not os.path.exists(f"conv/out/{k}_b8.png"): print("waiting",k);continue
    for f in glob.glob(f"conv/out/{k}_[ab]?.png"): shutil.copy(f,S+"fleet/out/n3_"+os.path.basename(f))
    e=dict(k="n3_"+k,make=mk,name=nm,years=yr,by=by,model=mo,uid=uid,lic=lic,id=slug(M[old]) if old else slug(dict(make=mk,name=nm)))
    if lic=="sa": e["note"]=SA
    if uid in gone: e["gone"]=1
    i=next((i for i,d in enumerate(D) if d["make"]!="Bikes" and (d["make"].lower(),d["name"].lower())>(mk.lower(),nm.lower()) or d["make"]=="Bikes"),len(D));D.insert(i,e)
assert len({d.get("id") or slug(d) for d in D})==len(D);json.dump(D,open(S+"garage/data.json","w"),ensure_ascii=False,indent=0);print(len(D))
