# Audi A6 (C6) saloon, modelled from scratch by Claude: published dimensions, proportions judged from photos.
import bpy,math,numpy as np,sys
from scipy.interpolate import PchipInterpolator as PC
from mathutils import Vector,Matrix
bpy.ops.wm.read_factory_settings(use_empty=True);D=bpy.data;S=bpy.context.scene
L2=2.458;YF,YR=-1.50,1.343;WR=.330;ZW=.330
def mat(n,c,m=0,r=.4,a=1):
    x=D.materials.new(n);x.use_nodes=True;b=x.node_tree.nodes["Principled BSDF"];b.inputs["Base Color"].default_value=(*c,1);b.inputs["Metallic"].default_value=m;b.inputs["Roughness"].default_value=r;b.inputs["Alpha"].default_value=a;return x
M=[mat("paint",(.07,.073,.08),.5,.32),mat("glass",(.012,.013,.015),.0,.04),mat("gap",(.002,.002,.002),0,.8),mat("chrome",(.75,.75,.77),1,.14),mat("black",(.008,.008,.009),0,.35),mat("lamp",(.13,.135,.15),.7,.10),mat("red",(.22,.006,.006),.1,.12),mat("tyre",(.012,.012,.012),0,.65),mat("rim",(.42,.42,.44),.95,.28),mat("slat",(.10,.10,.105),.6,.25),mat("lens",(.8,.82,.86),1,.06),mat("redlens",(.5,.01,.01),.2,.1),mat("disc",(.3,.3,.31),1,.35)]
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
# ── lower body: a skirt wrapped round the plan outline, front centre to rear centre ──
plan=np.array([(0,-2.458),(.22,-2.452),(.42,-2.420),(.60,-2.318),(.735,-2.148),(.812,-1.972),(.860,-1.78),(.888,-1.58),(.908,-1.30),(.920,-.90),(.9265,-.3),(.9275,.2),(.926,.7),(.918,1.15),(.904,1.5),(.880,1.85),(.845,2.10),(.785,2.27),(.68,2.375),(.50,2.428),(.26,2.452),(0,2.458)])
t=np.r_[0,np.cumsum(np.hypot(*np.diff(plan,axis=0).T))];ST=t[-1];px,py=PC(t,plan[:,0]),PC(t,plan[:,1])
q=np.linspace(0,ST,4000);qx,qy=px(q),py(q)
s_x=lambda x,rear=False:np.interp(x,*( (qx[:int(len(q)*.4)],q[:int(len(q)*.4)]) if not rear else (qx[:int(len(q)*.6):-1],q[:int(len(q)*.6):-1]) ))
s_y=lambda y:np.interp(y,qy,q)
NS,NT=2100,250
s=np.linspace(0,ST,NS);X0,Y0=px(s),py(s);tx,ty=np.gradient(X0),np.gradient(Y0);nn=np.hypot(tx,ty);nx,ny=ty/nn,-tx/nn        # outward normal
zsh=PC([-2.458,-2.40,-2.2,-1.95,-1.5,-.9,0,1.0,1.6,2.05,2.30,2.42,2.458],[.690,.700,.728,.772,.832,.893,.930,.958,.985,1.010,1.035,1.045,1.045])   # shoulder
zlo=PC([-2.458,-2.0,-1.0,1.0,1.9,2.458],[.195,.200,.215,.225,.250,.285])
T=np.linspace(0,1,NT)
off_s=PC([0,.05,.14,.30,.50,.70,.84,.93,1],[.105,.060,.030,.010,.000,.004,.012,.030,.070])         # tuck and tumblehome, sides
off_f=PC([0,.06,.16,.30,.42,.58,.76,.90,1],[.100,.050,.020,.004,.000,.018,.052,.090,.150])         # nose
off_r=PC([0,.08,.20,.42,.50,.62,.85,.95,1],[.090,.045,.012,.000,.012,.040,.052,.050,.066])         # tail: bumper stands out from the boot lid
wf=np.clip((-1.95-Y0)/.35,0,1);wf=wf*wf*(3-2*wf);wr=np.clip((Y0-1.95)/.33,0,1);wr=wr*wr*(3-2*wr)
o=off_s(T)[None]*(1-wf-wr)[:,None]+off_f(T)[None]*wf[:,None]+off_r(T)[None]*wr[:,None]
Z=zlo(Y0)[:,None]+(zsh(Y0)-zlo(Y0))[:,None]*T[None]
# flared arches
for yc in (YF,YR):
    d=np.hypot(Y0[:,None]-yc,Z-ZW);o-=.014*np.exp(-((d-.372)/.045)**2)*(Z>.2)*(1-wf-wr)[:,None]
