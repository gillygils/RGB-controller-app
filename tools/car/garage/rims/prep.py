# All rims in one file, each the same way round: centre at 0, outside towards -x, lip radius 1, outer edge of the lip at x = 0.
# Materials: RIMC takes the chosen colour, RIML is the polished lip, RIMB the dark cap and nuts, DISC, CALI the brakes.
import bpy,math,numpy as np
from mathutils import Matrix,Vector
G=dict(  # keep (name starts), outward axis, {object or material start: role}
 mesh=(["Object_11","Object_4","Object_5","Object_6","Object_8"],(1,0,0),{"Object_5":"RIMC","Object_6":"RIMB","Object_4":"RIMB","":"RIML"}),
 lip=(["Object_2","Object_4","Object_7"],(1,0,0),{"Object_2":"RIMC","Object_4":"RIML","Object_7":"RIML"}),
 six=(["Rim .001","Rim Cap","Rim Nut.001"],(0,0,1),{"Rim .001":"RIMC","":"RIMB"}),
 deep=([""],(0,-1,0),{"":"RIMC"}),
 split=(["Enkei_Nt03m_01","CenterCaps_01","CenterCaps_02"],(0,-1,0),{"CenterCaps":"RIMB","":"RIMC"}),
 star=([""],(1,0,0),{"Object_2":"RIMC","":"RIML"}),
 rally=([""],(0,0,1),{"Rim_Cap":"RIMB","":"RIMC"}),
 track=([""],(0,-1,0),{"lug":"RIMB","":"RIMC"}),
 five=(["Object_4"],(1,0,0),{"":"RIMC"}),
 hex=(["Object_4","Object_5"],(0,-1,0),{"Object_5":"RIMC","":"RIMB"}),
 steel=([""],None,{"":"RIMC"}),
 nine=(["Work"],(0,-1,0),{"":"RIMC"}))
def mats():
    D=bpy.data;M={}
    for n,(c,me,ro) in dict(RIMC=((.5,.51,.54),.9,.3),RIML=((.62,.63,.65),.95,.2),RIMB=((.012,.012,.013),.2,.3),DISC=((.2,.2,.21),.9,.35),CALI=((.32,.012,.01),.1,.3)).items():
        m=D.materials.new(n);m.use_nodes=True;b=next(q for q in m.node_tree.nodes if q.type=="BSDF_PRINCIPLED");b.inputs["Base Color"].default_value=(*c,1);b.inputs["Metallic"].default_value=me;b.inputs["Roughness"].default_value=ro
        if n!="DISC": b.inputs["Coat Weight"].default_value=.6;b.inputs["Coat Roughness"].default_value=.05
        M[n]=m
    return M
