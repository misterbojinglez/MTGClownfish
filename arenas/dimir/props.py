"""The hideout's props, one object per material as blender-to-web expects: the ruined arch with blue lightning in its
stones, a gnarled bare tree, a tall slab of pale rock, a shard of the arch lying in the water, rubble, a thicket with
the last of its leaves, and a tussock of grass. Built facing +y, standing on z = 0, reaching a little below it (they
stand in water). A card is 2.5 wide."""
import math
import random

import bmesh
import bpy
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

import kit
import propkit as pk
from kit import _link, _mat, _node


# ---- materials ------------------------------------------------------------------------------------------------------

def rock(name, base, pale, moss=0.5, streak=0.6):
    """Old wet stone: dark in its hollows, paler where the weather has streaked it down its faces, stained, with moss
    where water lies on top."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.62)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    big = _node(nt, 'ShaderNodeTexNoise', Scale=0.55, Detail=9.0, Roughness=0.68)
    _link(nt, tc.outputs['Object'], big.inputs['Vector'])
    # streaks run down: noise stretched along z
    mp = _node(nt, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (2.4, 2.4, 0.16)
    _link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    st = _node(nt, 'ShaderNodeTexNoise', Scale=1.3, Detail=6.0, Roughness=0.6)
    _link(nt, mp.outputs['Vector'], st.inputs['Vector'])
    add = _node(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    add.inputs[1].default_value = streak
    _link(nt, st.outputs['Fac'], add.inputs[0])
    _link(nt, big.outputs['Fac'], add.inputs[2])
    ramp = _node(nt, 'ShaderNodeValToRGB')
    lo = 0.36 + streak * 0.42
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = lo, (*[c * 0.42 for c in base], 1)
    els[1].position, els[1].color = lo + 0.34, (*pale, 1)
    e = els.new(lo + 0.16)
    e.color = (*base, 1)
    _link(nt, add.outputs[0], ramp.inputs['Fac'])
    fine = _node(nt, 'ShaderNodeTexNoise', Scale=5.0, Detail=8.0, Roughness=0.7)
    _link(nt, tc.outputs['Object'], fine.inputs['Vector'])
    grain = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='OVERLAY')
    grain.inputs['Factor'].default_value = 0.6
    _link(nt, ramp.outputs['Color'], grain.inputs['A'])
    _link(nt, fine.outputs['Fac'], grain.inputs['B'])
    geo = _node(nt, 'ShaderNodeNewGeometry')
    sep = _node(nt, 'ShaderNodeSeparateXYZ')
    _link(nt, geo.outputs['Normal'], sep.inputs['Vector'])
    mm = _node(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    mm.inputs[1].default_value = 0.55
    _link(nt, sep.outputs['Z'], mm.inputs[0])
    _link(nt, big.outputs['Fac'], mm.inputs[2])
    mr = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.84, 'From Max': 1.02, 'To Min': 0.0, 'To Max': moss})
    _link(nt, mm.outputs[0], mr.inputs['Value'])
    mg = _node(nt, 'ShaderNodeMix', data_type='RGBA')
    mg.inputs['A'].default_value = (0.03, 0.05, 0.012, 1)
    mg.inputs['B'].default_value = (0.17, 0.2, 0.045, 1)
    _link(nt, fine.outputs['Fac'], mg.inputs['Factor'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA')
    _link(nt, mr.outputs['Result'], mix.inputs['Factor'])
    _link(nt, grain.outputs[2], mix.inputs['A'])
    _link(nt, mg.outputs[2], mix.inputs['B'])
    _link(nt, mix.outputs[2], bsdf.inputs['Base Color'])
    bp = _node(nt, 'ShaderNodeBump', Strength=0.55, Distance=0.12)
    _link(nt, fine.outputs['Fac'], bp.inputs['Height'])
    _link(nt, bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def bark(name, base=(0.055, 0.048, 0.043), pale=(0.2, 0.185, 0.165)):
    """Dead wet bark: near black, ridged along the limb, silvered on its ridges, a little moss up top."""
    m = rock(name, base, pale, moss=0.55, streak=0.35)
    return m


def materials():
    return {
        'stone': rock('ArchStone', (0.11, 0.125, 0.145), (0.3, 0.33, 0.35), moss=0.45),
        'slab': rock('SlabStone', (0.17, 0.185, 0.19), (0.5, 0.52, 0.5), moss=0.7, streak=0.8),
        'rubble': rock('RubbleStone', (0.1, 0.112, 0.125), (0.26, 0.28, 0.29), moss=0.8),
        'pave': rock('PaveStone', (0.125, 0.14, 0.16), (0.32, 0.345, 0.36), moss=0.3, streak=0.45),
        'pave_pale': rock('PavePale', (0.19, 0.205, 0.22), (0.44, 0.46, 0.46), moss=0.3, streak=0.5),
        'pave_dark': rock('PaveDark', (0.075, 0.088, 0.105), (0.21, 0.235, 0.255), moss=0.45, streak=0.4),
        'kerb': rock('KerbStone', (0.2, 0.215, 0.225), (0.5, 0.52, 0.52), moss=0.55, streak=0.6),
        'bed': kit.plain('Bed', (0.02, 0.022, 0.025), rough=0.9, noise_amt=0.3),
        'bark': bark('DeadBark'),
        'magic': kit.glow('BlueMagic', (0.12, 0.26, 1.0), 14.0),
        'twig': kit.plain('Twig', (0.06, 0.048, 0.04), rough=0.8, noise_amt=0.3),
        'leaf': kit.plain('OchreLeaf', (0.3, 0.2, 0.045), rough=0.6, noise_amt=0.6, noise_scale=3.0),
        'grass': kit.plain('MarshGrass', (0.17, 0.2, 0.045), rough=0.7, noise_amt=0.55, noise_scale=2.0),
    }


# ---- shapes ---------------------------------------------------------------------------------------------------------

def roughen(bm, amount, scale, seed, fine=0.0, ledges=0.0):
    """Push a mesh's points about by noise (and into ledges up its height), so nothing is straight."""
    off = Vector((seed * 13.7, seed * 5.1, seed * 9.3))
    bm.normal_update()
    moves = []
    for v in bm.verts:
        p = v.co * scale + off
        d = noise.noise_vector(p) * amount
        if fine:
            d += v.normal * noise.fractal(v.co * scale * 3.1 + off, 0.9, 2.0, 4) * fine
        if ledges:
            t = v.co.z * 0.75 + noise.noise(p * 0.7) * 1.6
            d += Vector((v.normal.x, v.normal.y, 0)) * ((t % 1.0) - 0.5) * ledges
        moves.append(d)
    for v, d in zip(bm.verts, moves):
        v.co += d


