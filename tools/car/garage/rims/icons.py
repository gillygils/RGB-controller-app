# a small picture of each style, for the picker
import bpy,math,sys
from mathutils import Vector
import wheel
D=bpy.data;bpy.ops.wm.read_factory_settings(use_empty=True);S=bpy.context.scene
with D.libraries.load(wheel.LIB) as (a,b): b.objects=list(a.objects)
O={o.name:o for o in b.objects}
bpy.ops.mesh.primitive_torus_add(major_radius=1.17,minor_radius=.19,major_segments=96,minor_segments=24,rotation=(0,math.pi/2,0),location=(.12,0,0));t=bpy.context.object;t.scale=(1,1,1.6);m=D.materials.new("t");m.use_nodes=True;q=m.node_tree.nodes["Principled BSDF"];q.inputs["Base Color"].default_value=(.02,.02,.021,1);q.inputs["Roughness"].default_value=.7;t.data.materials.append(m);bpy.ops.object.shade_smooth()
w=D.worlds.new("w");S.world=w;w.use_nodes=True;w.node_tree.nodes["Background"].inputs[0].default_value=(.5,.55,.65,1);w.node_tree.nodes["Background"].inputs[1].default_value=.35
def area(loc,p,s):
    l=D.lights.new("a","AREA");l.energy=p;l.size=s;o=D.objects.new("a",l);o.location=loc;o.rotation_euler=Vector(loc).to_track_quat("Z","Y").to_euler();S.collection.objects.link(o)
area((-5,-3,4),420,2.5);area((-4,4,1),160,3);area((-3,0,-4),60,3)
cam=D.objects.new("c",D.cameras.new("c"));S.collection.objects.link(cam);S.camera=cam;cam.data.lens=85;v=Vector((-1,-.42,.12)).normalized();cam.location=v*9.2;cam.rotation_euler=v.to_track_quat("Z","Y").to_euler()
S.render.engine="CYCLES";S.cycles.samples=48;S.cycles.use_denoising=True;S.render.threads_mode="FIXED";S.render.threads=1;S.render.resolution_x=S.render.resolution_y=168;S.render.film_transparent=True;S.view_settings.view_transform="Standard";S.render.image_settings.color_mode="RGBA"
for k,o in O.items():
    if not k.startswith("rim_"): continue
    S.collection.objects.link(o);S.render.filepath=f"/tmp/claude-0/s/462911085653/scratchpad/rims/ic/{k[4:]}.png";bpy.ops.render.render(write_still=True);S.collection.objects.unlink(o)
