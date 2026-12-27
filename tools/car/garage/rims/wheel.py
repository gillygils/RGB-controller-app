# Finds the two wheels on the side you see (x < 0), takes the rims out, and fits others.
import bpy,math,numpy as np
from mathutils import Vector,Matrix
def world(o):
    n=len(o.data.vertices);P=np.empty(n*3,"f");o.data.vertices.foreach_get("co",P);P=P.reshape(-1,3);M=np.array(o.matrix_world);return P@M[:3,:3].T+M[:3,3]
def find(floor=.099,say=print):
    S=bpy.context.scene;bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get();hit={}
    def ray(y,z,x0=-3.,d=(1,0,0)):
        ok,p,nn,ix,ob,_=S.ray_cast(dg,Vector((x0,y,z)),Vector(d))
        if not ok or p.x>-.35: return None
        m=ob.data.materials[ob.data.polygons[ix].material_index] if ob.data.materials and ob.data.polygons[ix].material_index<len(ob.data.materials) else None
        return ob.name,m.name if m else "",p
    ys=np.arange(-2.7,2.7,.012);out=[]
    for up in (.035,.06,.085):                          # a car that sits nose up has a wheel just off the floor
        low=[(y,ray(float(y),floor+up)) for y in ys];on=[y for y,h in low if h];gr=[on[:1]]
        for a,b in zip(on[:-1],on[1:]):
            if b-a>.15: gr.append([])
            gr[-1].append(b)
        gr=[g for g in gr if g and g[-1]-g[0]>.08]
        if len(gr)>1: break
    if not gr: return []
    mats={}
    for y,h in low:
        if h: mats[h[1]]=mats.get(h[1],0)+1
    for g in (gr[0],gr[-1]) if len(gr)>1 else gr:
        yc=(g[0]+g[-1])/2;tm={h[1] for y,h in low if h and g[0]<=y<=g[-1]}|({"whitewall"} if "whitewall" in bpy.data.materials else set());pts=[]
        for o in bpy.data.objects:
            if o.type!="MESH" or not len(o.data.polygons) or o.hide_render: continue
            nm=[m.name if m else "" for m in o.data.materials]
            if not tm&set(nm): continue
            P=world(o);near=(P[:,0]<-.3)&(abs(P[:,1]-yc)<.47)&(P[:,2]<floor+.86)
            if not near.any(): continue
            ix=np.empty(len(o.data.polygons),"i");o.data.polygons.foreach_get("material_index",ix);ls=np.empty(len(o.data.polygons),"i");o.data.polygons.foreach_get("loop_start",ls);lt=np.empty(len(o.data.polygons),"i");o.data.polygons.foreach_get("loop_total",lt);lv=np.empty(len(o.data.loops),"i");o.data.loops.foreach_get("vertex_index",lv)
            ok=np.isin(ix,[i for i,q in enumerate(nm) if q in tm]);use=np.zeros(len(P),bool);rep=np.repeat(ok,lt);use[lv[:len(rep)][rep]]=True;pts.append(P[use&near])
        top=max(len(p) for p in pts);P=np.concatenate([p for p in pts if len(p)>(.6 if KEY in ALONE else .03)*top])     # not the odd corner of some other part
        if tm&body(ray,ys):                             # the tyre has the same material as the body: take the circle from the part that stands on the floor
            Q=P[(P[:,2]<floor+.13)&(abs(P[:,1]-yc)<.36)];Q=Q[Q[:,0]<Q[:,0].min()+.34];rr=[]
            for h in np.arange(.03,.13,.01):
                q=Q[(abs(Q[:,2]-floor-h)<.012)];
                if len(q)>3: c_=q[:,1].max()-q[:,1].min();rr.append((h,c_*c_/4+h*h,(q[:,1].max()+q[:,1].min())/2))
            if len(rr)>4:                               # width at height h: (w/2)^2 + h^2 = 2 zc h + R^2 - zc^2
                k1,k0=np.polyfit([r[0] for r in rr],[r[1] for r in rr],1);zc0=k1/2;R0=math.sqrt(max(0,k0+zc0*zc0));y0=float(np.median([r[2] for r in rr]))
                if .27<R0<.40 and zc0>.24: P=P[(np.hypot(P[:,1]-y0,P[:,2]-floor-zc0)<R0*1.012)&(P[:,0]<Q[:,0].min()+.34)];say("SHARED",round(y0,3),"R",round(R0,3),"height",round(zc0,3),len(P))
        # a tyre stands on the floor: keep what is on one circle with the lowest point
        z1=P[:,2].max();R=(z1-floor)/2
        for _ in range(4):
            c=P.mean(0);w,V=np.linalg.eigh(np.cov((P-c).T));a=V[:,0];a=a*(-1 if a[0]>0 else 1);a[2]=0;a/=np.linalg.norm(a);u=np.array([-a[1],a[0],0]);t=(P-c)@u;h=P[:,2];mid=c+u*(t.max()+t.min())/2;R2=(t.max()-t.min())/2;zc=(h.max()+h.min())/2;R=(h.max()-h.min())/2
            r=np.hypot((P-mid)@u,h-zc);k=r<=max(R,R2)*1.02
            if k.all(): break
            P=P[k]
        ax=(P-mid)@a;C=np.array([mid[0],mid[1],zc])+a*(ax.max()+ax.min())/2;W=ax.max()-ax.min()
        # where the tyre ends and the rim begins, seen from outside
        A=Vector(a);rin=[];off=[]
        for q in np.arange(0,2*math.pi,math.pi/18):
            d=Vector(u)*math.cos(q)+Vector((0,0,1))*math.sin(q);last=None
            for r in np.arange(R*.97,R*.45,-.004):
                h=ray_dir(S,dg,Vector(C)+A*1.2+d*float(r),-A)
                if h is None or h[1] not in tm:
                    if last is not None: rin.append(last[0]);off.append((last[1]-Vector(C)).dot(A))
                    break
                last=(r,h[2])
        ri=float(np.median(rin)) if len(rin)>12 else 0
        out.append(dict(**({"P":P} if globals().get("DBG") else {}),spread=round(float(np.percentile(rin,85)-np.percentile(rin,15)),4) if len(rin)>4 else 9.,c=C.tolist(),a=a.tolist(),R=round(float(R),4),W=round(float(W),4),rin=round(ri,4),out=round(float(np.median(off)),4) if off else round(W/2,4),tyre=sorted(tm),steer=round(math.degrees(math.atan2(a[1],-a[0])),1)))
    return out
