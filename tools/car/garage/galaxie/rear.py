# the back of a car: blinkers (three steps each side), brake light, underglow
import sys,json
_a=sys.argv[1:];sys.argv=[sys.argv[0],"none"];exec(open("studio.py").read().split('if mode=="close":')[0])
import numpy as np,time
what,SPP,W_,H_=_a[0],int(_a[1]),int(_a[2]),int(_a[3])
try: LAMP=json.load(open("lamps.json"))
except Exception: LAMP={}
def colour(m,ob,ix,p):                      # rough colour of a face, through its texture if it has one
    b=bsdf(m)
    if not b: return (0,0,0)
    s=b.inputs["Base Color"]
    if not s.links: return tuple(s.default_value[:3])
    n=s.links[0].from_node
    while n and n.type!="TEX_IMAGE":
        l=[l for i in n.inputs for l in i.links if i.type=="RGBA"] or [l for i in n.inputs for l in i.links];n=l[0].from_node if l else None
    if not n or not n.image or not ob.data.uv_layers: return (0,0,0)
    im=n.image
    if im.name not in CACHE: a=np.empty(len(im.pixels),"f");im.pixels.foreach_get(a);CACHE[im.name]=(a.reshape(im.size[1],im.size[0],-1),im.size[0],im.size[1])
    a,w,h=CACHE[im.name];po=ob.data.polygons[ix];co=[ob.data.vertices[i].co for i in po.vertices];uv=[ob.data.uv_layers.active.data[i].uv for i in po.loop_indices]
    from mathutils.interpolate import poly_3d_calc
    k=poly_3d_calc(co,p);u=sum(q.x*t for q,t in zip(uv,k))%1;v=sum(q.y*t for q,t in zip(uv,k))%1;c=a[min(h-1,int(v*h)),min(w-1,int(u*w))][:3];return tuple(float(x)**2.2 for x in c)
def find(n,ms,dim):
    dg=bpy.context.evaluated_depsgraph_get();S=bpy.context.scene;l=dim[1]/2;hits=[]
    for zi in range(70):
        z=.35+zi*.0125
        if z>dim[2]*.92+.1: break
        for xi in range(90):
            x=.12+xi*.0105;ok,p,nn,ix,ob,_=S.ray_cast(dg,Vector((x,l+1.5,z)),Vector((0,-1,0)))
            if not ok or p.y<l-.8 or not ob.data.materials: continue
            mi=ob.data.polygons[ix].material_index
            if mi>=len(ob.data.materials) or not ob.data.materials[mi]: continue
            m=ob.data.materials[mi];r,g,b=colour(m,ob,ix,p);nm=m.name.lower()
            red=r>.035 and r>2.2*max(g,b);amb=r>.12 and g>.18*r and g<.75*r and b<.45*g
            if red or amb or any(w in nm for w in("tail","rearlight","rear_light","backlight","rear light")): hits.append((x,z,float(p.y),m.name,amb and not red))
    return hits
