"""The grove round the clearing: great trunks close together, a canopy of leaves overhead. The low sun comes in
from the left through the gaps between the trunks there (GAPS: the game's light shafts use the same ones) and lies
across the clearing in long golden shafts; a high sun through the holes in the canopy dapples everything. Seen by the
floor render only through its light; drawn in the look-dev render."""
import math

import bmesh
import bpy
from mathutils import Vector

import kit
from kit import CENTRE, _link, _mat, _node

EDGE_X = 60.0          # the treeline on the sun's side (left: -x)
CANOPY_Z = 46.0
# the gaps between the trunks on the left: (y from the centre, width), heights from the ground to GAP_TOP
GAPS = [(-30.0, 8.0), (-11.0, 9.0), (8.0, 8.5), (27.0, 9.0)]
GAP_TOP = 32.0
# where the low sun shines from, toward where (as suns() aims it)
SUN_FROM = (-100.0, 40.0, 44.0)
SUN_TO = (10.0, 0.0, 0.0)


def bark(name):
    return kit.wood(name, (0.2, 0.13, 0.07), (0.08, 0.05, 0.025))


def canopy_material(name):
    """Leaves overhead: solid where the noise is high, open sky between, so sunlight comes through in dapples."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    tc = _node(nt, 'ShaderNodeTexCoord')
    n = _node(nt, 'ShaderNodeTexNoise', Scale=0.22, Detail=8.0, Roughness=0.66)
    _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    mask = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.46, 'From Max': 0.5, 'To Min': 0.0, 'To Max': 1.0})
    _link(nt, n.outputs['Fac'], mask.inputs['Value'])
    leaf = _node(nt, 'ShaderNodeBsdfDiffuse')
    leaf.inputs['Color'].default_value = (0.08, 0.16, 0.03, 1)
    hole = _node(nt, 'ShaderNodeBsdfTransparent')
    mix = _node(nt, 'ShaderNodeMixShader')
    _link(nt, mask.outputs['Result'], mix.inputs['Fac'])
    _link(nt, hole.outputs['BSDF'], mix.inputs[1])
    _link(nt, leaf.outputs['BSDF'], mix.inputs[2])
    _link(nt, mix.outputs['Shader'], out.inputs['Surface'])
    return m


def _trunk(x, y, r, h, mat, name):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=r * 1.5, radius2=r, depth=h)
    ob = kit.mesh_object(name, bm, mat)
    ob.location = (x, y, h / 2)
    return ob


def build(show_to_camera=True):
    c = CENTRE
    mat = bark('TrunkBark')
    obs = []
    # the trunks: a ring round the clearing, close together, except the gaps on the left where the sun comes in
    rng = kit.RNG
    n = 34
    for i in range(n):
        a = math.tau * i / n
        # well outside the floor's area (its shadows under the high sun were black discs round the edge); the
        # left side is the straight treeline below, with the gaps
        x, y = math.cos(a) * 82.0, math.sin(a) * 76.0
        if x < -60.0:
            continue
        r = rng.uniform(2.2, 3.4)
        obs.append(_trunk(c.x + x, c.y + y, r, CANOPY_Z + 4, mat, f'Trunk{i}'))
    # on the left the trunks stand in a straight line, so the gaps between them are where GAPS says
    edges = sorted([gy - gw / 2 for gy, gw in GAPS] + [gy + gw / 2 for gy, gw in GAPS])
    walls = [(-70.0, edges[0])] + [(edges[i], edges[i + 1]) for i in range(1, len(edges) - 1, 2)] + [(edges[-1], 70.0)]
    for k, (y0, y1) in enumerate(walls):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        w = kit.mesh_object(f'TreeWall{k}', bm, mat)
        w.scale = (4.0, y1 - y0, CANOPY_Z + 4)
        w.location = (c.x - EDGE_X - 2.0, c.y + (y0 + y1) / 2, (CANOPY_Z + 4) / 2)
        obs.append(w)
    # above the gaps the boughs close in (the sun comes in under them, not over)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    lintel = kit.mesh_object('Boughs', bm, mat)
    lintel.scale = (4.0, 140.0, CANOPY_Z - GAP_TOP)
    lintel.location = (c.x - EDGE_X - 2.0, c.y, GAP_TOP + (CANOPY_Z - GAP_TOP) / 2)
    obs.append(lintel)
    # the canopy
    bm = bmesh.new()
    kit.rect_faces(bm, c.x - EDGE_X - 10, c.y - 80, c.x + EDGE_X + 10, c.y + 80, CANOPY_Z)
    obs.append(kit.mesh_object('Canopy', bm, canopy_material('Canopy')))
    if not show_to_camera:
        for ob in obs:
            ob.visible_camera = False
    return obs


def suns(low=12.0, high=3.2):
    """The low golden sun through the gaps, and a high one through the canopy (the dapples)."""
    c = CENTRE
    out = []
    for name, strength, col, frm, to, angle in (
        ('SunLow', low, (1.0, 0.82, 0.52), SUN_FROM, SUN_TO, 1.0),
        ('SunHigh', high, (1.0, 0.92, 0.72), (20.0, 30.0, 100.0), (0.0, 0.0, 0.0), 3.0),
    ):
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy = strength
        ld.color = col
        ld.angle = math.radians(angle)
        ob = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = (c.x + frm[0], c.y + frm[1], frm[2])
        kit.look_at(ob, (c.x + to[0], c.y + to[1], to[2]))
        out.append(ob)
    return out
