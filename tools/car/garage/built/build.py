# Builds a car from its sheet in sheets.py and saves <key>.glb. Modelled by Claude: published dimensions, proportions judged from photos.
#   python build.py <key> [preview]        d = metres back from the nose, z = up from the ground, x = out from the middle
import bpy,math,numpy as np,sys,os
from scipy.interpolate import PchipInterpolator as PC
from mathutils import Vector,Matrix
here=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,here)
bpy.ops.wm.read_factory_settings(use_empty=True);D=bpy.data;S=bpy.context.scene
exec(open(here+"/helpers.py").read())
from sheets import CARS
import glob,importlib
for f_ in sorted(glob.glob(here+'/more_*.py')): importlib.import_module(os.path.basename(f_)[:-3])
KEY=sys.argv[1];C=CARS[KEY];g_=C.get
L,W,H=C["size"];HW=W/2;L2=L/2;Y=lambda d:d-L2
YF=Y(C["fo"]);YR=YF+C["wb"];WR=C["wr"];ZW=WR;RA=g_("arch",WR+.032)
def curve(p): p=np.array(p,float);return PC(p[:,0]-L2,p[:,1],extrapolate=True)
def cl(f,p): a,b=p[0][0]-L2,p[-1][0]-L2;return lambda y:f(np.clip(y,a,b))
# plan outline
nf=g_("nose",1.);nr=g_("tail",1.);wf_,wr_=g_("wf",1.),g_("wrr",1.)      # how rounded the ends are; width over each axle
PF=g_("pf",[(0,0),(.24,.006),(.45,.038),(.65,.140),(.79,.310),(.875,.486),(.927,.680),(.957,.88)])
PB=g_("pb",[(0,0),(.28,.006),(.54,.030),(.73,.083),(.846,.188),(.911,.358),(.949,.608)])
plan=[(x*HW,-L2+d*nf) for x,d in PF]
mid=g_("mid",[(C["fo"],.982*wf_),(C["fo"]+.55,.990),(L*.52,1.),(C["fo"]+C["wb"]-.45,.995),(C["fo"]+C["wb"],.980*wr_)])
plan+=[(x*HW,Y(d)) for d,x in mid if Y(d)>plan[-1][1]+.1 and d<L-PB[-1][1]*nr-.1]
plan+=[(x*HW,L2-d*nr) for x,d in PB[::-1]];plan=np.array(plan)
t=np.r_[0,np.cumsum(np.hypot(*np.diff(plan,axis=0).T))];ST=t[-1];px,py=PC(t,plan[:,0]),PC(t,plan[:,1])
q=np.linspace(0,ST,4000);qx,qy=px(q),py(q);a_=int(len(q)*.4)
s_x=lambda x:np.interp(x,qx[:a_],q[:a_]);s_X=lambda x:np.interp(x,qx[:-a_:-1],q[:-a_:-1]);s_d=lambda d:np.interp(Y(d),qy,q)
PV="preview" in sys.argv;NS,NT=(900,130) if PV else (2000,240)
s=np.linspace(0,ST,NS);X0,Y0=px(s),py(s);tx,ty=np.gradient(X0),np.gradient(Y0);nn=np.hypot(tx,ty);nx,ny=ty/nn,-tx/nn
zsh=cl(curve(C["shoulder"]),C["shoulder"]);zlo=curve(g_("sill",[(0,.19),(.5,.185),(1.4,.20),(L-1.4,.215),(L-.5,.24),(L,.28)]))
T=np.linspace(0,1,NT)
off_s=PC([0,.05,.14,.30,.50,.70,.84,.93,1],g_("offs",[.090,.055,.028,.010,.000,.004,.014,.034,.075]))
off_f=PC([0,.06,.16,.30,.42,.58,.76,.90,1],g_("offf",[.085,.040,.014,.002,.000,.016,.048,.090,.150]))
off_r=PC([0,.08,.20,.42,.50,.62,.85,.95,1],g_("offr",[.090,.045,.012,.000,.012,.036,.046,.050,.070]))
wf=np.clip((YF+.42-.98-Y0)/.35,0,1);wf=wf*wf*(3-2*wf);wr=np.clip((Y0-(L2-.52*nr))/.33,0,1);wr=wr*wr*(3-2*wr)
o=off_s(T)[None]*(1-wf-wr)[:,None]+off_f(T)[None]*wf[:,None]+off_r(T)[None]*wr[:,None]
Z=zlo(Y0)[:,None]+(zsh(Y0)-zlo(Y0))[:,None]*T[None]
fl=g_("flare",.012);fw=g_("flw",.05)
for yc in (YF,YR):
    d=np.hypot(Y0[:,None]-yc,Z-ZW);o-=fl*np.exp(-(np.maximum(d-RA-.012,0)/fw)**2)*(Z>.2)*(1-wf-wr)[:,None]