def body(ray,ys):                                       # materials along the side at door height
    n={}
    for z in (.62,.75,.88):
        for y in ys[::6]:
            h=ray(float(y),z)
            if h: n[h[1]]=n.get(h[1],0)+1
    k=sum(n.values()) or 1;return {m for m,c in n.items() if c>.3*k}
def ray_dir(S,dg,o,d):
    ok,p,nn,ix,ob,_=S.ray_cast(dg,o,d,distance=2.)
    if not ok: return None
    m=ob.data.materials[ob.data.polygons[ix].material_index] if ob.data.materials and ob.data.polygons[ix].material_index<len(ob.data.materials) else None
    return ob.name,m.name if m else "",p
ALONE={"205","75"}                                           # trim near the wheel has the material of the tyre
PUSH={"205":.012,"42":.007,"s_s197":.009}                         # a rough tyre: the rim stands out a little, or the edge looks bitten
KEY="";SIZE={"67":.765,"130":.82,"42":.875,"s_s197":.82,"205":.70,"s_evo6":.845,"n5_rs7":.80,"r_tt1":.80,"n3_ttrs":.87,"s_fgt":.78,"s_gnx":.81,"s_octavia":.855}                                 # set by hand where the tyre and the rim cannot be told apart
LIB="/tmp/claude-0/s/462911085653/scratchpad/rims/rims.blend"
def tidy(W):                                            # the two wheels agree on size; a tyre that shares its material with the rim has no edge to find
    ok=[w for w in W if .25<w["R"]<.42];
    if len(W)==2 and len(ok)==2:
        a,b=sorted(W,key=lambda w:w["R"])
        if b["R"]>a["R"]*1.13: b["c"][2]=a["c"][2]+.0;b["R"]=a["R"];b["rin"]=a["rin"];b["out"]=a["out"]
    elif len(ok)==1 and len(W)==2:
        g=ok[0];b=[w for w in W if w is not g][0];b["c"][2]=g["c"][2];b["R"]=g["R"];b["rin"]=g["rin"];b["out"]=g["out"];b["W"]=g["W"]
    S=bpy.context.scene;dg=bpy.context.evaluated_depsgraph_get()
    def sure(w):                                        # the edge between tyre and rim was really seen: further in there is something else than tyre
        q=w["rin"]/w["R"]
        if not .48<q<.92: return False
        if .655<q<.86: return True
        a=Vector(w["a"]);C=Vector(w["c"]);u=Vector((-a.y,a.x,0));z=Vector((0,0,1));n=t_=0
        for k in (.55,.75,.92):
            for t in np.arange(0,2*math.pi,.3):
                h=ray_dir(S,dg,C+a*1.2+(u*math.cos(t)+z*math.sin(t))*w["rin"]*k,-a);n+=1;t_+=bool(h and h[1] in w["tyre"])
        return t_<.25*n
    print("EDGE",[round(w["rin"]/w["R"],3) for w in W],"spread",[w.get("spread") for w in W])
    if len(W)==2:                                       # one side found its edge, the other did not
        q=[sure(w) for w in W]
        e=[w["rin"]/w["R"] for w in W]
        if all(q) and abs(e[0]-e[1])>.05: i=int(W[1]["spread"]>W[0]["spread"]);W[i]["rin"]=round(W[1-i]["rin"]/W[1-i]["R"]*W[i]["R"],4)      # keep the one that was the same all the way round
        if q[0]!=q[1]: g,b=(W[0],W[1]) if q[0] else (W[1],W[0]);b["rin"]=round(g["rin"]/g["R"]*b["R"],4);b["out"]=b["out"] if b["out"]>.06 else g["out"]
    for w in W:
        if KEY in SIZE:
            w["rin"]=round(w["R"]*SIZE[KEY],4);a=Vector(w["a"]);C=Vector(w["c"]);u=Vector((-a.y,a.x,0));z=Vector((0,0,1));d=[(h[2]-C).dot(a) for t in np.arange(0,2*math.pi,.3) for q in (1.02,1.05) if (h:=ray_dir(S,dg,C+a*1.2+(u*math.cos(t)+z*math.sin(t))*w["rin"]*q,-a))]
            if d: w["out"]=float(np.median(d))-.004+PUSH.get(KEY,0)
            continue
        if not sure(w):                                 # then the rim sits flush with the side of the tyre
            w["rin"]=round(w["R"]*.74,4);w["guess"]=1;a=Vector(w["a"]);C=Vector(w["c"]);u=Vector((-a.y,a.x,0));z=Vector((0,0,1));d=[]
            for q in (.79,.82,.85):
                for t in np.arange(0,2*math.pi,.3):
                    h=ray_dir(S,dg,C+a*1.2+(u*math.cos(t)+z*math.sin(t))*w["R"]*q,-a)
                    if h and h[1] in w["tyre"]: d.append((h[2]-C).dot(a))
            if len(d)>12: o=float(np.median(d))-.006;print("OUT",w["out"],"->",round(o,3));w["out"]=o
    return W
