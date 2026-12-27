# conv.py in.skp out.pkl : every part of a SketchUp file as plain numbers: corners (meters), triangles, material per triangle, sharp edges.
# A face takes the colour of its front, else of its back, else of the group it sits in.
import sys,pickle,numpy as np
from openskp import SkpFile
import mapbox_earcut as EC
def cut(L):                                             # an outline and its holes, flat in space -> triangles
    p=L[0];q=np.roll(p,-1,0);n=np.cross(p-p[0],q-p[0]).sum(0);n/=max(np.linalg.norm(n),1e-12);a=np.cross(n,(1,0,0) if abs(n[0])<.8 else (0,1,0));a/=np.linalg.norm(a);b=np.cross(n,a);A=np.concatenate(L)
    return EC.triangulate_float64(np.c_[A@a,A@b],np.cumsum([len(r) for r in L]).astype("u4")).reshape(-1,3)
m=SkpFile.open(sys.argv[1]).parse();D=m.definitions;MT=m.materials_by_id;OUT=[];bad=0
def mat4(q): s=q[12] if len(q)>12 else 1.;A=np.eye(4);A[:3,:3]=np.array(q[:9]).reshape(3,3)*s;A[:3,3]=np.array(q[9:12])*s;return A
def walk(d,M,mat,layer,path,depth=0):
    global bad
    if d.faces:
        ids=list(d.vertices);ix={v:i for i,v in enumerate(ids)};P=np.array([(d.vertices[v].x,d.vertices[v].y,d.vertices[v].z) for v in ids]);T=[];K=[]
        for f in d.faces.values():
            if f.hidden: continue
            L=[]
            for lp in f.loops:
                r=[]
                for e,o in lp: E=d.edges[e];r.append(E.v1_id if o==1 else E.v2_id)
                if len(r)>2: L.append(r)
            if not L: continue
            flat=[ix[v] for r in L for v in r]
            try: tri=cut([np.array([P[ix[v]] for v in r]) for r in L])
            except Exception as x: bad+=1;continue
            if len(tri) and tri.max()>=len(flat): bad+=1;continue
            k=next((q for q in (f.material_id,f.back_material_id,mat) if q is not None),None)
            for t in tri: T.append([flat[i] for i in t]);K.append(MT[k].name if k in MT else "none")
        sharp=[(ix[e.v1_id],ix[e.v2_id]) for e in d.edges.values() if not(e.soft or e.smooth) and e.v1_id in ix and e.v2_id in ix]
        if T: Q=(np.c_[P,np.ones(len(P))]@M.T)[:,:3]*.0254;OUT.append(dict(name=f"{layer or 'body'}|{path}",v=Q.astype("f4"),t=np.array(T),k=K,sharp=sharp,flip=np.linalg.det(M[:3,:3])<0))
    for n,i in enumerate(d.instances):
        if i.hidden or i.ref_idx not in D: continue
        walk(D[i.ref_idx],M@mat4(i.matrix),i.material_id if i.material_id is not None else mat,i.layer or layer,path+"/"+D[i.ref_idx].name.replace("Group#","g").replace("Component#","c")+(f".{n}" if depth else ""),depth+1)
walk(m.root,np.eye(4),None,"","root")
pickle.dump(dict(parts=OUT,mats={x.name:(x.color,x.transparency) for x in MT.values()}),open(sys.argv[2],"wb"));print(len(OUT),"parts",sum(len(o["t"]) for o in OUT),"triangles, skipped",bad)
for o in OUT:
    import collections;lo=o["v"].min(0).round(2);hi=o["v"].max(0).round(2);print(o["name"],len(o["t"]),lo.tolist(),hi.tolist(),dict(collections.Counter(o["k"]).most_common(4)))
