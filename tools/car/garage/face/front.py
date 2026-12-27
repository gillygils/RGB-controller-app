# front.py KEY test|full pass... : a bike seen from the front, for its headlight boards. Run inside its batch folder (PRE=s_).
# Passes: 0 the light that is always there, r and l one blade lit (the rider's right and left); 0p rp lp the same with the paint
# in (0,.5,.5), so that green minus red is what the paint sends back; m where the paint is. Each is saved as linear numbers.
import sys,os;n=sys.argv[1];MODE=sys.argv[2];PASS=sys.argv[3:];sys.argv=["studio.py","none"];HERE="/tmp/claude-0/s/462911085653/scratchpad/drl/"
exec(compile(open("studio.py").read().split('if mode=="close":')[0],"studio.py","exec"));import numpy as np
BOTH=os.environ.get("SEE")=="both";PAINT="metal_blue";GLASS="Light_front";W_,H_=(760,646) if MODE=="full" else (456,388)
c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,3,20,W_,H_);bg.inputs[1].default_value=0;D=bpy.data
def area(nm,loc,rot,sx,sy,p,col=(1,1,1)):
    l=D.lights.new(nm,"AREA");l.shape="RECTANGLE";l.size=sx;l.size_y=sy;l.energy=p;l.color=col;o=D.objects.new(nm,l);o.location=loc;o.rotation_euler=rot;S.collection.objects.link(o);o.visible_camera=False;return o
def tq(v): return Vector(v).to_track_quat("Z","Y").to_euler()
def flat(size,loc,rot,col,ro):
    bpy.ops.mesh.primitive_plane_add(size=size,location=loc,rotation=rot);m=D.materials.new("p");m.use_nodes=True;b=bsdf(m);b.inputs["Base Color"].default_value=(*col,1);b.inputs["Roughness"].default_value=ro;bpy.context.object.data.materials.append(m)
flat(60,(0,0,.099),(0,0,0),(.17,.17,.175),.42);flat(40,(0,2.3 if BOTH else 3.4,0),(math.pi/2,0,0),(.2,.2,.2) if BOTH else (.09,.09,.095),.85)
base=[area("top",(0,.1,2.6),(0,0,0),1.2,2.4,4.5,(.8,.88,1)),area("rim",(1.4,.6,2.1),tq((.8,.5,.9)),.3,2.4,14,(.8,.88,1)),area("riml",(-1.6,.6,1.9),tq((-.8,.5,.8)),.3,2.4,12,(.85,.9,1)),area("fr",(-1.4,-3.2,2.1),tq((-.45,-1,.6)),1.6,.3,6,(.85,.9,1)),area("wall",(.3,2.2,.3),tq((0,-1,-.6)),2.6,.2,1.2,(.85,.9,1))]
# SEE=both: the whole bike, with light strips below in five parts from the front to the back (passes 1-5)
U=[]
if BOTH:
    base.pop()
    def pt(loc,p):
        l=D.lights.new("p","POINT");l.energy=p;l.shadow_soft_size=.03;o=D.objects.new("p",l);o.location=loc;S.collection.objects.link(o);o.visible_camera=False;return o
    for i,y in enumerate((-.62,-.30,.0,.30,.62)):
        U.append([area("u",(0,y,.24),(0,0,0),.18,.30,4.2)]+[area("s",(sx*.13,y,.22),(0,sx*-.7,0),.05,.30,1.6) for sx in(-1,1)]+([pt((sx*.17,y,.52),.8) for sx in(-1,1)] if 0<i<4 else [])+([area("w",(0,1.55,.22),tq((0,-1,-.55)),1.2,.1,7)] if i>2 else []))
m=D.materials[GLASS];b=bsdf(m);t=m.node_tree;N=t.nodes.new;K=t.links.new;g=N("ShaderNodeNewGeometry");sp=N("ShaderNodeSeparateXYZ");K(g.outputs["Position"],sp.inputs[0]);sw=N("ShaderNodeCombineXYZ")
def M(op,a,v):
    q=N("ShaderNodeMath");q.operation=op
    for i,w in enumerate((a,v)):
        if isinstance(w,(int,float)): q.inputs[i].default_value=float(w)
        else: K(w,q.inputs[i])
    return q.outputs[0]
R=N("ShaderNodeValue");L=N("ShaderNodeValue");e=M("ADD",M("MULTIPLY",R.outputs[0],M("LESS_THAN",sp.outputs[0],-.05)),M("MULTIPLY",L.outputs[0],M("GREATER_THAN",sp.outputs[0],.05)))
for i in ("Emission Color","Emission Strength"):
    for q in list(b.inputs[i].links): t.links.remove(q)
b.inputs["Emission Color"].default_value=(1,1,1,1);K(e,b.inputs["Emission Strength"])
if BOTH:
    v=[float(q) for q in os.environ.get("CAM","-1.15 -3.0 .78 .03 -.2 .565 46").split()];look(cam,Vector(v[:3]),Vector(v[3:6]),v[6])
else: look(cam,Vector((-.42,-2.75,1.11)),Vector((-.012,-.5,.985)),138)
pm=bsdf(D.materials[PAINT]);own=tuple(pm.inputs["Base Color"].default_value)
R_=S.render;R_.image_settings.file_format="OPEN_EXR";R_.image_settings.color_depth="16"
for p in PASS:
    k=p[0];pm.inputs["Base Color"].default_value=(0,.5,.5,1) if p[1:]=="p" else own
    for o in base: o.hide_render=k not in "0t"
    for i,q in enumerate(U):
        for o in q: o.hide_render=not(k==str(i+1) or k=="t")
    R.outputs[0].default_value=9. if k in "rt" else 0;L.outputs[0].default_value=9. if k in "lt" else 0
    S.cycles.samples=(56 if k=="0" else 16) if MODE=="full" else 12
    if k=="m":
        for q in D.materials:
            if not q.node_tree: continue
            tt=q.node_tree;em=tt.nodes.new("ShaderNodeEmission");em.inputs[1].default_value=1 if q.name==PAINT else 0
            for o in tt.nodes:
                if o.type=="OUTPUT_MATERIAL":
                    for l in list(o.inputs[0].links): tt.links.remove(l)
                    tt.links.new(em.outputs[0],o.inputs[0])
        S.cycles.max_bounces=0;S.cycles.use_denoising=False
    q_=n+("_both" if BOTH else "")+os.environ.get("TAG","");f=f"{HERE}out/{q_}_{p}.exr";R_.filepath=f;bpy.ops.render.render(write_still=True);im=D.images.load(f);a=np.empty(W_*H_*4,"f");im.pixels.foreach_get(a);D.images.remove(im);os.remove(f)
    np.save(f"{HERE}out/{q_}_{p}.npy",a.reshape(H_,W_,4)[::-1,:,:3].astype("f2"));print("DONE",p,flush=True)