for ln in g_("creases",[]):                                # (points along the side, how proud, how wide)
    pts,am,wd=ln;f=curve(pts);y0,y1=Y(pts[0][0]),Y(pts[-1][0]);e=np.clip((Y0-y0)/.25,0,1)*np.clip((y1-Y0)/.25,0,1);c_=(Z-f(np.clip(Y0,y0,y1))[:,None])/wd;o-=am*np.where(c_>0,np.exp(-(c_/2.2)**2),np.exp(-(c_/5)**2))*e[:,None]
Xs=X0[:,None]-nx[:,None]*o;Ys=Y0[:,None]-ny[:,None]*o;Xs[0]=0;Xs[-1]=0
Sg=np.repeat(s[:,None],NT,1);MI=np.zeros((NS-1,NT-1),int)
c=lambda A:(A[:-1,:-1]+A[1:,:-1]+A[:-1,1:]+A[1:,1:])/4
def put(m,name): MI[m]=I[name]
def P_(L_): return [((s_x(v) if v>0 else -.5) if a=="x" else (s_X(v) if v>0 else ST+.5) if a=="X" else s_d(v),z) for a,v,z in L_]
# parts painted on and pressed into the skin
parts=[]
for p in C["parts"]:
    kind,pts=p[0],p[1];k=dict(p[2]) if len(p)>2 else {};poly=rpoly(P_(pts),k.get("r",.018));parts.append((kind,poly,k))
dep=np.zeros(Z.shape);hin=np.zeros(Z.shape,bool)
DEP=dict(gap=(.004,.010),grille=(.030,.016),intake=(.045,.022),lamp=(.005,.010),red=(-.003,.010),plate=(.010,.012),black=(.004,.006),amber=(.002,.008),chrome=(-.004,.008),dent=(.03,.05))
for kind,poly,k in parts:
    d_,w_=DEP[kind];d_=k.get("deep",d_);w_=k.get("w",w_);ins=inpoly(Sg,Z,poly);a=np.where(ins,dline(Sg,Z,np.r_[poly,poly[:1]],False),0);t_=np.clip(a/w_,0,1);dep=np.where(ins,d_*t_*t_*(3-2*t_),dep);hin|=ins
gaps=[[(s_d(d),z) for d,z in gp] for gp in C["gaps"]]+[P_(gp) for gp in g_("seams",[])]
gd=np.full(Z.shape,9.)
for gp in gaps: gd=np.minimum(gd,dline(Sg,Z,gp))
dep+=.008*np.exp(-(gd/.0035)**2)*(~hin)
Xs-=nx[:,None]*dep;Ys-=ny[:,None]*dep;Xs[0]=0;Xs[-1]=0
cs,cz,cy,cx=c(Sg),c(Z),c(Ys),c(Xs)
g2=np.full(cs.shape,9.)
for gp in gaps: g2=np.minimum(g2,dline(cs,cz,gp))
put(g2<.0030,"gap");cb=g_("clad",0)
if cb: put(cz<cb,"black")
put((np.abs(cy-(YF+YR)/2)<C["wb"]/2-RA)&(cz<zlo(cy)+g_("sillh",.04)),"black")
def slats(a,k): 
    if k.get("slat"): put(a&(np.mod(cz-poly[:,1].min(),k["slat"])<k.get("sw",.010)),"slat")
    if k.get("mesh"): m=k["mesh"];put(a&((np.mod(cs*.8+cz,m)<m*.28)|(np.mod(cs*.8-cz,m)<m*.28)),"slat")
    if k.get("bars"): put(a&(np.mod(cs,k["bars"])<.010),"slat")