def block(name, mat, corners, seed, cuts=3, amount=0.12, bevel=0.1, fine=0.05):
    """A stone from its eight corners (four below, four above, each ring in order), worn and chipped."""
    bm = bmesh.new()
    vs = [bm.verts.new(c) for c in corners]
    for f in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES', profile=0.5)
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > bevel * 3], cuts=cuts, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    roughen(bm, amount, 0.8, seed, fine)
    return kit.mesh_object(name, bm, mat)


def boxc(x0, x1, y0, y1, z0, z1):
    return [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]


def tube(name, mat, pts, radii, segs, seed, gnarl=0.0):
    """A limb along points with a radius at each: gnarl swells and ridges it."""
    bm = bmesh.new()
    rings = []
    side = Vector((1, 0, 0))
    n = len(pts)
    for i, p in enumerate(pts):
        t = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        side = side - t * side.dot(t)
        side = side.normalized() if side.length > 1e-4 else t.orthogonal().normalized()
        up = t.cross(side)
        ring = []
        for k in range(segs):
            a = k * math.tau / segs + i * 0.12
            d = side * math.cos(a) + up * math.sin(a)
            r = radii[i]
            if gnarl:
                r *= 1 + gnarl * (0.55 * math.sin(a * 3 + seed + i * 0.35) * 0.5 + noise.noise((p + d * r) * 0.9 + Vector((seed, 0, 0))))
            ring.append(bm.verts.new(p + d * r))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(segs):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = kit.mesh_object(name, bm, mat)
    ob.data.shade_smooth()
    return ob


