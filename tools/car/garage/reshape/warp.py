# Reshape a finished car (donor) into a relative of it. Marks: where a corner sits on the donor -> where it sits on the real car, in metres.
#   f: from the front (x,z)>(x,z)   r: from the back   s: from the side (d from the nose, z)   c: centre line (d,z)   all heights from the road
import numpy as np
from mathutils import Vector
G=.099
def boxed(ms):
    A=[]
    for o in ms:
        a=np.empty(len(o.data.vertices)*3,"f");o.data.vertices.foreach_get("co",a);A.append(a.reshape(-1,3).astype(float))
    return A
def warp(ms,S,dg,W):
    A=boxed(ms);lo=np.min([a.min(0) for a in A if len(a)],0);hi=np.max([a.max(0) for a in A if len(a)],0)
    d=W["donor"];t=W["target"];Ld=hi[1]-lo[1];n0=lo[1]                    # dicts: L,W,fo,wb,wr
    f=lambda D,L:[0,D["fo"],D["fo"]+D["wb"],L]
    yd=np.array(f(d,Ld));yt=np.array(f(t,t["L"]));sx=t["W"]/d["W"]
    ym=lambda q:np.interp(q,yd,yt);P=[];Q=[]
    def hit(o,v):
        ok,p,*_=S.ray_cast(dg,Vector(o),Vector(v));return p if ok else None
    def add(p,q):
        for sg in ((1,-1) if abs(p[0])>.004 or abs(q[0])>.004 else (1,)): P.append((sg*p[0],p[1],p[2]));Q.append((sg*q[0],q[1],q[2]))
    miss=[]
    for a,b,*k in W.get("f",[]):
        p=hit((a[0],lo[1]-1,a[1]+G),(0,1,0))
        if p is None or p.y-n0>1.7: miss.append(a);continue
        y=p.y-n0;add((a[0],y,a[1]+G),(b[0],ym(y)+(k[0] if k else 0),b[1]+G))
    for a,b,*k in W.get("r",[]):
        p=hit((a[0],hi[1]+1,a[1]+G),(0,-1,0))
        if p is None or p.y-n0<Ld-1.7: miss.append(a);continue
        y=p.y-n0;add((a[0],y,a[1]+G),(b[0],ym(y)+(k[0] if k else 0),b[1]+G))
    for a,b,*k in W.get("s",[]):
        p=hit((3,a[0]+n0,a[1]+G),(-1,0,0))
        if p is None: miss.append(a);continue
        add((p.x,a[0],a[1]+G),(p.x*sx+(k[0] if k else 0),b[0],b[1]+G))
    for a,b in W.get("c",[]):
        p=hit((0,a+n0,4),(0,0,-1))
        if p is None: miss.append(a);continue
        P.append((0,a,p.z));Q.append((0,b[0],b[1]+G))
        # the same height change a little way out, so roofs and bonnets move as a sheet
        for x in (.35,.55):
            q=hit((x,a+n0,4),(0,0,-1))
            if q is not None and q.z>p.z-.12: add((x,a,q.z),(x*sx,b[0],b[1]+G+q.z-p.z))
    rd,rt=d["wr"],t["wr"];X0=d["W"]/2
    for i in (1,2):                                      # wheel arches stay round
        for an in np.linspace(0,np.pi,9):
            r=rd*1.10;R=rt*1.10;c,s=np.cos(an),np.sin(an)
            for x in (X0-.02,X0-.30): add((x,yd[i]+r*c,G+rd+r*s),(x*sx,yt[i]+R*c,G+rt+R*s))
    P=np.array(P);Q=np.array(Q);B=np.c_[P[:,0]*sx,ym(P[:,1]),P[:,2]*W.get("sz",1)]
    Dm=Q-B;_,ix=np.unique(np.round(P,3),axis=0,return_index=True);P,B,Dm=P[ix],B[ix],Dm[ix]
    cc=W.get("round",.16)**2;K=-np.sqrt(((B[:,None]-B[None])**2).sum(2)+cc);n=len(B);M=np.block([[K+np.eye(n)*W.get("soft",.03),np.c_[np.ones(n),B]],[np.c_[np.ones(n),B].T,np.zeros((4,4))]])
    w=np.linalg.solve(M+np.diag([0]*n+[-1e-9]*4),np.r_[Dm,np.zeros((4,3))])
    for o,a in zip(ms,A):
        if not len(a): continue
        q=a.copy();q[:,1]-=n0;b=np.c_[q[:,0]*sx,ym(q[:,1]),q[:,2]*W.get("sz",1)];out=np.empty_like(b)
        for i in range(0,len(b),20000):
            u=b[i:i+20000];k=-np.sqrt(((u[:,None]-B[None])**2).sum(2)+cc);out[i:i+20000]=u+k@w[:n]+np.c_[np.ones(len(u)),u]@w[n:]
        for i in (1,2):                                  # wheels move and scale as one piece
            r=np.hypot(q[:,1]-yd[i],q[:,2]-G-rd);wh=(r<rd*1.03)&(np.abs(q[:,0])>X0-.42);s=rt/rd
            ob=wh.mean()>.97                             # whole object is wheel
            m=wh if ob else np.zeros(len(q),bool)
            sg=np.sign(q[:,0]);out[m]=np.c_[sg[m]*(np.abs(q[m,0])-X0)*1.0+sg[m]*t["W"]/2,(q[m,1]-yd[i])*s+yt[i],(q[m,2]-G-rd)*s+G+rt]
        out[:,1]-=t["L"]/2;o.data.vertices.foreach_set("co",out.astype("f").ravel());o.data.update()
    print("WARP marks",n,"missed",miss)
