import bpy,sys
for k in sys.argv[1:]:
    bpy.ops.wm.open_mainfile(filepath=f"bk/{k}.blend",use_scripts=False,load_ui=False);D=bpy.data
    for o in list(D.objects):
        if o.hide_render or o.name.startswith("WGT") or o.type in("LIGHT","CAMERA","ARMATURE") and o.type!="ARMATURE": D.objects.remove(o)
    vl=bpy.context.view_layer
    # copied parts (wheels): make them real, and drop the hidden originals
    em=[o for o in D.objects if o.type=="EMPTY" and o.instance_type=="COLLECTION" and o.instance_collection];src=set(q for o in em for q in o.instance_collection.objects)
    if em:
        import mathutils
        bpy.context.view_layer.update();new=[]
        for e in em:
            off=mathutils.Matrix.Translation(-e.instance_collection.instance_offset)
            for q in e.instance_collection.objects:
                if q.type not in("MESH","CURVE") or "ext" in q.name[:9] and "text" in q.name.lower(): continue
                M=e.matrix_world@off@q.matrix_world;n=q.copy();n.data=q.data.copy();n.parent=None
                for c_ in list(n.constraints): n.constraints.remove(c_)
                bpy.context.scene.collection.objects.link(n);n.matrix_world=M;n.name=f"inst_{e.name}_{q.name}";new.append(n)
        for q in src: D.objects.remove(q)
        print("INST",len(new),flush=True)
    for o in D.objects:
        try: o.hide_set(False);o.hide_viewport=False
        except Exception: pass
        for m in list(getattr(o,"modifiers",[])):
            if m.type=="SUBSURF": m.levels=min(m.render_levels,2 if len(o.data.polygons)<30000 else 1)
            m.show_viewport=m.show_render
    # flat colours only: node textures do not travel
    for m in D.materials:
        if not m.use_nodes: continue
        b=[n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED"];g=[n for n in m.node_tree.nodes if n.type=="BSDF_GLASS"]
        if not b:
            p=m.node_tree.nodes.new("ShaderNodeBsdfPrincipled");ou=[n for n in m.node_tree.nodes if n.type=="OUTPUT_MATERIAL"]
            c=m.diffuse_color[:]
            for n in m.node_tree.nodes:
                if n.type in("BSDF_GLASS","BSDF_GLOSSY","BSDF_DIFFUSE","EMISSION","BSDF_TRANSPARENT","BSDF_REFRACTION") : c=n.inputs[0].default_value[:];break
            p.inputs["Base Color"].default_value=c;p.inputs["Roughness"].default_value=.1
            if g: p.inputs["Alpha"].default_value=.3
            if ou: m.node_tree.links.new(p.outputs[0],ou[0].inputs[0])
    bpy.ops.export_scene.gltf(filepath=f"glb/{k}.glb",export_apply=True,export_yup=True,use_renderable=True,export_animations=False,export_image_format="JPEG")
    import os;print("CVT",k,os.path.getsize(f"glb/{k}.glb")//1000000,"MB",flush=True)
