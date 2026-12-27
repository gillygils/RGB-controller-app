# build.py galaxie.pkl out.glb : the parts of the '64 Galaxie, with materials, the right width, and the glass the file lacks on one side
import bpy,bmesh,pickle,sys,math,numpy as np
from mathutils import Matrix
A=sys.argv[-2:];J=pickle.load(open(A[0],"rb"));bpy.ops.wm.read_factory_settings(use_empty=True);D=bpy.data;S=bpy.context.scene
MAT={"paint":((.07,.073,.08),.5,.32),"chrome":((.62,.63,.65),1,.10),"wheelcover":((.62,.63,.65),1,.12),"satin":((.50,.51,.53),.75,.42),"black":((.008,.008,.009),0,.6),"rubber":((.013,.013,.014),0,.75),"whitewall":((.55,.54,.51),0,.55),"glass":((.010,.011,.013),0,.04),"headlight":((.46,.48,.50),.15,.12),"amber":((.42,.15,.02),0,.18),"lens_red":((.30,.004,.006),0,.10),"lens_clear":((.55,.56,.58),.35,.08),"dark":((.03,.03,.032),.3,.5),"drop":((0,0,0),0,1)}
mats={}
def mat(n):
    if n not in mats:
        m=D.materials.new(n);m.use_nodes=True;b=m.node_tree.nodes["Principled BSDF"];c,me,ro=MAT[n];b.inputs["Base Color"].default_value=(*c,1);b.inputs["Metallic"].default_value=me;b.inputs["Roughness"].default_value=ro;mats[n]=m
    return mats[n]
def pick(name,k):                                       # what a part is made of
    g=name.split("|")[1].split("/")[1:];last=(g[-1] if g else "").split(".")[0];top=(g[0] if g else "root").split(".")[0]
    if not g: return "paint" if k!="none" else "drop"
    if last=="c1": return {"BLACK MATTE1":"rubber","White Metal Sky1":"whitewall"}.get(k,"rubber")
    if last=="c2": return "wheelcover"
    if top in ("g35","g27","g23","g102"): return "glass" if "Glass" in k else "chrome"
    if top=="g95": return "headlight" if "Glass_Blue" in k else "chrome"
    if last=="g101": return "amber"
    if top=="g18" or last in("g111","g101"): return {"[Color_000]1":"amber","[Color_003]":"dark"}.get(k,"chrome")
    if top=="g91": return "chrome"
    if top=="g93": return "black" if k=="[Color_009]" else "satin" if last not in("g14","g92","g15") else "chrome"
    if top in("g63","g64"): return {"g67":"chrome","g59":"chrome","g55":"chrome","g54":"chrome","g58":"lens_clear","g56":"lens_clear","g66":"lens_red" if "Gray" in k else "dark","g57":"lens_red" if "Gray" in k else "dark","g61":"lens_red" if k=="[Color_000]" else "dark"}.get(last,"black" if k in("[Color_009]","[Color_008]") else "chrome")
    if top=="g94": return "satin" if last in("g70","g71","g73") else "chrome" if last in("g75","g78") else "dark"
    if last in("g76","g12","g108","g74","g81","g109","g79","g77","g72","g68","g53","g39","g13"): return "chrome"
    return "paint"
V=np.concatenate([p["v"] for p in J["parts"] if "g88" not in p["name"]]);mid=float((np.percentile(V[:,0],.5)+np.percentile(V[:,0],99.5))/2);print("middle",round(mid,4),"half",round(float((V[:,0].max()-V[:,0].min())/2),3))
CUT=.135                                               # the file is about 27 cm wider than the car: taken out of the middle, so round lamps stay round
def shape(P):
    x=P[:,0]-mid;t=np.clip(x/.62,-1,1);P=P.copy();P[:,0]=x-CUT*t*(1.5-.5*t*t);return P
parts=list(J["parts"])
for p in J["parts"]:                                    # side glass: only drawn on one side
    if "/g102" in p["name"]: q=dict(p);q["v"]=p["v"].copy();q["v"][:,0]=2*mid-q["v"][:,0];q["name"]=p["name"]+"_m";q["flip"]=not p["flip"];parts.append(q)
