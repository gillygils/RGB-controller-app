# where the car sits in its picture: top and bottom, 0-1 down
import sys,json
sys.argv=[sys.argv[0],"none"]+sys.argv[1:];ids=sys.argv[2:]
exec(open("studio.py").read().split('if mode=="close":')[0])
import numpy as np
from bpy_extras.object_utils import world_to_camera_view as W
for n in ids:
    c,fx,ms,dim,info=load(n);S,bg,cam=scene(dim,1,1,760,646)
    if n in("b1","mt07"): aim=Vector((0,-.03,.62));look(cam,aim+(Vector((-3.0,-2.35,.92))-aim),aim,60)
    else:
        k=dim[1]/4.15;aim=Vector((-.03,-.1,.62));look(cam,aim+(Vector((-4.35,-5.0,.98))-aim)*max(1,k*1.1)*fx.get('fz',1),aim,60)
    bpy.context.view_layer.update();v=[]
    for o in ms:
        m=len(o.data.vertices)
        if m<200: continue
        a=np.empty(m*3,"f");o.data.vertices.foreach_get("co",a);v.append(a.reshape(-1,3)[::max(1,m//400)])
    v=np.concatenate(v);y=[1-W(S,cam,Vector(p)).y for p in v];x=[W(S,cam,Vector(p)).x for p in v]
    print("ROOF",n,round(float(np.percentile(y,.4)),3),round(float(max(y)),3),round(min(x),3),round(max(x),3),flush=True)
