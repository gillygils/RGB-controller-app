def mat(n,c,m=0,r=.4,a=1):
    x=D.materials.new(n);x.use_nodes=True;b=x.node_tree.nodes["Principled BSDF"];b.inputs["Base Color"].default_value=(*c,1);b.inputs["Metallic"].default_value=m;b.inputs["Roughness"].default_value=r;b.inputs["Alpha"].default_value=a;return x
M=[mat("paint",(.07,.073,.08),.5,.32),mat("glass",(.012,.013,.015),.0,.04),mat("gap",(.002,.002,.002),0,.8),mat("chrome",(.75,.75,.77),1,.14),mat("black",(.008,.008,.009),0,.35),mat("lamp",(.13,.135,.15),.7,.10),mat("red",(.22,.006,.006),.1,.12),mat("tyre",(.012,.012,.012),0,.65),mat("rim",(.42,.42,.44),.95,.28),mat("slat",(.10,.10,.105),.6,.25),mat("lens",(.8,.82,.86),1,.06),mat("redlens",(.5,.01,.01),.2,.1),mat("disc",(.3,.3,.31),1,.35),mat("amber",(.75,.22,.01),0,.15),mat("amberl",(.75,.22,.01),0,.1)]
I={m.name:i for i,m in enumerate(M)}
def obj(n,v,f,mi=None,smooth=True):
    me=D.meshes.new(n);me.from_pydata([tuple(p) for p in v],[],[tuple(q) for q in f]);
    for m in M: me.materials.append(m)
    if mi is not None: me.polygons.foreach_set("material_index",np.asarray(mi,dtype=np.int32))
    if smooth: me.polygons.foreach_set("use_smooth",[True]*len(f))
    me.update();o=D.objects.new(n,me);S.collection.objects.link(o);return o
def inpoly(px,py,poly):
    poly=np.asarray(poly,float);r=np.zeros(px.shape,bool);j=len(poly)-1
    for i in range(len(poly)):
        xi,yi=poly[i];xj,yj=poly[j];c=((yi>py)!=(yj>py))&(px<(xj-xi)*(py-yi)/(yj-yi+1e-12)+xi);r^=c;j=i
    return r
def dline(px,py,pts,smooth=True):
    pts=np.asarray(pts,float)
    if smooth and len(pts)>2:
        t=np.r_[0,np.cumsum(np.hypot(*np.diff(pts,axis=0).T))];q=np.linspace(0,t[-1],60);pts=np.c_[PC(t,pts[:,0])(q),PC(t,pts[:,1])(q)]
    d=np.full(px.shape,9.)
    for a,b in zip(pts[:-1],pts[1:]):
        w=b-a;t=np.clip(((px-a[0])*w[0]+(py-a[1])*w[1])/(w@w+1e-12),0,1);d=np.minimum(d,np.hypot(px-a[0]-t*w[0],py-a[1]-t*w[1]))
    return d
def rpoly(pts,r=.03,n=6):          # polygon with rounded corners
    out=[];P=[np.array(p,float) for p in pts]
    for i,p in enumerate(P):
        a,b=P[i-1]-p,P[(i+1)%len(P)]-p;q=min(r,np.linalg.norm(a)*.45,np.linalg.norm(b)*.45);A,B=p+a/np.linalg.norm(a)*q,p+b/np.linalg.norm(b)*q
        for t in np.linspace(0,1,n): out.append((1-t)**2*A+2*t*(1-t)*p+t*t*B)
    return np.array(out)