if __name__=="__main__":
    keep=[]
    bpy.ops.wm.read_factory_settings(use_empty=True);M=mats();D=bpy.data
    for k,(names,ax,role) in G.items():
        old=set(D.objects);bpy.ops.import_scene.gltf(filepath=f"glb/{k}.glb",loglevel=50);bpy.context.view_layer.update();new=[o for o in D.objects if o not in old];V=[];F=[];I=[];Mi=[];sm=[];base=0;R=["RIMC","RIML","RIMB"]
        for o in new:
            if o.type!="MESH" or not any(o.name.startswith(n) for n in names): continue
            P=np.array([o.matrix_world@v.co for v in o.data.vertices]);mt=[m.name if m else "" for m in o.data.materials] or [""]
            for p in o.data.polygons:
                nm=mt[min(p.material_index,len(mt)-1)];r=next(v for q,v in role.items() if o.name.startswith(q) or nm.startswith(q));F.append([base+i for i in (p.vertices if o.matrix_world.determinant()>0 else reversed(p.vertices))]);Mi.append(R.index(r));sm.append(p.use_smooth)
            V.append(P);base+=len(P)
        V=np.concatenate(V)
        if ax is None:                          # lying at an angle: the axle is the odd one out of its three main directions
            c=(V.max(0)+V.min(0))/2;w,E=np.linalg.eigh(np.cov((V-V.mean(0)).T));i=int(np.argmax([abs(w[j]-np.delete(w,j).mean())/w.mean() if abs(np.delete(w,j)[0]-np.delete(w,j)[1])<abs(w[j]-np.delete(w,j).mean()) else 0 for j in range(3)]));ax=E[:,i];print("axis",k,ax.round(3),w.round(3));ax=ax*(1 if ax[1]<0 else -1)
        a=np.array(ax,float);a/=np.linalg.norm(a);t=np.array([0,0,1.]) if abs(a[2])<.9 else np.array([0,1.,0]);u=np.cross(t,a);u/=np.linalg.norm(u);v=np.cross(a,u)
        Q=np.c_[-(V@a),V@u,V@v]                 # outside is -x
        for _ in range(3):
            c=(Q[:,1:].max(0)+Q[:,1:].min(0))/2;Q[:,1:]-=c
        r=np.hypot(Q[:,1],Q[:,2]);x0=np.percentile(Q[:,0],.2);wid=Q[:,0].max()-Q[:,0].min();fr=Q[:,0]<Q[:,0].min()+wid*.35;Rl=r[fr].max();lipx=Q[(r>Rl*.97)&fr,0].min();Q[:,0]-=lipx;Q/=Rl
        me=D.meshes.new("rim_"+k);me.from_pydata(Q.tolist(),[],F)
        for n in R: me.materials.append(M[n])
        me.polygons.foreach_set("material_index",Mi);me.polygons.foreach_set("use_smooth",sm);me.update();me.validate()
        import bmesh;bm=bmesh.new();bm.from_mesh(me);bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=1e-4);bm.to_mesh(me);bm.free()
        me.set_sharp_from_angle(angle=.6) if hasattr(me,"set_sharp_from_angle") else None
        o=D.objects.new("rim_"+k,me);keep.append(o);print("RIM",k,"depth",round(float(Q[:,0].max()-Q[:,0].min()),2),"sticks out",round(float(-Q[:,0].min()),3),"faces",len(me.polygons))
        for q in new: D.objects.remove(q)
    # brake: a plain vented disc and a caliper
    bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=.72,depth=.05,rotation=(0,math.pi/2,0));d=bpy.context.object;d.name="brake_disc";d.data.materials.append(M["DISC"]);bpy.ops.object.transform_apply(rotation=True)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=.30,depth=.12,rotation=(0,math.pi/2,0));h=bpy.context.object;h.data.materials.append(M["RIMB"]);bpy.ops.object.transform_apply(rotation=True);h.name="brake_hub"
    vs=[];fs=[];n=14
    for x in (-.075,.075):
        for r in (.47,.80):
            for i in range(n+1): t=math.radians(-34+68*i/n);vs.append((x,math.cos(t)*r,math.sin(t)*r))
    m=n+1;ix=lambda a,b,i:(a*2+b)*m+i
    for i in range(n):
        for q in ([ix(0,0,i),ix(0,0,i+1),ix(0,1,i+1),ix(0,1,i)],[ix(1,0,i),ix(1,1,i),ix(1,1,i+1),ix(1,0,i+1)],[ix(0,1,i),ix(0,1,i+1),ix(1,1,i+1),ix(1,1,i)],[ix(0,0,i),ix(1,0,i),ix(1,0,i+1),ix(0,0,i+1)]): fs.append(q)
    for i in (0,n): fs.append([ix(0,0,i),ix(0,1,i),ix(1,1,i),ix(1,0,i)])
    cm=D.meshes.new("brake_cal");cm.from_pydata(vs,[],fs);cm.materials.append(M["CALI"]);bm=bmesh.new();bm.from_mesh(cm);bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bmesh.ops.bevel(bm,geom=[e for e in bm.edges if e.calc_face_angle(0)>.6],offset=.02,segments=2,affect="EDGES");bm.to_mesh(cm);bm.free();co=D.objects.new("brake_cal",cm)
    D.libraries.write("/tmp/claude-0/s/462911085653/scratchpad/rims/rims.blend",{*keep,d,h,co},fake_user=True);print("saved")