def ribbon(bm, pts, widths, normal):
    """A flat strip along points, facing `normal`: a crack of light laid on a stone's face."""
    n = len(pts)
    prev = None
    for i, p in enumerate(pts):
        t = pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]
        s = t.cross(normal).normalized() * widths[i] * 0.5
        cur = (bm.verts.new(p + s), bm.verts.new(p - s))
        if prev:
            bm.faces.new((prev[0], prev[1], cur[1], cur[0]))
        prev = cur


def jag(rng, a, b, wander):
    """A jagged line from a to b, across `wander`'s two directions."""
    pts = [a, b]
    amp = 0.2 * (b - a).length
    while (pts[1] - pts[0]).length > 0.22:
        new = [pts[0]]
        for p, q in zip(pts, pts[1:]):
            new += [(p + q) / 2 + wander[0] * rng.uniform(-amp, amp) + wander[1] * rng.uniform(-amp, amp), q]
        pts = new
        amp *= 0.55
    return pts


def surface(obs):
    """The stones as one surface to lay the lightning on."""
    verts, faces = [], []
    for o in obs:
        k = len(verts)
        verts += [v.co.copy() for v in o.data.vertices]
        faces += [[i + k for i in f.vertices] for f in o.data.polygons]
    return BVHTree.FromPolygons(verts, faces)


def lay(bm, tree, pts, widths, normal, depth=0.5):
    """A crack of light laid on whatever stone is under it: cast in along `normal`, a hair proud of the face it meets;
    over a joint it sinks into the gap."""
    hits = [tree.ray_cast(p + normal * 1.5, -normal, 1.5 + depth)[0] for p in pts]
    run, wid = [], []
    for i, p in enumerate(pts):
        # (clear of the stones altogether, where one has broken away: nothing to run over)
        near = hits[max(0, i - 1):i + 2]
        if any(h is not None for h in near):
            run.append(hits[i] + normal * 0.035 if hits[i] is not None else p - normal * 0.25)
            wid.append(widths[i])
        if len(run) > 1 and (i == len(pts) - 1 or not any(h is not None for h in near)):
            ribbon(bm, run, wid, normal)
        if not any(h is not None for h in near):
            run, wid = [], []


# ---- the props ------------------------------------------------------------------------------------------------------

IN_R, OUT_R, SPRING, DEPTH = 3.3, 6.0, 5.6, 2.6      # the arch: its opening's half-width, its stones, where it springs