for n in _a[4:]:
    t0=time.time();CACHE={}
    if what=="full" and os.path.exists(f"out/{n}_b8.png"): continue
    c,fx,ms,dim,info=load(n);bpy.context.view_layer.update();l=dim[1]/2
    if n=="gx64": V_=[v.co.z for o in ms if o.name.startswith("tail_lens") for v in o.data.vertices];X_=[abs(v.co.x) for o in ms if o.name.startswith("tail_lens") for v in o.data.vertices];GZ=(min(V_)+max(V_))/2;GX=(min(X_)+max(X_))/2;print("LENS",round(min(X_),3),round(max(X_),3),round(min(V_),3),round(max(V_),3))
    if n in LAMP: boxes=LAMP[n]["boxes"];mats=set(LAMP[n].get("mats") or [])
    else:
        h=find(n,ms,dim);h=[q for q in h if q[1]<dim[2]*.80+.1]
        if len(h)<12: print("LAMPS",n,"none",len(h),flush=True);continue
        # keep the biggest patch, by height
        zs=np.array([q[1] for q in h]);best=max(np.arange(.35,1.25,.02),key=lambda z:((zs>z)&(zs<z+.24)).sum());h=[q for q in h if best-.02<=q[1]<=best+.26];xs=np.array(sorted({round(q[0],4) for q in h}))
        cut=[0]+[i+1 for i in range(len(xs)-1) if xs[i+1]-xs[i]>.032]+[len(xs)];boxes=[]
        for a,b in zip(cut[:-1],cut[1:]):
            q=[k for k in h if xs[a]<=k[0]<=xs[b-1]]
            if len(q)>5: boxes.append([round(float(xs[a])-.006,3),round(float(xs[b-1])+.012,3),round(min(k[1] for k in q)-.007,3),round(max(k[1] for k in q)+.007,3)])
        mats={q[3] for q in h}
    print("LAMPS",n,json.dumps(dict(boxes=boxes,mats=sorted(mats))),flush=True)
    if what=="find": continue
    S,bg,cam=scene(dim,1,SPP,W_,H_);bg.inputs[1].default_value=0;D=bpy.data
    outer=boxes[-1];two=len(boxes)>1;x0=min(b[0] for b in boxes);x1=max(b[1] for b in boxes);z0=min(b[2] for b in boxes);z1=max(b[3] for b in boxes)
    if two: turn=[(outer[0]+(outer[1]-outer[0])*i/3,outer[0]+(outer[1]-outer[0])*(i+1)/3,outer[2],outer[3]) for i in range(3)];brake=[tuple(b) for b in boxes[:-1]]
    else:
        zm=LAMP.get(n,{}).get("zm",z0+(z1-z0)*.54);turn=[(x0+(x1-x0)*i/3,x0+(x1-x0)*(i+1)/3,zm,z1) for i in range(3)];brake=[(x0,x1,z0,zm-.006)]
    turn[2]=(turn[2][0],turn[2][1]+.12,*turn[2][2:]);brake=[(a,b+(.12 if b>=x1-.001 else 0),c_,d) for a,b,c_,d in brake]
    V=[]                                    # one dial per pass, turned up when its picture is made
    for m in D.materials:
        if m.name not in mats and not ("*" in mats and m.name not in info["paint"]): continue
        b=bsdf(m)
        if not b: continue
        t=m.node_tree;N=t.nodes.new;K=t.links.new;g=N("ShaderNodeNewGeometry");sp=N("ShaderNodeSeparateXYZ");K(g.outputs["Position"],sp.inputs[0]);tot=None
        def M(op,a,v):
            q=N("ShaderNodeMath");q.operation=op
            for i,w in enumerate((a,v)):
                if isinstance(w,(int,float)): q.inputs[i].default_value=float(w)
                else: K(w,q.inputs[i])
            return q.outputs[0]
        red=None
        s=b.inputs["Base Color"]
        if s.links and LAMP.get(n,{}).get("test")!="all":   # painted-on lamps: only where the picture itself is red or amber
            sc=N("ShaderNodeSeparateColor");K(s.links[0].from_socket,sc.inputs[0]);red=M("LESS_THAN",sc.outputs[0],.10) if LAMP.get(n,{}).get("test")=="dark" else M("MULTIPLY",M("GREATER_THAN",sc.outputs[0],M("MULTIPLY",sc.outputs[2],2.0)),M("GREATER_THAN",sc.outputs[0],.03))
        for k in range(7):
            for sgn in ((1,) if k<3 else (-1,) if k<6 else (1,-1)):
                for (xa,xb,za,zb) in ([turn[k%3]] if k<6 else brake):
                    v=N("ShaderNodeValue");v.outputs[0].default_value=0;V.append((k,v));e=v.outputs[0];xs_=M("MULTIPLY",sp.outputs[0],sgn)
                    for q in (M("GREATER_THAN",xs_,xa),M("LESS_THAN",xs_,xb),M("GREATER_THAN",sp.outputs[2],za),M("LESS_THAN",sp.outputs[2],zb),M("GREATER_THAN",sp.outputs[1],l-.75)): e=M("MULTIPLY",e,q)
                    if red is not None: e=M("MULTIPLY",e,red)
                    if n=="gx64":                       # brightest around the bulb, darker to the rim
                        dx=M("SUBTRACT",xs_,GX);dz=M("SUBTRACT",sp.outputs[2],GZ);rr=M("SQRT",M("ADD",M("MULTIPLY",dx,dx),M("MULTIPLY",dz,dz)),0.);w=M("DIVIDE",M("SUBTRACT",rr,.055),.030);e=M("MULTIPLY",e,M("ADD",.13,M("MULTIPLY",.40,M("EXPONENT",M("MULTIPLY",-1.,M("MULTIPLY",w,w)),0.))))
                    tot=e if tot is None else M("ADD",tot,e)
        for i in ("Emission Color","Emission Strength"):
            for q in list(b.inputs[i].links): t.links.remove(q)
        b.inputs["Emission Color"].default_value=(1,1,1,1);K(tot,b.inputs["Emission Strength"])
    def area(nm,loc,rot,sx,sy,p,col=(1,1,1)):
        q=D.lights.new(nm,"AREA");q.shape="RECTANGLE";q.size=sx;q.size_y=sy;q.energy=p;q.color=col;o=D.objects.new(nm,q);o.location=loc;o.rotation_euler=rot;S.collection.objects.link(o);o.visible_camera=False;return o
    bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,.099));g=bpy.context.object;m=D.materials.new("g");m.use_nodes=True;t=m.node_tree;b=bsdf(m);b.inputs["Base Color"].default_value=(.17,.17,.175,1)
    N=t.nodes.new;a1=N("ShaderNodeTexNoise");a1.inputs["Scale"].default_value=900;a1.inputs["Detail"].default_value=4;a2=N("ShaderNodeTexNoise");a2.inputs["Scale"].default_value=45;a2.inputs["Detail"].default_value=5;r=N("ShaderNodeMapRange")
    for k_,v_ in (("From Min",.35),("From Max",.65),("To Min",.3),("To Max",.55)): r.inputs[k_].default_value=v_
    bu=N("ShaderNodeBump");bu.inputs["Strength"].default_value=.22;bu.inputs["Distance"].default_value=.004;K=t.links.new;K(a2.outputs[0],r.inputs["Value"]);K(r.outputs[0],b.inputs["Roughness"]);K(a1.outputs[0],bu.inputs["Height"]);K(bu.outputs[0],b.inputs["Normal"]);g.data.materials.append(m)
    f=l-1.95                                # keep every tail as far from the camera as the Golf's
    bpy.ops.mesh.primitive_plane_add(size=40,location=(0,f-3.6,0) if l>2.3 else (0,-3.2,0),rotation=(-math.pi/2,0,0));m=D.materials.new("wall");m.use_nodes=True;b=bsdf(m);b.inputs["Base Color"].default_value=(.2,.2,.2,1);b.inputs["Roughness"].default_value=.85;bpy.context.object.data.materials.append(m)
    hw=min(dim[0]*.9/2,1.0)-.1;z=fx.get("z",.35 if dim[2]>1.75 else .21);U=[area("r",(-.45+i*.45,l-.23,z-.01),(0,0,0),.42,.05,5) for i in range(3)]+[area("rs",(x,.6,z),(0,0,0),.05,1.6,8) for x in (-hw,hw)]+[area("rw",(x*.6,f-2.6,.24),(-1.9,0,0),.8,.1,22) for x in (-.72,.72)]
    if n in("b1","mt07"):
        for o in U: D.objects.remove(o)
        U=[area("r",(0,l*k_,.30),(0,0,0),.10,.30,1.6) for k_ in(-.5,0,.5)]+[area("rt",(0,l*.72,.80),(0,0,0),.12,.2,1.2),area("rw",(0,f-2.6,.24),(-1.9,0,0),.8,.1,14)]
    base=[area("top",(0,.3+f,3.2),(0,0,0),2.2,4.6,16,(.8,.88,1)),area("back",(0,3.9+f,2.7),Vector((0,3.9,2.1)).to_track_quat("Z","Y").to_euler(),3.6,.5,22,(.85,.9,1))]
    far=max(1,dim[2]/1.52);aim=Vector((0,.5+f,.72+(dim[2]-1.42)*.30));look(cam,aim+Vector((0,6.1,.28))*far,aim,74)
    if n in("b1","mt07"): aim=Vector((0,.4,.66));look(cam,aim+Vector((0,4.3,.42)),aim,85)
    for j in range(9):
        k=j-1
        for q,v in V: v.outputs[0].default_value=(4.2 if q<6 else 2.6) if q==k else 0
        for o in U: o.hide_render=k!=7
        for o in base: o.hide_render=j!=0
        if what=="test" and j not in (0,2,7,8): continue
        if os.path.exists(f"{here}/out/{n}_{'t' if what=='test' else 'b'}{j}.png"): continue
        if what=="full": S.cycles.samples=SPP if j in(0,8) else 8
        S.render.filepath=f"{here}/out/{n}_{'t' if what=='test' else 'b'}{j}.png";bpy.ops.render.render(write_still=True)
    print("DONE",n,round(time.time()-t0),flush=True)