for kind,poly,k in parts:
    a=inpoly(cs,cz,poly);e=dline(cs,cz,np.r_[poly,poly[:1]],False)
    if kind in("grille","intake"):
        put(a,"black");slats(a&(e>.008),k)
        if k.get("frame"): put(e<k["frame"],k.get("fm","chrome"))
    elif kind in("lamp","red","amber"): put(a,k.get("m",kind));put(a&(e<k.get("edge",.0045)),"gap")
    elif kind=="plate": put(a&(e<.004),"gap")
    elif kind=="dent": pass
    else: put(a,kind)
tops=[(k_,np.array([(x,Y(d)) for x,d in pt]),dict(k) if k else {}) for k_,pt,k in g_("tops",[])]     # parts drawn from above: (kind, [(x,d)..], options)
tops=[(a,rpoly(b,k.get("r",.02)),k) for a,b,k in tops]
def topparts(cx,cy,cz,mask):
    for kind,poly,k in tops:
        a=inpoly(cx,cy,poly)&mask&(cz>k.get("z",.45));e=dline(cx,cy,np.r_[poly,poly[:1]],False);put(a,k.get("m",kind))
        if kind in("lamp","red"): put(a&(e<.004),"gap")
topparts(cx,cy,cz,np.ones(cx.shape,bool))
for yc in (YF,YR):
    r=np.hypot(Ys-yc,Z-ZW);k=(np.abs(Xs)>.5)&(np.abs(r-RA)<.0030);f=RA/np.maximum(r,1e-6);Ys=np.where(k,yc+(Ys-yc)*f,Ys);Z=np.where(k,ZW+(Z-ZW)*f,Z)
cy,cz,cx=c(Ys),c(Z),c(Xs);keep=np.ones(cy.shape,bool);ac=g_("archclad",0)
for yc in (YF,YR):
    r=np.hypot(cy-yc,cz-ZW);keep&=~((r<RA-.001)&(cx>.5));put((r<RA+max(.007,ac))&(r>=RA-.001)&(cx>.5)&(MI!=I["gap"]),"black" if ac else "paint")
def grid(n,X,Y_,Zz,MI,keep):
    a,b=X.shape;id=np.arange(a*b).reshape(a,b);f=np.stack([id[:-1,:-1],id[1:,:-1],id[1:,1:],id[:-1,1:]],-1)[keep];m=MI[keep];v=np.c_[X.ravel(),Y_.ravel(),Zz.ravel()]
    obj(n+"_l",v,f,m);v2=v.copy();v2[:,0]*=-1;obj(n+"_r",v2,f[:,::-1],m)
