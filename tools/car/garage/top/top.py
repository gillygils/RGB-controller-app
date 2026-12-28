# top.py car|golf KEY : a car seen from straight above, cut out, for the light setup page. Run inside the car's batch folder (PRE= its prefix).
# -> out/<PRE KEY>.png (300 px a metre / 2.5, transparent around the car, nose up) and .json: its length, width and the height of the picture in metres
import numpy as np,sys,os,json;kind,n=sys.argv[1:3];KEY=n;PRE=os.environ.get("PRE","");SP="/tmp/claude-0/s/462911085653/scratchpad/";HERE=SP+"top/"
if kind=="golf":
    os.chdir(SP+"car");src=open("/home/user/RGB-controller-app/tools/car/render.py").read();sys.argv=["render.py","hero","full","760","646","16"];exec(compile(src[:src.index("# lamp lenses that really light up")],"render.py","exec"))
    ms=[o for o in D.objects if o.type=="MESH" and not any(m and m.name in("g","wall") for m in o.data.materials)]
    for o in list(D.objects):
        if o.type=="LIGHT" or o.type=="MESH" and o not in ms: D.objects.remove(o)
    cam=D.objects.new("cam",D.cameras.new("cam"));S.collection.objects.link(cam);S.camera=cam;S.render.engine="CYCLES"
else:
    sys.argv=["studio.py","none"];exec(compile(open("studio.py").read().split('if mode=="close":')[0],"studio.py","exec"));c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,1,8,100,100);D=bpy.data
    for o in list(D.objects):
        if o.type=="LIGHT" or o.type=="MESH" and o not in ms: D.objects.remove(o)
bpy.context.view_layer.update();dg=bpy.context.evaluated_depsgraph_get();P=[]
for o in ms:
    e=o.evaluated_get(dg);v=np.empty(len(e.data.vertices)*3,"f");e.data.vertices.foreach_get("co",v);v=v.reshape(-1,3);m=np.array(o.matrix_world);P.append(v@m[:3,:3].T+m[:3,3])
P=np.concatenate(P);P=P[P[:,2]>.05];lo,hi=P.min(0),P.max(0);L=float(hi[1]-lo[1]);W=float(hi[0]-lo[0]);H=max(L,W*1.2)*1.04;w=W*1.08
wn=S.world.node_tree.nodes["Background"];wn.inputs[0].default_value=(.55,.6,.7,1);wn.inputs[1].default_value=.035
def area(x,y,z,sx,sy,e,rx=0,ry=0,c=(.86,.92,1)):
    l=D.lights.new("a","AREA");l.shape="RECTANGLE";l.size=sx;l.size_y=sy;l.energy=e;l.color=c;o=D.objects.new("a",l);S.collection.objects.link(o);o.location=(x,y,z);o.rotation_euler=(rx,ry,0);return o
cx,cy=(lo[0]+hi[0])/2,(lo[1]+hi[1])/2
import math
area(cx-3.2,cy,2.6,.5,L*1.3,150,0,-math.radians(52));area(cx+3.2,cy,2.6,.5,L*1.3,150,0,math.radians(52))      # a long rim light on each side
area(cx,cy-L*.5-2.2,2.4,W*1.6,.5,60,-math.radians(48) if 0 else math.radians(-48),0);area(cx,cy+L*.5+2.2,2.4,W*1.6,.5,60,math.radians(48),0)
area(cx,cy,4.6,W*1.5,L*1.3,16)
cam.data.type="ORTHO";cam.data.ortho_scale=H;cam.location=(cx,cy,8);cam.rotation_euler=(0,0,math.pi)
R=S.render;R.resolution_y=800;R.resolution_x=int(round(800*w/H));R.resolution_percentage=100;R.film_transparent=True;R.image_settings.file_format="OPEN_EXR";R.image_settings.color_mode="RGBA";S.cycles.device="CPU";S.cycles.samples=32;S.cycles.use_denoising=True;S.cycles.max_bounces=5
f=f"{HERE}out/{PRE}{KEY}.exr";R.filepath=f;bpy.ops.render.render(write_still=True);i=D.images.load(f);a=np.empty(i.size[0]*i.size[1]*4,"f");i.pixels.foreach_get(a);a=a.reshape(i.size[1],i.size[0],4)[::-1];os.remove(f)
c=a[...,:3]/np.maximum(a[...,3:],1e-3);t=c.max(2,keepdims=True);c=1-np.exp(-1.25*c);c=np.clip(c,0,1)**(1/2.2);np.savez_compressed(f[:-4]+".npz",rgba=(np.concatenate([c,np.clip(a[...,3:],0,1)],2)*255).round().astype("uint8"),size=np.array([L,W,H]));print("TOP",PRE+KEY,i.size[:],round(L,2),round(W,2),"mean",round(float(c.mean()),3),flush=True)
