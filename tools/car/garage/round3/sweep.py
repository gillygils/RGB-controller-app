import json,re,time,urllib.request,urllib.parse,concurrent.futures as cf
Q="""alfa romeo giulia quadrifoglio;audi a3 8p;audi a4 b7;audi a4 b8;audi a4 b9;audi a6 c5;audi a6 c8;audi s3 sedan;bmw e87;bmw f30;bmw g30;bmw e38;bmw z3;camaro 1998;camaro z28 catfish;cobalt ss;corvette c5;silverado;escort cosworth;fiesta st;focus rs;focus mk3;mustang fox body;mustang sn95;mustang cobra 1999;genesis g70;civic ef;civic 2012;civic si 2013;civic fl5;civic type r 2023;civic fn2;acura nsx 2017;honda nsx nc1;elantra n;genesis coupe;hyundai i30 n;infiniti g35;infiniti g37;kia k5;kia stinger;lexus gs300;toyota aristo;lexus is350;lexus is300;toyota altezza;lexus isf;lexus lc500;lexus ls400;toyota celsior;lexus rcf;mazdaspeed3;mazda 3 mps;miata nb;miata nc;miata nd;mx-5;mercedes a45;mercedes a class;mercedes c63;mercedes w204;mercedes w205;mercedes e class w213;mercedes w140;nissan 370z;nissan altima;peugeot 208;porsche 944;dodge ram 1500;renault clio rs;megane rs;seat leon;subaru forester;subaru legacy;subaru wrx 2022;tesla model y;toyota 4runner;celica gt four;celica st185;gr corolla;gr yaris;toyota gr86;land cruiser 80;jzx90;toyota mark ii;supra mk3;supra a70;golf mk3;golf mk5;golf gti mk6;golf mk7;golf mk8;jetta mk6;scirocco;bmw e36 stance;mercedes w212;mercedes w211;mercedes cls;bmw e39;350z;bmw m2 g87;honda prelude;integra type r;golf mk1;golf mk2""".split(";")
def q(w):
    out=[];u="https://api.sketchfab.com/v3/search?"+urllib.parse.urlencode(dict(type="models",q=w,downloadable="true",count=24))
    for _ in range(2):
        j=None
        for t in range(3):
            try: j=json.loads(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"garage-fetch/1.0"}),timeout=25).read());break
            except Exception: time.sleep(2*(t+1))
        if not j: break
        out+=[(w,m) for m in j["results"]];u=j.get("next")
        if not u: break
    return out
R={}
with cf.ThreadPoolExecutor(5) as ex:
    for r in ex.map(q,Q):
        for w,m in r: R.setdefault(m["uid"],dict(uid=m["uid"],name=m["name"],by=m["user"]["username"],lic=(m.get("license") or {}).get("label"),faces=m.get("faceCount"),likes=m.get("likeCount"),date=m.get("publishedAt","")[:10],q=w,img=max(m["thumbnails"]["images"],key=lambda i:i["width"] if i["width"]<=720 else 0)["url"],desc=(m.get("description") or "")[:600],tags=[t["name"] for t in m.get("tags",[])]))
json.dump(R,open("sweep.json","w"));print(len(R))