def arch(M):
    """A ruined archway facing +y: jambs of heavy courses, a ring of great wedge stones, two fallen from its shoulder,
    the blue lightning blazing in its crown and creeping down its left jamb (as in the concept art)."""
    rng = random.Random(3)
    p = []
    magic = bmesh.new()
    d = DEPTH / 2
    for s in (-1, 1):
        z = -0.8
        i = 0
        while z < SPRING - 0.05:
            h = min(rng.uniform(1.0, 1.5), SPRING - z)
            if SPRING - z - h < 0.5:
                h = SPRING - z
            x0, x1 = IN_R + rng.uniform(-0.12, 0.12), OUT_R + rng.uniform(-0.2, 0.25)
            foot = 0.35 if i == 0 else 0.0
            c = boxc(min(s * (x0 - foot), s * (x1 + foot)), max(s * (x0 - foot), s * (x1 + foot)), -d - foot + rng.uniform(-0.1, 0.1), d + foot + rng.uniform(-0.1, 0.1), z + 0.03, z + h - 0.03)
            p.append(block(f'jamb{s}{i}', M['stone'], c, 10 * s + i, cuts=3))
            z += h
            i += 1
    n = 11
    for k in range(n):
        a0, a1 = math.pi * k / n + 0.012, math.pi * (k + 1) / n - 0.012
        r0, r1 = IN_R + rng.uniform(-0.18, 0.1), OUT_R + rng.uniform(-0.35, 0.4)
        if k in (1, 2):
            r1 -= 1.0      # the broken shoulder
        y0, y1 = -d + rng.uniform(-0.12, 0.12), d + rng.uniform(-0.12, 0.12)
        ring = []
        for y in (y0, y1):
            ring.append([(math.cos(a) * r, y, SPRING + math.sin(a) * r) for a, r in ((a0, r0), (a0, r1), (a1, r1), (a1, r0))])
        c = ring[0] + ring[1]
        p.append(block(f'wedge{k}', M['stone'], c, 40 + k, cuts=3, amount=0.14))
    # the lightning: along the joints of the crown, forking over the stones' faces, on both faces and over the top
    skin = surface(p)
    X, Z, Y = Vector((1, 0, 0)), Vector((0, 0, 1)), Vector((0, 1, 0))
    for s in (-1, 1):
        y = s * d
        nrm = Y * s

        def pt(a, r):
            return Vector((math.cos(a) * r, y, SPRING + math.sin(a) * r))
        for k in range(1, n):
            a = math.pi * k / n
            w = 0.2 if 3 <= k <= 9 else 0.09
            pts = jag(rng, pt(a, IN_R + 0.1), pt(a, OUT_R - 0.2), (X * math.sin(a), Z * math.cos(a)))
            lay(magic, skin, pts, [w * (0.35 + 0.65 * math.sin(math.pi * (i + 0.5) / len(pts))) for i in range(len(pts))], nrm)
            if 2 <= k <= 9:
                for _ in range(3):
                    r0 = rng.uniform(IN_R + 0.8, OUT_R - 0.6)
                    b = a + rng.choice((-1, 1)) * rng.uniform(0.14, 0.3)
                    q = jag(rng, pt(a, r0), pt(b, r0 + rng.uniform(-0.9, 0.9)), (X, Z))
                    lay(magic, skin, q, [0.11 * (1 - i / len(q)) + 0.02 for i in range(len(q))], nrm)
        # down the left jamb, course by course
        side = 1
        z = SPRING
        q = [Vector((side * (IN_R + 1.4), y, z))]
        for _ in range(5):
            z -= 1.05
            q += jag(rng, q[-1], Vector((side * (IN_R + rng.uniform(0.6, 2.0)), y, z)), (X, Z))[1:]
        lay(magic, skin, q, [0.15 * (1 - 0.75 * i / len(q)) for i in range(len(q))], nrm)
    # over the arch's back, seen from above
    for k in range(3, 10):
        a = math.pi * k / n
        u = Vector((math.cos(a), 0, math.sin(a)))
        base = Vector((0, 0, SPRING)) + u * OUT_R
        q = jag(rng, base - Y * d, base + Y * d, (Vector((-math.sin(a), 0, math.cos(a))), u * 0.1))
        lay(magic, skin, q, [0.15] * len(q), u)
    p.append(kit.mesh_object('lightning', magic, M['magic']))
    return pk.join('Arch', p)


