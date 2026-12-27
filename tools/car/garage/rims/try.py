# try.py key style... : quick pictures of the wheels
import sys,os,json;n=sys.argv[1];ST=sys.argv[2:];sys.argv=["studio.py","none"];sys.path.insert(0,"/tmp/claude-0/s/462911085653/scratchpad/rims");PRE=os.environ.get("PRE","")
exec(compile(open("studio.py").read().split('if mode=="close":')[0],"studio.py","exec"));import wheel
c,fx,ms,dim,info=load(n);wheel.KEY=PRE+n;W=wheel.tidy(wheel.find());print("W",n,[(w["R"],w["rin"],w["steer"],w.get("guess")) for w in W],"removed",wheel.strip(W));S,bg,cam=scene(dim,3,10,560,300);bg.inputs[0].default_value=(1,1,1,1);bg.inputs[1].default_value=.8;old=[]
cam.data.lens=60;look(cam,(-4.6,-3.6,1.0),(0,-.1,.62),66)
for s in ST:
    for o in old: bpy.data.objects.remove(o)
    old=wheel.fit(s,W);S.render.filepath=f"/tmp/claude-0/s/462911085653/scratchpad/rims/t/{PRE}{n}_{s}.png";bpy.ops.render.render(write_still=True)