grid("side",Xs,Ys,Z,MI,keep)
# bonnet, scuttle and boot lid
NR=70 if PV else 110;R=np.linspace(0,1,NR);xe,ye,ze=Xs[:,-1],Ys[:,-1],Z[:,-1];hc=C["hood"]
zc=curve(hc);yc_=np.clip(ye,Y(hc[0][0]),Y(hc[-1][0]));zz=np.maximum(zc(yc_),ze-g_("dip",0))
lf=np.clip((yc_-Y(hc[0][0]))/.50,0,1);lf=.12+.88*lf*lf*(3-2*lf);zz=ze+(zz-ze)*lf      # flows up from the nose instead of stepping
bl=1-(1-R)**g_("blend",2.3)
Xt=xe[:,None]*(1-R[None]);Yt=ye[:,None]+(yc_-ye)[:,None]*R[None];Zt=ze[:,None]+(zz-ze)[:,None]*bl[None]
Zt+=g_("wing_top",.022)*np.exp(-((R-.10)/.09)**2)[None]*np.clip(1-np.abs(Yt-YF)/.9,0,1)
for x0,x1,d0,d1,h_ in g_("hoodlines",[(.36,.52,.2,1.4,.009)]): Zt+=h_*np.exp(-((Xt-x0-(x1-x0)*(Yt-Y(d0))/(d1-d0))/.05)**2)*np.clip((Y(d1)-Yt)/.4,0,1)*np.clip((Yt-Y(d0))/.25,0,1)
for x0,w0,d0,d1,h_ in g_("bulges",[]): Zt+=h_*(1/(1+np.exp((np.abs(Xt-x0)-w0)/.018)))*np.clip((Y(d1)-Yt)/.05,0,1)*np.clip((Yt-Y(d0))/.30,0,1)
MI=np.zeros((NS-1,NR-1),int);cx,cy,cz=c(Xt),c(Yt),c(Zt);cow=C["roof"][0][0]
g=np.full(cx.shape,9.)
for ln in g_("topgaps",[]): g=np.minimum(g,dline(cx,cy,[(x,Y(d)) for x,d in ln]))
put(g<.0034,"gap");put((np.abs(cy-Y(cow)-.05-.10*(cx/.7)**2)<.05)&(cx<.60),"black");topparts(cx,cy,cz,np.ones(cx.shape,bool))
grid("top",Xt,Yt,Zt,MI,np.ones(MI.shape,bool))
# cabin
rf=C["roof"];yA,yB=Y(rf[0][0]),Y(rf[-1][0]);NA,NB,NV=(240,150,160) if PV else (460,300,300);NY=NA+NB;y=np.r_[np.linspace(yA,yB-.45,NA,endpoint=False),np.linspace(yB-.45,yB,NB)]
CW=C["cab"];hdr,rg0,rg1=C["glass"];wl=(Y(hdr)-yA)/.79;hatch=g_("hatch",False)
zt=curve(rf)(y);u=y-yA;v=yB-y
wb=PC([0,.045,.125,.235,.375,.625,1.075,1.4],np.array([.02,.36,.58,.715,.782,.822,.838,.838])/.838*CW)(np.clip(u,0,1.4))
wb*=(PC([0,.03,.10,.25,.5,.9,1.3],g_("cabr",[.80,.85,.90,.94,.965,.99,1.]))if hatch else PC([0,.10,.30,.55,.85,1.3],g_("cabr",[.74,.823,.90,.955,.985,1.])))(np.clip(v,0,1.3))
sh_=PC(*np.array([(Y(d),z) for d,z in C["shoulder"]]).T);bz=g_("base",[(rf[0][0],rf[0][1]-.03),(rf[0][0]+.5,None),(rf[-1][0]-.6,None),(rf[-1][0],rf[-1][1]-.03)])
bz=[(d,float(sh_(Y(d)))-.010 if z is None else z) for d,z in bz];zb=np.minimum(curve(bz)(y),zt-.004);Hc=np.maximum(zt-zb,.004);gh=g_("gh",.872)
fr_=PC([0,.175*wl,.355*wl,.475*wl,.625*wl,.825*wl,1.055*wl,1.055*wl+.3],np.array([.10,.12,.17,.33,.555,.79,.872,.872])/.872*gh)(np.clip(u,0,1.055*wl+.3))
fr_*=(PC([0,.12,.35,.6],g_("frr",[.93,.96,1.,1.])) if hatch else PC([0,.35,.65,.95],g_("frr",[.57,.826,.963,1.])))(np.clip(v,0,.6 if hatch else .95))
wrail=np.maximum(wb-.030-g_("tumble",.44)*Hc*fr_,.012)
V=np.linspace(0,1,NV);Xc=np.zeros((NY,NV));Zc=np.zeros((NY,NV));RL=.44;cr=g_("crown",.44)
for i in range(NY):
    P=np.array([(wb[i],0),(wb[i]-.012-.10*Hc[i]*fr_[i]/.872,.287*fr_[i]*Hc[i]),(wrail[i]+.045*fr_[i]/.872,.85*fr_[i]*Hc[i]),(wrail[i],fr_[i]*Hc[i]),(wrail[i]*.80,(1-(1-fr_[i])*cr)*Hc[i]),(wrail[i]*.45,(1-(1-fr_[i])*cr*.25)*Hc[i]),(0,Hc[i])]);uu=np.array([0,.13,.36,RL,.58,.80,1.]);Xc[i]=PC(uu,P[:,0])(V);Zc[i]=zb[i]+PC(uu,P[:,1])(V)
Yc=np.repeat(y[:,None],NV,1)
if hatch or g_("bow"):                                        # the back window curves round in plan
    bw=g_("bow",.05);Yc-=bw*np.clip(1-v/.6,0,1)[:,None]*(Xc/CW)**2
