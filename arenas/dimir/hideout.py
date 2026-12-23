"""The hideout round the floor: the canopy of dead branches and rock over it, open in a few places, and the cold light
that falls through them. Only its light and shadow reach the floor render; the game's mist is lit by the same light (it
reads the lightmap back along SUN_FROM: client/src/scene/mist.ts), so its shafts stand on the pools drawn here."""
import math

import bpy
from mathutils import Vector

import kit
import props
from kit import CENTRE

# where the light comes from: over the far left, 38 degrees up (Blender x, y, z; the game's x, -z, y)
SUN_FROM = Vector((-0.63, 0.47, 0.62)).normalized()
CANOPY_Z = 44.0

# where the shafts land (x, y from the well's centre; across, along; how strong), and how far each is turned
POOLS = [
    (-27, 7, 4.2, 6.5, 1.0, 0.5), (-10.5, -9, 2.6, 5.0, 0.8, 0.8), (3, 5.5, 3.4, 6.5, 0.95, 0.6), (17, -5, 3.0, 6.0, 0.85, 0.7),
    (29, 12, 4.4, 6.0, 0.9, 0.4), (-20, 27, 5.0, 7.0, 0.8, 0.5), (12, 28, 3.6, 6.0, 0.7, 0.8), (-38, -16, 4.6, 7.5, 0.9, 0.6),
    (-3, -27, 3.8, 6.0, 0.7, 0.4), (34, -22, 5.0, 7.0, 0.8, 0.7), (-46, 22, 5.0, 7.0, 0.7, 0.5), (47, 3, 4.0, 7.0, 0.7, 0.6),
]


def canopy():
    """A lid over everything with ragged holes in it, each set back along the light from the pool it makes."""
    m = bpy.data.materials.new('Canopy')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    N = nt.nodes.new

    def math_(op, a, b=None, c=None):
        n = N('ShaderNodeMath')
        n.operation = op
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                nt.links.new(v, n.inputs[i])
        return n.outputs[0]

    geo = N('ShaderNodeNewGeometry')
    noise = N('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 0.35
    noise.inputs['Detail'].default_value = 5.0
    nt.links.new(geo.outputs['Position'], noise.inputs['Vector'])
    sep = N('ShaderNodeSeparateXYZ')
    nt.links.new(geo.outputs['Position'], sep.inputs['Vector'])
    back = SUN_FROM * (CANOPY_Z / SUN_FROM.z)
    total = None
    for (px, py, rx, ry, k, turn) in POOLS:
        dx = math_('SUBTRACT', sep.outputs['X'], px + back.x)
        dy = math_('SUBTRACT', sep.outputs['Y'], py + CENTRE.y + back.y)
        c, s = math.cos(turn), math.sin(turn)
        u = math_('DIVIDE', math_('ADD', math_('MULTIPLY', dx, c), math_('MULTIPLY', dy, s)), rx)
        v = math_('DIVIDE', math_('SUBTRACT', math_('MULTIPLY', dy, c), math_('MULTIPLY', dx, s)), ry)
        d = math_('SQRT', math_('ADD', math_('MULTIPLY', u, u), math_('MULTIPLY', v, v)))
        d = math_('ADD', d, math_('MULTIPLY', math_('SUBTRACT', noise.outputs['Fac'], 0.5), 1.5))
        mr = N('ShaderNodeMapRange')
        mr.interpolation_type = 'SMOOTHSTEP'
        mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = 1.0, 0.72
        mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = 0.0, k
        nt.links.new(d, mr.inputs['Value'])
        total = mr.outputs['Result'] if total is None else math_('MAXIMUM', total, mr.outputs['Result'])
    tr = N('ShaderNodeBsdfTransparent')
    comb = N('ShaderNodeCombineColor')
    for i in range(3):
        nt.links.new(total, comb.inputs[i])
    nt.links.new(comb.outputs['Color'], tr.inputs['Color'])
    out = N('ShaderNodeOutputMaterial')
    nt.links.new(tr.outputs['BSDF'], out.inputs['Surface'])
    import bmesh
    bm = bmesh.new()
    kit.rect_faces(bm, -170, -140, 140, 170, CANOPY_Z)
    ob = kit.mesh_object('Canopy', bm, m)
    ob.visible_volume_scatter = False
    ob.visible_camera = ob.visible_diffuse = ob.visible_glossy = False
    return ob


def branches(M, z=12.0, scale=2.0, shown=False):
    """Great dead trees leaning in from round the floor, their crowns between it and the light."""
    src = props.tree(M)[0]
    out = []
    for i, (x, y, r) in enumerate(((-52, 30, -2.0), (-58, -8, -1.4), (-40, 52, -2.6), (2, 60, 3.1), (46, 48, 2.5), (60, 6, 1.5), (54, -40, 0.9), (0, -58, 0.0), (-50, -46, -0.8), (-24, 58, 2.9))):
        ob = src.copy()
        bpy.context.scene.collection.objects.link(ob)
        ob.location = (x, y + CENTRE.y, z)
        ob.rotation_euler = (0, 0, r)
        ob.scale = [scale * (0.9 + 0.07 * (i % 4))] * 3
        ob.visible_camera = shown
        # (their shade only: the sky's light isn't taken by them)
        ob.visible_diffuse = False
        out.append(ob)
    bpy.data.objects.remove(src)
    return out


def light(strength=9.0, sky=0.5):
    ld = bpy.data.lights.new('Shafts', 'SUN')
    ld.energy = strength
    ld.color = (0.84, 0.94, 1.0)
    ld.angle = math.radians(1.6)
    ob = bpy.data.objects.new('Shafts', ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.rotation_euler = (-SUN_FROM).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('Mist')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.42, 0.55, 0.68, 1)
    bg.inputs['Strength'].default_value = sky
    # the sky only by the rays that find it (the canopy hides from those): its light reaches the floor evenly
    w.cycles.sampling_method = 'NONE'
