"""The Selesnya enclave's floor: a forest clearing of moss and grass, and in it a plaza of pale flagstones. At its heart
a tree of life inlaid in gold, its branches spreading above a glowing sun and its roots below, ending in a spiral;
round it a band of glowing runes on smooth stone, a ring of moss starred with flowers, and living roots winding
round the whole of it. Flagstone paths run off up and down the clearing. Rendered straight down, it is the game's
floor texture."""
import math

import bmesh
import bpy
from mathutils import Vector

import kit
from kit import CENTRE, _link, _mat, _node

R_INNER = 16.6        # the tree's disc
R_RUNES = (17.4, 19.4)
R_MOSS = (19.9, 22.2)
R_PLAZA = 25.5


def ground(name):
    """Forest floor: moss and short grass, greener and browner in drifts, with a little leaf litter."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.92)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    big = _node(nt, 'ShaderNodeTexNoise', Scale=0.05, Detail=4.0)
    fine = _node(nt, 'ShaderNodeTexNoise', Scale=1.4, Detail=10.0, Roughness=0.7)
    for n in (big, fine):
        _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    ramp = _node(nt, 'ShaderNodeValToRGB')
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.3, (0.05, 0.09, 0.025, 1)
    els[1].position, els[1].color = 0.7, (0.16, 0.22, 0.06, 1)
    e = els.new(0.5)
    e.color = (0.09, 0.15, 0.035, 1)
    _link(nt, big.outputs['Fac'], ramp.inputs['Fac'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    mix.inputs['Factor'].default_value = 0.55
    _link(nt, ramp.outputs['Color'], mix.inputs['A'])
    _link(nt, fine.outputs['Color'], mix.inputs['B'])
    # leaf litter: browner where a fine field runs high
    litter = _node(nt, 'ShaderNodeTexVoronoi', Scale=2.2)
    _link(nt, tc.outputs['Object'], litter.inputs['Vector'])
    lm = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.85, 'From Max': 0.95, 'To Min': 0.0, 'To Max': 0.7})
    _link(nt, litter.outputs['Distance'], lm.inputs['Value'])
    lmix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    _link(nt, lm.outputs['Result'], lmix.inputs['Factor'])
    _link(nt, mix.outputs[2], lmix.inputs['A'])
    lmix.inputs['B'].default_value = (0.22, 0.14, 0.05, 1)
    _link(nt, lmix.outputs[2], bsdf.inputs['Base Color'])
    # a mossy, uneven surface under the plants
    bp = _node(nt, 'ShaderNodeBump', Strength=0.8, Distance=0.08)
    _link(nt, fine.outputs['Fac'], bp.inputs['Height'])
    _link(nt, bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def flagstones(name, base, scale, moss_in_cracks=True):
    """Pale paving: irregular stones (Voronoi cells), each a slightly different shade, dark joints with moss in them."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.72)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    cells = _node(nt, 'ShaderNodeTexVoronoi', Scale=scale, Randomness=0.75)
    edge = _node(nt, 'ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE', Scale=scale, Randomness=0.75)
    grain = _node(nt, 'ShaderNodeTexNoise', Scale=3.0, Detail=8.0)
    for n in (cells, edge, grain):
        _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    shade = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.0, 'From Max': 1.0, 'To Min': 0.82, 'To Max': 1.08})
    sep = _node(nt, 'ShaderNodeSeparateColor')
    _link(nt, cells.outputs['Color'], sep.inputs['Color'])
    _link(nt, sep.outputs['Red'], shade.inputs['Value'])
    col = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    col.inputs['Factor'].default_value = 1.0
    col.inputs['A'].default_value = (*base, 1)
    comb = _node(nt, 'ShaderNodeCombineColor')
    for i in range(3):
        _link(nt, shade.outputs['Result'], comb.inputs[i])
    _link(nt, comb.outputs['Color'], col.inputs['B'])
    g = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    g.inputs['Factor'].default_value = 0.22
    _link(nt, col.outputs[2], g.inputs['A'])
    _link(nt, grain.outputs['Color'], g.inputs['B'])
    joint = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.02, 'From Max': 0.06, 'To Min': 1.0, 'To Max': 0.0})
    _link(nt, edge.outputs['Distance'], joint.inputs['Value'])
    j = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    _link(nt, joint.outputs['Result'], j.inputs['Factor'])
    _link(nt, g.outputs[2], j.inputs['A'])
    j.inputs['B'].default_value = (0.08, 0.13, 0.03, 1) if moss_in_cracks else (0.12, 0.11, 0.1, 1)
    _link(nt, j.outputs[2], bsdf.inputs['Base Color'])
    # relief: the joints sunk, each stone a little higher or lower than its neighbours, the surface pitted
    jh = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.0, 'From Max': 0.07, 'To Min': 0.0, 'To Max': 1.0})
    _link(nt, edge.outputs['Distance'], jh.inputs['Value'])
    rel = _node(nt, 'ShaderNodeMath', operation='MULTIPLY')
    _link(nt, jh.outputs['Result'], rel.inputs[0])
    _link(nt, shade.outputs['Result'], rel.inputs[1])
    pit = _node(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    _link(nt, grain.outputs['Fac'], pit.inputs[0])
    pit.inputs[1].default_value = 0.25
    _link(nt, rel.outputs[0], pit.inputs[2])
    bump = _node(nt, 'ShaderNodeBump', Strength=0.9, Distance=0.12)
    _link(nt, pit.outputs[0], bump.inputs['Height'])
    _link(nt, bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def bark(name):
    """Living root bark: brown, furrowed along its length, the ridges catching the light."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.75)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    wave = _node(nt, 'ShaderNodeTexWave', wave_type='BANDS', bands_direction='X', Scale=3.0, Distortion=9.0, Detail=6.0)
    n = _node(nt, 'ShaderNodeTexNoise', Scale=4.0, Detail=8.0)
    for x in (wave, n):
        _link(nt, tc.outputs['Object'], x.inputs['Vector'])
    ramp = _node(nt, 'ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.06, 0.035, 0.018, 1)
    ramp.color_ramp.elements[1].color = (0.34, 0.22, 0.11, 1)
    _link(nt, wave.outputs['Fac'], ramp.inputs['Fac'])
    _link(nt, ramp.outputs['Color'], bsdf.inputs['Base Color'])
    h = _node(nt, 'ShaderNodeMath', operation='MULTIPLY')
    _link(nt, wave.outputs['Fac'], h.inputs[0])
    _link(nt, n.outputs['Fac'], h.inputs[1])
    bp = _node(nt, 'ShaderNodeBump', Strength=1.0, Distance=0.1)
    _link(nt, h.outputs[0], bp.inputs['Height'])
    _link(nt, bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def materials():
    return {
        'ground': ground('ForestFloor'),
        'stones': flagstones('Flagstones', (0.62, 0.6, 0.54), 0.32),
        'stones_inner': flagstones('FlagstonesInner', (0.7, 0.68, 0.62), 0.18),
        'stones_band': kit.plain('RuneStone', (0.66, 0.64, 0.58), rough=0.6, noise_amt=0.15, noise_scale=1.2),
        'moss': __import__('plants').moss_material('MossBand'),
        'bark': bark('RootBark'),
        'gold': kit.metal('TreeGold', (0.95, 0.74, 0.32), rough=0.28),
        'sun': kit.glow('SunGlow', (1.0, 0.86, 0.5), 14.0),
        'rune_glow': kit.glow('RuneGlowWarm', (1.0, 0.8, 0.45), 0.85),
        'petal_pink': kit.plain('PetalPink', (0.9, 0.45, 0.55), rough=0.6, noise_amt=0.1),
        'petal_white': kit.plain('PetalWhite', (0.92, 0.9, 0.84), rough=0.6, noise_amt=0.1),
        'petal_yellow': kit.plain('PetalYellow', (0.95, 0.72, 0.2), rough=0.6, noise_amt=0.1),
    }


def _branch(bm, start, angle, length, width, depth, rng, z, spread=0.55, curl=0.35, out=None):
    """A branch (or root): a gently curving stroke that splits in two, the halves thinner and shorter. With `out`
    (a list), its polylines and widths are collected there (for rounded tubes) instead of drawn flat."""
    pts = []
    p = Vector(start)
    a = angle
    steps = 10
    bend = rng.uniform(-curl, curl)
    for i in range(steps + 1):
        pts.append((p.x, p.y))
        a += bend / steps
        p = p + Vector((math.cos(a), math.sin(a))) * (length / steps)
    if out is not None:
        out.append((pts, width, depth))
    else:
        kit.stroke_faces(bm, pts, width, z)
    if depth > 0:
        for s in (-1, 1):
            _branch(bm, pts[-1], a + s * spread * rng.uniform(0.7, 1.2), length * rng.uniform(0.62, 0.78),
                    width * 0.68, depth - 1, rng, z, spread, curl, out)
    else:
        # a leaf at the tip
        tip = Vector(pts[-1])
        d = Vector((math.cos(a), math.sin(a)))
        side = Vector((-d.y, d.x))
        L, W = 1.5, 0.5
        ring = []
        for k in range(12):
            t = k / 11
            w = W * math.sin(math.pi * t) ** 0.7 * (1 - 0.3 * t)
            ring.append(tip + d * L * t + side * w)
        for k in range(10, 0, -1):
            t = k / 11
            w = W * math.sin(math.pi * t) ** 0.7 * (1 - 0.3 * t)
            ring.append(tip + d * L * t - side * w)
        bm.faces.new([bm.verts.new((v.x, v.y, z)) for v in ring])


def tree_of_life(bm, rng, z, out=None):
    c = CENTRE
    # the trunk, from the sun down to where the roots part
    kit.stroke_faces(bm, [(c.x, c.y - 1.8), (c.x + 0.15, c.y - 4.0), (c.x, c.y - 6.0)], 1.7, z)
    # branches fanning above
    n = 9
    for i in range(n):
        a = math.radians(-12 + 204 * i / (n - 1))
        start = Vector((c.x, c.y)) + Vector((math.cos(a), math.sin(a))) * 2.3
        _branch(bm, start, a, 4.2, 0.75, 2, rng, z, out=out)
    # roots spreading below, from the trunk's foot
    foot = Vector((c.x, c.y - 6.0))
    for i in range(6):
        a = math.radians(-160 + 140 * i / 5)
        _branch(bm, foot, a, 3.8, 0.7, 2, rng, z, spread=0.45, curl=0.6, out=out)
    # a spiral at the trunk's foot
    kit.stroke_faces(bm, kit.spiral_pts((c.x, c.y - 7.6), 1.4, 0.15, 1.6, math.pi / 2), 0.32, z)


def _root_path(radius, phase, amp, laps, steps):
    c = CENTRE
    pts = []
    for i in range(steps + 1):
        t = i / steps
        a = phase + laps * math.tau * t
        r = radius + amp * math.sin(a * 5.0 + phase * 3.0) + amp * 0.5 * math.sin(a * 11.0 + phase)
        # rising over the stones and diving under the ground now and then
        z = 0.18 + 0.32 * max(0.0, math.sin(a * 7.0 + phase * 2.0))
        pts.append((c.x + math.cos(a) * r, c.y + math.sin(a) * r, z))
    return pts


def scatter(lib, coll, kind, count, where, size, size_var, rng, z=0.0, tilt=0.0):
    """count instances of a library shape where `where(x, y)` (0..1, the chance a point is kept) allows, each turned,
    sized and (for litter) tilted at random. Linked duplicates: one mesh, many objects, which Cycles instances."""
    src = lib[kind]
    placed = 0
    tries = 0
    while placed < count and tries < count * 8:
        tries += 1
        x, y = rng.uniform(-60, 60), rng.uniform(-54, 56)
        if rng.random() > where(x, y):
            continue
        ob = bpy.data.objects.new(f'{kind}', src.data)
        ob.location = (x, y, z)
        k = size * rng.uniform(1 - size_var, 1 + size_var)
        ob.scale = (k, k, k)
        ob.rotation_euler = (rng.uniform(-tilt, tilt), rng.uniform(-tilt, tilt), rng.uniform(0, math.tau))
        coll.objects.link(ob)
        placed += 1
    return placed


def build(M, rng=None, plants=True):
    import plants as P
    rng = rng or kit.RNG
    c = CENTRE
    obs = []
    bm = bmesh.new()
    kit.rect_faces(bm, -90, -70, 90, 80, 0.0)
    obs.append(kit.mesh_object('Ground', bm, M['ground']))

    bm = bmesh.new()
    kit.rect_faces(bm, c.x - 4.2, c.y + R_PLAZA - 2, c.x + 4.2, c.y + 75, 0.002)
    kit.rect_faces(bm, c.x - 4.2, c.y - 75, c.x + 4.2, c.y - R_PLAZA + 2, 0.002)
    obs.append(kit.mesh_object('Paths', bm, M['stones']))

    rings = [
        ('Plaza', R_MOSS[1], R_PLAZA, 'stones'),
        ('MossRing', R_MOSS[0], R_MOSS[1], 'moss'),
        ('PlazaMid', R_RUNES[1], R_MOSS[0], 'stones'),
        ('RuneBand', R_RUNES[0], R_RUNES[1], 'stones_band'),
        ('Inner', 0.0, R_RUNES[0], 'stones_inner'),
    ]
    for name, r0, r1, mk in rings:
        bm = bmesh.new()
        kit.ring_faces(bm, c, r0, r1, 0.004)
        obs.append(kit.mesh_object(name, bm, M[mk]))

    bm = bmesh.new()
    kit.rune_band(bm, c, sum(R_RUNES) / 2, 1.05, 0.006, rng)
    obs.append(kit.mesh_object('Runes', bm, M['rune_glow']))

    # the tree of life: its branches and roots as rounded gold, raised off the stone
    import props as PR
    bm = bmesh.new()
    limbs = []
    tree_of_life(bm, rng, 0.008, out=limbs)
    # what tree_of_life still draws flat (the trunk, the leaves at the tips, the spiral), raised
    flat = kit.mesh_object('TreeFlat', bm, M['gold'])
    kit.raised(flat, 0.12, 0.05)
    obs.append(flat)
    # its branches and roots rounded, like living wood cast in gold, with moss along them
    for k, (pts, w, depth) in enumerate(limbs):
        path = [(x, y, 0.06 + w * 0.25) for (x, y) in pts]
        limb = PR.tube(f'Limb{k}', M['gold'], path, w * 0.5, w * 0.36, segs=8)
        limb.scale.z = 0.6
        obs.append(limb)
    bm = bmesh.new()
    kit.ring_faces(bm, c, 2.15, 2.55, 0.008)
    kit.star_faces(bm, c, 24, (3.6, 2.9), 2.3, 0.007, rot=0.0)
    kit.ring_faces(bm, c, R_INNER - 0.2, R_INNER + 0.14, 0.008)
    obs.append(kit.raised(kit.mesh_object('TreeRings', bm, M['gold']), 0.07, 0.03))
    bm = bmesh.new()
    kit.ring_faces(bm, c, 0.0, 2.2, 0.01)
    obs.append(kit.mesh_object('Sun', bm, M['sun']))

    # living roots: real tubes of bark winding round the plaza, rising over the stones and diving under the ground
    for i, (radius, phase, amp, w, laps) in enumerate(((R_RUNES[1] + 0.25, 0.3, 0.45, 0.42, 1.0), (R_PLAZA - 0.3, 1.7, 0.7, 0.62, 1.0), (R_INNER + 0.4, 2.9, 0.3, 0.3, 0.9))):
        obs.append(PR.tube(f'Root{i}', M['bark'], _root_path(radius, phase, amp, laps, 300), w, w * 0.85, segs=10))
    if not plants:
        return obs

    # the plant life, scattered
    PM = P.materials()
    lib = P.library(PM)
    coll = bpy.data.collections.new('Plants')
    bpy.context.scene.collection.children.link(coll)
    r = lambda x, y: math.hypot(x - c.x, y - c.y)  # noqa: E731
    on_path = lambda x, y: abs(x - c.x) < 4.6 and abs(y - c.y) > R_PLAZA - 2  # noqa: E731
    def wild(x, y):
        # the clearing beyond the plaza: thicker toward the trees, kept off the paths
        d = r(x, y)
        if d < R_PLAZA + 0.6 or on_path(x, y):
            return 0.0
        return min(1.0, 0.35 + (d - R_PLAZA) / 30.0)
    def moss_ring(x, y):
        d = r(x, y)
        return 1.0 if R_MOSS[0] + 0.15 < d < R_MOSS[1] - 0.15 else 0.0
    def plaza_edge(x, y):
        # weeds and moss creeping in where the paving meets the clearing and along the paths' edges
        d = r(x, y)
        e = 1.0 if R_PLAZA - 1.6 < d < R_PLAZA + 0.8 else 0.0
        if abs(abs(x - c.x) - 4.3) < 0.7 and abs(y - c.y) > R_PLAZA - 2:
            e = 1.0
        return e
    def anywhere(x, y):
        return 0.5 if r(x, y) < R_PLAZA else (0.0 if on_path(x, y) else 1.0)
    def paving(x, y):
        # weeds and moss in the joints of the paving: sparse, thickest toward the plaza's edge, none on the runes
        d = r(x, y)
        if R_RUNES[0] - 0.2 < d < R_RUNES[1] + 0.2:
            return 0.0
        if d < R_PLAZA:
            return 0.2 + 0.5 * max(0.0, (d - R_INNER) / (R_PLAZA - R_INNER))
        return 0.6 if on_path(x, y) else 0.0
    scatter(lib, coll, 'turf', 60000, wild, 1.0, 0.35, rng)
    scatter(lib, coll, 'grass', 9000, wild, 1.0, 0.45, rng)
    scatter(lib, coll, 'grass_tall', 3000, lambda x, y: wild(x, y) * min(1.0, (r(x, y) - R_PLAZA) / 18.0), 1.25, 0.35, rng)
    scatter(lib, coll, 'clover', 9000, wild, 1.4, 0.3, rng)
    scatter(lib, coll, 'fern', 900, lambda x, y: wild(x, y) * min(1.0, (r(x, y) - R_PLAZA - 3) / 14.0), 1.3, 0.4, rng)
    scatter(lib, coll, 'moss', 3500, lambda x, y: max(plaza_edge(x, y) * 0.8, wild(x, y) * 0.25), 1.0, 0.4, rng)
    # the moss ring: cushions shouldered together, short turf between, flowers through it
    scatter(lib, coll, 'moss', 6000, moss_ring, 1.1, 0.45, rng)
    scatter(lib, coll, 'turf', 5000, moss_ring, 0.8, 0.3, rng)
    scatter(lib, coll, 'flower', 2200, lambda x, y: max(moss_ring(x, y), wild(x, y) * 0.35), 1.0, 0.3, rng)
    scatter(lib, coll, 'grass', 2500, plaza_edge, 0.7, 0.4, rng)
    scatter(lib, coll, 'leaf', 11000, anywhere, 1.0, 0.35, rng, z=0.01, tilt=0.25)
    scatter(lib, coll, 'moss', 1600, paving, 0.45, 0.4, rng)
    scatter(lib, coll, 'grass', 1800, paving, 0.45, 0.4, rng)
    scatter(lib, coll, 'clover', 1400, paving, 1.0, 0.3, rng)
    scatter(lib, coll, 'pebble', 1500, lambda x, y: wild(x, y) * 0.6 + plaza_edge(x, y) * 0.4, 1.0, 0.5, rng)
    return obs
