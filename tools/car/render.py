# Renders the Golf pictures in car/. Needs Python with the "bpy" package (Blender)
# and the model, "Golf R32" by nickbroad (CC BY 4.0), saved as car.glb here:
# https://sketchfab.com/3d-models/8171332b39be45e896a7fdf3c3e66354
#   ONLY=0 python render.py hero full 760 646 40      even lights and the base picture
#   ONLY=1 python render.py hero full 760 646 40      odd lights
#   (the same for rear, and for row with CARS=2, 3 or 4 and a height of 420)
# then: python pack.py hero:9 rear:8 row2:8 row3:9 row4:8
# "test" instead of "full" makes two quick previews with every light on and off.
import bpy,sys,math,os
from mathutils import Vector
view,mode,W,H,SPP=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5])
here=os.getcwd()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="car.glb",loglevel=50)
D=bpy.data;S=bpy.context.scene
root=D.objects.new("root",None);S.collection.objects.link(root)
for o in list(D.objects):
    if o.parent is None and o is not root: o.parent=root
root.scale=(.01,)*3
for o in list(D.objects):
    if o.name.startswith(("BadgeR32","Badge2_front.077","Badge_back","Badge2_front.078_Chrome_0","WheelRimBack.012_Chrome_0")): D.objects.remove(o)
bpy.context.view_layer.update()
import bmesh
gr=next(o for o in D.objects if o.type=="MESH" and o.name.startswith("Grill.Top"));gc=gr.copy();gc.data=gr.data.copy();gc.name="GrillBridge";S.collection.objects.link(gc)
bm=bmesh.new();bm.from_mesh(gc.data);mw=gr.matrix_world.copy()
bmesh.ops.delete(bm,geom=[v for v in bm.verts if (mw@v.co).x>0],context="VERTS");bm.to_mesh(gc.data);bm.free()
gc.parent=None;mw.translation.x+=.105;gc.matrix_world=mw
def mat(m,c=None,met=None,ro=None,coat=None,al=None):
    m=D.materials[m];b=next(n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED");t=m.node_tree
    def s(k,v):
        for l in list(b.inputs[k].links): t.links.remove(l)
        b.inputs[k].default_value=v
    if c: s("Base Color",(*c,1))
    if met is not None: s("Metallic",met)
    if ro is not None: s("Roughness",ro)
    if coat is not None: s("Coat Weight",coat); s("Coat Roughness",.03)
    if al is not None: s("Alpha",al)
    return b
mat("Paint2",(.07,.073,.08),.5,.32,1); mat("Paint",(.1,.1,.11),.5,.3)
mat("LicenseWhite",(.02,.02,.02),0,.4); mat("LicenseYellow",(.03,.03,.03),0,.4)
mat("BrakeCaliber",(.35,.01,.01),0,.4); mat("Wheel",(.5,.5,.52),.95,.28); mat("FrontBumper",(.02,.02,.02),0,.4)
mat("Rubber",(.01,.01,.01),0,.5)
# ground
bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,.099));g=bpy.context.object
m=D.materials.new("g");m.use_nodes=True;t=m.node_tree;b=t.nodes["Principled BSDF"];b.inputs["Base Color"].default_value=(.17,.17,.175,1)
n=t.nodes.new("ShaderNodeTexNoise");n.inputs["Scale"].default_value=900;n.inputs["Detail"].default_value=4
n2=t.nodes.new("ShaderNodeTexNoise");n2.inputs["Scale"].default_value=45;n2.inputs["Detail"].default_value=5
r=t.nodes.new("ShaderNodeMapRange");r.inputs["From Min"].default_value=.35;r.inputs["From Max"].default_value=.65;r.inputs["To Min"].default_value=.3;r.inputs["To Max"].default_value=.55
bu=t.nodes.new("ShaderNodeBump");bu.inputs["Strength"].default_value=.22;bu.inputs["Distance"].default_value=.004
t.links.new(n2.outputs[0],r.inputs["Value"]);t.links.new(r.outputs[0],b.inputs["Roughness"]);t.links.new(n.outputs[0],bu.inputs["Height"]);t.links.new(bu.outputs[0],b.inputs["Normal"]);g.data.materials.append(m)
wm=D.materials.new("wall");wm.use_nodes=True;wb=wm.node_tree.nodes["Principled BSDF"];wb.inputs["Base Color"].default_value=(.2,.2,.2,1);wb.inputs["Roughness"].default_value=.85
wn=wm.node_tree.nodes.new("ShaderNodeTexNoise");wn.inputs["Scale"].default_value=6;wn.inputs["Detail"].default_value=8;wu=wm.node_tree.nodes.new("ShaderNodeBump");wu.inputs["Strength"].default_value=.25;wu.inputs["Distance"].default_value=.02
wm.node_tree.links.new(wn.outputs[0],wu.inputs["Height"]);wm.node_tree.links.new(wu.outputs[0],wb.inputs["Normal"])
bpy.ops.mesh.primitive_plane_add(size=40,location=(2.3,0,0) if view=="hero" else ((0,-3.2,0) if view=="rear" else (0,3.4,0)),rotation=(0,-math.pi/2,0) if view=="hero" else ((-math.pi/2,0,0) if view=="rear" else (math.pi/2,0,0)));bpy.context.object.data.materials.append(wm)
w=D.worlds.new("w");S.world=w;w.use_nodes=True;bg=w.node_tree.nodes["Background"];bg.inputs[0].default_value=(1,1,1,1);bg.inputs[1].default_value=0
def area(n,loc,rot,sx,sy,p,col=(1,1,1)):
    l=D.lights.new(n,"AREA");l.shape="RECTANGLE";l.size=sx;l.size_y=sy;l.energy=p;l.color=col
    o=D.objects.new(n,l);o.location=loc;o.rotation_euler=rot;S.collection.objects.link(o);o.visible_camera=False;return o