Vg=np.repeat(V[None],NY,0);MI=np.zeros((NY-1,NV-1),int);cx,cy,cz,cv=c(Xc),c(Yc),c(Zc),c(Vg);side=cv<RL
wins=C["dlo"] if isinstance(C["dlo"][0],list) else [C["dlo"]]
for w in wins:
    dlo=rpoly([(Y(d),z) for d,z in w],g_("dr",.035));dg=dline(cy,cz,np.r_[dlo,dlo[:1]],False);ins=inpoly(cy,cz,dlo);tr=g_("trim","black");tw=.0085 if tr!="black" else .006
    put(side&(dg<tw),tr);put(side&ins&(dg>=tw),"glass")
    for ln,wd in C["pillars"]: put(side&ins&(dg>=tw)&(dline(cy,cz,[(Y(d),z) for d,z in ln],False)<wd),"black")
bo=.055*wl;hd=Y(hdr)+bo*(cx/.55)**2;put((~side)&(cy<hd)&(cv>RL+.045),"glass")
rx=g_("rgx",.60);k_=g_("rgc",.05);rr=Y(rg0)-k_*(cx/.55)**2;put((~side)&(cy>rr)&(cy<Y(rg1))&(cv>RL+g_("rgv",.055))&(cx<rx),"glass")
put((~side)&((np.abs(cy-hd)<.005)|(np.abs(cy-rr)<.004))&(cv>RL+.045),"gap")
if g_("roofblack"): put((~side)&(MI==0),"black")
grid("cabin",Xc,Yc,Zc,MI,np.ones(MI.shape,bool))
# small parts
def prim(kind,name,loc,rot=(0,0,0),sc=(1,1,1),m="paint",bev=0,**k):
    getattr(bpy.ops.mesh,"primitive_"+kind+"_add")(location=loc,rotation=rot,**k);o=bpy.context.object;o.name=name;o.scale=sc;o.data.materials.append(M[I[m]])
    if bev: b=o.modifiers.new("b","BEVEL");b.width=bev;b.segments=4
    bpy.ops.object.shade_smooth();return o
def onskin(sv,z,out=0):
    i=int(np.clip(sv/ST*(NS-1),1,NS-2));j=int(np.argmin(np.abs(Z[i]-z)));return Vector((Xs[i,j]+nx[i]*out,Ys[i,j]+ny[i]*out,Z[i,j])),Vector((nx[i],ny[i],0))
def ontop(x,d):
    k=np.argmin((Xt-x)**2+(Yt-Y(d))**2);i,j=np.unravel_index(k,Xt.shape);return Vector((Xt[i,j],Yt[i,j],Zt[i,j]))
def loft(name,secs,m,close=True):                           # sections of a wing: (x,d,z,chord,thickness,tilt)
    pr=[(-.5,0),(-.46,.32),(-.3,.5),(0,.5),(.3,.36),(.5,.05),(.5,-.05),(.3,-.36),(0,-.5),(-.3,-.5),(-.46,-.32)];v=[];f=[];n=len(pr)
    for x,d,z,ch,th,tl in secs:
        for a,b in pr: y_,z_=a*ch,b*th;v.append((x,Y(d)+y_*math.cos(tl)-z_*math.sin(tl),z+y_*math.sin(tl)+z_*math.cos(tl)))
    for i in range(len(secs)-1):
        for k in range(n): f.append((i*n+k,i*n+(k+1)%n,i*n+n+(k+1)%n,i*n+n+k))
    f+= [tuple(range(n))[::-1],tuple(range((len(secs)-1)*n,len(secs)*n))];o=obj(name,v,f,[I[m]]*len(f));sb=o.modifiers.new("s","SUBSURF");sb.levels=sb.render_levels=2
for w in g_("wings",[]):                                    # (material, half sections from the middle out); mirrored when it starts off the middle
    m,se=w
    if se[0][5]=="post":
        p_=se[0]
        for sg_ in (1,-1): prim("cube","post",(sg_*p_[0],Y(p_[1]),p_[2]-p_[3]/2),(-.18,0,0),(.011,p_[4]/2,p_[3]/2),m,.008,size=2)
        continue
    if se[0][0]<=0: loft("wing",[(-x,d,z,ch,th,tl) for x,d,z,ch,th,tl in se[:0:-1]]+list(se),m)
    else: loft("wingl",se,m);loft("wingr",[(-x,*r) for x,*r in se],m)