# crisp line along the shoulder and a soft one low on the doors
o-=.005*np.exp(-((Z-(zsh(Y0)-.075)[:,None])/.012)**2)*(1-wf)[:,None]*(1-wr)[:,None]
o-=.006*np.exp(-((Z-.345)/.03)**2)*((np.abs(Y0)<1.1)[:,None])
Xs=X0[:,None]-nx[:,None]*o;Ys=Y0[:,None]-ny[:,None]*o;Xs[0]=0;Xs[-1]=0
Sg=np.repeat(s[:,None],NT,1)
gap=[];MI=np.zeros((NS-1,NT-1),int)
c=lambda A:(A[:-1,:-1]+A[1:,:-1]+A[:-1,1:]+A[1:,1:])/4
def put(mask,name): MI[mask]=I[name]
# nose, in (s, z)
sx=s_x
grO=rpoly([(sx(0)-.5,.684),(sx(.352),.684),(sx(.392),.628),(sx(.292),.258),(sx(0)-.5,.248)],.055);grI=rpoly([(sx(0)-.5,.670),(sx(.340),.670),(sx(.377),.623),(sx(.279),.274),(sx(0)-.5,.264)],.05)
hl=rpoly([(sx(.436),.520),(sx(.482),.640),(sx(.56),.680),(sx(.70),.714),(s_y(-1.87),.757),(s_y(-1.815),.742),(s_y(-1.86),.630),(s_y(-2.00),.580),(sx(.62),.535)],.02)
li=rpoly([(sx(.372),.270),(sx(.412),.372),(sx(.60),.396),(s_y(-1.98),.402),(s_y(-1.97),.372),(s_y(-2.04),.300),(sx(.62),.268)],.018)
def sink(poly,d,w):                       # depth d, reached w metres inside the outline
    a=np.where(inpoly(Sg,Z,poly),dline(Sg,Z,np.r_[poly,poly[:1]],False),0);t_=np.clip(a/w,0,1);return d*t_*t_*(3-2*t_)
dep=np.maximum.reduce([sink(grI,.032,.016),sink(li,.040,.020),sink(hl,.006,.010)]);hin=inpoly(Sg,Z,hl)
fr=np.where(inpoly(Sg,Z,grO)&~inpoly(Sg,Z,grI),1,0);gm=rpoly([(sx(0)-.5,.677),(sx(.346),.677),(sx(.3845),.6255),(sx(.2855),.266),(sx(0)-.5,.256)],.052);dep-=.007*np.exp(-(dline(Sg,Z,gm,False)/.0065)**2)
tl=rpoly([(s_x(.505,True),.775),(s_x(.505,True),.925),(s_x(.70,True),.935),(s_y(2.02),.948),(s_y(1.99),.930),(s_y(2.07),.785)],.02)
gaps=[ [(sx(.40),.500),(sx(.60),.518),(s_y(-2.05),.556),(s_y(-1.93),.576),(s_y(-1.856),.52)],               # bumper to wing
 [(s_y(-.835),.915),(s_y(-.86),.72),(s_y(-.845),.50),(s_y(-.80),.285)],[(s_y(.150),.935),(s_y(.150),.60),(s_y(.135),.285)],
 [(s_y(1.045),.960),(s_y(1.06),.86),(s_y(1.00),.70),(s_y(.905),.50),(s_y(.87),.285)],[(s_y(-.80),.285),(s_y(.03),.285),(s_y(.87),.285)],
 [(s_y(1.72),.615),(s_y(2.05),.640),(s_x(.70,True),.655),(s_x(.3,True),.655),(ST,.655)],[(s_x(.50,True),1.02),(s_x(.50,True),.79),(s_x(.44,True),.665)]]
