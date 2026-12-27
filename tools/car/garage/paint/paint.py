# paint.py front|back key...   (run inside a batch folder: its studio.py, rear.py, cars.json, fix.json and glb/)
# Measures the paint of a car: where it is (mask) and how much light each painted spot sends back per unit of colour,
# for the base light and for every lamp. Paint of colour c then adds (c - graphite) * gain to the picture, for any c.
import sys,os,time
side=sys.argv[1];KEYS=sys.argv[2:];HERE="/tmp/claude-0/s/462911085653/scratchpad/paint/";TMP=HERE+"tmp/";PRE=os.environ.get("PRE","")
os.makedirs(TMP,exist_ok=True);os.environ["OUT"]="/nonexistent"
def near(nm,m,t,i):                                    # the colour most of the body has in its picture, and what is close to it
    import bpy,numpy as np;from mathutils import Vector;from mathutils.interpolate import poly_3d_calc
    im=next((q for q in t.nodes if q.type=="TEX_IMAGE" and q.image),None);n=i.links[0].from_node
    while n and n.type!="TEX_IMAGE": l=[l for k in n.inputs for l in k.links if k.type=="RGBA"];n=l[0].from_node if l else None
    n=n or im
    if not n: return None,"no picture"
    g=n.image;a=np.empty(len(g.pixels),"f");g.pixels.foreach_get(a);w,h=g.size;a=a.reshape(h,w,-1)[...,:3];S=bpy.context.scene;dg=bpy.context.evaluated_depsgraph_get();C=[]
    for y in np.linspace(-1.9,1.9,60):
        for z in np.linspace(.45,1.05,14):
            for sx in (-1,1):
                ok,p,_,ix,o,_=S.ray_cast(dg,Vector((sx*3,y,z)),Vector((-sx,0,0)))
                if not ok or not o.data.uv_layers or not o.data.materials: continue
                po=o.data.polygons[ix];k=o.data.materials[min(po.material_index,len(o.data.materials)-1)]
                if not k or k.name!=nm: continue
                uv=[o.data.uv_layers.active.data[q].uv for q in po.loop_indices];ww=poly_3d_calc([o.data.vertices[q].co for q in po.vertices],p);u=sum(q.x*r for q,r in zip(uv,ww))%1;v=sum(q.y*r for q,r in zip(uv,ww))%1;C.append(a[min(h-1,int(v*h)),min(w-1,int(u*w))])
    if len(C)<30: return None,f"few hits {len(C)}"
    C=np.array(C);d=np.array([(np.linalg.norm(C-c,axis=1)<.06).sum() for c in C]);c=np.median(C[np.linalg.norm(C-C[d.argmax()],axis=1)<.06],0);share=float((np.linalg.norm(C-c,axis=1)<.09).mean());lin=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4) if g.colorspace_settings.name=="sRGB" else c
    return match(t,i.links[0].from_socket,lin,*((.12,.2) if max(c)<.3 else (.09,.17))),f"colour {c.round(2).tolist()} on {share:.0%} of the side"
def match(t,src,lin,a_,b_):                             # 1 where the colour is (close to) lin
    import numpy as np
    N=t.nodes.new;K=t.links.new;gm=N("ShaderNodeGamma");gm.inputs[1].default_value=1/2.2;K(src,gm.inputs[0]);v=N("ShaderNodeVectorMath");v.operation="DISTANCE";K(gm.outputs[0],v.inputs[0]);v.inputs[1].default_value=tuple(float(x)**(1/2.2) for x in np.maximum(lin,0));r=N("ShaderNodeMapRange");K(v.outputs["Value"],r.inputs["Value"]);r.inputs["From Min"].default_value=a_;r.inputs["From Max"].default_value=b_;r.inputs["To Min"].default_value=1;r.inputs["To Max"].default_value=0
    return r.outputs[0]
