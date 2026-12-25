# front, side and back of a finished car drawn flat with a 10 cm grid, for picking marks
import sys,json
K=sys.argv[1:];sys.argv=[sys.argv[0],"none"];exec(open("studio.py").read().split('if mode=="close":')[0])
import numpy as np
for n in K:
    c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,1,4,10,10);D=bpy.data;cam.data.type="ORTHO";bg.inputs[1].default_value=1
    S.cycles.samples=3
    for m in D.materials:
        b=bsdf(m)
        if not b: continue
        s_=b.inputs["Base Color"]
        if m.name in info["paint"]:
            [m.node_tree.links.remove(l) for l in list(s_.links)];s_.default_value=(.45,.47,.5,1);b.inputs["Metallic"].default_value=0
        elif not s_.links: c_=s_.default_value;s_.default_value=(min(1,c_[0]*2.2+.03),min(1,c_[1]*2.2+.03),min(1,c_[2]*2.2+.03),1)
    bg.inputs[1].default_value=1.6
    for x_ in (-6,6):
        for y_ in (-8,8):
            l_=D.lights.new("a","AREA");l_.size=4;l_.energy=900;o_=D.objects.new("a",l_);o_.location=(x_,y_,4);o_.rotation_euler=Vector((x_,y_,3)).to_track_quat("Z","Y").to_euler();S.collection.objects.link(o_)
    for tag,loc,sc,w,h in (("f",(0,-9,.85),2.4,900,637),("s",(-9,0,.85),5.4,1200,384),("r",(0,9,.85),2.4,900,637)):
        cam.location=loc;cam.rotation_euler=(Vector((0,0,.85))-Vector(loc)).to_track_quat("-Z","Y").to_euler();cam.data.ortho_scale=sc;S.render.resolution_x=w;S.render.resolution_y=h;S.render.filepath=f"{os.getcwd()}/ort/{n}_{tag}.png";bpy.ops.render.render(write_still=True)