gd=np.full(Z.shape,9.)
for g in gaps: gd=np.minimum(gd,dline(Sg,Z,g))
dep+=.008*np.exp(-(gd/.0035)**2)*(~hin)
Xs-=nx[:,None]*dep;Ys-=ny[:,None]*dep;Xs[0]=0;Xs[-1]=0
cs,cz,cy,cx=c(Sg),c(Z),c(Ys),c(Xs)
g2=np.full(cs.shape,9.)
for g in gaps: g2=np.minimum(g2,dline(cs,cz,g))
put(g2<.0030,"gap");put(inpoly(cs,cz,grO),"chrome");a=inpoly(cs,cz,grI);put(a,"black");put(a&(np.mod(cz-.272,.036)<.013)&~((cz>.425)&(cz<.515)),"slat");put(a&(cz>.425)&(cz<.515),"black")
a=inpoly(cs,cz,li);put(a,"black");put(a&(np.mod(cz,.028)<.008),"slat")
a=inpoly(cs,cz,hl);put(a,"lamp");put(a&(dline(cs,cz,np.r_[hl,hl[:1]],False)<.006),"gap")
a=inpoly(cs,cz,tl);put(a,"red");put(a&(cz<.825)&(cz>.795)&(cs>s_y(2.2))&(cs<s_x(.52,True)),"lens")
put((cy>2.0)&(cz<.375)&(cs>s_y(2.05)),"black");put((cy>2.2)&(np.abs(cz-.972)<.008)&(cs>s_x(.50,True)),"chrome")
put((np.abs(cy)<1.0)&(cz<.245),"black")
# wheel arches: move the nearest points onto the circle, then drop what is inside
RA=.360
for yc in (YF,YR):
    r=np.hypot(Ys-yc,Z-ZW);side=np.abs(Xs)>.6;k=side&(np.abs(r-RA)<.0030);f=RA/np.maximum(r,1e-6);Ys=np.where(k,yc+(Ys-yc)*f,Ys);Z=np.where(k,ZW+(Z-ZW)*f,Z)
cy,cz,cx=c(Ys),c(Z),c(Xs);keep=np.ones(cy.shape,bool)
for yc in (YF,YR):
    r=np.hypot(cy-yc,cz-ZW);keep&=~((r<RA-.001)&(cx>.6));put((r<RA+.007)&(r>=RA-.001)&(cx>.6)&(MI!=I["gap"]),"paint")
def grid(n,X,Y,Zz,MI,keep,mirror=True):
    a,b=X.shape;id=np.arange(a*b).reshape(a,b);f=np.stack([id[:-1,:-1],id[1:,:-1],id[1:,1:],id[:-1,1:]],-1)[keep];m=MI[keep];v=np.c_[X.ravel(),Y.ravel(),Zz.ravel()]
    obj(n+"_l",v,f,m)
    v2=v.copy();v2[:,0]*=-1;obj(n+"_r",v2,f[:,::-1],m)
