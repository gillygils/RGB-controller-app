import json,urllib.request,urllib.parse,concurrent.futures as cf,time
W="audi;audi a3;audi a4;audi a5;audi s5;audi rs;audi tt;bmw;bmw m3;bmw m5;bmw e87;bmw 3 series;bmw z3;bmw e30;bmw 7;volkswagen;vw golf;golf gti;scirocco;polo;jetta;passat;honda civic;honda accord;acura;nsx;prelude;integra;mercedes;mercedes c class;mercedes e class;a class;amg;ford focus;ford fiesta;ford mustang;escort;chevrolet;camaro;corvette;cobalt;silverado;dodge charger;dodge ram;pickup truck;toyota;supra;celica;corolla;yaris;4runner;land cruiser;lexus;nissan;silvia;350z;370z;altima;infiniti;g35;mazda;mazda 3;miata;mx-5;subaru;impreza;wrx;forester;legacy;mitsubishi;eclipse;lancer;3000gt;hyundai;genesis;elantra;veloster;kia;stinger;kia optima;porsche 944;porsche;renault;megane;clio;peugeot;seat;leon;alfa romeo;giulia;tesla;mini cooper;hatchback;sedan;sports car;jdm;tuning car;coupe".split(";")
def q(w):
    out=[]
    for p in (1,2,3):
        u="https://blendswap.com/api/v1/assets?"+urllib.parse.urlencode(dict(q=w,page=p,per_page=50))
        for t in range(3):
            try: j=json.loads(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"garage-fetch/1.0"}),timeout=40).read());break
            except Exception as e: j=None;time.sleep(4*(t+1))
        if not j or not j.get("data"): break
        out+=j["data"]
        if len(j["data"])<20: break
    return out
R={}
with cf.ThreadPoolExecutor(4) as ex:
    for r in ex.map(q,W):
        for a in r: R[a["id"]]=a
json.dump(R,open("bsall.json","w"));V=[a for a in R.values() if a["asset_type"]=="model_3d" and ("car" in (a.get("category") or {}).get("slug","") or "car" in a["tags"] or "vehicle" in " ".join(a["tags"]))];print(len(R),len(V));print("; ".join(f'{a["id"]}:{a["title"][:38]}' for a in sorted(V,key=lambda a:a["title"].lower())))
