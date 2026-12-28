# room.py N spp W H : an empty showroom, seen the way every car is seen in its own picture, with places for N cars side by side.
# Prints for each place where the middle of the car stands in the picture (0-1) and how many pixels a metre is there.
import bpy,sys,math,json,numpy as np;from mathutils import Vector;from bpy_extras.object_utils import world_to_camera_view as wv
N,SPP,W,H=map(int,sys.argv[-4:]);bpy.ops.wm.read_factory_settings(use_empty=True);D=bpy.data;S=bpy.context.scene
def mat(n,c,ro,me=0,em=0,ec=(1,1,1)):
    m=D.materials.new(n);m.use_nodes=True;b=m.node_tree.nodes["Principled BSDF"];b.inputs["Base Color"].default_value=(*c,1);b.inputs["Roughness"].default_value=ro;b.inputs["Metallic"].default_value=me
    if em: b.inputs["Emission Color"].default_value=(*ec,1);b.inputs["Emission Strength"].default_value=em
    return m
def box(x0,x1,y0,y1,z0,z1,m):
    bpy.ops.mesh.primitive_cube_add(size=1,location=((x0+x1)/2,(y0+y1)/2,(z0+z1)/2));o=bpy.context.object;o.scale=(x1-x0,y1-y0,z1-z0);o.data.materials.append(m);return o
STEP={2:3.05,3:2.85,4:2.7}[N];DIST={2:11.5,3:13.5,4:15.5}[N];SPAN={2:7.3,3:9.4,4:11.6}[N]          # metres between cars, to the camera, and across the picture
xs=[(i-(N-1)/2)*STEP for i in range(N)];BACK=4.6;RIGHT=xs[-1]+4.4;LEFT=-15;TOP=4.0;F=.099
floor=mat("floor",(.10,.10,.105),.30);t=floor.node_tree;b=t.nodes["Principled BSDF"];nz=t.nodes.new("ShaderNodeTexNoise");nz.inputs["Scale"].default_value=1.4;nz.inputs["Detail"].default_value=6;r=t.nodes.new("ShaderNodeMapRange")
for k,v in (("From Min",.35),("From Max",.65),("To Min",.22),("To Max",.36)): r.inputs[k].default_value=v
t.links.new(nz.outputs[0],r.inputs["Value"]);t.links.new(r.outputs[0],b.inputs["Roughness"])
wall=mat("wall",(.055,.056,.062),.55);dark=mat("dark",(.02,.02,.022),.5);fin=mat("fin",(.075,.076,.082),.35,.4);tube=mat("tube",(0,0,0),1,0,7,(.86,.93,1));warm=mat("warm",(0,0,0),1,0,3.2,(.80,.90,1))
box(LEFT,RIGHT+.2,-20,BACK+.2,F-.2,F,floor);box(LEFT,RIGHT+.2,BACK,BACK+.2,F,TOP,wall);box(RIGHT,RIGHT+.2,-20,BACK,F,TOP,wall);box(LEFT,RIGHT+.2,-20,BACK+.2,TOP,TOP+.2,dark)
x=LEFT
while x<RIGHT-.2: box(x,x+.05,BACK-.07,BACK,F+.35,2.75,fin);x+=.24                       # upright slats along the back wall
y=BACK-.3
while y>-9: box(RIGHT-.07,RIGHT,y,y+.05,F+.35,2.75,fin);y-=.24
box(LEFT,RIGHT,BACK-.10,BACK-.02,2.86,2.90,warm);box(RIGHT-.10,RIGHT-.02,-9,BACK,2.86,2.90,warm)     # a line of light above them
box(LEFT,RIGHT,BACK-.09,BACK-.02,F+.10,F+.13,mat("low",(0,0,0),1,0,.8,(.80,.90,1)));box(RIGHT-.09,RIGHT-.02,-9,BACK,F+.10,F+.13,D.materials["low"])
for i,xc in enumerate(xs):                                                                # a frame of tubes over every car
    w,l=1.9,4.2
    for a,b_,c,d in ((xc-w/2,xc-w/2+.045,-l/2,l/2),(xc+w/2-.045,xc+w/2,-l/2,l/2),(xc-w/2,xc+w/2,-l/2,-l/2+.045),(xc-w/2,xc+w/2,l/2-.045,l/2)): box(a,b_,c,d,TOP-.32,TOP-.29,tube)
w_=D.worlds.new("w");S.world=w_;w_.use_nodes=True;w_.node_tree.nodes["Background"].inputs[1].default_value=0
cam=D.objects.new("c",D.cameras.new("c"));S.collection.objects.link(cam);S.camera=cam;aim=Vector((0,0,.62));v=Vector((-4.32,-4.9,.36));v=v/v.length;e=aim+v*DIST;cam.location=e;cam.rotation_euler=v.to_track_quat("Z","Y").to_euler();cam.data.lens=36*DIST/SPAN;cam.data.shift_y=.0
S.render.resolution_x,S.render.resolution_y=W,H;cam.data.shift_y=(H/W)*(.5-.30)-0.0;bpy.context.view_layer.update();P=[]
for xc in xs: a=wv(S,cam,Vector((xc,0,F)));P.append([round(a.x,4),round(1-a.y,4),round(cam.data.lens/36/a.z,4)])       # px per metre as a share of the width
print("PLACES",N,json.dumps(P),flush=True)
S.render.engine="CYCLES";S.cycles.device="CPU";S.cycles.samples=SPP;S.cycles.use_denoising=True;S.cycles.max_bounces=5;S.view_settings.view_transform="Standard";S.render.image_settings.file_format="OPEN_EXR";S.render.filepath=f"/tmp/claude-0/s/462911085653/scratchpad/crew/room{N}.exr";bpy.ops.render.render(write_still=True)
i=D.images.load(S.render.filepath);a=np.empty(W*H*4,"f");i.pixels.foreach_get(a);np.save(f"/tmp/claude-0/s/462911085653/scratchpad/crew/room{N}.npy",a.reshape(H,W,4)[::-1,:,:3].astype("f2"));json.dump(P,open(f"/tmp/claude-0/s/462911085653/scratchpad/crew/places{N}.json","w"))