LAMP=[];HEAD=[]
for p in parts:
    v=shape(p["v"])
    if "/g88" not in p["name"]: v[:,2]-=.045                  # as low as the real one: 55 inches
    if p["name"].endswith(("/g58.2","/g56.2")): LAMP.append((v.min(0)+v.max(0))/2)
    if "/g95/" in p["name"]:
        q=v[np.unique(np.array([t for t,k in zip(p["t"],p["k"]) if "Glass_Blue" in k]))];HEAD.append(((q.min(0)+q.max(0))/2,(q[:,2].max()-q[:,2].min())/2,q[:,1].max()))
    soft=any(w in p["name"] for w in("/g79","/g77","/g55","/g54","/g67","/g59"));t=p["t"];ks=[pick(p["name"].replace("_m",""),k) for k in p["k"]];names=sorted(set(ks));me=D.meshes.new(p["name"]);me.from_pydata(v.tolist(),[],[x[::-1] if p["flip"] else x for x in t.tolist()])
    for n in names: me.materials.append(mat(n))
    me.polygons.foreach_set("material_index",[names.index(k) for k in ks]);o=D.objects.new(p["name"].replace("|","_"),me);S.collection.objects.link(o)
    if "drop" in names:
        q=names.index("drop");bm=bmesh.new();bm.from_mesh(me);bm.faces.ensure_lookup_table();bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.material_index==q],context="FACES_ONLY");bm.to_mesh(me);bm.free()
    sh={tuple(sorted(e)) for e in p["sharp"]};bm=bmesh.new();bm.from_mesh(me);bm.verts.ensure_lookup_table()
    for e in bm.edges: e.smooth=tuple(sorted((e.verts[0].index,e.verts[1].index))) not in sh
    bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.0004);bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.calc_area()<1e-9],context="FACES");bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:])
    for f in bm.faces: f.smooth=True
    for e in bm.edges:
        a=e.calc_face_angle(0) if len(e.link_faces)==2 else 0;e.smooth=len(e.link_faces)==2 and (a<.62 if e.smooth or soft else a<.30)
    bm.to_mesh(me);bm.free()
# the roof has a few ripples and cracks: a smooth skin over it, along its own shape, that dives under at the edges
from mathutils import Vector
bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get();h_=.008;X=np.arange(-.96,.9601,h_);Y=np.arange(1.2,3.9,h_);Z=np.full((len(Y),len(X)),np.nan)
for a,y in enumerate(Y):
    for b,x in enumerate(X):
        ok,p,nn,ix,ob,_=S.ray_cast(dg,Vector((float(x),float(y),3)),Vector((0,0,-1)))
        if ok and ob.name.startswith("body_root") and p.z>1.17 and abs(nn.z)>.45 and ob.data.materials[ob.data.polygons[ix].material_index].name=="paint": Z[a,b]=p.z
def gauss(a,r):
    k=np.exp(-np.arange(-3*r,3*r+1)**2/(2.*r*r))
    for ax in (0,1): a=np.apply_along_axis(lambda q:np.convolve(q,k/k.sum(),"same"),ax,a)
    return a
def fill(a,r): w=(~np.isnan(a)).astype(float);return gauss(np.nan_to_num(a),r)/np.maximum(gauss(w,r),1e-6)
Z[[0,1,-1,-2]]=np.nan;Z[:,[0,1,-1,-2]]=np.nan;
def _g(a,r):
    k=np.exp(-np.arange(-3*r,3*r+1)**2/(2.*r*r))
    for ax in (0,1): a=np.apply_along_axis(lambda q:np.convolve(q,k/k.sum(),"same"),ax,a)
    return a
_f=lambda a,r:_g(np.nan_to_num(a),r)/np.maximum(_g((~np.isnan(a)).astype(float),r),1e-6);full=~np.isnan(Z);RAW=Z.copy();bad=np.zeros(Z.shape,bool)
for a in range(9,len(Y)-9):                             # scraps that stand on the roof do not count: higher than what lies around them, left and right
    q=RAW[a]
    for b in range(9,len(X)-9):
        w=np.r_[RAW[a,b-9:b-3],RAW[a,b+4:b+10]];w=w[~np.isnan(w)]
        if len(w)>6 and q[b]-np.median(w)>.0022 and abs(X[b])<.62: bad[a,b]=True
for _ in range(2): bad=bad|np.roll(bad,1,0)|np.roll(bad,-1,0)|np.roll(bad,1,1)|np.roll(bad,-1,1)
yy,xx=np.nonzero(bad);print("SCRAPS",len(yy),[(round(float(X[xx].min()),2),round(float(X[xx].max()),2)),(round(float(Y[yy].min()),2),round(float(Y[yy].max()),2))] if len(yy) else "");Z=np.where(bad,np.nan,RAW)
Z=np.where(full&np.isnan(Z),_f(Z,4),Z);m=~np.isnan(Z)
med=Z.copy()
for a in range(2,len(Y)-2):                             # single spikes and cracks first
    for b in range(2,len(X)-2):
        if m[a-2:a+3,b-2:b+3].sum()>12: med[a,b]=np.nanmedian(Z[a-2:a+3,b-2:b+3])
s1=fill(med,3);s2=s1+fill(np.where(m,med-s1,np.nan),3);d=m.astype(float);dist=np.zeros_like(d);cur=m.copy()
for k in range(12): cur=cur&np.roll(cur,1,0)&np.roll(cur,-1,0)&np.roll(cur,1,1)&np.roll(cur,-1,1);dist+=cur
w_=np.clip((dist-2)/8,0,1);w_=w_*w_*(3-2*w_);s2=np.where(m,med*(1-w_)+s2*w_,s2);off=-.0014+.0022*w_;keep=dist>=1;ID=-np.ones(Z.shape,int);Vs=[];Fs=[]
for a in range(len(Y)):
    for b in range(len(X)):
        if keep[a,b]: ID[a,b]=len(Vs);Vs.append((float(X[b]),float(Y[a]),float(s2[a,b]+off[a,b])))
