# golf.py hero|rear|row  (CARS=2..4 for row): the same measurement for the Mk4, whose pictures come from tools/car/render.py
import sys,os,time
view=sys.argv[1];C=os.environ.get("CARS","");os.chdir("/tmp/claude-0/s/462911085653/scratchpad/car")
src=open("/home/user/RGB-controller-app/tools/car/render.py").read();g=open("/tmp/claude-0/s/462911085653/scratchpad/paint/paint.py").read()
code=g[g.index("def GAIN"):g.index('if side=="front":')]
if not os.path.exists("car.glb"): os.symlink("8171332b39be45e896a7fdf3c3e66354.glb","car.glb")
src=src[:src.index('if mode=="test": shot(')]
sys.argv=["render.py",view,"full","760","420" if view=="row" else "646","16"];os.environ["ONLY"]="0"
HERE="/tmp/claude-0/s/462911085653/scratchpad/paint/";TMP=HERE+"tmp/";PRE="";side="front" if view=="hero" else "back" if view=="rear" else "front";os.makedirs(TMP,exist_ok=True)
def bsdf(m): return next((n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED"),None) if m and m.node_tree else None
exec(compile(src,"render.py","exec"));exec(code)
KS=sorted({*P,*E});top=max(KS)+1
def act(j):
    k=j-1
    for q,v in E.items():
        for nn,st in v: nn.outputs[0].default_value=st if q==k else 0
    on={id(o) for o in P.get(k,[])}
    for o,e in allp: o.hide_render=id(o) not in on
    for o in base: o.hide_render=j!=0
GAIN("golf" if view!="row" else "row"+C,dict(paint=["Paint2","Paint"]),top+1,act,base)
