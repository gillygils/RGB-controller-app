import json,struct
def patch(k,ren={},own=[]):          # ren: material old->new; own: (object, material, new material name): gives that object its own copy
    f=f"conv/glb/{k}.glb";b=open(f,"rb").read();n=struct.unpack("<I",b[12:16])[0];j=json.loads(b[20:20+n]);rest=b[20+n:]
    for m in j["materials"]:
        if m.get("name") in ren: m["name"]=ren[m["name"]]
    N=[m.get("name") for m in j["materials"]]
    for ob,ma,new in own:
        if new in N: continue
        i=N.index(ma);c=dict(j["materials"][i],name=new);j["materials"].append(c);N.append(new)
        for x in j["nodes"]:
            if x.get("name")==ob and "mesh" in x:
                for p in j["meshes"][x["mesh"]]["primitives"]:
                    if p.get("material")==i: p["material"]=len(N)-1
    s=json.dumps(j).encode();s+=b" "*(-len(s)%4);o=struct.pack("<II",len(s),0x4E4F534A)+s+rest;open(f,"wb").write(b[:8]+struct.pack("<I",12+len(o))+o)
patch("e60",ren={"BMW LOGO":"roundel"})
patch("tesY",own=[("Lights.Front","Glass","lampglass"),("Lights.Rear","Glass","rearglass")])
patch("camry",own=[("light_glass","Widows.001","lampglass"),("back_lights_glass","Widows.001","rearglass"),("Lower_lights","Widows.001","lampglass2")])
