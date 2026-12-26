import json,urllib.request,urllib.parse,time,re
from match import P
D=json.load(open("../garage/data.json"));M=json.load(open("../r2/miss.json"));S=json.load(open("shown.json"))
H=lambda u:json.loads(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0"}),timeout=30).read())
U={"WillisChiejina","Alecds","daniksemyvol"}
for i in (4,8,20,80,353,381,127,186,222,94): U.add(S[i][1]["user"])
uids=[d["uid"] for d in D if d.get("uid") and d.get("lic") not in("bk",) and len(d["uid"])==32]
for u in uids:
    try: U.add(H("https://api.sketchfab.com/v3/models/"+u)["user"]["username"])
    except Exception as e: pass
    time.sleep(.25)
print(len(U),flush=True);json.dump(sorted(U),open("users.json","w"));R={};have={d["uid"] for d in D}
for u in sorted(U):
    nxt="https://api.sketchfab.com/v3/search?"+urllib.parse.urlencode(dict(type="models",user=u,downloadable="true",count=24));n=0
    while nxt and n<4:
        try: j=H(nxt)
        except Exception as e: time.sleep(8);n+=1;continue
        for m in j["results"]:
            if m["uid"] not in have: R[m["uid"]]=dict(uid=m["uid"],name=m["name"],by=m["user"]["displayName"],user=u,faces=m["faceCount"],lic=(m.get("license") or {}).get("label"),th=sorted(m["thumbnails"]["images"],key=lambda i:abs(i["width"]-256))[0]["url"])
        nxt=j.get("next");n+=1;time.sleep(.5)
    json.dump(R,open("auth.json","w"))
print("END",len(R))