def shard(M):
    """One of the arch's stones, fallen, half under the water, its lightning still alive in it."""
    rng = random.Random(8)
    c = [(-1.5, -1.1, -0.9), (1.3, -1.25, -0.9), (1.05, 1.1, -0.9), (-1.2, 1.2, -0.9), (-1.15, -0.95, 1.0), (1.15, -0.9, 1.55), (0.9, 0.85, 1.75), (-0.95, 0.95, 1.15)]
    p = [block('shard', M['stone'], c, 71, cuts=5, amount=0.22, bevel=0.14, fine=0.08)]
    p.append(block('chip', M['stone'], boxc(1.7, 2.7, -0.7, 0.4, -0.7, 0.35), 73, cuts=2, amount=0.2))
    body = p[0]
    magic = bmesh.new()
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    # cracks run over the stone wherever it lies: cast in from outside, a hair proud of what they hit
    # (a few, each its own way, forking: not evenly round it)
    runs = [((0.5, 0.2, 1.0), (-1.0, 0.5, -0.25)), ((0.1, 0.1, 1.0), (0.35, 1.0, -0.35)), ((-0.3, 0.3, 0.9), (0.9, 0.75, 0.1)), ((-0.15, 0.05, 1.0), (-0.5, -1.0, -0.2)),
            ((-0.45, 0.65, 0.4), (-0.95, 0.9, -0.3)), ((0.3, 0.75, 0.3), (0.95, 0.6, -0.35)), ((0.4, -0.2, 0.9), (1.0, -0.5, 0.0))]
    for i, (a, b) in enumerate(runs):
        w = 0.15 if i < 4 else 0.09
        line = jag(rng, Vector(a) * 1.6, Vector(b) * 1.6, (Vector((1, 0, 0)), Vector((0, 1, 0.4))))
        pts, norms = [], []
        for q in line:
            d = q.normalized()
            ok, hit, nr, _ = body.ray_cast(Vector((0, 0, 0.35)) + d * 6, -d)
            if ok:
                pts.append(hit + nr * 0.05)
                norms.append(nr)
        n = len(pts)
        for k in range(n - 1):
            ribbon(magic, [pts[k], pts[k + 1]], [w * (1 - 0.8 * k / n), w * (1 - 0.8 * (k + 1) / n)], norms[k])
    p.append(kit.mesh_object('lightning', magic, M['magic']))
    return pk.join('Shard', p)


def tree(M):
    """An old dead tree leaning over the water toward +y: roots clawing out of it, a trunk that twists and forks low,
    limbs that bend back on themselves and end in bare crooked twigs."""
    rng = random.Random(21)
    p = []
    count = [0]

    def limb(start, dirn, r, length, depth):
        n = max(4, int(length / (0.7 if depth < 2 else 0.8)))
        pts, radii = [start], [r]
        d = dirn.normalized()
        kids = []
        swirl = rng.uniform(-0.5, 0.5)
        for i in range(n):
            t = (i + 1) / n
            bend = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.7, 0.8))) * (0.36 if depth else 0.26)
            bend += Vector((-d.y, d.x, 0)) * swirl * 0.35
            if depth >= 1:
                bend.z -= 0.08 * max(0.0, pts[-1].z - 9.5)      # the crown spreads flat and low
            d = (d + bend).normalized()
            pts.append(pts[-1] + d * length / n)
            radii.append(r * (1 - 0.62 * t) if depth < 3 else r * (1 - 0.85 * t))
            if depth < 4 and i >= 1 and rng.random() < (0.5 if depth else 0.3):
                kids.append((pts[-1], d.copy(), radii[-1]))
        segs = (14, 9, 6, 5, 3)[depth]
        p.append(tube(f'limb{count[0]}', M['bark'], pts, radii, segs, count[0] * 1.7, gnarl=(0.34, 0.24, 0.1, 0, 0)[depth]))
        count[0] += 1
        ends = [(pts[-1], d.copy(), radii[-1])] * (2 if depth < 3 else 0)
        for (q, dd, rr) in kids + ends:
            if depth >= 4 or rr < 0.03:
                continue
            axis = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.3, 0.7)))
            nd = (dd * 0.75 + axis * 0.95).normalized()
            limb(q, nd, rr * rng.uniform(0.62, 0.8), length * rng.uniform(0.48, 0.68), depth + 1)

    trunk = [Vector((0, -0.8, -0.9)), Vector((0.05, -0.75, 0.6)), Vector((-0.35, -0.45, 1.9)), Vector((-0.5, 0.05, 3.2)), Vector((-0.1, 0.45, 4.5)), Vector((0.35, 0.8, 5.6))]
    p.append(tube('trunk', M['bark'], trunk, [2.3, 1.65, 1.3, 1.2, 1.25, 1.05], 18, 2.2, gnarl=0.42))
    tip = trunk[-1]
    limb(tip, Vector((-0.75, 0.45, 0.75)), 0.8, 7.0, 1)
    limb(tip, Vector((0.65, 0.75, 0.6)), 0.85, 7.6, 1)
    limb(trunk[3], Vector((0.9, -0.35, 0.5)), 0.6, 5.6, 1)
    limb(tip, Vector((0.05, -0.4, 1.0)), 0.6, 4.6, 1)
    for i in range(7):      # roots
        a = i / 7 * math.tau + rng.uniform(-0.25, 0.25)
        u = Vector((math.cos(a), math.sin(a), 0))
        ln = rng.uniform(2.8, 4.8)
        pts, d = [Vector((0, -0.75, 0.9)) + u * 0.9], a
        for k in range(7):
            d += rng.uniform(-0.35, 0.35)
            t = (k + 1) / 7
            q = pts[-1] + Vector((math.cos(d), math.sin(d), 0)) * ln / 7
            q.z = 0.9 * (1 - t) ** 1.6 - 0.55 * t + rng.uniform(-0.05, 0.22)
            pts.append(q)
        p.append(tube(f'root{i}', M['bark'], pts, [0.75 * (1 - 0.8 * k / 7) for k in range(8)], 8, i * 3.3, gnarl=0.25))
    return pk.join('Tree', p)


