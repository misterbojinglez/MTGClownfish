"""The Selesnya enclave's floor: a forest clearing of moss and grass, and in it a plaza of pale flagstones. At its heart
a tree of life inlaid in gold, its branches spreading above a glowing sun and its roots below, ending in a spiral;
round it a band of glowing runes on smooth stone, a ring of moss starred with flowers, and living roots winding
round the whole of it. Flagstone paths run off up and down the clearing. Rendered straight down, it is the game's
floor texture."""
import math

import bmesh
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
    return m


def materials():
    return {
        'ground': ground('ForestFloor'),
        'stones': flagstones('Flagstones', (0.62, 0.6, 0.54), 0.32),
        'stones_inner': flagstones('FlagstonesInner', (0.7, 0.68, 0.62), 0.18),
        'stones_band': kit.plain('RuneStone', (0.66, 0.64, 0.58), rough=0.6, noise_amt=0.15, noise_scale=1.2),
        'moss': kit.plain('Moss', (0.12, 0.22, 0.05), rough=0.95, noise_amt=0.5, noise_scale=2.4),
        'bark': kit.wood('RootBark', (0.24, 0.15, 0.08), (0.12, 0.07, 0.035)),
        'gold': kit.metal('TreeGold', (0.95, 0.74, 0.32), rough=0.28),
        'sun': kit.glow('SunGlow', (1.0, 0.86, 0.5), 14.0),
        'rune_glow': kit.glow('RuneGlowWarm', (1.0, 0.95, 0.8), 3.0),
        'petal_pink': kit.plain('PetalPink', (0.9, 0.45, 0.55), rough=0.6, noise_amt=0.1),
        'petal_white': kit.plain('PetalWhite', (0.92, 0.9, 0.84), rough=0.6, noise_amt=0.1),
        'petal_yellow': kit.plain('PetalYellow', (0.95, 0.72, 0.2), rough=0.6, noise_amt=0.1),
    }


def _branch(bm, start, angle, length, width, depth, rng, z, spread=0.55, curl=0.35):
    """A branch (or root): a gently curving stroke that splits in two, the halves thinner and shorter."""
    pts = []
    p = Vector(start)
    a = angle
    steps = 10
    bend = rng.uniform(-curl, curl)
    for i in range(steps + 1):
        pts.append((p.x, p.y))
        a += bend / steps
        p = p + Vector((math.cos(a), math.sin(a))) * (length / steps)
    kit.stroke_faces(bm, pts, width, z)
    if depth > 0:
        for s in (-1, 1):
            _branch(bm, pts[-1], a + s * spread * rng.uniform(0.7, 1.2), length * rng.uniform(0.62, 0.78),
                    width * 0.68, depth - 1, rng, z, spread, curl)
    else:
        # a leaf at the tip
        tip = Vector(pts[-1])
        d = Vector((math.cos(a), math.sin(a)))
        side = Vector((-d.y, d.x))
        L, W = 1.5, 0.55
        vs = [tip, tip + d * L * 0.5 + side * W, tip + d * L, tip + d * L * 0.5 - side * W]
        bm.faces.new([bm.verts.new((v.x, v.y, z)) for v in vs])


def tree_of_life(bm, rng, z):
    c = CENTRE
    # the trunk, from the sun down to where the roots part
    kit.stroke_faces(bm, [(c.x, c.y - 1.8), (c.x + 0.15, c.y - 4.0), (c.x, c.y - 6.0)], 1.7, z)
    # branches fanning above
    n = 9
    for i in range(n):
        a = math.radians(-12 + 204 * i / (n - 1))
        start = Vector((c.x, c.y)) + Vector((math.cos(a), math.sin(a))) * 2.3
        _branch(bm, start, a, 4.2, 0.75, 2, rng, z)
    # roots spreading below, from the trunk's foot
    foot = Vector((c.x, c.y - 6.0))
    for i in range(6):
        a = math.radians(-160 + 140 * i / 5)
        _branch(bm, foot, a, 3.8, 0.7, 2, rng, z, spread=0.45, curl=0.6)
    # a spiral at the trunk's foot
    kit.stroke_faces(bm, kit.spiral_pts((c.x, c.y - 7.6), 1.4, 0.15, 1.6, math.pi / 2), 0.32, z)


def winding_root(bm, radius, phase, amp, width, z, laps=1.0, steps=360):
    """A living root wandering round the plaza, rising over and dipping under its neighbours."""
    c = CENTRE
    pts = []
    for i in range(steps + 1):
        t = i / steps
        a = phase + laps * math.tau * t
        r = radius + amp * math.sin(a * 5.0 + phase * 3.0) + amp * 0.5 * math.sin(a * 11.0 + phase)
        pts.append((c.x + math.cos(a) * r, c.y + math.sin(a) * r))
    kit.stroke_faces(bm, pts, width, z)


def build(M, rng=None):
    rng = rng or kit.RNG
    c = CENTRE
    obs = []
    bm = bmesh.new()
    kit.rect_faces(bm, -90, -70, 90, 80, 0.0)
    obs.append(kit.mesh_object('Ground', bm, M['ground']))

    # flagstone paths up and down the clearing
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

    # glowing runes
    bm = bmesh.new()
    kit.rune_band(bm, c, sum(R_RUNES) / 2, 1.05, 0.006, rng)
    obs.append(kit.mesh_object('Runes', bm, M['rune_glow']))

    # the tree of life, in gold, and its sun
    bm = bmesh.new()
    tree_of_life(bm, rng, 0.008)
    kit.ring_faces(bm, c, 2.15, 2.5, 0.008)
    kit.star_faces(bm, c, 24, (3.6, 2.9), 2.3, 0.007, rot=0.0)
    kit.ring_faces(bm, c, R_INNER - 0.18, R_INNER + 0.12, 0.008)
    obs.append(kit.raised(kit.mesh_object('Tree', bm, M['gold']), 0.05, 0.02))
    bm = bmesh.new()
    kit.ring_faces(bm, c, 0.0, 2.2, 0.01)
    obs.append(kit.mesh_object('Sun', bm, M['sun']))

    # flowers in the moss ring
    for mk in ('petal_pink', 'petal_white', 'petal_yellow'):
        bm = bmesh.new()
        for _ in range(140):
            a = rng.uniform(0, math.tau)
            r = rng.uniform(R_MOSS[0] + 0.2, R_MOSS[1] - 0.2)
            p = Vector((c.x + math.cos(a) * r, c.y + math.sin(a) * r, 0))
            kit.ring_faces(bm, p, 0.0, rng.uniform(0.12, 0.24), 0.02, segs=6)
        obs.append(kit.mesh_object(f'Flowers_{mk}', bm, M[mk]))

    # living roots winding round the plaza: raised, so they shade the stone either side
    bm = bmesh.new()
    winding_root(bm, (R_MOSS[0] + R_RUNES[1]) / 2, 0.3, 0.45, 0.45, 0.01)
    winding_root(bm, R_PLAZA - 0.4, 1.7, 0.7, 0.6, 0.01)
    winding_root(bm, R_INNER + 0.35, 2.9, 0.3, 0.32, 0.01, laps=0.9)
    obs.append(kit.raised(kit.mesh_object('Roots', bm, M['bark']), 0.22, 0.08))
    return obs