P={}   # pass -> list of (light, power)
def add(k,o): P.setdefault(k,[]).append(o)
base=[]
if view=="hero":
    # underglow: 3 along the front, 6 down each side. No. 0 is far front corner.
    for i in range(3): add(i,area(f"f{i}",(.4-i*.4,-1.66,.2),(0,0,0),.38,.05,5))
    ys=[-1.32,-.86,-.4,.06,.52,1.2]
    for i,y in enumerate(ys):
        for x in (-.72,.72): add(3+i,area(f"s{i}{x}",(x,y,.21),(0,0,0),.05,.44,6))
        add(3+i,area(f"w{i}",(1.0,y,.24),(0,-1.9,0),.1,.44,9))
    base=[area("top",(0,.2,3.2),(0,0,0),1.6,4.4,14,(.8,.88,1)),area("rim",(1.7,-.2,2.5),(0,.35,0),.25,4.4,26,(.8,.88,1)),area("side",(-3.6,1.2,1.15),Vector((-1,.1,.1)).to_track_quat("Z","Y").to_euler(),.22,4.6,9,(.85,.9,1)),area("fr",(-2.2,-5.2,1.9),Vector((-.5,-1,.32)).to_track_quat("Z","Y").to_euler(),2.6,.3,8,(.85,.9,1))]
    eye,aim,lens=Vector((-4.35,-5.0,.98)),Vector((-.03,-.1,.62)),60
elif view=="rear":
    for i in range(3): add(7,area(f"r{i}",(-.45+i*.45,1.72,.2),(0,0,0),.42,.05,5))
    for x in (-.72,.72): add(7,area(f"rw{x}",(x*.6,-2.2,.24),(-1.9,0,0),.8,.1,22)); add(7,area(f"rs{x}",(x,.6,.21),(0,0,0),.05,1.6,8))
    base=[area("top",(0,.3,3.2),(0,0,0),2.2,4.6,16,(.8,.88,1)),area("back",(0,3.9,2.7),Vector((0,3.9,2.1)).to_track_quat("Z","Y").to_euler(),3.6,.5,22,(.85,.9,1))]
    eye,aim,lens=Vector((0,6.6,1.0)),Vector((0,.5,.72)),74
else:
    N=int(os.environ["CARS"]);GAP={2:2.5,3:2.35,4:2.25}[N];SEG={2:4,3:3,4:2}[N]
    xs=[(c-(N-1)/2)*GAP for c in range(N)]          # image left to right
    root.location.x=xs[0];bpy.context.view_layer.update()
    src=[o for o in D.objects if o.type=="MESH" and any(m and m.name not in("g","wall") for m in o.data.materials)]
    for o in src:
        if o.parent is None: o.matrix_world.translation.x=o.matrix_world.translation.x+(xs[0] if o.name=="GrillBridge" else 0)
    bpy.context.view_layer.update()
    for x in xs[1:]:
        for o in src:
            c=o.copy();c.name="dup"+o.name;c.parent=None;S.collection.objects.link(c)
            mw=o.matrix_world.copy();mw.translation.x+=x-xs[0];c.matrix_world=mw
    w=1.38/SEG
    for c in range(N):
        for i in range(SEG):
            k=c*SEG+i;x=xs[c]-.69+w*(i+.5)
            add(k,area(f"u{k}",(x,-1.66,.2),(0,0,0),w*.92,.05,18*w/1.38))
            add(k,area(f"v{k}",(x,1.9,.24),(1.9,0,0),w*.95,.1,27*w/1.38))
            if i in(0,SEG-1): add(k,area(f"q{k}",(xs[c]+(-.72 if i==0 else .72),.1,.21),(0,0,0),.05,2.2,9))
    base=[area("top",(0,.2,3.4),(0,0,0),N*2.4,4,N*11.5,(.8,.88,1)),area("fr",(0,-5.5,2.6),Vector((0,-1,.42)).to_track_quat("Z","Y").to_euler(),N*2.7,.3,N*7,(.85,.9,1))]
    eye,aim,lens=Vector((0,-10.5,1.35)),Vector((0,-.2,.62)),{2:66,3:48,4:36.5}[N]