def slab(M):
    """A tall standing slab of pale rock, streaked by rain and cracked, a lesser one leaning on it."""
    out = []
    for k, (cx, cy, w, dp, h, tilt) in enumerate(((0, 0, 2.0, 1.35, 10.5, 0.03), (2.5, 0.7, 1.25, 1.15, 6.0, -0.09), (-1.9, 1.0, 0.9, 0.9, 3.2, 0.12))):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.5], cuts=int(h * 2.2))
        bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 0.01], cuts=5, use_grid_fill=True)
        for v in bm.verts:
            z = v.co.z + 0.5
            taper = 1.12 - 0.34 * z
            v.co = Vector((v.co.x * 2 * w * taper, v.co.y * 2 * dp * taper, z * (h + 0.9) - 0.9 + v.co.x * 1.1 * z))
            v.co.x += v.co.z * tilt + cx
            v.co.y += cy
        roughen(bm, 0.36, 0.42, 5 + k * 3, fine=0.22, ledges=0.2)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        out.append(kit.mesh_object(f'slab{k}', bm, M['slab']))
    return pk.join('Slab', out)


def rubble(M):
    """Broken stones tumbled in the shallows."""
    rng = random.Random(5)
    p = []
    for i, (x, y, r) in enumerate(((0, 0, 1.15), (1.7, 0.5, 0.75), (-1.45, 0.75, 0.65), (0.6, -1.4, 0.6), (-0.9, -1.2, 0.42), (2.3, -0.7, 0.38), (-2.2, -0.3, 0.33))):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=2 * r)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r * 0.3, segments=1, affect='EDGES', profile=0.5)
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=3 if r > 0.6 else 2, use_grid_fill=True)
        a = rng.uniform(0, 6)
        for v in bm.verts:
            x1, y1 = v.co.x * 1.2, v.co.y * 0.9
            v.co = Vector((x + x1 * math.cos(a) - y1 * math.sin(a), y + x1 * math.sin(a) + y1 * math.cos(a), v.co.z * 0.72 + r * 0.18))
        roughen(bm, r * 0.42, 0.9 / r, 11 + i, fine=r * 0.12)
        p.append(kit.mesh_object(f'rock{i}', bm, M['rubble']))
    return pk.join('Rubble', p)