grid("side",Xs,Ys,Z,MI,keep)
# ── bonnet, scuttle and boot lid: from the shoulder in to the middle ──
NR=100;R=np.linspace(0,1,NR);xe,ye,ze=Xs[:,-1],Ys[:,-1],Z[:,-1]
zc=PC([-2.33,-2.24,-2.05,-1.7,-1.3,-1.02,-.8,0,1.3,1.62,1.9,2.2,2.36,2.42],[.700,.735,.808,.905,.970,1.003,1.0,.99,1.02,1.062,1.083,1.088,1.082,1.050])
yc_=np.clip(ye,-2.30,2.394);zz=np.maximum(zc(yc_),ze)
bl=1-(1-R)**2.3                      # rises quickly over the wing, then flat across
Xt=xe[:,None]*(1-R[None]);Yt=ye[:,None]+(yc_-ye)[:,None]*R[None];Zt=ze[:,None]+(zz-ze)[:,None]*bl[None]
wing=.022*np.exp(-((R-.10)/.09)**2)[None]*np.clip(1-np.abs(Yt+1.35)/.9,0,1);Zt+=wing
Zt+=.010*np.exp(-((Xt-.36-.10*(Yt+2.3))/.05)**2)*np.clip((-1.1-Yt)/.4,0,1)*np.clip((Yt+2.44)/.25,0,1)      # bonnet creases
MI=np.zeros((NS-1,NR-1),int);cx,cy,cz=c(Xt),c(Yt),c(Zt)
g=np.minimum.reduce([dline(cx,cy,[(.34,-2.32),(.50,-2.13),(.645,-1.90),(.715,-1.5),(.735,-1.02)]),dline(cx,cy,[(.60,1.60),(.665,1.9),(.655,2.2),(.60,2.42)])])
put(g<.0034,"gap");put((np.abs(cy+.985-.10*(cx/.7)**2)<.05)&(cx<.60),"black")
grid("top",Xt,Yt,Zt,MI,np.ones(MI.shape,bool))
# ── cabin ──
NY,NV=700,300;y=np.linspace(-1.075,1.80,NY)
zt=PC([-1.075,-.95,-.80,-.60,-.42,-.26,-.08,.12,.35,.60,.85,1.08,1.30,1.50,1.66,1.80],[.985,1.062,1.150,1.258,1.342,1.402,1.440,1.456,1.459,1.449,1.420,1.366,1.284,1.192,1.108,1.03])(y)
wb=PC([-1.075,-1.03,-.95,-.84,-.70,-.45,0,.5,.95,1.25,1.5,1.70,1.80],[.02,.36,.58,.715,.782,.822,.838,.838,.826,.800,.755,.69,.62])(y)
zb=PC([-1.075,-.9,-.6,0,.6,1.1,1.5,1.80],[.955,.930,.918,.932,.948,.965,.985,1.0])(y);H=np.maximum(zt-zb,.004)
fr_=PC([-1.075,-.90,-.72,-.60,-.45,-.25,-.02,.9,1.15,1.45,1.80],[.10,.12,.17,.33,.555,.79,.872,.872,.84,.72,.50])(y)
wrail=np.maximum(wb-.030-.440*H*fr_,.012)
V=np.linspace(0,1,NV);Xc=np.zeros((NY,NV));Zc=np.zeros((NY,NV));RL=.44
for i in range(NY):
    # glass (slightly bowed), a tight curve over the rail, then the shallow roof
    P=np.array([(wb[i],0),(wb[i]-.012-.10*H[i]*fr_[i]/.872,.287*fr_[i]*H[i]),(wrail[i]+.045*fr_[i]/.872,.85*fr_[i]*H[i]),(wrail[i],fr_[i]*H[i]),(wrail[i]*.80,(1-(1-fr_[i])*.44)*H[i]),(wrail[i]*.45,(1-(1-fr_[i])*.11)*H[i]),(0,H[i])]);u=np.array([0,.13,.36,RL,.58,.80,1.]);Xc[i]=PC(u,P[:,0])(V);Zc[i]=zb[i]+PC(u,P[:,1])(V)
