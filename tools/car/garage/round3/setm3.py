import json
src=open("setm2.py").read();exec(src[:src.index('F["a4s"]["nomat"]')])
SI=[[.20,.205,.215],.35,.3]
m("fiesta",thin=["optica_cristal"],DI=["Material"],BK=["parante"],GL=["polarizado"],TY=["CUBIERTA","CUBIERTA_LOGO"],RM=["llanta","llanta.001","llanta_logo"],LC=["optica_pulido","optica_rayas","optica_rugoso","optica_luz_blanca","antiniebla_cristal","led_antiniebla","optica_luz_roja"],ME=["optica_mix","freno_disco","nomat"],OR=["luz_espejo","optica_giro"],TL=["LUZ_TRASERA","luz_posicion_trasero"],CH=["escape"])
F["cobalt"]["aspaint"]=["side meerors"];F["cobalt"]["cut"]=[[-9,9,-9,9,-9,9,["badge"]]]
m("cobalt",thin=["glass"],split=[["glass",-1.3]],DI=["Material.001"],BK=["undercar"],GL=["glass_R"],TY=["tire.001"],RM=["rim"],LC=["head lamps.001","xenon"],TL=["tail lights"],OR=["head lamps orange","signal"],CH=["mirror"])
F["jcw"]["objmat"]={"windows":"tinted"}
m("jcw",thin=["Glass"],GL=["tinted"],BK=["Black Diffuse","Mesh"],CH=["Chrome"],DI=["Brown","Brown Darker","Diffuse White","Light Gray","Gray","Off White"],TY=["Tyre"],RM=["Grey Diffuse"],TL=["Glossy Red.01","Red Light"],LC=["Light"])
F["jcw"]["mats"].update({"Black Glossy":[[.012,.012,.013],0,.12],"Body 2":SI,"Body Color 2":SI})
F["camry"]["cut"]=[[-9,9,-9,9,-9,9,["Material.003"]]]
m("camry",thin=["glass.001"],TY=["opoma ","opona2"],RM=["felga"],ME=["sruba'"],GL=["Material.005"],DI=["interior","interior.001","interior.002"],LC=["Material.002","Material.001","Material.007"],TL=["rear lamp glass"],WL=["aaaa"],CH=["Material.010","Material.011","Chrome"],BK=["Material.012","Material.004"])
L.update(fiesta=dict(boxes=[[.42,.73,.90,1.32]],mats=["LUZ_TRASERA"]),cobalt=dict(boxes=[[.28,.495,.86,1.10],[.495,.75,.86,1.12]],mats=["tail lights"]),jcw=dict(boxes=[[.50,.80,.68,1.02]],mats=["Glossy Red.01","Red Light"]),camry=dict(boxes=[[.30,.80,.74,.89]],mats=["rear lamp glass"]))
json.dump(F,open("fix.json","w"));json.dump(L,open("lamps.json","w"))
F["jcw"]["fz"]=1.06;json.dump(F,open("fix.json","w"))