MR=g_("mirror",(C["roof"][0][0]+.42,None,.115));wy=Y(MR[0]);mz=MR[1] or float(sh_(wy))+.065;mw=float(np.interp(wy,qy,qx))
for sd in (1,-1):
    F=lambda p:Vector((p.x*sd,p.y,p.z))
    for ln in g_("lens",[]):
        a,b,r=ln[:3];mt=ln[3] if len(ln)>3 else "lens"
        if a<0: p,n=onskin(s_X(-a),b,.004)                  # negative x: on the tail
        else: p,n=onskin(s_x(a),b,.004)
        rot=F(n).to_track_quat("Z","Y").to_euler();prim("torus","ring",F(p),rot,m="chrome" if mt!="redlens" else "gap",major_radius=r,minor_radius=.0050,major_segments=48,minor_segments=10);prim("uv_sphere","bulb",F(p),rot,(r*.90,r*.90,.012),mt,segments=32,ring_count=16)
    for x,d,r in g_("toplens",[]): p=ontop(x,d);prim("uv_sphere","bulb",F(p)-Vector((0,0,r*.15)),(-.9,0,0),(r,r,r*.22),"lens",segments=32,ring_count=16)
    for d,z in C["handles"]:
        p,n=onskin(s_d(d),z,.014);prim("uv_sphere","handle",F(p),(0,0,0),(.015,.090,.016),"paint",segments=32,ring_count=16);p2,_=onskin(s_d(d),z,-.002);prim("uv_sphere","cup",F(p2),(0,0,0),(.006,.074,.028),"gap",segments=32,ring_count=16)
    mx=mw+.035;o=prim("cube","mirror",(sd*mx,wy,mz),(0,0,sd*math.radians(-6)),(MR[2]*1.25,.085,MR[2]*.92),"paint",size=2);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    for v in o.data.vertices:
        if v.co.y<0: v.co.x*=.80;v.co.z*=.74
        if v.co.x*sd>0: v.co.z*=.80;v.co.y*=.85
    sb=o.modifiers.new("s","SUBSURF");sb.levels=sb.render_levels=4
    prim("cube","mstalk",(sd*(mw-.055),wy,mz-.050),(0,sd*-.30,0),(.055,.030,.015),"black",.008,size=2);prim("uv_sphere","mglass",(sd*mx,wy+.050,mz),(0,0,sd*math.radians(-6)),(MR[2]*.72,.006,MR[2]*.46),"lens",segments=32,ring_count=16)
    for e in g_("pipes",[(.56,.26,.034)]):
        x,z,r=e
        if len(e)>3 and sd<0: continue
        p,_=onskin(s_X(abs(x)),max(z,.30));
        if x<0 and sd>0: continue                          # negative x: one side only
        prim("cylinder","pipe",(sd*abs(x),p.y-.02,z),(math.pi/2,0,0),(1,1,1),"chrome",radius=r,depth=.12,vertices=40);prim("cylinder","pipei",(sd*abs(x),p.y+.036,z),(math.pi/2,0,0),(1,1,1),"gap",radius=r*.86,depth=.012,vertices=40)
    for yc in (YF,YR):
        i=int(np.argmin(np.abs(Y0-yc)));xo=sd*(float(Xs[i].max())-g_("tuck",.022));rm=g_("rimr",.70)*WR
        def ring(prof,m,name):
            n=96;v=[];f=[];k=len(prof)
            for a in range(n):
                q_=2*math.pi*a/n
                for (dx,r) in prof: v.append((xo-sd*dx,yc+r*math.cos(q_),ZW+r*math.sin(q_)))
            for a in range(n):
                for b in range(k-1): f.append((a*k+b,a*k+b+1,((a+1)%n)*k+b+1,((a+1)%n)*k+b))
            obj(name,v,f,[I[m]]*len(f))
        h_=WR-rm;ring([(.030,rm),(.012,rm+.09*h_),(.006,rm+.37*h_),(.004,rm+.63*h_),(.010,rm+.83*h_),(.028,WR-.004),(.055,WR),(.17,WR),(.20,WR-.004),(.215,WR-.02),(.225,rm+.02)],"tyre","tyre")
        K=rm/.222;mt=g_("rimm","rim");ring([(.030,.224*K),(.016,.226*K),(.012,.218*K),(.020,.208*K),(.045,.200*K),(.20,.196*K)],mt,"lip");ring([(.075,.0),(.075,.165)],"disc","disc");ring([(.115,.0),(.115,.215*K)],"gap","back");ring([(.026,.0),(.026,.026),(.034,.034),(.034,.058),(.052,.072)],mt,"hub")
        ns,h0,h1,a0,a1,a2=g_("spokes",(5,.0,.0,.040,.034,.040));pair=2 if h1 else 1
        for a in range(ns*pair):
            base=math.pi/2+2*math.pi*(a//pair)/ns;w0=0 if pair==1 else (h0 if a%2 else -h0);w1=0 if pair==1 else (h1 if a%2 else -h1);tw=g_("twist",0)*sd;v=[]
            for r,wd,dx,th in ((.050,a0,.034,w0*1.25),(.120*K,a1,.026,w0+tw*.4),(.205*K,a2,.026,w1+tw)):
                for u_,d_ in ((-1,.006),(-.55,0),(.55,0),(1,.006),(1,.030),(-1,.030)): an=base+th+u_*wd/r;v.append((xo-sd*(dx+d_),yc+r*math.cos(an),ZW+r*math.sin(an)))
            f=[(b*6+i,b*6+(i+1)%6,b*6+6+(i+1)%6,b*6+6+i) for b in range(2) for i in range(6)];obj("spoke",v,f,[I[mt]]*len(f),False)
        for a in range(5): q_=2*math.pi*a/5+.3;prim("cylinder","bolt",(xo-sd*.030,yc+.042*math.cos(q_),ZW+.042*math.sin(q_)),(0,math.pi/2,0),m="gap",radius=.007,depth=.012,vertices=12)
        n=40;v=[];f=[];xa=float(Xs[i].max())-.035
        for a in range(n+1):
            q_=-.35+(math.pi+.7)*a/n
            for dx in (.0,.36): v.append((sd*(xa-dx),yc+(RA+.004)*math.cos(q_),ZW+(RA+.004)*math.sin(q_)))
        for a in range(n): f.append((a*2,a*2+1,a*2+3,a*2+2))
        obj("arch",v,f,[I["gap"]]*n)
top=min(float(zsh(YF)),float(zsh(YR)))-.20
for y0 in (YF,YR): prim("cube","fill",(0,y0,(top+.3)/2),sc=(HW*.60,.36,(top-.3)/2),m="gap",size=2)
prim("cube","floor",(0,0,.255),sc=(HW*.56,L2*.75,.012),m="black",size=2)
bpy.ops.object.select_all(action="SELECT");bpy.ops.object.convert(target="MESH")
if "preview" in sys.argv:                                   # quick daylight look, front and back, like the photos
    M[I["paint"]].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value=(.42,.06,.05,1);M[I["paint"]].node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value=.1
    w=D.worlds.new("w");S.world=w;w.use_nodes=True;w.node_tree.nodes["Background"].inputs[0].default_value=(.75,.85,1,1);w.node_tree.nodes["Background"].inputs[1].default_value=.7
    ql=D.lights.new("a","AREA");ql.size=5;ql.energy=500;lo=D.objects.new("a",ql);lo.location=(0,0,5);S.collection.objects.link(lo);bpy.ops.mesh.primitive_plane_add(size=60);bpy.context.object.data.materials.append(M[I["disc"]])
    cam=D.objects.new("c",D.cameras.new("c"));S.collection.objects.link(cam);S.camera=cam;cam.data.lens=58;S.render.engine="CYCLES";S.cycles.samples=4;S.cycles.use_denoising=True;S.cycles.max_bounces=5;S.render.resolution_x=600;S.render.resolution_y=316;S.view_settings.view_transform="AgX"
    for nm,loc in (("f",(-4.6,-6.4,1.5)),("r",(-4.4,6.6,1.7))):
        cam.location=Vector(loc);cam.rotation_euler=(Vector((0,0,.60))-cam.location).to_track_quat("-Z","Y").to_euler();S.render.filepath=f"{here}/pre/{KEY}_{nm}.png";bpy.ops.render.render(write_still=True)
else: bpy.ops.export_scene.gltf(filepath=f"{here}/glb/{KEY}.glb",export_apply=True,export_yup=True)
print("BUILT",KEY,sum(len(o.data.polygons) for o in D.objects if o.type=="MESH"))
