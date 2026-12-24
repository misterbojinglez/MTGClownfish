"""Builds every prop of the clearing into its own collection and saves out/props.blend, for blender-to-web; with
`-- look`, stands them side by side in out/props_look.png instead.

    blender -b --factory-startup -P props_blend.py [-- look]
"""
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import kit  # noqa: E402
import props  # noqa: E402

OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)
kit.clear_scene()
M = props.materials()
for i, (name, build) in enumerate(props.BUILDERS.items()):
    c = bpy.data.collections.new(f'{i + 1:02d}_{name.lower()}')
    bpy.context.scene.collection.children.link(c)
    for ob in build(M):
        for u in list(ob.users_collection):
            u.objects.unlink(ob)
        c.objects.link(ob)
        if 'look' in sys.argv:
            ob.location.x += (-9, 1.5, 7.5, 13, 18)[i]
if 'look' not in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'props.blend'))
    sys.exit(0)
import clearing  # noqa: E402
import bmesh  # noqa: E402
bm = bmesh.new()
kit.rect_faces(bm, -60, -60, 60, 60, 0)
kit.mesh_object('Ground', bm, kit.plain('Ground', (0.08, 0.065, 0.07), rough=0.9))
clearing.light(3.5, 0.5)
kit.use_cycles(48)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
bpy.context.scene.collection.objects.link(cam)
cam.data.lens = 50
cam.location = (2, -34, 27)
kit.look_at(cam, (2, 0, 1.5))
sc = bpy.context.scene
sc.camera = cam
sc.render.resolution_x, sc.render.resolution_y = 1500, 720
sc.render.filepath = os.path.join(OUT, 'props_look.png')
bpy.ops.render.render(write_still=True)
