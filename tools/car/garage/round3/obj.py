# names of every model in the public Objaverse list that could be one of the missing cars
import json,gzip,urllib.request,re,concurrent.futures as cf
B="https://huggingface.co/datasets/allenai/objaverse/resolve/main/metadata/"
ls=json.load(urllib.request.urlopen("https://huggingface.co/api/datasets/allenai/objaverse/tree/main/metadata?recursive=false&limit=1000"));F=[f["path"].split("/")[-1] for f in ls];print(len(F),F[:2],sum(f.get("size",0) for f in ls)/1e6,"MB",flush=True)
car=re.compile(r"audi|bmw|merced|benz|volkswagen|\bvw\b|golf|scirocco|polo|jetta|bora|seat|leon|honda|civic|accord|acura|nsx|tsx|integra|toyota|supra|corolla|yaris|lexus|nissan|350z|370z|skyline|silvia|altima|infiniti|mazda|miata|mx-?5|subaru|impreza|wrx|forester|legacy|mitsub|eclipse|3000gt|gto|hyundai|kia|genesis|stinger|elantra|ford|mustang|focus|fiesta|escort|chev|camaro|corvette|cobalt|silverado|dodge|charger|\bram\b|chrysler|tesla|porsche|944|renault|megane|clio|peugeot|208|alfa|giulia|chaser|cresta|mark ii|land ?cruiser|4runner|celica|gt86|gr86|\bmini\b|r53|cooper",re.I)
def one(f):
    for t in range(4):
        try: d=json.loads(gzip.decompress(urllib.request.urlopen(B+f,timeout=60).read()));break
        except Exception as e: err=e
    else: return [("ERR",f,str(err))]
    return [dict(uid=u,name=m["name"],by=m["user"].get("displayName") or m["user"]["username"],user=m["user"]["username"],lic=m.get("license"),faces=m.get("faceCount"),likes=m.get("likeCount"),desc=(m.get("description") or "")[:600],tags=[t["name"] for t in m.get("tags",[])],th=(m.get("thumbnails",{}).get("images") or [{}])[0].get("url")) for u,m in d.items() if car.search(m["name"])]
R=[]
with cf.ThreadPoolExecutor(8) as ex:
    for r in ex.map(one,F): R+=r
json.dump(R,open("obj.json","w"));print(len(R),[r for r in R if isinstance(r,tuple)][:3])
