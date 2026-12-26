import json,urllib.request,urllib.parse,time
M=json.load(open("../r2/miss.json"));A=json.load(open("../r2/all.json"));old={u for v in A.values() for u in v}
Q=dict(giulia="alfa romeo giulia quadrifoglio",a3p="audi a3 8p",a4b7="audi a4 b7",a4b8="audi a4 b8",a4b9="audi a4 b9",a5="audi a5",a6c5="audi a6 c5",a6c6="audi a6 c6",a6c7="audi a6 c7",a6c8="audi a6 c8",a3v="audi s3 sedan",a5b8="audi s5",tt2="audi tt 8j",e87="bmw e87",e38="bmw e38",e31="bmw 850",z3="bmw z3",f30="bmw f30",f10="bmw f10",g30="bmw g30",golf3="golf mk3",golf5="golf mk5",golf6="golf mk6",golf7="golf 7 gti",golf8="golf 8 gti",jetta6="vw jetta",bora="vw bora",polo="vw polo",sciro="vw scirocco",leon="seat leon")
R={}
for d in M:
    k=d["k"];qs=[Q.get(k) or (d["make"]+" "+d["name"].split("(")[0]).strip()];b=d["name"][d["name"].find("(")+1:-1] if "(" in d["name"] else ""
    if b: qs.append(d["make"].split("-")[0]+" "+b)
    qs.append(d["make"].split("-")[0]+" "+d["name"].split("(")[0].split("/")[0].strip()+" blender")
    for q in dict.fromkeys(qs):
        u="https://api.sketchfab.com/v3/search?"+urllib.parse.urlencode(dict(type="models",q=q,downloadable="true",count=24,sort_by="-likeCount"))
        for t in range(5):
            try: j=json.loads(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0"}),timeout=40).read());break
            except Exception as e: j=None;time.sleep(20*(t+1))
        for m in (j or {}).get("results",[]):
            if m["uid"] in old: continue
            R.setdefault(k,{})[m["uid"]]=dict(uid=m["uid"],name=m["name"],by=m["user"]["displayName"],faces=m["faceCount"],likes=m["likeCount"],lic=(m.get("license") or {}).get("label"),date=m["publishedAt"][:10],desc=(m.get("description") or "")[:400],th=sorted(m["thumbnails"]["images"],key=lambda i:abs(i["width"]-256))[0]["url"])
        time.sleep(1.2)
    json.dump(R,open("sk.json","w"));print(k,len(R.get(k,{})),flush=True)
print("END")
