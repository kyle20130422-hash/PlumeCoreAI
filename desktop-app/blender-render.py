import bpy
import json
import math
import os
import sys
from mathutils import Vector

def args_after_separator():
    values = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    result = {}
    key = None
    for value in values:
        if value.startswith("--"):
            key = value[2:]
            result[key] = ""
        elif key:
            result[key] = value
            key = None
    return result

def rgba(hex_color):
    value = str(hex_color).lstrip("#")
    return tuple(int(value[i:i+2], 16) / 255.0 for i in (0, 2, 4)) + (1.0,)

def set_vector(target, values, scale=1.0):
    return tuple(float(value) * scale for value in values)

def create_material(spec):
    material = bpy.data.materials.new(name="PCA_" + spec["name"][:48])
    material.diffuse_color = rgba(spec["material"]["color"])
    material.use_nodes = True
    principled = material.node_tree.nodes.get("Principled BSDF")
    if principled:
        principled.inputs["Base Color"].default_value = rgba(spec["material"]["color"])
        principled.inputs["Metallic"].default_value = spec["material"]["metallic"]
        principled.inputs["Roughness"].default_value = spec["material"]["roughness"]
        if spec["material"]["emission"] > 0:
            principled.inputs["Emission Color"].default_value = rgba(spec["material"]["color"])
            principled.inputs["Emission Strength"].default_value = spec["material"]["emission"]
    return material

def create_object(item):
    kind = item["type"]
    location = item["location"]
    if kind == "cube":
        bpy.ops.mesh.primitive_cube_add(size=2, location=location)
    elif kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, location=location)
    elif kind == "ico_sphere":
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1, location=location)
    elif kind == "cylinder":
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1, depth=2, location=location)
    elif kind == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=1, radius2=0.05, depth=2, location=location)
    elif kind == "torus":
        bpy.ops.mesh.primitive_torus_add(major_segments=64, minor_segments=16, location=location)
    elif kind == "plane":
        bpy.ops.mesh.primitive_plane_add(size=2, location=location)
    elif kind == "monkey":
        bpy.ops.mesh.primitive_monkey_add(location=location)
    elif kind == "text":
        curve = bpy.data.curves.new(name=item["name"], type="FONT")
        curve.body = item["text"]
        curve.extrude = 0.06
        curve.bevel_depth = item["bevel"]
        obj = bpy.data.objects.new(item["name"], curve)
        bpy.context.collection.objects.link(obj)
        obj.location = location
    else:
        raise RuntimeError("Unsupported scene object type")
    obj = bpy.context.object if kind != "text" else obj
    obj.name = item["name"]
    obj.rotation_euler = set_vector(item["rotation"], math.pi / 180.0)
    obj.scale = item["scale"]
    if item["bevel"] > 0 and kind not in ("text", "plane"):
        modifier = obj.modifiers.new(name="SoftEdges", type="BEVEL")
        modifier.width = item["bevel"]
        modifier.segments = 3
        obj.modifiers.new(name="WeightedNormals", type="WEIGHTED_NORMAL")
    obj.data.materials.append(create_material(item))
    for keyframe in item["keyframes"]:
        frame = keyframe["frame"]
        if "location" in keyframe:
            obj.location = keyframe["location"]
            obj.keyframe_insert(data_path="location", frame=frame)
        if "rotation" in keyframe:
            obj.rotation_euler = set_vector(keyframe["rotation"], math.pi / 180.0)
            obj.keyframe_insert(data_path="rotation_euler", frame=frame)
        if "scale" in keyframe:
            obj.scale = keyframe["scale"]
            obj.keyframe_insert(data_path="scale", frame=frame)
    return obj

def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

def progress(scene):
    total = max(1, scene.frame_end - scene.frame_start + 1)
    current = scene.frame_current - scene.frame_start + 1
    print("PCA_PROGRESS:%d/%d" % (current, total), flush=True)

def main():
    args = args_after_separator()
    spec_path = args.get("spec")
    output_path = args.get("output")
    project_path = args.get("project")
    if not spec_path or not output_path or not project_path:
        raise RuntimeError("Missing renderer arguments")
    with open(spec_path, "r", encoding="utf-8") as handle:
        spec = json.load(handle)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    scene.render.engine = spec.get("engine", "BLENDER_WORKBENCH")
    if scene.render.engine == "BLENDER_WORKBENCH":
        shading = scene.display.shading
        shading.type = "SOLID"
        shading.light = "STUDIO"
        shading.color_type = "MATERIAL"
        shading.background_type = "WORLD"
        shading.show_shadows = False
        shading.show_cavity = False
        shading.show_specular_highlight = False
    else:
        scene.eevee.taa_render_samples = spec["samples"]
    scene.render.resolution_x = spec["width"]
    scene.render.resolution_y = spec["height"]
    scene.render.resolution_percentage = 100
    scene.render.threads_mode = "FIXED"
    scene.render.threads = int(spec["threads"])
    scene.render.fps = spec["fps"]
    scene.frame_start = spec["frameStart"]
    scene.frame_end = spec["frameEnd"]
    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("PCA_World")
        scene.world = world
    world.use_nodes = True
    background_node = world.node_tree.nodes.get("Background")
    if background_node:
        background_node.inputs["Color"].default_value = rgba(spec["background"])
        background_node.inputs["Strength"].default_value = 0.45
    world.color = rgba(spec["background"])[:3]
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.audio_codec = "NONE"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.filepath = output_path

    camera_data = bpy.data.cameras.new("PCA_Camera")
    camera = bpy.data.objects.new("PCA_Camera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = spec["camera"]["location"]
    camera.data.lens = spec["camera"]["lens"]
    look_at(camera, spec["camera"]["target"])
    scene.camera = camera

    for light_spec in spec["lights"]:
        data = bpy.data.lights.new(name="PCA_" + light_spec["type"], type=light_spec["type"])
        data.energy = light_spec["power"]
        data.color = rgba(light_spec["color"])[:3]
        if light_spec["type"] == "AREA":
            data.shape = "DISK"
            data.size = light_spec["size"]
        obj = bpy.data.objects.new(data.name, data)
        scene.collection.objects.link(obj)
        obj.location = light_spec["location"]
        obj.rotation_euler = set_vector(light_spec["rotation"], math.pi / 180.0)

    for item in spec["objects"]:
        create_object(item)

    scene.frame_set(scene.frame_start)
    scene.render.filepath = output_path
    scene.render.use_file_extension = True
    scene.render.image_settings.color_mode = "RGB"
    scene.frame_change_post.append(progress)
    bpy.ops.wm.save_as_mainfile(filepath=project_path)
    bpy.ops.render.render(animation=True)
    print("PCA_RENDER_COMPLETE", flush=True)

if __name__ == "__main__":
    main()
