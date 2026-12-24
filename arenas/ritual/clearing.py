"""The light in the clearing at dusk: what's left of it cold and violet, low from the far left, so everything carved
stands out; the forest's shade coming in from all round. The candles' light is the game's (they stand round the mats,
wherever those are). Mirrored in the game by Stage.setEnvironment's key light."""
import math

import bpy
from mathutils import Vector

# where the light comes from (Blender x, y, z; the game's x, -z, y)
SUN_FROM = Vector((-0.58, 0.5, 0.64)).normalized()


def light(strength=2.6, sky=0.36):
    ld = bpy.data.lights.new('Dusk', 'SUN')
    ld.energy = strength
    ld.color = (0.9, 0.88, 1.0)
    ld.angle = math.radians(9)
    ob = bpy.data.objects.new('Dusk', ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.rotation_euler = (-SUN_FROM).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('Dusk')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.5, 0.44, 0.72, 1)
    bg.inputs['Strength'].default_value = sky
