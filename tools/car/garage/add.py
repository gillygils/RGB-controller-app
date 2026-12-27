# add.py key... : makes the pictures of new cars and puts them in garage.js, each after the car that comes before it in data.json
import sys,json,re,apppack as a
G=a.A+"garage.js";L=open(G).read().split("\n");ids=[a.slug(d) if d["k"]!="golf" and not d.get("id") else d.get("id") or "front" for d in a.D]
for i,d in enumerate(a.D):
    if d["k"] not in sys.argv[1:]: continue
    r=a.one(d)[0];r.pop("roof",None) if False else None;line="  "+json.dumps(r,ensure_ascii=False)+",";L=[l for l in L if f'"id": "{r["id"]}"' not in l]
    at=next(n for n,l in enumerate(L) if f'"id": "{ids[i-1]}"' in l);L.insert(at+1,line);print(r)
open(G,"w").write("\n".join(L))
