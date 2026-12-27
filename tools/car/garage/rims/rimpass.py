# rimpass.py key... in a batch folder: every rim style on the car, only the part of the picture with the wheels, for every lamp.
# Saves what the wheels look like with black rims (K) and what a unit of rim colour adds (G), plus where the wheels are (mask).
import sys,os,time,json
KEYS=sys.argv[1:];HERE="/tmp/claude-0/s/462911085653/scratchpad/rims/";TMP=HERE+"tmp/";PRE=os.environ.get("PRE","");STY=os.environ.get("STY","stock mesh lip six deep split star rally track five hex steel nine").split()
os.makedirs(TMP,exist_ok=True);os.makedirs(HERE+"out",exist_ok=True);os.environ["OUT"]="/nonexistent";sys.path.insert(0,HERE)
def bxf(a,r):
    import numpy as np
    for ax in (0,1):
        p=np.pad(a,[(r+1,r) if q==ax else (0,0) for q in (0,1)],mode="edge").cumsum(ax);n=a.shape[ax];a=(np.take(p,range(2*r+1,2*r+1+n),ax)-np.take(p,range(0,n),ax))/(2*r+1)
    return a
def smooth(p,I,r=2):                                   # guided filter
    p=p.astype("f8");I=I.astype("f8");mI,mp=bxf(I,r),bxf(p,r);v=bxf(I*I,r)-mI*mI;c=bxf(I*p,r)-mI*mp;a=c/(v+1e-5+.002*mI*mI);b=mp-a*mI;return bxf(a,r)*I+bxf(b,r)
