import bpy,sys,os,json,math,collections
from mathutils import Vector,Matrix
mode=sys.argv[1];here=os.getcwd();CARS=json.load(open("cars.json"));FIX=json.load(open("fix.json"))
def look(cam,e,a,lens): cam.location=e;cam.data.lens=lens;cam.rotation_euler=(Vector(e)-Vector(a)).to_track_quat("Z","Y").to_euler()
def bsdf(m): return next((n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED"),None) if m and m.node_tree else None
def load(n):
    c=CARS[n];fx=FIX.get(n,{})
    bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=f"glb/{fx.get('glb',n)}.glb",loglevel=50)
    D=bpy.data;S=bpy.context.scene;bpy.context.view_layer.update()
    for o in [o for o in D.objects if o.name=='Icosphere' and o.type=='MESH' and not o.data.materials]: D.objects.remove(o)   # bone helper
    # bake every mesh into world space
    ms=[]
    for o in [o for o in D.objects if o.type=="MESH"]:
        mw=o.matrix_world.copy()
        if o.data.users>1: o.data=o.data.copy()
        o.modifiers.clear() if False else None
        o.parent=None;o.matrix_world=Matrix();o.data.transform(mw)
        if mw.determinant()<0: o.data.flip_normals()
        if fx.get("smooth") and any(m and m.name in fx["smooth"] for m in o.data.materials):   # broken shading: weld the skin and work the shading out again
            import bmesh as bm_
            o.data.attributes.remove(o.data.attributes["custom_normal"]) if "custom_normal" in o.data.attributes else None
            b_=bm_.new();b_.from_mesh(o.data);bm_.ops.remove_doubles(b_,verts=b_.verts[:],dist=fx.get("weld",.002));bm_.ops.recalc_face_normals(b_,faces=b_.faces[:])
            for f_ in b_.faces: f_.smooth=True
            for e_ in b_.edges: e_.smooth=not(len(e_.link_faces)!=2 or e_.calc_face_angle(0)>fx.get("ang",.7))
            b_.to_mesh(o.data);b_.free();o.data.update()
        o.hide_render=False;ms.append(o)
    drop=[w.lower() for w in ([] if fx.get("keeplogo") else ["logo","badge","emblem"])+fx.get("drop",[])]
    for o in list(ms):
        nm=o.name.lower();mt=" ".join(m.name.lower() for m in o.data.materials if m)
        if any((w[1:]==mt if w[0]=="=" else w[1:]==nm if w[0]=="@" else w in nm or w in mt) for w in drop): ms.remove(o);D.objects.remove(o)
    for nms,yc_,*fit_ in fx.get("flipy",[]):                 # half a tyre: add the other half, mirrored front to back (in the file's own units)
        for o in [o for o in ms if o.name.lower() in nms]:
            q=o.copy();q.data=o.data.copy();S.collection.objects.link(q);q.data.transform(Matrix.Translation((0,2*yc_,0))@Matrix.Scale(-1,4,(0,1,0)));q.data.flip_normals();ms.append(q)
            if fit_:                                   # and centre it on the rim: own centre height, rim centre (y, z), size
                zc_,yr_,zr_,k_=fit_
                for t_ in (o,q): t_.data.transform(Matrix.Translation((0,yr_,zr_))@Matrix.Diagonal((1,k_,k_,1))@Matrix.Translation((0,-yc_,-zc_)))
    for nm_,new_ in fx.get("objmat",{}).items():       # a part that shares its material with something else gets its own
        for o in [o for o in ms if o.name.lower()==nm_]:
            m_=D.materials.get(new_) or D.materials.new(new_);m_.use_nodes=True
            for i_ in range(len(o.data.materials)): o.data.materials[i_]=m_
    if fx.get("nomat"):                                # parts the maker left without a material: {part or "*": material}
        for o in ms:
            nm_=fx["nomat"].get(o.name.lower(),fx["nomat"].get("*"));m_=D.materials.get(nm_) or D.materials.new(nm_)
            if not m_.use_nodes: m_.use_nodes=True
            if not len(o.data.materials): o.data.materials.append(m_)
            for i_,q_ in enumerate(o.data.materials):
                if q_ is None: o.data.materials[i_]=m_
    def box(os_):
        import numpy as np
        lo=np.full(3,1e18);hi=-lo
        for o in os_:
            k=len(o.data.vertices)
            if not k: continue
            a=np.empty(k*3,"f");o.data.vertices.foreach_get("co",a);a=a.reshape(-1,3);lo=np.minimum(lo,a.min(0));hi=np.maximum(hi,a.max(0))
        return lo,hi
    if fx.get("wheel"):                                # nicer wheels from another car: [file, parts, name of the tyre to replace, new name, width factor]
        g_,pt,old,tn,*at_=fx["wheel"];k0=set(D.objects);bpy.ops.import_scene.gltf(filepath=f"glb/{g_}.glb",loglevel=50);bpy.context.view_layer.update();new=[o for o in D.objects if o not in k0];W_=[]
        for o in new:
            if o.name.lower().split(".glb")[0] in pt and o.type=="MESH":
                mw=o.matrix_world.copy();o.data=o.data.copy();o.parent=None;o.matrix_world=Matrix();o.data.transform(mw);W_.append(o)
                if mw.determinant()<0: o.data.flip_normals()
        for o in new:
            if o not in W_: D.objects.remove(o)
        import numpy as np
        ex_=lambda o:(np.array([v.co[:] for v in o.data.vertices]).min(0),np.array([v.co[:] for v in o.data.vertices]).max(0))
        t_=next(o for o in ms if o.name.lower()==old);a0,a1=ex_(t_)
        if at_: ox_,cy_,cz_,di_=at_[0];a0,a1=np.array([0,cy_-di_/2,cz_-di_/2]),np.array([ox_,cy_+di_/2,cz_+di_/2])   # outer side, centre and size given
        w0,w1=ex_(max(W_,key=lambda o:o.dimensions.z if 0 else ex_(o)[1][2]-ex_(o)[0][2]));q_=(a1[2]-a0[2])/(w1[2]-w0[2])
        T_=Matrix.Translation((a1[0],(a0[1]+a1[1])/2,(a0[2]+a1[2])/2))@Matrix.Scale(float(q_),4)@Matrix.Translation((-w1[0],-(w0[1]+w1[1])/2,-(w0[2]+w1[2])/2))
        for i,o in enumerate(W_):
            o.data.transform(T_);o.name=f"{tn}.{i}";o.hide_render=False;ms.append(o)
        ms.remove(t_);D.objects.remove(t_)
    for nms,d_,keep_ in fx.get("move",[]):             # parts in the wrong place (keep_: leave the original there too), in the file's own units
        for o in [o for o in ms if o.name.lower() in nms]:
            if keep_: q=o.copy();q.data=o.data.copy();S.collection.objects.link(q);ms.append(q)
            else: q=o
            q.data.transform(Matrix.Translation(d_))
    if "crop" in fx:                                   # spare parts lying next to the car: keep a box of the file
        import bmesh
        (cx0,cx1),(cy0,cy1),(cz0,cz1)=fx["crop"]
        for o in ms:
            bm=bmesh.new();bm.from_mesh(o.data);f=[v for v in bm.verts if not(cx0<=v.co.x<=cx1 and cy0<=v.co.y<=cy1 and cz0<=v.co.z<=cz1)]
            if f: bmesh.ops.delete(bm,geom=f,context="VERTS");bm.to_mesh(o.data)
            bm.free()
    if not isinstance(c[4],str):                       # parked at an angle: straighten it first
        for o in ms: o.data.transform(Matrix.Rotation(math.radians(c[4]),4,"Z"))
        c=c[:4]+["-y"]
    if "copyside" in fx:                               # an open door: take it off, and copy the closed one from the other side
        import numpy as np
        off,src,axis=fx["copyside"];tl,th=box([o for o in ms if any(m and m.name=="tires" for m in o.data.materials)]);mid=float(tl[axis]+th[axis])/2;v=[0,0,0];v[axis]=1
        for o in list(ms):
            if any(w in o.name.lower() for w in off): ms.remove(o);D.objects.remove(o)
        t=[0,0,0];t[axis]=2*mid
        for o in [o for o in ms if any(w in o.name.lower() for w in src)]:
            q=o.copy();q.data=o.data.copy();S.collection.objects.link(q);q.data.transform(Matrix.Translation(t)@Matrix.Scale(-1,4,v));q.data.flip_normals();ms.append(q)
    B={o.name:box([o]) for o in ms if len(o.data.vertices)}
    # floors and backdrops: flat and big
    for _ in range(3):
        lo,hi=box(ms);L=max(hi[:2]-lo[:2])
        for o in list(ms):
            if o.name not in B: continue
            d=B[o.name][1]-B[o.name][0]
            if d[2]<.012*L and min(d[0],d[1])>.36*L: ms.remove(o);D.objects.remove(o)
    if "keep" in fx:                                   # e.g. two cars in one file: keep a part of the scene
        ax="xy".index(fx["keep"][0]);lo,hi=box(ms);mid=(lo[ax]+hi[ax])/2
        for o in list(ms):
            m=(B[o.name][0][ax]+B[o.name][1][ax])/2 if o.name in B else mid
            if (m<mid)==(fx["keep"][1]==">"): ms.remove(o);D.objects.remove(o)
    lo,hi=box(ms);ang={"-y":0,"+x":-90,"-x":90,"+y":180}[c[4]]
    R=Matrix.Rotation(math.radians(ang),4,"Z");C=Vector(((lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]))
    L=(hi[1]-lo[1]) if c[4][1]=="y" else (hi[0]-lo[0]);k=c[3]*fx.get("size",1)/L
    T=Matrix.Translation((0,0,.099))@Matrix.Scale(float(k),4)@R@Matrix.Translation(-C)
    for o in ms: o.data.transform(T)
    if "level" in fx:                                  # parked on a slope: stand it on its four tyres
        import numpy as np
        V=np.concatenate([np.array([v.co[:] for v in o.data.vertices]) for o in ms if any(m and m.name==fx["level"] for m in o.data.materials)]);Q=[]
        for a in (V[:,0]<0,V[:,0]>=0):
            for b_ in (V[:,1]<0,V[:,1]>=0): q=V[a&b_];Q.append(q[q[:,2]<q[:,2].min()+.01].mean(0))
        Q=np.array(Q);k_,*_=np.linalg.lstsq(np.c_[Q[:,:2],np.ones(4)],Q[:,2],rcond=None);n_=Vector((-k_[0],-k_[1],1)).normalized();M_=n_.rotation_difference(Vector((0,0,1))).to_matrix().to_4x4()
        for o in ms: o.data.transform(M_)
        l_=box(ms)[0]
        for o in ms: o.data.transform(Matrix.Translation((0,0,.099-l_[2])))
    lo,hi=box(ms);dim=hi-lo
    if fx.get("mirror"):                               # wheels missing on one side: copy them over
        for o in list(ms):
            a,b=box([o])
            if a[0]>.45 and b[2]<.9 and b[1]-a[1]<.8:
                q=o.copy();q.data=o.data.copy();S.collection.objects.link(q);q.data.transform(Matrix.Scale(-1,4,(1,0,0)));q.data.flip_normals();ms.append(q)
            elif b[0]<-.45 and b[2]<.9 and b[1]-a[1]<.8: ms.remove(o);D.objects.remove(o)
    if os.path.exists("warps.json") and n in json.load(open("warps.json")):   # a relative of another car
        import sys as s_;s_.path.insert(0,here) if here not in s_.path else None
        from warp import warp
        bpy.context.view_layer.update();warp(ms,S,bpy.context.evaluated_depsgraph_get(),json.load(open("warps.json"))[n]);lo,hi=box(ms);dim=hi-lo
    for nm,y0_ in [q if isinstance(q,list) else [q,0] for q in fx.get("split",[])]:                      # one material for front and rear lamps: give the back its own (name_R)
        import numpy as np
        m=D.materials.get(nm);r_=None
        for o in ms:
            if not m or nm not in [q.name for q in o.data.materials if q]: continue
            if r_ is None: r_=m.copy();r_.name=nm+"_R"
            i_=[q.name if q else "" for q in o.data.materials].index(nm);o.data.materials.append(r_);j_=len(o.data.materials)-1
            for p_ in o.data.polygons:
                if p_.material_index==i_ and o.data.vertices[p_.vertices[0]].co.y>y0_: p_.material_index=j_
    bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get()
    # what the side of the body is painted with
    hit=collections.Counter()
    for i in range(60):
        for z in (.38,.46,.54):
            for sx in (-1,1):
                ok,p,nn,ix,ob,_=S.ray_cast(dg,Vector((sx*4,-dim[1]*.4+dim[1]*.8*i/59,.1+dim[2]*z)),Vector((-sx,0,0)))
                if ok and ob.data.materials: 
                    m=ob.data.materials[ob.data.polygons[ix].material_index] if ob.data.polygons[ix].material_index<len(ob.data.materials) else None
                    if m: hit[m.name]+=1
    paint=fx.get("paint") or [hit.most_common(1)[0][0]]
    tex=[]
    for p in paint:
        m=D.materials[p];b=bsdf(m);t=m.node_tree
        if not b: continue
        if b.inputs["Base Color"].links and not fx.get("repaint"): tex.append(p)
        else:
            for k_ in ("Base Color","Metallic","Roughness","Alpha","Emission Color","Emission Strength"):
                for l in list(b.inputs[k_].links): t.links.remove(l)
            b.inputs["Base Color"].default_value=(*fx.get("color",(.07,.073,.08)),1);b.inputs["Metallic"].default_value=.5;b.inputs["Roughness"].default_value=.32;b.inputs["Alpha"].default_value=1;b.inputs["Emission Strength"].default_value=0
        if fx.get("clean"):
            b.inputs["IOR"].default_value=1.5
            for k_ in ("Sheen Weight","Subsurface Weight","Transmission Weight","Anisotropic"):
                for l in list(b.inputs[k_].links): t.links.remove(l)
                b.inputs[k_].default_value=0
            for l in list(b.inputs["Normal"].links): t.links.remove(l)
            for k_ in ("Specular Tint","Coat Tint","Sheen Tint"):
                if k_ in b.inputs: [t.links.remove(l) for l in list(b.inputs[k_].links)];b.inputs[k_].default_value=(1,1,1,1)
        b.inputs["Coat Weight"].default_value=1;b.inputs["Coat Roughness"].default_value=.03
    for m in D.materials:                              # nothing glows by itself, and no unlit materials
        b=bsdf(m)
        if not b:
            continue
        for l in list(b.inputs["Emission Strength"].links): m.node_tree.links.remove(l)
        b.inputs["Emission Strength"].default_value=0
        nm=m.name.lower();s=fx.get("mats",{}).get(m.name)
        if s:
            for k_,v_ in (("IOR",1.5),("Specular IOR Level",.5),("Specular Tint",(1,1,1,1)),("Sheen Weight",0),("Subsurface Weight",0),("Transmission Weight",0),("Coat Weight",0),("Anisotropic",0),("Emission Color",(0,0,0,1))):
                if k_ in b.inputs:
                    for l in list(b.inputs[k_].links): m.node_tree.links.remove(l)
                    b.inputs[k_].default_value=v_
            for l in list(b.inputs["Normal"].links): m.node_tree.links.remove(l)
            for k_ in ("Base Color","Metallic","Roughness","Alpha"):
                for l in list(b.inputs[k_].links): m.node_tree.links.remove(l)
            col,met,ro=s[:3];b.inputs["Base Color"].default_value=(*col,1);b.inputs["Metallic"].default_value=met;b.inputs["Roughness"].default_value=ro;b.inputs["Alpha"].default_value=s[3] if len(s)>3 else 1
    for nm in fx.get("thin",[]):                       # clear plastic: see-through, with a sharp reflection on top
        m=D.materials.get(nm)
        if not m: continue
        t=m.node_tree;N=t.nodes.new;K=t.links.new;tr=N("ShaderNodeBsdfTransparent");tr.inputs[0].default_value=(.86,.87,.9,1);gl=N("ShaderNodeBsdfGlossy");gl.inputs["Roughness"].default_value=.03;fr=N("ShaderNodeFresnel");fr.inputs[0].default_value=1.5;mx=N("ShaderNodeMixShader");K(fr.outputs[0],mx.inputs[0]);K(tr.outputs[0],mx.inputs[1]);K(gl.outputs[0],mx.inputs[2]);K(mx.outputs[0],next(q for q in t.nodes if q.type=="OUTPUT_MATERIAL").inputs[0])
    for nm in fx.get("matte",[]):                      # chrome that is only in the texture
        m=D.materials[nm];b=bsdf(m)
        for k_,v in (("Metallic",0),("Roughness",.42)):
            for l in list(b.inputs[k_].links): m.node_tree.links.remove(l)
            b.inputs[k_].default_value=v
        for l in list(b.inputs["Normal"].links): m.node_tree.links.remove(l)
    # lettering moulded into the body: press it flat, on a plane through the edge of the box
    for x0,x1,y0,y1,z0,z1 in fx.get("flat",[]):
        import numpy as np
        for o in ms:
            v=[v for v in o.data.vertices if x0<v.co.x<x1 and y0<v.co.y<y1 and z0<v.co.z<z1]
            if len(v)<8: continue
            P=np.array([w.co[:] for w in v]);ex=(P[:,0]<x0+.18*(x1-x0))|(P[:,0]>x1-.18*(x1-x0))|(P[:,2]<z0+.15*(z1-z0))|(P[:,2]>z1-.15*(z1-z0))
            if ex.sum()<6: continue
            A=lambda q:np.c_[np.ones(len(q)),q[:,0],q[:,2],q[:,0]**2,q[:,2]**2];k,*_=np.linalg.lstsq(A(P[ex]),P[ex][:,1],rcond=None);Y=A(P)@k
            for w,y,e in zip(v,Y,ex):
                if not e: w.co.y=y
            o.data.update()
    for nm,*rg in fx.get("dark",[]):                   # paint that shares a texture with everything else: pick it by hue, strength and brightness
        m=D.materials[nm];b=bsdf(m);t=m.node_tree;N=t.nodes.new;K=t.links.new;src=b.inputs["Base Color"].links[0].from_socket;h=N("ShaderNodeSeparateColor");h.mode="HSV";K(src,h.inputs[0]);q=None
        for ch,(lo,hi) in enumerate(rg):
            for v0,v1 in((lo-.03,lo+.03),(hi+.03,hi-.03)):
                g_=N("ShaderNodeMapRange");K(h.outputs[ch],g_.inputs["Value"]);g_.inputs["From Min"].default_value=v0;g_.inputs["From Max"].default_value=v1
                if q is None: q=g_.outputs[0]
                else: w=N("ShaderNodeMath");w.operation="MULTIPLY";K(q,w.inputs[0]);K(g_.outputs[0],w.inputs[1]);q=w.outputs[0]
        mx=N("ShaderNodeMix");mx.data_type="RGBA";K(q,mx.inputs[0]);K(src,mx.inputs[6]);mx.inputs[7].default_value=(.07,.073,.08,1);K(mx.outputs[2],b.inputs["Base Color"])
    # lettering that is only painted on: a flat colour inside a box
    for m in (D.materials if fx.get("mask") else []):
        b=bsdf(m)
        if not b or not b.inputs["Base Color"].links: continue
        t=m.node_tree;N=t.nodes.new;K=t.links.new;src=b.inputs["Base Color"].links[0].from_socket
        g=N("ShaderNodeNewGeometry");sp=N("ShaderNodeSeparateXYZ");K(g.outputs["Position"],sp.inputs[0])
        for x0,x1,y0,y1,z0,z1,*col in fx["mask"]:
            q=None
            for ax,lo_,hi_ in((0,x0,x1),(1,y0,y1),(2,z0,z1)):
                for op,v in(("GREATER_THAN",lo_),("LESS_THAN",hi_)):
                    n_=N("ShaderNodeMath");n_.operation=op;K(sp.outputs[ax],n_.inputs[0]);n_.inputs[1].default_value=v
                    if q is None: q=n_.outputs[0]
                    else:
                        w=N("ShaderNodeMath");w.operation="MULTIPLY";K(q,w.inputs[0]);K(n_.outputs[0],w.inputs[1]);q=w.outputs[0]
            mx=N("ShaderNodeMix");mx.data_type="RGBA";K(q,mx.inputs[0]);K(src,mx.inputs[6]);mx.inputs[7].default_value=(*col,1);src=mx.outputs[2]
        K(src,b.inputs["Base Color"])
    # small details that are part of a bigger mesh: remove faces inside a box (metres; x is the car's width, -y the nose)
    import bmesh
    if fx.get("loose"):                                # loose parts of a bigger mesh (light bars, push bars): gone if they lie wholly inside a box
        import numpy as np
        from scipy.sparse import coo_matrix
        from scipy.sparse.csgraph import connected_components
        for o in ms:
            nv=len(o.data.vertices)
            if not nv: continue
            P=np.empty(nv*3,"f");o.data.vertices.foreach_get("co",P);P=P.reshape(-1,3);E=np.empty(len(o.data.edges)*2,"i");o.data.edges.foreach_get("vertices",E);E=E.reshape(-1,2)
            _,u=np.unique(np.round(P,4),axis=0,return_inverse=True);u=u.ravel();n_,lab=connected_components(coo_matrix((np.ones(len(E)),(u[E[:,0]],u[E[:,1]])),shape=(u.max()+1,)*2),directed=False);lab=lab[u]
            lo_=np.full((n_,3),9e9);hi_=-lo_;np.minimum.at(lo_,lab,P);np.maximum.at(hi_,lab,P);bad=np.zeros(n_,bool)
            for x0,x1,y0,y1,z0,z1 in fx["loose"]: bad|=(lo_>=(x0,y0,z0)).all(1)&(hi_<=(x1,y1,z1)).all(1)
            if bad.any():
                bm=bmesh.new();bm.from_mesh(o.data);bm.verts.ensure_lookup_table();bmesh.ops.delete(bm,geom=[bm.verts[i] for i in np.nonzero(bad[lab])[0]],context="VERTS");bm.to_mesh(o.data);bm.free()
    for x0,x1,y0,y1,z0,z1,*mm in fx.get("cut",[]):
        if mm and mm[0] is None:
            for o in list(ms):
                if not len(o.data.vertices): continue
                a,b=box([o])
                if a[0]>=x0 and b[0]<=x1 and a[1]>=y0 and b[1]<=y1 and a[2]>=z0 and b[2]<=z1: print("CUT",n,o.name);ms.remove(o);D.objects.remove(o)
            continue
        for o in ms:
            l2,h2=box([o]) if len(o.data.vertices) else (None,None)
            if l2 is None or h2[0]<x0 or l2[0]>x1 or h2[1]<y0 or l2[1]>y1 or h2[2]<z0 or l2[2]>z1: continue
            names=[m.name if m else "" for m in o.data.materials]
            bm=bmesh.new();bm.from_mesh(o.data)
            f=[f for f in bm.faces if all(x0<=v.co.x<=x1 and y0<=v.co.y<=y1 and z0<=v.co.z<=z1 for v in f.verts) and (not mm or (names[f.material_index] if f.material_index<len(names) else "") in mm[0])]
            if f: bmesh.ops.delete(bm,geom=f,context="FACES");bm.to_mesh(o.data)
            bm.free()
    for x0,x1,y0,y1,z0,z1 in fx.get("paintbox",[]):    # parts of this version that are body colour on the other one
        pm=D.materials[paint[0]]
        for o in ms:
            if not len(o.data.vertices): continue
            l2,h2=box([o])
            if h2[0]<x0 or l2[0]>x1 or h2[1]<y0 or l2[1]>y1 or h2[2]<z0 or l2[2]>z1: continue
            f=[p for p in o.data.polygons if x0<=p.center.x<=x1 and y0<=p.center.y<=y1 and z0<=p.center.z<=z1]
            if f:
                if pm.name not in [m.name for m in o.data.materials if m]: o.data.materials.append(pm)
                i=[m.name if m else "" for m in o.data.materials].index(pm.name)
                for p in f: p.material_index=i
    for o in ms:                                       # clear covers that are bodywork on this version
        for i,m in enumerate(o.data.materials):
            if m and m.name in fx.get("aspaint",[]): o.data.materials[i]=D.materials[paint[0]]
    for hx,za,zb in fx.get("panel",[]):                # a smooth body panel across the back, between two heights
        import numpy as np
        bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get();X=np.linspace(-hx,hx,41);hit_=lambda x,z:S.ray_cast(dg,Vector((float(x),5,z)),Vector((0,-1,0)))[1].y
        ya=np.array([hit_(x,za) for x in X]);yb=np.array([hit_(x,zb) for x in X]);fit=lambda y:np.polyval(np.polyfit(X,y,4),X);ya,yb=fit(ya),fit(yb);V=[];Fc=[]
        for t in np.linspace(0,1,9):
            for i,x in enumerate(X): V.append((float(x),float(ya[i]*(1-t)+yb[i]*t+.006+.010*4*t*(1-t)),float(za+(zb-za)*t)))
        for a in range(8):
            for i in range(40): Fc.append((a*41+i+1,a*41+i,a*41+41+i,a*41+42+i))
        me=D.meshes.new("panel");me.from_pydata(V,[],Fc);me.materials.append(D.materials[paint[0]]);o=D.objects.new("panel",me);S.collection.objects.link(o);ms.append(o)
        for p in me.polygons: p.use_smooth=True
    for ax_,ay_,z0,z1,p0,p1,zl_,zh_ in fx.get("lens",[]):      # tail lamps the maker left out: measure the body around the hole, and close it with a red lens on the same curve
        import numpy as np
        bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get();Z=np.linspace(z0,z1,90);A_=np.radians(np.linspace(p0,p1,80));pn=set(paint);lm=D.materials.new("lens_R");lm.use_nodes=True;b=bsdf(lm)
        b.inputs["Base Color"].default_value=(.22,.006,.006,1);b.inputs["Metallic"].default_value=.1;b.inputs["Roughness"].default_value=.12;b.inputs["Coat Weight"].default_value=1
        for sg in (1,-1):
            R_=np.full((80,90),np.nan)
            for i,a in enumerate(A_):
                d_=Vector((sg*math.sin(a),math.cos(a),0))
                for j,z in enumerate(Z):
                    ok,p,nn,ix,ob,_=S.ray_cast(dg,Vector((sg*ax_,ay_,z))+d_*2,-d_,distance=2)
                    if ok and ob.data.materials and ob.data.materials[ob.data.polygons[ix].material_index].name in pn: R_[i,j]=2-(p-(Vector((sg*ax_,ay_,z))+d_*2)).length
            ex=np.nanmedian(np.where(np.isfinite(R_),R_,np.nan),axis=1,keepdims=True);bad=~(R_>ex-.07);Q=np.full_like(R_,np.nan)
            for i in range(80):
                g_=np.nonzero(~bad[i])[0];h_=np.nonzero(bad[i])[0]
                if len(g_)>3 and len(h_): Q[i]=np.interp(Z,Z[g_],R_[i][g_])
            ok_=np.isfinite(Q[:,0]);
            if ok_.sum()<4: continue
            for j in range(90): Q[ok_,j]=np.convolve(np.pad(Q[ok_,j],4,mode="edge"),np.ones(9)/9,"valid")
            m_=bad&ok_[:,None]&(Z>zl_)&(Z<np.where(np.degrees(A_)<50,z1,zh_)[:,None]);w_=m_.copy()
            for _ in range(2): w_[1:]|=w_[:-1].copy();w_[:-1]|=w_[1:].copy();w_[:,1:]|=w_[:,:-1].copy();w_[:,:-1]|=w_[:,1:].copy()
            w_&=ok_[:,None];V=[];Fc=[];I_={}
            for i in range(80):
                for j in range(90):
                    if w_[i,j]: I_[i,j]=len(V);r=Q[i,j]-.006;V.append((sg*(ax_+math.sin(A_[i])*r),ay_+math.cos(A_[i])*r,float(Z[j])))
            for (i,j) in I_:
                q=[(i,j),(i+1,j),(i+1,j+1),(i,j+1)]
                if all(t in I_ for t in q): q=[I_[t] for t in q];Fc.append(q if sg<0 else q[::-1])
            me=D.meshes.new("lens");me.from_pydata(V,[],Fc);me.materials.append(lm);o=D.objects.new("lens",me);S.collection.objects.link(o);ms.append(o);print("LENS",n,sg,len(Fc),int(m_.sum()))
            for p in me.polygons: p.use_smooth=True
    for x,z,r in fx.get("round",[]):                   # round headlamps, set into the wing
        bpy.context.view_layer.update();ok,p,nn,*_=S.ray_cast(bpy.context.evaluated_depsgraph_get(),Vector((x,-5,z)),Vector((0,1,0)))
        for sg in (1,-1):
            q=Vector((sg*p.x,p.y,p.z));v=Vector((sg*nn.x,nn.y,nn.z));v=v.normalized();rot=v.to_track_quat("Z","Y").to_euler()
            for nm,rr,dep,off,col,met,ro in (("ring",r*1.06,.020,-.004,(.02,.02,.022),.2,.3),("lens",r,.030,.0,(.42,.44,.46),.55,.10),("bulb",r*.42,.026,.012,(.85,.87,.9),.3,.08)):
                bpy.ops.mesh.primitive_uv_sphere_add(segments=40,ring_count=20,radius=1,location=q+v*off,rotation=rot);o=bpy.context.object;o.scale=(rr,rr,dep);m=D.materials.new(nm);m.use_nodes=True;b=bsdf(m)
                b.inputs["Base Color"].default_value=(*col,1);b.inputs["Metallic"].default_value=met;b.inputs["Roughness"].default_value=ro;b.inputs["Coat Weight"].default_value=1;o.data.materials.append(m);bpy.ops.object.shade_smooth();ms.append(o)
    return c,fx,ms,dim,dict(paint=paint,tex=tex,hit=hit.most_common(4),dim=[round(float(x),2) for x in dim])
def scene(dim,threads,spp,W,H):
    D=bpy.data;S=bpy.context.scene
    S.render.engine="CYCLES";S.cycles.samples=spp;S.cycles.use_denoising=True;S.cycles.max_bounces=6;S.cycles.sample_clamp_indirect=4;S.render.threads_mode="FIXED";S.render.threads=threads;S.render.use_persistent_data=True
    S.render.resolution_x=W;S.render.resolution_y=H;S.view_settings.view_transform="Standard";S.render.image_settings.file_format="PNG";S.render.image_settings.color_mode="RGB"
    w=D.worlds.new("w");S.world=w;w.use_nodes=True;cam=D.objects.new("cam",D.cameras.new("cam"));S.collection.objects.link(cam);S.camera=cam
    return S,w.node_tree.nodes["Background"],cam
if mode=="close":
    for n in sys.argv[2:]:
        try:
            c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,3 if len(sys.argv)<5 else 1,8 if len(sys.argv)>4 else 24,*((300,190) if len(sys.argv)>4 else (700,443)));bg.inputs[0].default_value=(1,1,1,1);bg.inputs[1].default_value=.9
            json.dump(info,open(f"out/{n}.json","w"));l=dim[1]/2;h=dim[2]
            for k,(e,a,le) in dict(f=((-.5,-l-3.2,.95),(0,-l,.1+h*.42),58),r=((.5,l+3.2,1.05),(0,l,.1+h*.45),58),w=((-3.6,-l*.62-.5,.55),(-.8,-l*.62,.4),85),q=((-4.4,-5.2,1.3),(0,0,.6),52)).items():
                look(cam,e,a,le);S.render.filepath=f"{here}/out/{n}_{k}.png";bpy.ops.render.render(write_still=True)
        except Exception as e:
            import traceback;print("BAD",n,traceback.format_exc()[-300:],file=sys.stderr)
