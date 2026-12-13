import bpy
from mathutils import Quaternion, Vector

# Import the aircraft GLB (source-frame geometry with node transforms applied)
try:
    bpy.ops.import_scene.gltf(filepath='assets/c172/c172-common.glb')
    print("IMPORT_OK objects=%d" % len(bpy.data.objects))
except Exception as e:
    print("IMPORT_FAIL", e)
    raise

scene = bpy.context.scene

# Loader applies root orientation quaternion (-0.5,-0.5,-0.5,0.5) = e_x->e_z, e_y->e_x, e_z->e_y
# Parent all imported objects to a rotated empty to replicate loader orientation.
root = bpy.data.objects.new("SceneRoot", None)
scene.collection.objects.link(root)
root.rotation_mode = 'QUATERNION'
root.rotation_quaternion = Quaternion((-0.5, -0.5, -0.5, 0.5))  # (x,y,z,w)

imported = [o for o in scene.collection.objects if o.type == 'MESH']
for o in imported:
    o.parent = root

# Cockpit camera anchor in oriented frame, looking -Z (oriented forward)
anchor = Vector((-0.239, 0.125, -0.203))
cam_data = bpy.data.cameras.new("cockpit_cam")
cam = bpy.data.objects.new("cockpit_cam", cam_data)
scene.collection.objects.link(cam)
cam.location = anchor
cam.rotation_euler = (0, 0, 0)  # Blender camera looks along -Z by default
scene.camera = cam

# Lighting to make meshes visible (cockpit interior lighting)
world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs[0].default_value = (0.3, 0.3, 0.4, 1.0)
    bg.inputs[1].default_value = 1.0

sun_data = bpy.data.lights.new("Sun", 'SUN')
sun_data.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_data)
scene.collection.objects.link(sun)
sun.rotation_euler = (0.3, 0.2, 0.5)

scene.render.resolution_x = 640
scene.render.resolution_y = 400
scene.render.filepath = os.path.abspath('cockpit_render.png')
scene.render.image_settings.file_format = 'PNG'

import os
bpy.ops.render.render(write_still=True)
print("RENDER_DONE", scene.render.filepath)