def RIMS(n,info,count,act,base):
    import bpy,numpy as np,math,wheel
    from mathutils import Vector
    from bpy_extras.object_utils import world_to_camera_view as wv
    D=bpy.data;S=bpy.context.scene;R=S.render;t0=time.time();hid=[o for o in D.objects if o.type=="MESH" and max(o.dimensions)>15]
    for o in hid: o.hide_set(True)
    wheel.KEY=PRE+n;W=wheel.tidy(wheel.find())
    for o in hid: o.hide_set(False)
    if len(W)<2: print("RIMS",PRE+n,"no wheels",len(W),flush=True);return
    for o in base: o.data.color=(1,1,1)
    w_,h_=R.resolution_x,R.resolution_y;bpy.context.view_layer.update();B=[]
    for w in W:                                       # box of each wheel in the picture
        C=Vector(w["c"]);a=Vector(w["a"]);u=Vector((-a.y,a.x,0));P=[]
        for s in (w["W"]/2,-w["W"]/2):
            for i in range(24): t=i*math.pi/12;q=wv(S,S.camera,C+a*s+(u*math.cos(t)+Vector((0,0,1))*math.sin(t))*w["R"]*1.01);P.append((q.x*w_,(1-q.y)*h_))
        P=np.array(P);B.append([int(P[:,0].min())-2,int(P[:,1].min())-2,int(P[:,0].max())+3,int(P[:,1].max())+3])
    x0,y0,x1,y1=max(0,min(b[0] for b in B)),max(0,min(b[1] for b in B)),min(w_,max(b[2] for b in B)),min(h_,max(b[3] for b in B))
    R.use_border=True;R.use_crop_to_border=True;R.border_min_x=x0/w_;R.border_max_x=x1/w_;R.border_min_y=1-y1/h_;R.border_max_y=1-y0/h_
    R.image_settings.file_format="OPEN_EXR";R.image_settings.color_depth="16"
    vl=S.view_layers[0]
    ld=D.lights.new("rimlight","AREA");ld.shape="RECTANGLE";ld.size=5.2;ld.size_y=1.5;ld.energy=float(os.environ.get("RL","46"));lo_=D.objects.new("rimlight",ld);lo_.location=(-3.7,2.3,1.0);lo_.rotation_euler=Vector((-1,.0,.12)).to_track_quat("Z","Y").to_euler();lo_.rotation_euler=(math.pi/2,0,-math.pi/2);S.collection.objects.link(lo_);lo_.visible_camera=False;lo_.hide_render=True
    for j in range(count):                             # which lamps belong to pass j: ask, by switching
        act(j);vl.lightgroups.add(name=f"g{j}")
        for o in D.objects:
            if o.type=="LIGHT" and not o.hide_render: o.lightgroup=f"g{j}"
    lo_.lightgroup="g0"
    for o in D.objects:
        if o.type=="LIGHT": o.hide_render=not o.lightgroup
    vl.update_render_passes()
    if hasattr(R.image_settings,"media_type"): R.image_settings.media_type="MULTI_LAYER_IMAGE"
    R.image_settings.file_format="OPEN_EXR_MULTILAYER";R.image_settings.color_depth="16"
    import OpenEXR
    # every lamp's picture is cleaned of grain on its own, then all go into one file
    S.compositing_node_group=ng=D.node_groups.new("c","CompositorNodeTree");R.compositor_device="CPU";rl=ng.nodes.new("CompositorNodeRLayers");of=ng.nodes.new("CompositorNodeOutputFile");of.directory=TMP;of.file_name=f"{PRE}{n}c";of.format.media_type="MULTI_LAYER_IMAGE";of.format.color_depth="16"
    for j in range(count): of.file_output_items.new("RGBA",f"g{j}");dn=ng.nodes.new("CompositorNodeDenoise");ng.links.new(rl.outputs[f"Combined_g{j}"],dn.inputs["Image"]);ng.links.new(dn.outputs[0],of.inputs[f"g{j}"])
    def read(p):
        with OpenEXR.File(p,separate_channels=False) as f: return {k if len(f.parts)<2 else f"{pt.header.get('name','')}|{k}":v.pixels.astype("f") for pt in f.parts for k,v in pt.channels.items()}
    def shot(p):
        R.filepath=p;bpy.ops.render.render(write_still=True);ch=read(p);os.remove(p);return ch
    def lit():
        R.use_compositing=True;bpy.ops.render.render(write_still=False);R.use_compositing=False;p=f"{TMP}{PRE}{n}c.exr";ch=read(p);os.remove(p);return ch
    def grp(ch,j):
        v=next(v for k,v in ch.items() if k.split("|")[-1].split(".")[0]==f"g{j}" or k.split("|")[0]==f"g{j}");return v[...,:3]
    # the car's own rims: the metal you see inside the tyres gets a material of its own
    dg=bpy.context.evaluated_depsgraph_get();seen={}
    for w in W:
        C=Vector(w["c"]);a=Vector(w["a"]);u=Vector((-a.y,a.x,0));z=Vector((0,0,1))
        for r in np.linspace(.25,.96,14):
            for i in range(40):
                t=i*math.pi/20;h=wheel.ray_dir(S,dg,C+a*1.0+(u*math.cos(t)+z*math.sin(t))*w["rin"]*float(r),-a)
                if h and h[1] not in w["tyre"] and (h[2]-C).dot(a)>w["out"]-.11: seen[h[1]]=seen.get(h[1],0)+1
    own=[m for m,k in sorted(seen.items(),key=lambda q:-q[1]) if k>.16*sum(seen.values())];dup={}
    def princ(m): return next((q for q in m.node_tree.nodes if q.type=="BSDF_PRINCIPLED"),None) if m and m.node_tree else None
    for nm in own:
        m=D.materials.get(nm);b=princ(m)
        if b and not any(q in nm.lower() for q in ("brake","disc","disk","calip","rotor","tyre","tire","rubber")) and (max(b.inputs["Base Color"].default_value[:3])>.02 or b.inputs["Base Color"].links or b.inputs["Metallic"].default_value>.4): q=m.copy();q.name="OWN_"+nm;dup[nm]=q
    ow=[];wmask=set()
    for o in list(D.objects):
        if o.type!="MESH" or not len(o.data.vertices) or o in hid: continue
        P=wheel.world(o);nm=[m.name if m else "" for m in o.data.materials];np_=len(o.data.polygons);lt=np.empty(np_,"i");o.data.polygons.foreach_get("loop_total",lt);lv=np.empty(len(o.data.loops),"i");o.data.loops.foreach_get("vertex_index",lv);ls=np.r_[0,np.cumsum(lt)[:-1]].astype("i");ix=np.empty(np_,"i");o.data.polygons.foreach_get("material_index",ix);ch=False
        for w in W:
            C=np.array(w["c"]);a=np.array(w["a"]);d=P-C;ax=d@a;r=np.sqrt(np.maximum((d**2).sum(1)-ax**2,0));inn=(r<w["R"]*1.03)&(abs(ax)<w["W"]/2+.12)
            if not inn.any(): continue
            f=np.minimum.reduceat(inn[lv].astype("i"),ls)>0;rf=np.minimum.reduceat((inn&(r<w["rin"]+.012))[lv].astype("i"),ls)>0
            for i,q in enumerate(nm):
                if q in dup and (k:=rf&(ix==i)).any():
                    if dup[q].name not in [m.name if m else "" for m in o.data.materials]: o.data.materials.append(dup[q])
                    ix[k]=[m.name if m else "" for m in o.data.materials].index(dup[q].name);ch=True
        if ch: o.data.polygons.foreach_set("material_index",ix);o.data.update()
    Z=dict(box=np.array(B),org=np.array([x0,y0,x1,y1]));acts=[]
    def pas(s,cm):
        for m in cm:
            b=princ(m);i=b.inputs["Base Color"]
            for l in list(i.links): m.node_tree.links.remove(l)
            i.default_value=(0,.5,.5,1)
        K=[];G=[];S.cycles.use_denoising=False;S.cycles.use_adaptive_sampling=False;S.cycles.samples=int(os.environ.get("SPP","48"));S.cycles.sample_clamp_direct=6;S.cycles.sample_clamp_indirect=2;ch=lit()
        if os.environ.get("SHOWCH"): print("CH",[(k,v.shape) for k,v in sorted(ch.items())][:12],flush=True)
        for j in range(count): a=grp(ch,j);K.append(np.clip(a[...,0],0,None).copy());G.append(np.clip((a[...,1]-a[...,0])*2,0,None))
        Z[s+"_K"]=np.array(K,"f2");Z[s+"_G"]=np.array(G,"f2")
    if dup and "stock" in STY: pas("stock",list(dup.values()))
    n_=wheel.strip(W);old=[]
    for s in STY:
        if s=="stock": continue
        for o in old: D.objects.remove(o)
        old=wheel.fit(s,W);pas(s,[D.materials["RIMC"]])
    # where the wheels show: everything within the tyres' reach glows, all else is black
    for o in D.objects:
        if o.type=="LIGHT": o.hide_render=True
    for m in list(D.materials):
        if not m.node_tree: continue
        t=m.node_tree;N=t.nodes.new;e=N("ShaderNodeEmission");e.inputs[0].default_value=(1,1,1,1);g=N("ShaderNodeNewGeometry");tot=None
        def M(op,a,b=0.):
            q=N("ShaderNodeMath");q.operation=op
            for i,v in enumerate((a,b)):
                if isinstance(v,(int,float)): q.inputs[i].default_value=v
                else: t.links.new(v,q.inputs[i])
            return q.outputs[0]
        for w in W:
            sub=N("ShaderNodeVectorMath");sub.operation="SUBTRACT";t.links.new(g.outputs["Position"],sub.inputs[0]);sub.inputs[1].default_value=w["c"];dot=N("ShaderNodeVectorMath");dot.operation="DOT_PRODUCT";t.links.new(sub.outputs[0],dot.inputs[0]);dot.inputs[1].default_value=w["a"];ln=N("ShaderNodeVectorMath");ln.operation="LENGTH";t.links.new(sub.outputs[0],ln.inputs[0])
            r=M("SQRT",M("MAXIMUM",M("SUBTRACT",M("MULTIPLY",ln.outputs["Value"],ln.outputs["Value"]),M("MULTIPLY",dot.outputs["Value"],dot.outputs["Value"])),0.));tyre=m.name in w["tyre"]
            f=M("MULTIPLY",M("LESS_THAN",r,w["R"]*1.04 if tyre else w["rin"]+.012),M("LESS_THAN",M("ABSOLUTE",dot.outputs["Value"]),w["W"]/2+(.03 if tyre else .12)));tot=f if tot is None else M("MAXIMUM",tot,f)
        t.links.new(tot,e.inputs[1])
        for q in t.nodes:
            if q.type=="OUTPUT_MATERIAL":
                for l in list(q.inputs[0].links): t.links.remove(l)
                t.links.new(e.outputs[0],q.inputs[0])
    for o in hid: o.hide_render=True
    S.cycles.use_denoising=False;S.cycles.samples=32;S.cycles.use_adaptive_sampling=False;S.cycles.max_bounces=0;ch=shot(f"{TMP}{PRE}{n}m.exr");k=next(k for k in ch if k.endswith("Combined") or k.endswith("Combined.RGBA") or k.endswith("Combined.R"));v=ch[k];Z["mask"]=(np.clip(v[...,0] if v.ndim==3 else v,0,1)*255).astype("uint8")
    np.savez_compressed(f"{HERE}out/{PRE}{n}.npz",**Z);print("RIMS",PRE+n,"box",B,"own",list(dup),"steer",W[0]["steer"],"guess",[w.get("guess",0) for w in W],"cut",n_,round(time.time()-t0),"s",flush=True)
if __name__=="__main__":
    src=open("studio.py").read();p_="        ";a=p_+"for j,on in enumerate([base]+P):\n"+p_+"    for o in sum(P,base): o.hide_render=o not in on\n";assert a in src
    src=src.replace(a,p_+"L_=[base]+P\n"+p_+"def act_(j):\n"+p_+"    for o in sum(P,base): o.hide_render=o not in L_[j]\n"+p_+"RIMS(n,info,len(L_),act_,base);continue\n"+a,1)
    sys.argv=["studio.py","night","8","760","646"]+KEYS;exec(compile(src,"studio.py","exec"))