Yc=np.repeat(y[:,None],NV,1);Vg=np.repeat(V[None],NY,0)
MI=np.zeros((NY-1,NV-1),int);cx,cy,cz,cv=c(Xc),c(Yc),c(Zc),c(Vg)
dlo=rpoly([(-.690,.968),(-.560,1.020),(-.36,1.155),(-.13,1.300),(.10,1.375),(.40,1.400),(.66,1.386),(.90,1.330),(1.10,1.232),(1.27,1.085),(1.235,1.032),(.9,1.012),(.2,.990)],.05)
side=cv<RL;dg=dline(cy,cz,np.r_[dlo,dlo[:1]],False);ins=inpoly(cy,cz,dlo)
put(side&(dg<.0085),"chrome");put(side&ins&(dg>=.0085),"glass")
B1=dline(cy,cz,[(.135,.97),(.150,1.42)],False);C1=dline(cy,cz,[(.985,1.0),(.955,1.18),(.88,1.40)]);put(side&ins&(dg>=.0085)&(B1<.036),"black");put(side&ins&(dg>=.0085)&(C1<.015),"black")
hd=-.285+.055*(cx/.55)**2;put((~side)&(cy<hd)&(cv>RL+.045),"glass")
rr=1.035-.05*(cx/.55)**2;put((~side)&(cy>rr)&(cy<1.70)&(cv>RL+.055)&(cx<.60),"glass")
put((~side)&((np.abs(cy-hd)<.006)|(np.abs(cy-rr)<.006))&(cv>RL+.045),"gap")
grid("cabin",Xc,Yc,Zc,MI,np.ones(MI.shape,bool))
# ── small parts ──
def prim(kind,name,loc,rot=(0,0,0),sc=(1,1,1),m="paint",bev=0,**k):
    getattr(bpy.ops.mesh,"primitive_"+kind+"_add")(location=loc,rotation=rot,**k);o=bpy.context.object;o.name=name;o.scale=sc;o.data.materials.append(M[I[m]])
    if bev:
        b=o.modifiers.new("b","BEVEL");b.width=bev;b.segments=4
    bpy.ops.object.shade_smooth();return o
def onskin(sv,z,out=0):
    i=int(np.clip(sv/ST*(NS-1),1,NS-2));j=int(np.argmin(np.abs(Z[i]-z)));return Vector((Xs[i,j]+nx[i]*out,Ys[i,j]+ny[i]*out,Z[i,j])),Vector((nx[i],ny[i],0))