REF={"r_cvpi":((.0078,.0078,.008),.22,.28),"s_mus67":((.006,.006,.006),.15,.21),"s_gnx":((.056,.06,.084),.2,.3)};MAT={"s_mt07":["metal_blue"],"s_s197":["Carpaint_Flakes_Ruby","Carpaint_Flakes_Ruby.001"]}
# not paint, though it has the same colour: windows and the like, as x0,x1,y0,y1,z0,z1 and, if given, only faces that look that way (-1: ahead)
EXCL={"r_char69":[(-.62,.62,-1.3,1.9,1.05,1.36),(-1.2,-.6,-.75,.95,1.09,1.34),(.6,1.2,-.75,.95,1.09,1.34),(-.95,.95,-3,-2.2,.55,.87,-1),(-.3,.3,2.2,3,.2,.7)]};OWNLOOK=("s_brz",);NEWBASE=("121","130","42")      # these three were white: their pictures are made again in graphite
def notyre(t,f):                                       # tyres that share their picture with the body: not paint
    import bpy;sys.path.insert(0,"/tmp/claude-0/s/462911085653/scratchpad/rims/");import wheel
    hid=[o for o in bpy.data.objects if o.type=="MESH" and max(o.dimensions)>15]
    for o in hid: o.hide_set(True)
    W=wheel.tidy(wheel.find())
    for o in hid: o.hide_set(False)
    N=t.nodes.new;K=t.links.new;g=N("ShaderNodeNewGeometry")
    for w in W:
        print("WHEEL",[round(x,2) for x in w["c"]],round(w["R"],3));m=N("ShaderNodeVectorMath");m.operation="MULTIPLY_ADD";K(g.outputs["Position"],m.inputs[0]);m.inputs[1].default_value=(0,1,1);m.inputs[2].default_value=(0,-w["c"][1],-w["c"][2]);l=N("ShaderNodeVectorMath");l.operation="LENGTH";K(m.outputs[0],l.inputs[0]);q=N("ShaderNodeMath");q.operation="GREATER_THAN";K(l.outputs["Value"],q.inputs[0]);q.inputs[1].default_value=w["R"]*1.06;p=N("ShaderNodeMath");p.operation="MULTIPLY";K(f,p.inputs[0]);K(q.outputs[0],p.inputs[1]);f=p.outputs[0]
    return f
def light(t,src):                                      # 1 where the colour is bright and has next to no hue
    N=t.nodes.new;K=t.links.new;h=N("ShaderNodeSeparateColor");h.mode="HSV";K(src,h.inputs[0]);q=[]
    for ch,a,b in ((2,.09,.16),(1,.34,.24)): r=N("ShaderNodeMapRange");K(h.outputs[ch],r.inputs["Value"]);r.inputs["From Min"].default_value=a;r.inputs["From Max"].default_value=b;q.append(r.outputs[0])
    m=N("ShaderNodeMath");m.operation="MULTIPLY";K(q[0],m.inputs[0]);K(q[1],m.inputs[1]);return m.outputs[0]
def blend(t,b,f):                                      # the paint's own metal and gloss, only where the paint is
    for k_,v_ in (("Metallic",.5),("Roughness",.32)):
        i=b.inputs[k_];m=t.nodes.new("ShaderNodeMix");m.data_type="FLOAT";t.links.new(f,m.inputs[0]);m.inputs[2].default_value=i.default_value;m.inputs[3].default_value=v_
        if i.links: t.links.new(i.links[0].from_socket,m.inputs[2])
        t.links.new(m.outputs[0],i)
def CAPS(n,info):                                      # mirror caps that share their material with the rims: paint of their own
    if PRE+n!="130" or "MirrorCap" in info["paint"]: return
    o=bpy.data.objects["Body_mirror_low_Rim_Group_0"];o.data=o.data.copy();m=bpy.data.materials["Rim_Group"].copy();m.name="MirrorCap"
    for i,q in enumerate(o.data.materials): o.data.materials[i]=m
    info["paint"]=list(info["paint"])+["MirrorCap"]
def GRAPH(n,info):                                     # repaint in graphite, so that this car starts like all the others
    CAPS(n,info)
    for nm in info["paint"]:
        m=bpy.data.materials[nm];b=bsdf(m);t=m.node_tree;i=b.inputs["Base Color"];src=i.links[0].from_socket;f=light(t,src) if n in ("42","121") or nm=="MirrorCap" else near(nm,m,t,i)[0]
        if n=="42": f=notyre(t,f)
        q=t.nodes.new("ShaderNodeMix");q.data_type="RGBA";t.links.new(f,q.inputs[0]);t.links.new(src,q.inputs[6]);q.inputs[7].default_value=(.07,.073,.08,1);t.links.new(q.outputs[2],i);blend(t,b,f);print("GRAPHITE",n,nm,flush=True)
