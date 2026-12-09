"""The Boros fortress's floor: a training courtyard of pale sandstone flagstones, sandy yards in its corners with dry
grass along their edges, gold lines inlaid across it ending in rings and chalked sparring squares in the yards. At its
heart the raised dais: a rim of great curb stones, a band of red sandstone with gold shields at the four quarters,
a ring of runes, gear roundels and a gilded compass star, and in the middle the Legion's sunburst with its raised
fist. Red runners lead off it to the gate and to the parapet. Rendered straight down, it is the game's floor texture.

Coordinates as arenas/kit.py: Blender x across, y up the table (toward the gate), z up; the dais is centred on
kit.CENTRE, the table circle's centre."""
import importlib.util
import math
import os
import random

import bmesh
import bpy
from mathutils import Vector

import kit
from kit import CENTRE, _link, _mat, _node

# the dais (game units; the table circle is radius 9)
R_DAIS = 19.0          # outer edge of the curb
R_CURB_IN = 17.3
R_RED = (14.7, 16.95)  # the red band
R_RUNES = (11.4, 13.4)
R_ROUNDELS = 9.3
R_HUB = 4.85           # the gold ring round the sunburst
DAIS_H = 0.22          # the curb stands this high

# the plaza (flagstones) is a cross: a band across the courtyard and one down it; the yards fill the corners
PLAZA_HALF_Y = 16.0
PLAZA_HALF_X = 26.0
RUNNER_X = (1.9, 3.2)  # each red runner, either side of the centre line