def thicket(M):
    """A bush gone to twigs, a few ochre leaves still on it."""
    rng = random.Random(31)
    p = []
    leaves = bmesh.new()
    for i in range(20):
        a = rng.uniform(0, math.tau)
        d = Vector((math.cos(a) * 0.7, math.sin(a) * 0.7, rng.uniform(0.5, 1.3))).normalized()
        pts = [Vector((math.cos(a) * 0.3, math.sin(a) * 0.3, -0.4))]
        n = 6
        ln = rng.uniform(1.8, 3.4)
        for k in range(n):
            d = (d + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.5, 0.35))) * 0.35).normalized()
            pts.append(pts[-1] + d * ln / n)
            if k > 1:
                for _ in range(5):
                    c = pts[-1] + Vector((rng.gauss(0, 0.3), rng.gauss(0, 0.3), rng.gauss(0, 0.25)))
                    u = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.4, 0.4))).normalized() * rng.uniform(0.12, 0.2)
                    w = u.cross(Vector((rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6), 1))).normalized() * u.length * 0.55
                    leaves.faces.new([leaves.verts.new(q) for q in (c - u, c + w, c + u, c - w)])
        p.append(tube(f'twig{i}', M['twig'], pts, [0.075 * (1 - 0.85 * k / n) for k in range(n + 1)], 3, i))
    M['leaf'].use_backface_culling = False
    p.append(kit.mesh_object('leaves', leaves, M['leaf']))
    return pk.join('Thicket', p)


def tussock(M):
    """Marsh grass on a hummock, yellow-green: the one living thing here."""
    rng = random.Random(41)
    bm = bmesh.new()
    for i in range(330):
        a, r = rng.uniform(0, math.tau), 1.7 * math.sqrt(rng.random())
        b = Vector((math.cos(a) * r * 1.2, math.sin(a) * r * 0.8, -0.05 + 0.2 * (1 - r / 1.7)))
        lean = Vector((math.cos(a), math.sin(a), 0)) * rng.uniform(0.1, 0.5) + Vector((rng.gauss(0, 0.2), rng.gauss(0, 0.2), 0))
        h = rng.uniform(0.45, 1.0) * (1.15 - 0.45 * r / 1.7)
        s = Vector((-lean.y, lean.x, 0)).normalized() * rng.uniform(0.035, 0.06)
        m1 = b + lean * h * 0.4 + Vector((0, 0, h * 0.62))
        tip = b + lean * h * 1.1 + Vector((0, 0, h))
        v = [bm.verts.new(q) for q in (b - s, b + s, m1 + s * 0.7, m1 - s * 0.7, tip)]
        bm.faces.new((v[0], v[1], v[2], v[3]))
        bm.faces.new((v[3], v[2], v[4]))
    p = [kit.mesh_object('blades', bm, M['grass'])]
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 2.2, v.co.y * 1.5, v.co.z * 0.34 - 0.12))
    roughen(bm, 0.2, 0.9, 51)
    p.append(kit.mesh_object('hummock', bm, M['rubble']))
    return pk.join('Tussock', p)


# half the platform's length and depth, and how far its top stands over the water (client/src/scene/platforms.ts)
PLAT_X, PLAT_Y, PLAT_H = 25.0, 6.0, 1.5


