# addface.py : writes the headlight views into garage.js (run after apppack.py and rims/addwheels.py)
import json,re
A="/home/user/RGB-controller-app/garage.js"
FACE={"yamaha-mt-07":{"id":"yamaha-mt-07-front","roof":.05,"floor":.70,"leds":8,"by":"Gils Custom"}}
s=open(A).read();L=s.split("\n");n=0
for i,l in enumerate(L):
    m=re.match(r'(\s*)(\{"id": "([^"]+)".*\})(,?\s*\]?;?)$',l)
    if not m: continue
    d=json.loads(m[2]);d.pop("face",None)
    if d["id"] in FACE: d["face"]=FACE[d["id"]];n+=1;L[i]=m[1]+json.dumps(d,ensure_ascii=False)+m[4]
s="\n".join(L);t=" * face: its headlight up close, for lights built into it: the picture, where it sits in it, how many LEDs from left to right, and who made the boards. */"
if " * face:" not in s: s=s.replace("(red, green, blue) and of the lamps. */","(red, green, blue) and of the lamps.\n"+t,1)
assert " * face:" in s and n==len(FACE);open(A,"w").write(s);print(n,"faces")