# lamp lenses that really light up: split the tail lights by side and distance
def emis(name,k,xa,xb,sgn,st):
    m=D.materials[name].copy();m.name=f"{name}_{k}";b=next(n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED")
    b.inputs["Emission Color"].default_value=(1,1,1,1);b.inputs["Emission Strength"].default_value=0
    for o in D.objects:
        if o.type=="MESH" and o.data.materials and o.data.materials[0] and o.data.materials[0].name==name:
            o.data.materials.append(m);ix=len(o.data.materials)-1
            for p in o.data.polygons:
                x=(o.matrix_world@p.center).x*sgn
                if xa<=x<xb: p.material_index=ix
    return b,st
E={}
if view=="rear":
    bpy.context.view_layer.update()
    def lensmat(name,parts):
        o=next(o for o in D.objects if o.type=="MESH" and o.data.materials and o.data.materials[0] and o.data.materials[0].name==name)
        xs=[abs((o.matrix_world@v.co).x) for v in o.data.vertices];print(name,min(xs),max(xs))
        t=o.data.materials[0].node_tree;b=next(n for n in t.nodes if n.type=="BSDF_PRINCIPLED");N=t.nodes.new;L=t.links.new
        ge=N("ShaderNodeNewGeometry");se=N("ShaderNodeSeparateXYZ");L(ge.outputs["Position"],se.inputs[0]);tot=None
        def M(op,a,bv):
            n=N("ShaderNodeMath");n.operation=op
            for i,v in enumerate((a,bv)):
                if isinstance(v,(int,float)): n.inputs[i].default_value=v
                else: L(v,n.inputs[i])
            return n.outputs[0]
        for k,xa,xb,za,zb,st in parts(min(xs),max(xs)):
            v=N("ShaderNodeValue");v.outputs[0].default_value=0;E.setdefault(k,[]).append((v,st))
            q=v.outputs[0]
            for c,ax in ((M("GREATER_THAN",se.outputs[0],xa),0),(M("LESS_THAN",se.outputs[0],xb),0),(M("GREATER_THAN",se.outputs[2],za),0),(M("LESS_THAN",se.outputs[2],zb),0)): q=M("MULTIPLY",q,c)
            tot=q if tot is None else M("ADD",tot,q)
        b.inputs["Emission Color"].default_value=(1,1,1,1);L(tot,b.inputs["Emission Strength"])
    def amb(a,b):
        d=(b-a)/3;out=[]
        for i in range(3): out+=[(i,a+i*d,a+(i+1)*d,0,9,5),(3+i,-a-(i+1)*d,-a-i*d,0,9,5)]
        return out
    lensmat("GlassTaillightAmber",amb)
    lensmat("GlassTaillight",lambda a,b:[(6,-9,9,0,.795,2.4)])
bpy.context.view_layer.update()
cam=D.objects.new("c",D.cameras.new("c"));S.collection.objects.link(cam);S.camera=cam;cam.location=eye;cam.data.lens=lens
cam.rotation_euler=(eye-aim).to_track_quat("Z","Y").to_euler()
S.render.engine="CYCLES";S.render.threads_mode="FIXED";S.render.threads=2;S.cycles.samples=SPP;S.cycles.use_denoising=True;S.cycles.use_adaptive_sampling=True;S.cycles.max_bounces=8;S.cycles.sample_clamp_indirect=4
S.render.use_persistent_data=True
S.render.resolution_x=W;S.render.resolution_y=H;S.view_settings.view_transform="Standard";S.render.image_settings.file_format="PNG";S.render.image_settings.color_mode="RGB";S.render.image_settings.color_depth="16"
for o in base:
    if o.name=='rim': o.data.spread=1.5; o.data.energy=20
allp=[(o,o.data.energy) for v in P.values() for o in v]
def shot(name,on,b=0):
    for o,e in allp: o.data.energy=0
    for k,v in E.items():
        for n,st in v: n.outputs[0].default_value=st if k in on else 0
    for k in on:
        for o in P.get(k,[]): o.data.energy=dict((id(a),e) for a,e in allp)[id(o)]
    for o in base: o.hide_render=not b
    for o,e in allp: o.hide_render=o.data.energy==0
    S.render.filepath=f"{here}/{view}{os.environ.get('CARS','')}_{name}.png";bpy.ops.render.render(write_still=True)
if mode=="test": shot("test",sorted({*P,*E}),1); shot("tbase",[],1)
else:
    if os.environ["ONLY"]=="0": shot("base",[],1)
    for k in [k for k in sorted({*P,*E}) if k%2==int(os.environ["ONLY"])]: shot(f"p{k}",[k])
