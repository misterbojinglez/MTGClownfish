"""Builds every prop of the hideout into its own collection and saves out/props.blend, for blender-to-web:

    blender -b --factory-startup -P props_blend.py                # out/props.blend
    blender -b --factory-startup -P props_blend.py -- platform    # out/platform.blend: the players' platforms
"""
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import kit  # noqa: E402
import props  # noqa: E402

WHICH = 'platform' if 'platform' in sys.argv else 'props'
kit.clear_scene()
M = props.materials()
for i, (name, build) in enumerate((props.PLATFORM if WHICH == 'platform' else props.BUILDERS).items()):
    c = bpy.data.collections.new(f'{i + 1:02d}_{name.lower()}')
    bpy.context.scene.collection.children.link(c)
    for ob in build(M):
        for u in list(ob.users_collection):
            u.objects.unlink(ob)
        c.objects.link(ob)
os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'out', f'{WHICH}.blend'))