if mode=="probe":
    import bmesh
    T=json.load(open("targets.json"))
    for n in sys.argv[2:]:
        c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,1,1,300,190);l=dim[1]/2;h=dim[2];S.view_layers[0].update()
        V=dict(f=((-.5,-l-3.2,.95),(0,-l,.1+h*.42),58),r=((.5,l+3.2,1.05),(0,l,.1+h*.45),58),w=((-3.6,-l*.62-.5,.55),(-.8,-l*.62,.4),85),q=((-4.4,-5.2,1.3),(0,0,.6),52))
        for t in T[n]:
            look(cam,*V[t[0]][:2],V[t[0]][2]);bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get()
            x,y=map(int,t[1:].split(","));w=36/cam.data.lens;seen={}
            for dx in (-5,-2,0,2,5):
                for dy in (-4,-2,0,2,4):
                    d=cam.matrix_world.to_3x3()@Vector((((x+dx)/300-.5)*w,-((y+dy)-95)/300*w,-1)).normalized()
                    ok,p,nn,ix,ob,_=S.ray_cast(dg,cam.location,d)
                    if not ok: continue
                    me=ob.data;mt=me.materials[me.polygons[ix].material_index].name if me.materials else "-"
                    seen.setdefault((ob.name,mt),[0,p,ix]);seen[(ob.name,mt)][0]+=1
            out=[]
            for (on,mt),(k,p,ix) in sorted(seen.items(),key=lambda q:-q[1][0])[:4]:
                bm=bmesh.new();bm.from_mesh(bpy.data.objects[on].data);bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5);bm.faces.ensure_lookup_table()
                # island around the hit
                f0=min(bm.faces,key=lambda f:(f.calc_center_median()-p).length);st=[f0];vis={f0}
                while st and len(vis)<60000:
                    f=st.pop()
                    for e in f.edges:
                        for g in e.link_faces:
                            if g not in vis: vis.add(g);st.append(g)
                vs=[v.co for f in vis for v in f.verts];s=[round(max(v[i] for v in vs)-min(v[i] for v in vs),2) for i in range(3)]
                b=bsdf(bpy.data.materials.get(mt));out.append(f"{on[:34]}|{mt[:26]}|{k}|isl {s}|at {[round(q,2) for q in p]}|{'TEX' if b and b.inputs['Base Color'].links else ''}");bm.free()
            print(n,t," || ".join(out))

