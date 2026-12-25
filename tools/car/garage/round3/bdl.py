import json,urllib.request,sys,os
def post(i):
    r=urllib.request.Request("https://blendswap.com/api/v1/downloads",data=json.dumps({"asset_id":int(i)}).encode(),headers={"User-Agent":"garage-fetch/1.0","Content-Type":"application/json"},method="POST")
    try: return json.loads(urllib.request.urlopen(r,timeout=60).read())
    except urllib.error.HTTPError as e: return {"err":e.code,"body":e.read().decode()[:400]}
for i in sys.argv[1:]:
    j=post(i);s=json.dumps(j);d=j.get("data",j);u=d.get("url") or d.get("download_url") or next((f.get("url") or f.get("download_url") for f in d.get("files",[]) if f.get("url") or f.get("download_url")),None)
    print(i,{k:v for k,v in d.items() if k not in("url","download_url","files","description","asset")} if isinstance(d,dict) else s[:300],flush=True)
    if not u: print("  no link",s[:500]);break
    n=d.get("filename") or u.split("?")[0].split("/")[-1];os.makedirs(f"bl/{i}",exist_ok=True)
    try: b=urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"garage-fetch/1.0"}),timeout=100).read();open(f"bl/{i}/{os.path.basename(n)}","wb").write(b);print("  saved",os.path.basename(n),len(b)//1000,"kB",b[:12],flush=True)
    except Exception as e: print("  fetch failed",str(e)[:120]);json.dump(j,open(f"bl/{i}.json","w"));break