def strip(W):                                           # take out everything inside the tyres
    import bmesh;n=0
    for o in list(bpy.data.objects):
        if o.type!="MESH" or not len(o.data.polygons) or o.name.startswith("NEW_"): continue
        P=world(o);nm=[m.name if m else "" for m in o.data.materials];kill=np.zeros(len(o.data.polygons),bool);lt=np.empty(len(o.data.polygons),"i");o.data.polygons.foreach_get("loop_total",lt);lv=np.empty(len(o.data.loops),"i");o.data.loops.foreach_get("vertex_index",lv);ls=np.r_[0,np.cumsum(lt)[:-1]];ix=np.empty(len(lt),"i");o.data.polygons.foreach_get("material_index",ix)
        for w in W:
            C=np.array(w["c"]);a=np.array(w["a"]);d=P-C;ax=d@a;r=np.sqrt(np.maximum((d**2).sum(1)-ax**2,0));ty=np.isin(ix,[i for i,q in enumerate(nm) if q in w["tyre"]])
            for lim,sel in ((w["rin"]+.010,~ty),(w["rin"]-.002,ty)):
                inn=(r<lim)&(ax>-w["W"]/2-.10)&(ax<w["W"]/2+.10)
                if not inn.any(): continue
                allin=np.minimum.reduceat(inn[lv].astype("i"),ls)>0;kill|=allin&sel
            cr=np.add.reduceat(r[lv],ls)/np.maximum(lt,1);cc=np.stack([np.add.reduceat(d[lv][:,i],ls)/np.maximum(lt,1) for i in range(3)],1);ca=cc@a;cr=np.sqrt(np.maximum((cc**2).sum(1)-ca**2,0));mx=np.maximum.reduceat(r[lv],ls);sp=np.maximum.reduceat(abs(ax)[lv],ls)<w["W"]/2+.10
            kill|=sp&(cr<w["rin"]*.95)&(mx<np.where(ty,w["rin"]*1.004,w["R"]*.97))                          # lids that reach a little further out
            kill|=sp&~ty&(mx<w["R"]*1.02)&(np.maximum.reduceat(ax[lv],ls)-np.minimum.reduceat(ax[lv],ls)<.01)&(lt<5)&(np.maximum.reduceat(ax[lv],ls)>-.02)&(cr<w["rin"]*1.1)     # flat lids as wide as the tyre
            kill|=sp&(mx<w["R"]*1.02)&(np.maximum.reduceat(ax[lv],ls)-np.minimum.reduceat(ax[lv],ls)<.003)&(cr<w["rin"]*.95)
        if KEY=="gx64": kill&=~np.isin(ix,[i for i,q in enumerate(nm) if q=="paint"])      # its fender hangs over the rear wheel
        if kill.any():
            n+=int(kill.sum());bm=bmesh.new();bm.from_mesh(o.data);bm.faces.ensure_lookup_table();bmesh.ops.delete(bm,geom=[bm.faces[i] for i in np.nonzero(kill)[0]],context="FACES");bm.to_mesh(o.data);bm.free();o.data.update()
    return n