def outside(t,f,boxes):
    N=t.nodes.new;K=t.links.new;g=N("ShaderNodeNewGeometry");sp=N("ShaderNodeSeparateXYZ");K(g.outputs["Position"],sp.inputs[0]);no=N("ShaderNodeSeparateXYZ");K(g.outputs["Normal"],no.inputs[0])
    def M(op,a,b):
        q=N("ShaderNodeMath");q.operation=op
        for i,v in enumerate((a,b)):
            if isinstance(v,(int,float)): q.inputs[i].default_value=v
            else: K(v,q.inputs[i])
        return q.outputs[0]
    for x0,x1,y0,y1,z0,z1,*w in boxes:
        q=1.
        for ax,lo,hi in((0,x0,x1),(1,y0,y1),(2,z0,z1)): q=M("MULTIPLY",M("MULTIPLY",M("GREATER_THAN",sp.outputs[ax],lo),M("LESS_THAN",sp.outputs[ax],hi)),q)
        if w: q=M("MULTIPLY",q,M("GREATER_THAN",M("ABSOLUTE",no.outputs[1],0.),.6))
        f=M("MULTIPLY",f,M("SUBTRACT",1.,q))
    return f
def GAIN(n,info,count,act,base):
    CAPS(n,info)
    import bpy,numpy as np
    D=bpy.data;S=bpy.context.scene;R=S.render;t0=time.time();names=set(MAT.get(PRE+n) or info["paint"]);dk=[q[0] for q in fx.get("dark",[])];names|=set(dk)|({m.name for m in D.materials if (b:=bsdf(m)) and not b.inputs["Base Color"].links and max(abs(x-y) for x,y in zip(b.inputs["Base Color"].default_value,(.07,.073,.08)))<.002} if PRE+n!="s_mt07" else set());tex=[];FAC={}
    for nm in names:
        m=D.materials.get(nm);b=bsdf(m) if m else None
        if not b: continue
        i=b.inputs["Base Color"];t=m.node_tree
        if i.links:                                   # colour from a picture: only where it is the paint
            src=i.links[0].from_socket
            if nm in dk: f,why=match(t,src,(.07,.073,.08),.05,.11),"graphite"
            elif (n in ("42","121") or nm=="MirrorCap") and not PRE: f,why=light(t,src),"light"
            elif PRE+n in REF: f,why=match(t,src,*REF[PRE+n]),"given"
            else: f,why=near(nm,m,t,i)
            if f is None: t.links.remove(i.links[0]);i.default_value=(0,.5,.5,1);tex.append((nm,why+" all of it"));continue
            if PRE+n in ("r_char69","42"): f=notyre(t,f)
            if PRE+n in EXCL: f=outside(t,f,EXCL[PRE+n])
            if PRE+n in NEWBASE: blend(t,b,f)
            elif PRE+n not in OWNLOOK:
                for k_,v_ in (("Metallic",.5),("Roughness",.32)):
                    for l in list(b.inputs[k_].links): t.links.remove(l)
                    b.inputs[k_].default_value=v_
            tex.append((nm,why));FAC[nm]=f
            if f is not None: q=t.nodes.new("ShaderNodeMix");q.data_type="RGBA";t.links.new(f,q.inputs[0]);t.links.new(src,q.inputs[6]);q.inputs[7].default_value=(0,.5,.5,1);t.links.new(q.outputs[2],i)
        else: i.default_value=(0,.5,.5,1)
    for o in base: o.data.color=(1,1,1)
    W,H=R.resolution_x,R.resolution_y;R.resolution_x,R.resolution_y=W//2,H//2
    R.image_settings.file_format="OPEN_EXR";R.image_settings.color_depth="16";G=np.zeros((count,H//2,W//2),"f")
    def shot(p,w,h):
        R.filepath=p;bpy.ops.render.render(write_still=True);im=D.images.load(p);a=np.empty(w*h*4,"f");im.colorspace_settings.name="Non-Color" if im.file_format!="OPEN_EXR" else im.colorspace_settings.name;im.pixels.foreach_get(a);D.images.remove(im);os.remove(p);return a.reshape(h,w,4)[::-1]
    for j in range(count):
        act(j);S.cycles.samples=16 if j==0 else 8;a=shot(f"{TMP}{PRE}{n}{side}{j}.exr",W//2,H//2);G[j]=np.clip((a[...,1]-a[...,0])*2,0,None)
    # the mask, full size: paint glows, all else is black
    for o in D.objects:
        if o.type=="LIGHT": o.hide_render=True
    for m in D.materials:
        if not m.node_tree: continue
        t=m.node_tree;e=t.nodes.new("ShaderNodeEmission");e.inputs[0].default_value=(1,1,1,1);e.inputs[1].default_value=1 if m.name in names else 0;b=bsdf(m)
        if m.name in names and b and b.inputs["Base Color"].links:
            if FAC.get(m.name) is not None: t.links.new(FAC[m.name],e.inputs[1])
            else: e.inputs[1].default_value=0
        for q in t.nodes:
            if q.type=="OUTPUT_MATERIAL":
                for l in list(q.inputs[0].links): t.links.remove(l)
                t.links.new(e.outputs[0],q.inputs[0])
    R.resolution_x,R.resolution_y=W,H;S.cycles.use_denoising=False;S.cycles.samples=32;S.cycles.use_adaptive_sampling=False;S.cycles.max_bounces=0
    M=shot(f"{TMP}{PRE}{n}{side}m.exr",W,H)[...,0]
    np.savez_compressed(f"{HERE}out/{PRE}{n}_{side}.npz",mask=(np.clip(M,0,1)*255).astype("uint8"),gain=G.astype("f2"));print("PAINT",PRE+n,side,"cover",round(float(M.mean()),3),"tex",tex,round(time.time()-t0),"s",flush=True)
if side in ("basefront","baseback"):
    os.environ["OUT"]="out2";os.makedirs("out2",exist_ok=True)
    if side=="basefront":
        src=open("studio.py").read();a="        for j,on in enumerate([base]+P):\n            for o in sum(P,base)";assert src.count(a)==1;src=src.replace(a,"        GRAPH(n,info)\n"+a);sys.argv=["studio.py","night","28","760","646"]+KEYS;exec(compile(src,"studio.py","exec"))
    else:
        src=open("rear.py").read().replace("out/{n}_","out2/{n}_");a="    for j in range(9):\n        k=j-1\n";assert src.count(a)==1;src=src.replace(a,"    GRAPH(n,info)\n"+a);sys.argv=["rear.py","full","28","760","646"]+KEYS;exec(compile(src,"rear.py","exec"))
elif side=="bike":
    side="front";src=open("studio.py").read();p_="    ";a="\n"+p_+"for j,on in enumerate([base]+P):\n"+p_+"    for o in sum(P,base): o.hide_render=o not in on\n";assert a in src
    src=src.replace(a,"\n"+p_+"L_=[base]+P\n"+p_+"def act_(j):\n"+p_+"    for o in sum(P,base): o.hide_render=o not in L_[j]\n"+p_+"GAIN(n,info,len(L_),act_,base);sys.exit()\n"+a[1:],1)
    sys.argv=["studio.py","bike"]+KEYS+["8","760","646"];exec(compile(src,"studio.py","exec"))
elif side=="front":
    src=open("studio.py").read();p_="        ";a=p_+"for j,on in enumerate([base]+P):\n"+p_+"    for o in sum(P,base): o.hide_render=o not in on\n";assert a in src
    src=src.replace(a,p_+"L_=[base]+P\n"+p_+"def act_(j):\n"+p_+"    for o in sum(P,base): o.hide_render=o not in L_[j]\n"+p_+"GAIN(n,info,len(L_),act_,base);continue\n"+a,1)
    sys.argv=["studio.py","night","8","760","646"]+KEYS;exec(compile(src,"studio.py","exec"))
else:
    src=open("rear.py").read();a="    for j in range(9):\n        k=j-1\n";assert a in src
    src=src.replace(a,'''    def act_(j):
        for q,v in V: v.outputs[0].default_value=(4.2 if q<6 else 2.6) if q==j-1 else 0
        for o in U: o.hide_render=j!=8
        for o in base: o.hide_render=j!=0
    GAIN(n,info,9,act_,base);continue
'''+a,1)
    sys.argv=["rear.py","gain","8","760","646"]+KEYS;exec(compile(src,"rear.py","exec"))
