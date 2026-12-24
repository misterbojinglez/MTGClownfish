"""The light in the clearing, for the floor's maps: the moon, low from the far left, so everything carved stands out; and
an even sky to find the hollows by. The light itself (the moon's colour, the candles, the magic) is the game's:
environments.ts RITUAL_MAIN, and Stage.setEnvironment's key light, which stands where this moon does."""
import math

import bpy
from mathutils import Vector

# where the light comes from (Blender x, y, z; the game's x, -z, y)
SUN_FROM = Vector((-0.58, 0.5, 0.64)).normalized()


def _world(strength):
    w = bpy.data.worlds.new('Sky')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (1, 1, 1, 1)
    bg.inputs['Strength'].default_value = strength


def sky():
    _world(1.0)


def moon():
    """So that flat ground in the open comes out a middling grey, with room above for what faces it."""
    ld = bpy.data.lights.new('Moon', 'SUN')
    ld.energy = 0.62 * math.pi / 0.8 / SUN_FROM.z
    ld.angle = math.radians(2.2)
    ob = bpy.data.objects.new('Moon', ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.rotation_euler = (-SUN_FROM).to_track_quat('-Z', 'Y').to_euler()
    _world(0.0)