def fit(style,W):                                       # put a style on; returns the new objects
    D=bpy.data;want=["rim_"+style,"brake_disc","brake_hub","brake_cal"];have={o.name for o in D.objects}
    if "LIB_brake_disc" not in have:
        with D.libraries.load(LIB) as (a,b): names=list(a.objects);b.objects=list(names)
        for q,o in zip(names,b.objects): o.name="LIB_"+q         # by the name in the file: the car may have a brake_disc of its own
    new=[]
    for i,w in enumerate(W):
        a=Vector(w["a"]);u=Vector((-a.y,a.x,0));z=Vector((0,0,1));C=Vector(w["c"]);s=w["rin"]*1.012;R=Matrix((-a,u,z)).transposed().to_4x4()
        for n in want:
            o=D.objects["LIB_"+n].copy();o.data=o.data;o.name=f"NEW_{i}_{n}";bpy.context.scene.collection.objects.link(o);off=w["out"]-.003
            if n.startswith("rim_"):                    # how deep the spokes reach: the brakes go behind them
                Q=np.empty(len(o.data.vertices)*3,"f");o.data.vertices.foreach_get("co",Q);Q=Q.reshape(-1,3);rr=np.hypot(Q[:,1],Q[:,2]);back=float(np.percentile(Q[(rr>.42)&(rr<.80),0],97))
            if n.startswith("rim_"): dep=max(v.co.x for v in o.data.vertices);sx=min(s*1.1,max(s*.7,w["W"]*.98/dep));M=Matrix.Translation(C+a*off)@R@Matrix.Diagonal((sx,s,s,1))
            else: M=Matrix.Translation(C+a*(off-back*sx-(.055 if n!="brake_cal" else .045)))@R@(Matrix.Rotation(math.radians(200 if i==0 else -20),4,"X") if n=="brake_cal" else Matrix())@Matrix.Scale(s*.98,4)
            o.matrix_world=M;o.hide_render=False;new.append(o)
    return new
