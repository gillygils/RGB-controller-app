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
    N=t.nodes.new;K=t.links.new;src=n.outputs[0];gm=N("ShaderNodeGamma");gm.inputs[1].default_value=1/2.2;K(src,gm.inputs[0]);v=N("ShaderNodeVectorMath");v.operation="DISTANCE";K(gm.outputs[0],v.inputs[0]);v.inputs[1].default_value=tuple(float(x)**(1/2.2) for x in np.maximum(lin,0));r=N("ShaderNodeMapRange");K(v.outputs["Value"],r.inputs["Value"]);r.inputs["From Min"].default_value=.09;r.inputs["From Max"].default_value=.17;r.inputs["To Min"].default_value=1;r.inputs["To Max"].default_value=0
    return r.outputs[0],f"colour {c.round(2).tolist()} on {share:.0%} of the side"
def GAIN(n,info,count,act,base):
    import bpy,numpy as np
    D=bpy.data;S=bpy.context.scene;R=S.render;t0=time.time();names=set(info["paint"]);tex=[];FAC={}
    for nm in names:
        m=D.materials.get(nm);b=bsdf(m) if m else None
        if not b: continue
        i=b.inputs["Base Color"];t=m.node_tree
        if i.links:                                   # colour from a picture: only where it is the paint
            src=i.links[0].from_socket;f=next((q.inputs[0].links[0].from_socket for q in t.nodes if q.type=="MIX" and q.data_type=="RGBA" and q.inputs[0].links and abs(q.inputs[7].default_value[0]-.07)<1e-3 and abs(q.inputs[7].default_value[2]-.08)<1e-3),None)
            if f is None: f,why=near(nm,m,t,i)
            else: why="graphite"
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
if side=="front":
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