def flagstones(name, base, alt, brick_w=4.2, row_h=2.1, mortar=(0.24, 0.2, 0.15), worn=0.3, squash=0.68):
    """Sandstone paving in running bond: each block its own shade between base and alt, darker and worn round its
    edges, a fine grain, a crack here and there, the joints sunk."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.78)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    # rows of slabs, every third row of narrower ones, so the bond doesn't read as a grid
    brick = _node(nt, 'ShaderNodeTexBrick', offset=0.55, offset_frequency=2, squash=squash, squash_frequency=3,
                  Scale=1.0, **{'Mortar Size': 0.035, 'Mortar Smooth': 0.6, 'Bias': 0.0, 'Brick Width': brick_w, 'Row Height': row_h})
    brick.inputs['Color1'].default_value = (*base, 1)
    brick.inputs['Color2'].default_value = (*alt, 1)
    brick.inputs['Mortar'].default_value = (*mortar, 1)
    grain = _node(nt, 'ShaderNodeTexNoise', Scale=2.6, Detail=10.0, Roughness=0.65)
    drift = _node(nt, 'ShaderNodeTexNoise', Scale=0.06, Detail=3.0)
    crack = _node(nt, 'ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE', Scale=0.7, Randomness=1.0)
    crackmask = _node(nt, 'ShaderNodeTexNoise', Scale=0.35, Detail=2.0)
    for n in (brick, grain, drift, crack, crackmask):
        _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    # mottled: weathering in soft patches over each slab, then a fine grain
    mottle = _node(nt, 'ShaderNodeTexNoise', Scale=0.7, Detail=5.0, Roughness=0.6)
    _link(nt, tc.outputs['Object'], mottle.inputs['Vector'])
    mo = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    mo.inputs['Factor'].default_value = 0.32
    _link(nt, brick.outputs['Color'], mo.inputs['A'])
    _link(nt, mottle.outputs['Color'], mo.inputs['B'])
    g = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    g.inputs['Factor'].default_value = 0.38
    _link(nt, mo.outputs[2], g.inputs['A'])
    _link(nt, grain.outputs['Color'], g.inputs['B'])
    # sun-bleached and dusty in drifts across the courtyard
    dr = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.35, 'From Max': 0.7, 'To Min': 0.88, 'To Max': 1.1})
    _link(nt, drift.outputs['Fac'], dr.inputs['Value'])
    dm = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    dm.inputs['Factor'].default_value = 1.0
    _link(nt, g.outputs[2], dm.inputs['A'])
    comb = _node(nt, 'ShaderNodeCombineColor')
    for i in range(3):
        _link(nt, dr.outputs['Result'], comb.inputs[i])
    _link(nt, comb.outputs['Color'], dm.inputs['B'])
    # cracks: thin dark lines where a slow field runs high, so only some stretches are cracked
    cl = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.0, 'From Max': 0.012, 'To Min': 1.0, 'To Max': 0.0})
    _link(nt, crack.outputs['Distance'], cl.inputs['Value'])
    cm = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.55, 'From Max': 0.68, 'To Min': 0.0, 'To Max': 0.7})
    _link(nt, crackmask.outputs['Fac'], cm.inputs['Value'])
    ck = _node(nt, 'ShaderNodeMath', operation='MULTIPLY')
    _link(nt, cl.outputs['Result'], ck.inputs[0])
    _link(nt, cm.outputs['Result'], ck.inputs[1])
    cmix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    _link(nt, ck.outputs[0], cmix.inputs['Factor'])
    _link(nt, dm.outputs[2], cmix.inputs['A'])
    cmix.inputs['B'].default_value = (*mortar, 1)
    # worn edges: a little darker just inside the joints
    edge = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.0, 'From Max': 1.0, 'To Min': 1.0, 'To Max': 1.0 - worn})
    _link(nt, brick.outputs['Fac'], edge.inputs['Value'])
    em = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    em.inputs['Factor'].default_value = 1.0
    _link(nt, cmix.outputs[2], em.inputs['A'])
    comb2 = _node(nt, 'ShaderNodeCombineColor')
    for i in range(3):
        _link(nt, edge.outputs['Result'], comb2.inputs[i])
    _link(nt, comb2.outputs['Color'], em.inputs['B'])
    _link(nt, em.outputs[2], bsdf.inputs['Base Color'])
    # relief: the joints sunk, the face pitted
    inv = _node(nt, 'ShaderNodeMath', operation='SUBTRACT')
    inv.inputs[0].default_value = 1.0
    _link(nt, brick.outputs['Fac'], inv.inputs[1])
    pit = _node(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    _link(nt, grain.outputs['Fac'], pit.inputs[0])
    pit.inputs[1].default_value = 0.18
    _link(nt, inv.outputs[0], pit.inputs[2])
    # each slab set a little higher or lower than its neighbours (its random shade doubles as its height)
    lum = _node(nt, 'ShaderNodeRGBToBW')
    _link(nt, brick.outputs['Color'], lum.inputs['Color'])
    tilt = _node(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    _link(nt, lum.outputs['Val'], tilt.inputs[0])
    tilt.inputs[1].default_value = 1.6
    _link(nt, pit.outputs[0], tilt.inputs[2])
    pit = tilt
    bump = _node(nt, 'ShaderNodeBump', Strength=0.85, Distance=0.1)
    _link(nt, pit.outputs[0], bump.inputs['Height'])
    _link(nt, bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def sand(name):
    """The yards: packed sand and dust, scuffed and raked by drill, browner in drifts, a few darker damp patches."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.95)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    big = _node(nt, 'ShaderNodeTexNoise', Scale=0.09, Detail=4.0)
    fine = _node(nt, 'ShaderNodeTexNoise', Scale=6.0, Detail=12.0, Roughness=0.7)
    scuff = _node(nt, 'ShaderNodeTexWave', wave_type='BANDS', bands_direction='Y', Scale=0.9, Distortion=9.0, Detail=3.0)
    for n in (big, fine, scuff):
        _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    ramp = _node(nt, 'ShaderNodeValToRGB')
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.25, (0.34, 0.24, 0.13, 1)
    els[1].position, els[1].color = 0.75, (0.54, 0.41, 0.25, 1)
    e = els.new(0.5)
    e.color = (0.46, 0.34, 0.2, 1)
    _link(nt, big.outputs['Fac'], ramp.inputs['Fac'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    mix.inputs['Factor'].default_value = 0.35
    _link(nt, ramp.outputs['Color'], mix.inputs['A'])
    _link(nt, fine.outputs['Color'], mix.inputs['B'])
    sc = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    sc.inputs['Factor'].default_value = 0.12
    _link(nt, mix.outputs[2], sc.inputs['A'])
    _link(nt, scuff.outputs['Color'], sc.inputs['B'])
    _link(nt, sc.outputs[2], bsdf.inputs['Base Color'])
    bp = _node(nt, 'ShaderNodeBump', Strength=0.6, Distance=0.05)
    _link(nt, fine.outputs['Fac'], bp.inputs['Height'])
    _link(nt, bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def chalk(name):
    """Chalk lines on the sand, scuffed by feet: white where they're fresh, worn through to sand in places."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=1.0)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    n = _node(nt, 'ShaderNodeTexNoise', Scale=1.6, Detail=6.0)
    _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    mr = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.35, 'From Max': 0.62, 'To Min': 0.15, 'To Max': 1.0})
    _link(nt, n.outputs['Fac'], mr.inputs['Value'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    _link(nt, mr.outputs['Result'], mix.inputs['Factor'])
    mix.inputs['A'].default_value = (0.48, 0.38, 0.25, 1)
    mix.inputs['B'].default_value = (0.86, 0.84, 0.78, 1)
    _link(nt, mix.outputs[2], bsdf.inputs['Base Color'])
    return m


def materials():
    return {
        'flag': flagstones('Flagstone', (0.57, 0.49, 0.37), (0.45, 0.39, 0.3)),
        'dais': flagstones('DaisStone', (0.62, 0.55, 0.44), (0.56, 0.49, 0.39), brick_w=4.4, row_h=2.2, worn=0.2),
        'path': flagstones('PathStone', (0.58, 0.5, 0.39), (0.5, 0.43, 0.33), brick_w=1.5, row_h=1.5, worn=0.3, squash=1.0),
        'curb': flagstones('CurbStone', (0.6, 0.53, 0.42), (0.54, 0.47, 0.37), brick_w=40.0, row_h=40.0, worn=0.0),
        'red': flagstones('RedStone', (0.4, 0.09, 0.06), (0.32, 0.07, 0.05), brick_w=40.0, row_h=40.0, mortar=(0.12, 0.04, 0.03), worn=0.0),
        'grout': kit.plain('Grout', (0.16, 0.13, 0.1), rough=0.9, noise_amt=0.3),
        'sand': sand('Sand'),
        'chalk': chalk('Chalk'),
        # satin rather than polished: under the noon sun polished gold mirrors it straight up into the camera
        'gold': kit.metal('Gold', (0.78, 0.52, 0.19), rough=0.56),
        'gold_dark': kit.metal('GoldAged', (0.52, 0.34, 0.12), rough=0.6),
    }


# ---- shapes ---------------------------------------------------------------------------------------------------------

def ring_segments(bm, centre, r0, r1, z, n, gap, a0=0.0, steps=6):
    """A ring cut into n blocks, a gap (in units of arc at r1) between each."""
    for i in range(n):
        g = gap / r1 * 0.5
        s0 = a0 + math.tau * i / n + g
        s1 = a0 + math.tau * (i + 1) / n - g
        inner, outer = [], []
        for k in range(steps + 1):
            a = s0 + (s1 - s0) * k / steps
            inner.append(bm.verts.new((centre.x + math.cos(a) * r0, centre.y + math.sin(a) * r0, z)))
            outer.append(bm.verts.new((centre.x + math.cos(a) * r1, centre.y + math.sin(a) * r1, z)))
        for k in range(steps):
            bm.faces.new((inner[k], outer[k], outer[k + 1], inner[k + 1]))


def solid_ring(name, mat, centre, r0, r1, h, n, gap, bevel=0.06):
    """Curb stones: a ring of blocks standing h high, edges bevelled to catch the sun."""
    bm = bmesh.new()
    ring_segments(bm, centre, r0, r1, 0.0, n, gap, steps=8)
    ob = kit.mesh_object(name, bm, mat)
    sol = ob.modifiers.new('h', 'SOLIDIFY')
    sol.thickness = h
    sol.offset = 1.0
    bev = ob.modifiers.new('b', 'BEVEL')
    bev.width = bevel
    bev.segments = 2
    bev.limit_method = 'ANGLE'
    return ob


def polygon(bm, pts, z):
    vs = [bm.verts.new((p[0], p[1], z)) for p in pts]
    bm.faces.new(vs)


def outline(bm, pts, width, z, closed=True):
    kit.stroke_faces(bm, list(pts) + ([pts[0], pts[1]] if closed else []), width, z)


def circle_pts(c, r, n=48, a0=0.0):
    return [(c[0] + math.cos(a0 + math.tau * i / n) * r, c[1] + math.sin(a0 + math.tau * i / n) * r) for i in range(n)]


def gear(bm_gold, bm_fill, bm_red, c, r, teeth=12, z=0.03):
    """A gear roundel: a toothed gold wheel, pale inside, a red boss in the middle and a gold ring round it."""
    kit.star_faces(bm_gold, Vector((c[0], c[1], 0)), teeth, r, r * 0.84, z)
    # the face and boss sit on top of the raised gold wheel (it's given 0.03 of height)
    kit.ring_faces(bm_fill, Vector((c[0], c[1], 0)), 0.0, r * 0.7, z + 0.034, segs=40)
    kit.ring_faces(bm_gold, Vector((c[0], c[1], 0)), r * 0.42, r * 0.52, z + 0.008, segs=40)
    kit.ring_faces(bm_red, Vector((c[0], c[1], 0)), 0.0, r * 0.3, z + 0.038, segs=32)


def kite(c, angle, r_in, r_out, half_w):
    """A compass point: from r_in (its base, half_w either side) out to a point at r_out. Returns its two halves."""
    d = Vector((math.cos(angle), math.sin(angle)))
    s = Vector((-d.y, d.x))
    base = Vector(c) + d * r_in
    tip = Vector(c) + d * r_out
    mid = Vector(c) + d * (r_in + (r_out - r_in) * 0.18)
    left = [tuple(base), tuple(mid + s * half_w), tuple(tip)]
    right = [tuple(base), tuple(tip), tuple(mid - s * half_w)]
    return left, right


def shield_pts(c, angle, w, h):
    """A shield plaque pointing toward the centre: flat top, sides, a point at the bottom (toward c's centre)."""
    d = Vector((math.cos(angle), math.sin(angle)))   # outward
    s = Vector((-d.y, d.x))
    top = Vector(c) + d * (h * 0.45)
    pts = [top + s * (w / 2), top - s * (w / 2), top - d * (h * 0.45) - s * (w / 2), Vector(c) - d * (h * 0.55), top - d * (h * 0.45) + s * (w / 2)]
    return [tuple(p) for p in pts]


def fist_shapes(c, size):
    """The Legion's raised fist, upright (fingers toward +y), as rounded rectangles in a unit box scaled by size:
    four fingers curled over, the thumb across them, the back of the hand and the wrist. Returns [[(x, y), ...]]."""
    def rrect(x0, y0, x1, y1, r, n=5):
        pts = []
        for (cx, cy, a0) in ((x1 - r, y1 - r, 0.0), (x0 + r, y1 - r, math.pi / 2), (x0 + r, y0 + r, math.pi), (x1 - r, y0 + r, 1.5 * math.pi)):
            for k in range(n + 1):
                a = a0 + (math.pi / 2) * k / n
                pts.append((c[0] + size * (cx + math.cos(a) * r), c[1] + size * (cy + math.sin(a) * r)))
        return pts
    shapes = []
    # the fingers, curled over side by side and touching, the knuckles rounded and staggered (the middle ones highest)
    for x0, top in ((-0.46, 0.44), (-0.23, 0.53), (0.0, 0.52), (0.23, 0.43)):
        shapes.append(rrect(x0, 0.06, x0 + 0.23, top, 0.11))
    # the back of the hand below them, the thumb laid across the lower fingers, the wrist and a cuff
    shapes.append(rrect(-0.46, -0.2, 0.46, 0.2, 0.12))
    shapes.append(rrect(-0.5, 0.0, 0.18, 0.2, 0.1))
    shapes.append(rrect(-0.28, -0.62, 0.3, -0.12, 0.08))
    shapes.append(rrect(-0.34, -0.64, 0.36, -0.5, 0.05))
    return shapes


def yard_outline(cx, cy, sx, sy, rng):
    """A corner yard: from the plaza's corner out to beyond the walls, its two inner edges ragged where the paving
    gives way to sand."""
    pts = []
    x0, y0 = cx + sx * PLAZA_HALF_X, cy + sy * PLAZA_HALF_Y
    far_x, far_y = sx * 70, cy + sy * 70
    # along the inner x edge (x = x0, from far_y back to y0), then along the inner y edge out to far_x
    n = 40
    for i in range(n + 1):
        y = far_y + (y0 - far_y) * i / n
        pts.append((x0 + sx * (rng.uniform(-0.6, 0.9) + 0.7 * math.sin(y * 0.7)), y))
    for i in range(1, n + 1):
        x = x0 + (far_x - x0) * i / n
        pts.append((x, y0 + sy * (rng.uniform(-0.6, 0.9) + 0.7 * math.sin(x * 0.6))))
    pts.append((far_x, far_y))
    if sx * sy < 0:
        pts.reverse()
    return pts


def _plants():
    """Selesnya's plant library (grass tufts, pebbles), loaded under its own name so it doesn't clash with this
    arena's modules."""
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'selesnya', 'plants.py')
    spec = importlib.util.spec_from_file_location('selesnya_plants', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def scatter(src, coll, count, where, size, size_var, rng, z=0.0):
    placed = tries = 0
    while placed < count and tries < count * 12:
        tries += 1
        x, y = rng.uniform(-60, 60), rng.uniform(-54, 56)
        if rng.random() > where(x, y):
            continue
        ob = bpy.data.objects.new(src.name, src.data)
        ob.location = (x, y, z)
        k = size * rng.uniform(1 - size_var, 1 + size_var)
        ob.scale = (k, k, k)
        ob.rotation_euler = (0, 0, rng.uniform(0, math.tau))
        coll.objects.link(ob)
        placed += 1
    return placed


# ---- the floor ------------------------------------------------------------------------------------------------------

def in_yard(x, y):
    return abs(x - CENTRE.x) > PLAZA_HALF_X + 1.0 and abs(y - CENTRE.y) > PLAZA_HALF_Y + 1.0


def build(M, rng=None, plants=True):
    rng = rng or random.Random(11)
    c = CENTRE
    obs = []
    # the courtyard's paving, wall to wall
    bm = bmesh.new()
    kit.rect_faces(bm, -90, -70, 90, 80, 0.0)
    obs.append(kit.mesh_object('Paving', bm, M['flag']))

    # the sand yards in the corners
    bm = bmesh.new()
    for sx in (-1, 1):
        for sy in (-1, 1):
            polygon(bm, yard_outline(c.x, c.y, sx, sy, rng), 0.004)
    obs.append(kit.mesh_object('Yards', bm, M['sand']))

    # the paths to the gate and to the parapet: small square setts between the red runners
    bm = bmesh.new()
    for sy in (-1, 1):
        y0, y1 = c.y + sy * (R_DAIS - 0.5), c.y + sy * 80
        kit.rect_faces(bm, c.x - RUNNER_X[0], min(y0, y1), c.x + RUNNER_X[0], max(y0, y1), 0.006)
    obs.append(kit.mesh_object('PathSetts', bm, M['path']))
    bm = bmesh.new()
    gold = bmesh.new()
    for sy in (-1, 1):
        y0, y1 = sorted((c.y + sy * (R_DAIS - 0.5), c.y + sy * 80))
        for sx in (-1, 1):
            a, b = sorted((c.x + sx * RUNNER_X[0], c.x + sx * RUNNER_X[1]))
            kit.rect_faces(bm, a, y0, b, y1, 0.007)
            for x in (a, b):
                kit.rect_faces(gold, x - 0.09, y0, x + 0.09, y1, 0.009)
    obs.append(kit.mesh_object('Runners', bm, M['red']))
    obs.append(kit.raised(kit.mesh_object('RunnerGold', gold, M['gold']), 0.03, 0.01))

    # gold lines inlaid across the plaza, each ending in a ring (the drill lines the Legion forms up on)
    lines = bmesh.new()
    nodes = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            # out from the dais along the cross band, to a ring by the wall
            y = c.y + sy * 6.0
            xa, xb = sorted((c.x + sx * (R_DAIS - 0.3), c.x + sx * 52.0))
            kit.rect_faces(lines, xa, y - 0.16, xb, y + 0.16, 0.012)
            nodes.append((c.x + sx * 52.7, y))
            # down the yard's edge and along it
            x = c.x + sx * 24.0
            ya, yb = sorted((y, c.y + sy * 27.0))
            kit.rect_faces(lines, x - 0.16, ya, x + 0.16, yb, 0.012)
            xa, xb = sorted((x, c.x + sx * 43.0))
            yy = c.y + sy * 27.0
            kit.rect_faces(lines, xa, yy - 0.16, xb, yy + 0.16, 0.012)
            nodes.append((c.x + sx * 43.7, yy))
            nodes.append((x, c.y + sy * 27.0))
    for (x, y) in nodes:
        kit.ring_faces(lines, Vector((x, y, 0)), 0.5, 0.82, 0.013, segs=32)
    obs.append(kit.raised(kit.mesh_object('DrillLines', lines, M['gold']), 0.03, 0.01))

    # chalked sparring squares in the yards, open on the side toward the plaza
    ch = bmesh.new()
    for sx in (-1, 1):
        for sy in (-1, 1):
            x0, x1 = c.x + sx * 31.0, c.x + sx * 47.0
            y0, y1 = c.y + sy * 21.0, c.y + sy * 37.0
            w = 0.32
            kit.stroke_faces(ch, [(x1, y0), (x1, y1), (x0, y1)], w, 0.008)
            kit.stroke_faces(ch, [(x0, y1), (x0, (y0 + y1) / 2 + sy * 3.0)], w, 0.008)
            kit.stroke_faces(ch, [(x1, y0), ((x0 + x1) / 2 + sx * 3.0, y0)], w, 0.008)
            # a centre mark
            kit.ring_faces(ch, Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0)), 1.1, 1.38, 0.008, segs=36)
    obs.append(kit.mesh_object('Chalk', ch, M['chalk']))

    # ---- the dais ----
    # under it all, the joints between its stones
    bm = bmesh.new()
    kit.ring_faces(bm, c, 0.0, R_DAIS, 0.012, segs=256)
    obs.append(kit.mesh_object('DaisGrout', bm, M['grout']))
    # the curb
    obs.append(solid_ring('Curb', M['curb'], c, R_CURB_IN, R_DAIS, DAIS_H, 44, 0.14))
    # the red band, its slabs, gold either side
    bm = bmesh.new()
    ring_segments(bm, c, R_RED[0], R_RED[1], 0.03, 36, 0.09, a0=math.pi / 36)
    obs.append(kit.mesh_object('RedBand', bm, M['red']))
    # the field inside: big pale slabs
    bm = bmesh.new()
    kit.ring_faces(bm, c, 0.0, R_RED[0] - 0.25, 0.028, segs=256)
    obs.append(kit.mesh_object('DaisField', bm, M['dais']))
    g = bmesh.new()
    for r in (R_CURB_IN - 0.18, R_RED[1] + 0.03, R_RED[0] - 0.08, R_RUNES[1], R_RUNES[0], R_HUB):
        kit.ring_faces(g, c, r - 0.11, r + 0.11, 0.036, segs=256)
    # spokes between the hub and the red band, past the rune ring
    for i in range(8):
        a = math.tau * i / 8
        d = Vector((math.cos(a), math.sin(a)))
        p0 = c.xy + d * (R_HUB + 0.1)
        p1 = c.xy + d * (R_RED[0] - 0.1)
        kit.stroke_faces(g, [tuple(p0), tuple(p1)], 0.2, 0.036)
    obs.append(kit.raised(kit.mesh_object('DaisGold', g, M['gold']), 0.035, 0.012))

    # the compass star: long points to the quarters, short ones between, each half gold and half aged gold
    sg, sd = bmesh.new(), bmesh.new()
    for i in range(8):
        a = math.tau * i / 8 + math.pi / 2
        long_pt = i % 2 == 0
        left, right = kite(c.xy, a, R_HUB + 0.15, R_RED[0] - 0.4 if long_pt else R_RUNES[0] - 0.35, 1.25 if long_pt else 0.85)
        polygon(sg, left, 0.04)
        polygon(sd, right, 0.04)
    obs.append(kit.raised(kit.mesh_object('StarGold', sg, M['gold']), 0.03, 0.01))
    obs.append(kit.raised(kit.mesh_object('StarAged', sd, M['gold_dark']), 0.03, 0.01))

    # runes round the band (engraved and gilded)
    rb = bmesh.new()
    kit.rune_band(rb, c, (R_RUNES[0] + R_RUNES[1]) / 2, 1.05, 0.042, random.Random(4), gap=0.45, width=0.12)
    obs.append(kit.raised(kit.mesh_object('Runes', rb, M['gold_dark']), 0.02, 0.0))

    # gear roundels between the star's points
    gg, gf, gr = bmesh.new(), bmesh.new(), bmesh.new()
    for i in range(8):
        a = math.tau * i / 8 + math.pi / 8
        gear(gg, gf, gr, (c.x + math.cos(a) * R_ROUNDELS, c.y + math.sin(a) * R_ROUNDELS), 1.15, teeth=12, z=0.05)
    # and smaller ones on the red band, either side of each shield
    for q in range(4):
        for side in (-1, 1):
            a = math.pi / 2 * q + side * 0.36
            r = (R_RED[0] + R_RED[1]) / 2
            gear(gg, gf, gr, (c.x + math.cos(a) * r, c.y + math.sin(a) * r), 0.72, teeth=10, z=0.05)
    obs.append(kit.raised(kit.mesh_object('Gears', gg, M['gold']), 0.03, 0.01))
    obs.append(kit.mesh_object('GearFaces', gf, M['dais']))
    obs.append(kit.mesh_object('GearBosses', gr, M['red']))

    # gold shields on the red band at the quarters
    sh = bmesh.new()
    sh_in = bmesh.new()
    for q in range(4):
        a = math.pi / 2 * q
        r = (R_RED[0] + R_RED[1]) / 2
        pc = (c.x + math.cos(a) * r, c.y + math.sin(a) * r)
        polygon(sh, shield_pts(pc, a, 2.5, 2.7), 0.055)
        polygon(sh_in, shield_pts(pc, a, 1.7, 1.9), 0.06)
    obs.append(kit.raised(kit.mesh_object('Shields', sh, M['gold']), 0.05, 0.02))
    obs.append(kit.raised(kit.mesh_object('ShieldFaces', sh_in, M['gold_dark']), 0.05, 0.0))

    # the hub: a pale disc, the red sunburst round it, its rays edged in gold, and the fist raised in the middle
    bm = bmesh.new()
    kit.ring_faces(bm, c, 0.0, R_HUB - 0.12, 0.046, segs=96)
    obs.append(kit.mesh_object('HubField', bm, M['dais']))
    sun_red, sun_gold = bmesh.new(), bmesh.new()
    n = 16
    rays = []
    for i in range(n * 2):
        a = math.pi / 2 + math.tau * i / (n * 2)
        r = (4.45 if (i // 2) % 2 == 0 else 3.75) if i % 2 == 0 else 2.75
        rays.append((c.x + math.cos(a) * r, c.y + math.sin(a) * r))
    mid = sun_red.verts.new((c.x, c.y, 0.05))
    vs = [sun_red.verts.new((x, y, 0.05)) for x, y in rays]
    for i in range(len(vs)):
        sun_red.faces.new((mid, vs[i], vs[(i + 1) % len(vs)]))
    outline(sun_gold, rays, 0.1, 0.054)
    kit.ring_faces(sun_gold, c, 2.5, 2.66, 0.054, segs=96)
    bm = bmesh.new()
    kit.ring_faces(bm, c, 0.0, 2.5, 0.056, segs=96)
    obs.append(kit.mesh_object('HubDisc', bm, M['dais']))
    obs.append(kit.mesh_object('Sunburst', sun_red, M['red']))
    obs.append(kit.raised(kit.mesh_object('SunGold', sun_gold, M['gold']), 0.03, 0.01))
    fr, fg = bmesh.new(), bmesh.new()
    for shape in fist_shapes((c.x, c.y + 0.25), 4.3):
        polygon(fr, shape, 0.06)
        outline(fg, shape, 0.09, 0.064)
    obs.append(kit.raised(kit.mesh_object('Fist', fr, M['red']), 0.04, 0.0))
    obs.append(kit.raised(kit.mesh_object('FistGold', fg, M['gold']), 0.05, 0.01))

    if plants:
        scatter_growth(M, rng)
    return obs


def scatter_growth(M, rng):
    """Dry grass along the yards' edges and thickest by the walls, a few pebbles over the sand, and grass in the
    joints of the paving where few feet go."""
    P = _plants()
    PM = {
        'grass': P.foliage('DryGrass', [(0.2, 0.22, 0.06), (0.34, 0.33, 0.1), (0.46, 0.4, 0.15), (0.3, 0.3, 0.08)], 0.35),
        'pebble': P.stone('Pebble', (0.52, 0.47, 0.4)),
    }
    tuft = P.grass_tuft(PM)
    tall = P.grass_tuft(PM, blades=16)
    peb = P.pebble(PM)
    for ob in (tuft, tall, peb):
        ob.location = (0, 0, -200)
    coll = bpy.data.collections.new('Growth')
    bpy.context.scene.collection.children.link(coll)
    c = CENTRE

    def by_walls(x, y):
        d = min(58 - abs(x - c.x), 52 - abs(y))
        return max(0.0, 1.0 - d / 9.0) if in_yard(x, y) else 0.0

    def yard_edge(x, y):
        if not in_yard(x, y):
            return 0.0
        d = min(abs(abs(x - c.x) - PLAZA_HALF_X), abs(abs(y - c.y) - PLAZA_HALF_Y))
        return max(0.0, 1.0 - d / 3.0) * 0.8

    def paving_cracks(x, y):
        if in_yard(x, y) or math.hypot(x - c.x, y - c.y) < R_DAIS + 1.5 or abs(x - c.x) < RUNNER_X[1] + 0.5:
            return 0.0
        return 0.05 if abs(x - c.x) > 40 or abs(y - c.y) > 30 else 0.012

    scatter(tall, coll, 900, by_walls, 1.0, 0.4, rng)
    scatter(tuft, coll, 700, yard_edge, 0.75, 0.35, rng)
    scatter(tuft, coll, 260, paving_cracks, 0.45, 0.3, rng)
    scatter(peb, coll, 500, lambda x, y: 0.5 if in_yard(x, y) else 0.0, 0.5, 0.5, rng, z=0.0)
