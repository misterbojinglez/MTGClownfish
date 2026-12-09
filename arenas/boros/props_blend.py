"""Builds the fortress's props into out/props.blend, one collection per prop (the sections web.json names), each at
the origin standing on the ground, for blender-to-web's build_web_glb.py to cut down, bake and export.

    blender -b --factory-startup -P props_blend.py
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# the kit shared by every arena
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import kit  # noqa: E402
import props  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
COLLECTIONS = {'Statue': '10_statue', 'Brazier': '20_brazier', 'WeaponRack': '30_weapon_rack', 'Dummy': '40_dummy', 'Target': '50_target', 'Barrels': '60_barrels', 'Crates': '70_crates', 'Banner': '80_banner'}

kit.clear_scene()
M = props.materials()
for name, fn in props.BUILDERS.items():
    col = bpy.data.collections.new(COLLECTIONS[name])
    bpy.context.scene.collection.children.link(col)
    for ob in fn(M):
        for c in list(ob.users_collection):
            c.objects.unlink(ob)
        col.objects.link(ob)
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'props.blend'))
print('saved', os.path.join(OUT, 'props.blend'))