OUT=os.environ.get("OUT","out");SL=int(os.environ.get("SL","0"))
def spp_(j): return (SL if j and SL else int(sys.argv[2]))
if mode=="night":
    import time
    spp,W,H=int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4])
    for n in sys.argv[5:]:
        if os.path.exists(f"{OUT}/{n}_n3.png" if W<600 else f"{OUT}/{n}_a9.png"): continue
        t0=time.time();c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,1,spp,W,H);bg.inputs[1].default_value=0;D=bpy.data
        def area(nm,loc,rot,sx,sy,p,col=(1,1,1),spread=None):
            l=D.lights.new(nm,"AREA");l.shape="RECTANGLE";l.size=sx;l.size_y=sy;l.energy=p;l.color=col
            if spread: l.spread=spread
            o=D.objects.new(nm,l);o.location=loc;o.rotation_euler=rot;S.collection.objects.link(o);o.visible_camera=False;return o
        def tq(v): return Vector(v).to_track_quat("Z","Y").to_euler()
        # floor and wall, as in tools/car/render.py
        bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,.099));g=bpy.context.object;m=D.materials.new("g");m.use_nodes=True;t=m.node_tree;b=bsdf(m);b.inputs["Base Color"].default_value=(.17,.17,.175,1)
        N=t.nodes.new;a1=N("ShaderNodeTexNoise");a1.inputs["Scale"].default_value=900;a1.inputs["Detail"].default_value=4;a2=N("ShaderNodeTexNoise");a2.inputs["Scale"].default_value=45;a2.inputs["Detail"].default_value=5
        r=N("ShaderNodeMapRange");r.inputs["From Min"].default_value=.35;r.inputs["From Max"].default_value=.65;r.inputs["To Min"].default_value=.3;r.inputs["To Max"].default_value=.55;bu=N("ShaderNodeBump");bu.inputs["Strength"].default_value=.22;bu.inputs["Distance"].default_value=.004
        K=t.links.new;K(a2.outputs[0],r.inputs["Value"]);K(r.outputs[0],b.inputs["Roughness"]);K(a1.outputs[0],bu.inputs["Height"]);K(bu.outputs[0],b.inputs["Normal"]);g.data.materials.append(m)
        bpy.ops.mesh.primitive_plane_add(size=40,location=(2.3,0,0),rotation=(0,-math.pi/2,0));m=D.materials.new("wall");m.use_nodes=True;b=bsdf(m);b.inputs["Base Color"].default_value=(.2,.2,.2,1);b.inputs["Roughness"].default_value=.85;bpy.context.object.data.materials.append(m)
        k=dim[1]/4.15;hw=min(dim[0]*.9/2,1.0)-.1;z=fx.get('z',.35 if dim[2]>1.75 else .21);P=[[],[],[]]
        for i in range(3): P[0].append(area(f"f{i}",(.4-i*.4,-dim[1]/2+.2,z-.01),(0,0,0),.38,.05,5))
        for i,y in enumerate([-1.32,-.86,-.4,.06,.52,1.2]):
            q=P[1 if i<3 else 2]
            for x in(-hw,hw): q.append(area("s",(x if 'z' not in fx else x*1.04,y*k,z),(0,0,0),.05,.44*k,6))
            q.append(area("w",(hw+.28,y*k,.24),(0,-1.9,0),.1,.44*k,9))
        base=[area("top",(0,.2,3.2),(0,0,0),1.6,4.4*k,14,(.8,.88,1)),area("rim",(1.7,-.2,2.5),(0,.35,0),.25,4.4*k,20,(.8,.88,1),1.5),area("side",(-3.6,1.2,1.15),tq((-1,.1,.1)),.22,4.6,9,(.85,.9,1)),area("fr",(-2.2,-5.2,1.9),tq((-.5,-1,.32)),2.6,.3,8,(.85,.9,1))]
        aim=Vector((-.03,-.1,.62));eye=aim+(Vector((-4.35,-5.0,.98))-aim)*max(1,k*1.1)*fx.get('fz',1);look(cam,eye,aim,60)
        if W>600: P=[c_ for q in P for c_ in (q[:len(q)//3],q[len(q)//3:2*len(q)//3],q[2*len(q)//3:])]       # nine lights, as the app wants them
        tag="a" if W>600 else "n"
        for j,on in enumerate([base]+P):
            for o in sum(P,base): o.hide_render=o not in on
            S.cycles.samples=spp_(j)
            if os.path.exists(f"{here}/{OUT}/{n}_{tag}{j}.png"): continue
            S.render.filepath=f"{here}/{OUT}/{n}_{tag}{j}.png";bpy.ops.render.render(write_still=True)
        print("DONE",n,round(time.time()-t0,1),flush=True)
if mode=="bike":
    # bikes: a light in the engine bay, under the bars and under the tail, plus light strips by the wheels
    n,spp,W,H=sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5])
    c,fx,ms,dim,info=load(n);print(info);S,bg,cam=scene(dim,2,spp,W,H);bg.inputs[1].default_value=0;D=bpy.data
    def area(nm,loc,rot,sx,sy,p,col=(1,1,1),spread=None):
        l=D.lights.new(nm,"AREA");l.shape="RECTANGLE";l.size=sx;l.size_y=sy;l.energy=p;l.color=col
        if spread: l.spread=spread
        o=D.objects.new(nm,l);o.location=loc;o.rotation_euler=rot;S.collection.objects.link(o);o.visible_camera=False;return o
    def pt(loc,p,r=.03):
        l=D.lights.new("p","POINT");l.energy=p;l.shadow_soft_size=r;o=D.objects.new("p",l);o.location=loc;S.collection.objects.link(o);o.visible_camera=False;return o
    def tq(v): return Vector(v).to_track_quat("Z","Y").to_euler()
    bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,.099));g=bpy.context.object;m=D.materials.new("g");m.use_nodes=True;t=m.node_tree;b=bsdf(m);b.inputs["Base Color"].default_value=(.17,.17,.175,1)
    N=t.nodes.new;a1=N("ShaderNodeTexNoise");a1.inputs["Scale"].default_value=900;a2=N("ShaderNodeTexNoise");a2.inputs["Scale"].default_value=45
    r=N("ShaderNodeMapRange");r.inputs["From Min"].default_value=.35;r.inputs["From Max"].default_value=.65;r.inputs["To Min"].default_value=.3;r.inputs["To Max"].default_value=.55;bu=N("ShaderNodeBump");bu.inputs["Strength"].default_value=.22;bu.inputs["Distance"].default_value=.004
    K=t.links.new;K(a2.outputs[0],r.inputs["Value"]);K(r.outputs[0],b.inputs["Roughness"]);K(a1.outputs[0],bu.inputs["Height"]);K(bu.outputs[0],b.inputs["Normal"]);g.data.materials.append(m)
    bpy.ops.mesh.primitive_plane_add(size=40,location=(1.6,0,0),rotation=(0,-math.pi/2,0));m=D.materials.new("wall");m.use_nodes=True;b=bsdf(m);b.inputs["Base Color"].default_value=(.2,.2,.2,1);b.inputs["Roughness"].default_value=.85;bpy.context.object.data.materials.append(m)
    L=dim[1];P=[[],[],[]]
    P[0]+=[area("f",(0,-L*.27,.30),(0,0,0),.1,.3,1.5),pt((-.13,-L*.30,.62),.7),pt((.13,-L*.30,.62),.7),area("fw",(.25,-L*.3,.25),(0,-1.9,0),.1,.4,5)]
    P[1]+=[area("m",(-.03,-L*.02,.24),(0,0,0),.12,.55,2.0),pt((-.17,-L*.06,.50),1.0),pt((.17,-L*.06,.50),1.0),pt((-.14,L*.04,.72),.6),area("mw",(.25,0,.25),(0,-1.9,0),.1,.6,7)]
    P[2]+=[area("r",(0,L*.16,.33),(0,0,0),.1,.3,1.5),pt((-.15,L*.17,.62),.8),pt((.15,L*.17,.62),.8),area("rt",(0,L*.36,.82),(0,0,0),.12,.2,1.6),area("rw",(.25,L*.3,.25),(0,-1.9,0),.1,.4,5)]
    base=[area("top",(0,.1,2.6),(0,0,0),1.2,2.4,7,(.8,.88,1)),area("rim",(1.1,-.2,2.1),(0,.45,0),.2,2.4,12,(.8,.88,1),1.5),area("side",(-2.4,.5,1.4),tq((-1,.1,.3)),.3,2.6,9,(.85,.9,1)),area("fr",(-1.4,-3.0,1.7),tq((-.5,-1,.32)),1.4,.25,5,(.85,.9,1))]
    aim=Vector((0,-.03,.62));look(cam,aim+(Vector((-3.0,-2.35,.92))-aim)*1.0,aim,60)
    if W>600: P=[list(c_) for q in P for c_ in __import__("numpy").array_split(__import__("numpy").array(q,dtype=object),3)]
    tag="a" if W>600 else "n"
    for j,on in enumerate([base]+P):
        for o in sum(P,base): o.hide_render=o not in on
        S.cycles.samples=spp_(j)
        if os.path.exists(f"{here}/{OUT}/{n}_{tag}{j}.png"): continue
        S.render.filepath=f"{here}/{OUT}/{n}_{tag}{j}.png";bpy.ops.render.render(write_still=True)
    print("DONE",n)
if mode=="photo":
    n=sys.argv[2];FIX.setdefault(n,{})["color"]=(.55,.56,.58);c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,4,24,900,540);bg.inputs[0].default_value=(.75,.82,.95,1);bg.inputs[1].default_value=.75
    l=bpy.data.lights.new("sun","SUN");l.energy=2.2;l.angle=.3;o=bpy.data.objects.new("sun",l);o.rotation_euler=(.6,.35,0);S.collection.objects.link(o)
    bpy.ops.mesh.primitive_plane_add(size=80,location=(0,0,.099));m=bpy.data.materials.new("g");m.use_nodes=True;bsdf(m).inputs["Base Color"].default_value=(.09,.09,.095,1);bpy.context.object.data.materials.append(m)
    for i,(e,a,le) in enumerate((((3.55,-5.0,1.75),(.10,-.45,.66),42),((-3.6,5.0,1.72),(-.05,.35,.72),42))): look(cam,e,a,le);S.render.filepath=f"{here}/out/{n}_p{i}.png";bpy.ops.render.render(write_still=True)