for sd in (1,-1):
    F=lambda p:Vector((p.x*sd,p.y,p.z))
    for sv,z,r in ((sx(.540),.592,.040),(sx(.650),.618,.052)):                                  # lamp units
        p,n=onskin(sv,z,.006);rot=F(n).to_track_quat("Z","Y").to_euler();prim("torus","ring",F(p),rot,m="lens",major_radius=r,minor_radius=.0060,major_segments=48,minor_segments=10);prim("uv_sphere","bulb",F(p),rot,(r*.80,r*.80,.012),"lens",segments=32,ring_count=16)
    p,n=onskin(sx(.655),.342,-.010);rot=F(n).to_track_quat("Z","Y").to_euler();prim("torus","fogr",F(p),rot,m="chrome",major_radius=.036,minor_radius=.004,major_segments=40,minor_segments=8);prim("uv_sphere","fog",F(p),rot,(.032,.032,.012),"lamp",segments=32,ring_count=16)
    for yy in (.02,.92):                                                                        # door handles
        p,n=onskin(s_y(yy),.842,.016);o=prim("uv_sphere","handle",F(p),(0,0,0),(.016,.098,.017),"paint",segments=32,ring_count=16);p2,_=onskin(s_y(yy),.842,-.002);prim("uv_sphere","cup",F(p2),(0,0,0),(.006,.080,.030),"gap",segments=32,ring_count=16)
    # mirror
    o=prim("cube","mirror",(sd*.968,-.640,1.010),(0,0,sd*math.radians(-6)),(.140,.092,.100),"paint",size=2)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    for v in o.data.vertices:
        if v.co.y<0: v.co.x*=.80;v.co.z*=.74
        if v.co.x*sd>0: v.co.z*=.80;v.co.y*=.85
        else: v.co.z*=.92
    sb=o.modifiers.new("s","SUBSURF");sb.levels=sb.render_levels=4;[setattr(e,'crease',.35) for e in []]
    prim("cube","mstalk",(sd*.872,-.640,.950),(0,sd*-.30,0),(.055,.034,.017),"paint",.008,size=2)
    prim("uv_sphere","mglass",(sd*.968,-.588,1.008),(0,0,sd*math.radians(-6)),(.082,.006,.050),"lens",segments=32,ring_count=16)
    prim("cylinder","pipe",(sd*.56,2.345,.262),(math.pi/2,0,0),(1,1,1),"chrome",radius=.034,depth=.10,vertices=40)
    # wheels
    for yc in (YF,YR):
        xo=sd*.905;W=[]
        def ring(prof,m,name):
            n=96;v=[];f=[]
            for a in range(n):
                q_=2*math.pi*a/n
                for (dx,r) in prof: v.append((xo-sd*dx,yc+r*math.cos(q_),ZW+r*math.sin(q_)))
            k=len(prof)
            for a in range(n):
                for b in range(k-1): f.append((a*k+b,a*k+b+1,((a+1)%n)*k+b+1,((a+1)%n)*k+b))
            obj(name,v,f,[I[m]]*len(f))
        ring([(.030,.222),(.012,.232),(.006,.262),(.004,.290),(.010,.312),(.028,.326),(.055,WR),(.17,WR),(.20,.326),(.215,.31),(.225,.24)],"tyre","tyre")
        ring([(.030,.224),(.016,.226),(.012,.218),(.020,.208),(.045,.200),(.20,.196)],"rim","lip");ring([(.075,.0),(.075,.165)],"disc","disc");ring([(.115,.0),(.115,.215)],"gap","back")
        ring([(.026,.0),(.026,.026),(.034,.034),(.034,.058),(.052,.072)],"rim","hub")
        for a in range(20):                                                                     # ten pairs of slim spokes
            base=2*math.pi*(a//2)/10;w0=(.085 if a%2 else -.085);w1=(.118 if a%2 else -.118);v=[]
            for r,wd,dx,th in ((.050,.0085,.034,w0*1.25),(.120,.0080,.026,w0),(.205,.0095,.026,w1)):
                for u_,d_ in ((-1,.006),(-.55,0),(.55,0),(1,.006),(1,.030),(-1,.030)):
                    an=base+th+u_*wd/r;v.append((xo-sd*(dx+d_),yc+r*math.cos(an),ZW+r*math.sin(an)))
            f=[(b*6+i,b*6+(i+1)%6,b*6+6+(i+1)%6,b*6+6+i) for b in range(2) for i in range(6)];obj("spoke",v,f,[I["rim"]]*len(f),False)
        for a in range(5): q_=2*math.pi*a/5+.3;prim("cylinder","bolt",(xo-sd*.030,yc+.042*math.cos(q_),ZW+.042*math.sin(q_)),(0,math.pi/2,0),m="gap",radius=.007,depth=.012,vertices=12)
        # inside of the arch
        n=40;v=[];f=[]
        for a in range(n+1):
            q_=-.35+(math.pi+.7)*a/n
            for dx in (.0,.36): v.append((sd*(.888-dx),yc+(RA+.004)*math.cos(q_),ZW+(RA+.004)*math.sin(q_)))
        for a in range(n): f.append((a*2,a*2+1,a*2+3,a*2+2))
        obj("arch",v,f,[I["gap"]]*n)
# floor pan and a dark cabin floor so light does not leak through
for y0 in (-1.55,1.45): prim("cube","fill",(0,y0,.50),sc=(.56,.62,.20),m="gap",size=2)
prim("cube","floor",(0,0,.262),sc=(.52,1.85,.012),m="black",size=2)
bpy.ops.object.select_all(action="SELECT");bpy.ops.object.convert(target="MESH")
bpy.ops.export_scene.gltf(filepath="a6c6.glb",export_apply=True,export_yup=True)
print("faces",sum(len(o.data.polygons) for o in D.objects if o.type=="MESH"))