for a in range(len(Y)-1):
    for b in range(len(X)-1):
        q=(ID[a,b],ID[a,b+1],ID[a+1,b+1],ID[a+1,b])
        if min(q)>=0: Fs.append(tuple(int(w) for w in q))
for o in D.objects:                                     # and what still sticks out goes under
    if o.name.startswith("body_root") and len(o.name)<14:
        c=0
        for v in o.data.vertices:
            a=int(round((v.co.y-Y[0])/h_));b=int(round((v.co.x-X[0])/h_))
            if 0<=a<len(Y) and 0<=b<len(X) and keep[a,b] and v.co.z>s2[a,b]+off[a,b]-.0004 and dist[a,b]>8 and abs(v.co.x)<.6: v.co.z=float(s2[a,b]-.004);c+=1
        print("PUSHED",o.name,c)
me=D.meshes.new("roof_skin");me.from_pydata(Vs,[],Fs);me.materials.append(mat("paint"));o=D.objects.new("roof_skin",me);S.collection.objects.link(o);print("SKIN",len(Vs),"off by",round(float(np.nanmax(abs((s2-Z)[keep]))),4),round(float(np.nanpercentile(abs((s2-Z)[keep]),95)),5))
for f in me.polygons: f.use_smooth=True
# the red glass and the chrome around it, turned on a lathe along the shape in the file: ribs like pressed glass, and no flat edges
bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get()
def turned(name,m,c,RR,yy,NT,wave=None):
    Vs=[];Fs=[];NR=len(RR)-1
    for a,(r,y) in enumerate(zip(RR,yy)):
        for b in range(NT): t=2*math.pi*b/NT;Vs.append((c[0]+r*math.cos(t),y-(wave(a/NR,t) if wave else 0),c[2]+r*math.sin(t)))
    for a in range(NR):
        for b in range(NT): q=(b+1)%NT;Fs.append((a*NT+b,a*NT+q,(a+1)*NT+q,(a+1)*NT+b))
    me=D.meshes.new(name);me.from_pydata(Vs,[],Fs);me.materials.append(mat(m));o=D.objects.new(name,me);S.collection.objects.link(o)
    for f in me.polygons: f.use_smooth=True
prof=[{} for _ in LAMP]
for i,c in enumerate(LAMP):
    for r in np.arange(.046,.150,.002):
        h=[]
        for t in np.arange(0,2*math.pi,.105):
            ok,p,nn,ix,ob,_=S.ray_cast(dg,Vector((c[0]+r*math.cos(t),-1,c[2]+r*math.sin(t))),Vector((0,1,0)))
            if ok: h.append((ob.data.materials[ob.data.polygons[ix].material_index].name,p.y))
        k=max({a for a,_ in h},key=[a for a,_ in h].count) if h else "";ys=[y for a,y in h if a==k]
        if k: prof[i][round(float(r),3)]=(k,float(np.median(ys)),len(ys)/60,float(np.ptp(ys)))
    if i==0: print("PROFILE",{r:(k[:6],round(y,3),round(n,2),round(q,3)) for r,(k,y,n,q) in prof[i].items()})
for i,c in enumerate(LAMP):
    red=[(r,v[1]) for r,v in prof[i].items() if v[0]=="lens_red"];R=np.linspace(.034,max(r for r,_ in red)+.001,70);y=np.interp(R,*zip(*red));y=np.convolve(np.pad(y,4,mode="edge"),np.ones(9)/9,"valid")-.003;y=np.minimum(y,np.where(R<.064,min(v[1] for r,v in prof[i].items() if .049<r<.061)-.0035,0))
    turned(f"tail_lens_{i}","lens_red",c,R,y,384,lambda u,t:.0011*math.cos(64*t)*min(1,5*u,6*(1-u))+.0007*math.cos(u*2*math.pi*11))
    ch=[(r,v[1]) for r,v in prof[i].items() if v[0]=="chrome" and r>red[-1][0] and v[2]>.7 and v[3]<.02];r0,r1=ch[0][0],ch[-1][0];R=np.linspace(r0-.001,r1,48);y=np.interp(R,*zip(*ch));y=np.convolve(np.pad(y,2,mode="edge"),np.ones(5)/5,"valid")-.0015
    y=np.r_[y,y[-1]+.012];R=np.r_[R,R[-1]+.002];turned(f"tail_ring_{i}","chrome",c,R,y,256);print("RING",r0,r1)
for i,(c,R,y1) in enumerate(HEAD):                       # sealed beams: curved glass with upright ribs
    RR=np.linspace(.001,R*.985,40);u=RR/RR[-1];turned(f"beam_{i}","headlight",c,RR,y1+.002+.016*(1-u*u),160,lambda a,t,R=R:-.0009*math.cos(2*math.pi*a*R*math.cos(t)/.011)*min(1,5*(1-a))-.0004*math.cos(2*math.pi*a*R*math.sin(t)/.030));print("BEAM",[round(float(x),3) for x in c],round(float(R),3))
bpy.ops.export_scene.gltf(filepath=A[1],export_format="GLB",export_apply=True);print("made",len(parts))
