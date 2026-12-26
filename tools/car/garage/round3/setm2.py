import json
F=json.load(open("fix.json"));L=json.load(open("lamps.json"))
N=dict(GL=[[.012,.013,.015],0,.04],TY=[[.013,.013,.014],0,.8],CH=[[.33,.33,.35],.9,.25],RM=[[.34,.35,.38],.85,.22],HL=[[.35,.36,.4],.1,.05,.35],TL=[[.22,.006,.006],.1,.12],BK=[[.012,.012,.013],0,.4],DI=[[.02,.02,.021],0,.7],LC=[[.5,.51,.54],.85,.15],ME=[[.16,.16,.17],.8,.35],OR=[[.45,.14,.01],.1,.15],RD=[[.3,.012,.01],.1,.3],WL=[[.3,.29,.28],.1,.12])
def m(k,thin=(),split=(),**g):
    F[k]["mats"]={x:N[p] for p,l in g.items() for x in l};F[k]["thin"]=list(thin);F[k]["split"]=list(split)
M=lambda *a:["Material.%03d"%i for i in a]
F["a4s"]["nomat"]={"plane.020":"body","plane.023":"body","*":"nomat"}
m("a4s",thin=["glass.002"],ME=["nomat"],BK=M(2)+["black"],RM=["ChromeMatte"],GL=["glass.001"],CH=["chrome"],TL=["Tailight","Material"],LC=["light"],RD=M(5))
F["a4av"]["aspaint"]=["Lack"]
m("a4av",thin=["Glass_front"],split=["Glass_front","Glass"],BK=["Plastic","Plastic.001"],RM=["Rim"],GL=["Glass_front.001","Glass_front_R"],TY=["Tire"],DI=["stoff_gray","Stoff","Stoff.001","Leder","Leder.001","Leder.002","Plastic_Hell"],ME=["Breake","Break"],CH=["Chrome","Chrome.001"],TL=["Glass_R"],OR=["Glass"],LC=["Emit_white","Glas_Blue"])
m("s5sb",thin=M(4),split=M(4),DI=["nomat","skora"],BK=M(3,27,21,28,26,13,5),TY=M(1),GL=M(22),CH=["Material","Plastik Srebrny"],ME=M(6,14,15,17),RM=M(30),TL=["Material.004_R"]+M(19,20),RD=M(16),LC=M(11,29,2,9,8,10))
m("e92",thin=["lights_cover"],GL=["glass"],CH=["Chrome"],RM=["RIm","logo_black","logo_silver","logo_white","logo_blue"],BK=["light_blocker","brake pad"],ME=["brake disc"],TL=["red glass","taillights"],LC=["lights"],DI=["interior"])
m("b1m",thin=["HeadlightGlass"],GL=["Glass"],ME=["HeadlightMatte"],RM=["ChromeMatte"],TL=["Tailight"],CH=["Chrome"],LC=["HeadlightChrome","HeadLightAngelEye","HeadLightGlass"],RD=["Material"])
m("prel",thin=["glass_clear_transparent"],GL=["glass_windows"],TY=["tire"],RM=["rims_shader","rim_logo"],TL=["glass_clear_red","tail_lights_cover_red_bump"],ME=["brake_disc"])
F["focus"]["drop"]+=["text.001","text.002"]
m("focus",thin=["glass"],RM=["chrome_matte"],CH=["chrome"],ME=["chrome_dark"],TL=["glass_red"],BK=["white"],OR=["yellow_chrome"])
pm=[l.split()[1] for l in open("out/prel.mt") if l.startswith("M tail_lights_cover")]
L.update(a4s=dict(boxes=[[.40,.78,.87,1.06]],mats=["Tailight","Material"]),a4av=dict(boxes=[[.36,.88,.86,1.12]],mats=["Glass_R"]),s5sb=dict(boxes=[[.36,.83,.85,1.02]],mats=["Material.004_R","Material.019","Material.020"]),e92=dict(boxes=[[.38,.80,.81,.98]],mats=["red glass","taillights"]),b1m=dict(boxes=[[.38,.80,.88,1.02]],mats=["Tailight"]),prel=dict(boxes=[[.32,.82,.78,.94]],mats=["glass_clear_red"]+pm),focus=dict(boxes=[[.48,.86,.88,1.30]],mats=["glass_red"]))
json.dump(F,open("fix.json","w"));json.dump(L,open("lamps.json","w"));print(pm)
F["a4av"].pop("flipy",None);F["a4av"].update(wheel=["a5b8",["rim.000","tyre.001","brakedisc.001"],"tire.001","newwheel",[4.02,6.04,-.805,2.86]],move=[[["newwheel.0","newwheel.1","newwheel.2"],[0,-12.37,0],1]],mirror=1,drop=["earth","nr_schild","@tire","tire.002","tire.003","tire_2","felge","screew","save_breake","@break","break.001","break.002","break.003"]);F["a4av"]["mats"].update({"tyre":N["TY"],"metal":N["RM"]})
F["focus"]["objmat"]={"windows":"tinted"};F["focus"]["mats"]["tinted"]=N["GL"]
L["a4av"]["boxes"]=[[.36,.88,.86,1.05]];L["a4av"]["zm"]=.965
json.dump(F,open("fix.json","w"));json.dump(L,open("lamps.json","w"))
