import json
p="conv/lamps.json";L=json.load(open(p));F=json.load(open("conv/fix.json"))
L["e39d"]["zm"]=.885;L["tacomad"].update(zm=1.2);L["char69"].update(zm=.848)
for k,z in dict(e31=-.05,e87=-.07,tt2=-.06,jetta6=-.05,bora=-.05,charger=-.07).items():
    if not L[k].get("tw"): L[k]["zm"]=round(L[k]["zm"]+z,3);L[k]["tw"]=1
F["gr86"]["loose"]=[[-.12,.12,1.7,2.3,.85,1.15],[-.12,.12,-2.3,-1.8,.5,.85]];F["lc80"]["mats"]["Chrome"]=[[.01,.01,.011],0,.12]
for k in("jzx90","ls400","gs300","is300"): F[k]["loose"]=[[-.36,.36,-2.7,-2.0,.3,.66],[-.36,.36,2.0,2.7,.65,1.02]]
json.dump(L,open(p,"w"));json.dump(F,open("conv/fix.json","w"))
