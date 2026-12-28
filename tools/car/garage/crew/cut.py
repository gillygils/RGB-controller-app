# cut.py car|bike|golf KEY : the outline of a car in its front picture, its shadow on the floor, and where the floor is, for putting
# several cars in one room. Run inside the car's batch folder (PRE= its prefix). -> out/<PRE KEY>.npz
import sys,os,math;kind,n=sys.argv[1:3];KEY=n+("_both" if kind=="both" else "");PRE=os.environ.get("PRE","");HERE="/tmp/claude-0/s/462911085653/scratchpad/crew/";import numpy as np;W,H=760,646
if kind=="golf":
    os.chdir("/tmp/claude-0/s/462911085653/scratchpad/car");src=open("/home/user/RGB-controller-app/tools/car/render.py").read();sys.argv=["render.py","hero","full","760","646","16"];exec(compile(src[:src.index("# lamp lenses that really light up")],"render.py","exec"))
    ms=[o for o in D.objects if o.type=="MESH" and not any(m and m.name in("g","wall") for m in o.data.materials)];wallx=2.3
    for o in list(D.objects):
        if o.type=="LIGHT" or o.type=="MESH" and o not in ms: D.objects.remove(o)
    cam=D.objects.new("cam",D.cameras.new("cam"));S.collection.objects.link(cam);S.camera=cam
    def look(cam,e,a,lens): cam.location=e;cam.data.lens=lens;cam.rotation_euler=(Vector(e)-Vector(a)).to_track_quat("Z","Y").to_euler()
    look(cam,eye,aim,60);S.render.engine="CYCLES"
else:
    sys.argv=["studio.py","none"];exec(compile(open("studio.py").read().split('if mode=="close":')[0],"studio.py","exec"));c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,1,8,W,H);D=bpy.data
    if kind=="bike": aim=Vector((0,-.03,.62));eye=Vector((-3.0,-2.35,.92));wallx=1.6
    else: k=dim[1]/4.15;aim=Vector((-.03,-.1,.62));eye=aim+(Vector((-4.35,-5.0,.98))-aim)*max(1,k*1.1)*fx.get("fz",1);wallx=2.3
    if kind=="both": aim=Vector((.03,-.2,.565));eye=Vector((-1.15,-3.0,.78))
    look(cam,eye,aim,60 if kind!="both" else 46)
R=S.render;R.resolution_x,R.resolution_y,R.resolution_percentage=W,H,100;R.image_settings.file_format="OPEN_EXR";R.image_settings.color_mode="RGBA";R.film_transparent=True;S.cycles.device="CPU"
def shot(f):
    R.filepath=f;bpy.ops.render.render(write_still=True);i=D.images.load(f);w,h=i.size;a=np.empty(w*h*4,"f");i.pixels.foreach_get(a);D.images.remove(i);os.remove(f);return a.reshape(h,w,4)[::-1]
vl=S.view_layers[0];m=D.materials.new("flat");m.use_nodes=True;t=m.node_tree;e=t.nodes.new("ShaderNodeEmission")
for q in t.nodes:
    if q.type=="OUTPUT_MATERIAL": t.links.new(e.outputs[0],q.inputs[0])
vl.material_override=m;S.cycles.use_denoising=False;S.cycles.use_adaptive_sampling=False;S.cycles.samples=24;S.cycles.max_bounces=0;M=shot(f"{HERE}out/{PRE}{KEY}m.exr")[...,3]
vl.material_override=None;bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,.099));g=bpy.context.object;w=D.materials.new("white");w.use_nodes=True;b=next(q for q in w.node_tree.nodes if q.type=="BSDF_PRINCIPLED");b.inputs["Base Color"].default_value=(.8,.8,.8,1);b.inputs["Roughness"].default_value=1;b.inputs["Specular IOR Level"].default_value=0;g.data.materials.append(w)
for o in ms: o.visible_camera=False
wn=S.world.node_tree.nodes["Background"];wn.inputs[0].default_value=(1,1,1,1);wn.inputs[1].default_value=1;R.resolution_percentage=50;S.cycles.samples=24;S.cycles.max_bounces=0;S.cycles.use_denoising=True;s=shot(f"{HERE}out/{PRE}{KEY}s.exr")[...,:3].mean(2)/.8
# the pixel of a floor point, and how many pixels a metre is there
from bpy_extras.object_utils import world_to_camera_view as wv
bpy.context.view_layer.update();a=wv(S,cam,Vector((0,0,.099)));px=cam.data.lens/cam.data.sensor_width*W;d=a.z
# floor or wall: the line where they meet
def line(x):
    lo,hi=0.,1.
    fr=[cam.matrix_world@v for v in cam.data.view_frame(scene=S)];tr,br,bl,tl=fr
    for _ in range(24):
        y=(lo+hi)/2;p=tl+(tr-tl)*x+(bl-tl)*y;v=p-cam.location;f=(.099-cam.location.z)/v.z if v.z<0 else 1e9;X=cam.location.x+v.x*f
        if f>1e8 or X>wallx: lo=y
        else: hi=y
    return lo
L=[line(x/8) for x in range(9)];np.savez_compressed(f"{HERE}out/{PRE}{KEY}.npz",mask=(np.clip(M,0,1)*255).astype("uint8"),shadow=(np.clip(s,0,1)*255).astype("uint8"),spot=np.array([a.x,1-a.y,px/d]),line=np.array(L));print("CUT",PRE+KEY,"cover",round(float(M.mean()),3),"shade",round(float(s.min()),2),"spot",[round(float(q),3) for q in (a.x,1-a.y,px/d)],"line",[round(q,3) for q in L[::4]],flush=True)