def leaf(M, name, seed, side):
    """Half of a player's platform: heavy masonry standing out of the water, paved for the cards, a kerb of great
    blocks along its outer edge and ends. The two halves meet in a joint down the platform's middle, since they are
    the leaves of a trapdoor. Its top is at z = 0, y from the joint (0) out to the edge (side * PLAT_Y)."""
    rng = random.Random(seed)
    p = []
    n = [0]

    def stone(x0, x1, y0, y1, z0, z1, amount=0.07, cuts=2, bevel=0.09, mat='pave'):
        g = 0.035
        j = lambda: rng.uniform(-0.03, 0.03)  # noqa: E731
        c = boxc(x0 + g, x1 - g, y0 + g, y1 - g, z0, z1)
        c = [(x + j(), y + j(), z + (rng.uniform(-0.035, 0.0) if i > 3 else 0)) for i, (x, y, z) in enumerate(c)]
        if side < 0:      # (mirrored: the ring runs the other way, set right by the normals' recalculation)
            c = [(x, -y, z) for x, y, z in c]
        p.append(block(f'{name}{n[0]}', M[mat], c, seed * 50 + n[0], cuts=cuts, amount=amount, bevel=bevel, fine=0.03))
        n[0] += 1

    def run(a, b, lo, hi):
        """Lengths from a to b, each between lo and hi."""
        at = [a]
        while b - at[-1] > hi + lo:
            at.append(at[-1] + rng.uniform(lo, hi))
        if b - at[-1] > hi:
            at.append((at[-1] + b) / 2)
        return at + [b]

    end, kerb = PLAT_X - 1.05, PLAT_Y - 1.0
    # the paving: two courses of great flags, their joints broken, no two quite the same stone
    ys = [0.0, 2.65, kerb]
    for r in range(2):
        xs = run(-end, end, 2.9, 6.4)
        for a, b in zip(xs, xs[1:]):
            stone(a, b, ys[r], ys[r + 1], -0.8, -0.09 - rng.choice((0, 0, 0.02, 0.05)), amount=0.06, cuts=3, mat=rng.choice(('pave', 'pave', 'pave_pale', 'pave_dark')))
    # the kerb, its blocks deeper than the flags and a little proud of them, one or two of them slumped
    xs = run(-PLAT_X, PLAT_X, 2.3, 4.6)
    for a, b in zip(xs, xs[1:]):
        slump = 0.12 if rng.random() < 0.12 else 0.0
        stone(a, b, kerb - rng.uniform(0, 0.08), PLAT_Y - rng.uniform(0.0, 0.14), -1.15, -0.02 - slump, amount=0.1, cuts=3, bevel=0.12, mat='kerb')
    for s in (-1, 1):
        zs = run(0.0, kerb, 1.4, 2.3)
        for a, b in zip(zs, zs[1:]):
            x0, x1 = sorted((s * end, s * (PLAT_X - rng.uniform(0.0, 0.12))))
            stone(x0, x1, a, b, -1.15, -0.08, amount=0.08, cuts=3, bevel=0.11, mat='kerb')
    # the course it stands on, at the waterline, reaching out a little
    xs = run(-PLAT_X - 0.1, PLAT_X + 0.1, 2.4, 4.2)
    for a, b in zip(xs, xs[1:]):
        stone(a, b, kerb, PLAT_Y + rng.uniform(0.04, 0.2), -2.2, -1.12, amount=0.12, bevel=0.14)
    for s in (-1, 1):
        x0, x1 = sorted((s * end, s * (PLAT_X + rng.uniform(0.04, 0.16))))
        for a, b in ((0.0, 2.6), (2.6, kerb)):
            stone(x0, x1, a, b, -2.2, -1.12, amount=0.12, bevel=0.14)
    # what they're bedded in, closing the joints
    y0, y1 = sorted((side * 0.05, side * (PLAT_Y - 0.25)))
    p.append(block('bed', M['bed'], boxc(-PLAT_X + 0.25, PLAT_X - 0.25, y0, y1, -1.9, -0.24), seed, cuts=0, amount=0.0, bevel=0.0, fine=0.0))
    return pk.join(name, p)


PLATFORM = {'LeafFar': lambda M: leaf(M, 'LeafFar', 61, 1), 'LeafNear': lambda M: leaf(M, 'LeafNear', 67, -1)}
BUILDERS = {'Arch': arch, 'Tree': tree, 'Slab': slab, 'Shard': shard, 'Rubble': rubble, 'Thicket': thicket, 'Tussock': tussock}
