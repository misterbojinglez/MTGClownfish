"""The clearing's props, one object per material as blender-to-web expects: a dead tree on a skirt of great roots, a
candle burning in a glass on a stump (the glass itself is the game's: arenaSet.ts), a broken stump, a fallen branch and a
tuft of violet witchlight. Built facing +y, standing on z = 0. A card is 2.5 wide. The bark, tubes and roughening are the
hideout's (arenas/dimir/props.py)."""
import math
import random

import bmesh
from mathutils import Vector

import kit
import propkit as pk
from dimir import props as dimir

tube = dimir.tube


def materials():
    return {
        'bark': dimir.rock('RitualBark', (0.075, 0.056, 0.056), (0.23, 0.175, 0.15), moss=0.12, streak=0.35),
        'heart': kit.plain('Heartwood', (0.26, 0.15, 0.08), rough=0.8, noise_amt=0.6, noise_scale=3.0),
        'wax': kit.plain('Wax', (0.95, 0.66, 0.32), rough=0.45, noise_amt=0.1),
        'lit': kit.glow('WaxGlow', (1.0, 0.5, 0.14), 3.0),
        'flame': kit.glow('Flame', (1.0, 0.66, 0.24), 14.0),
        'brass': kit.metal('JarRim', (0.75, 0.5, 0.24), rough=0.35),
        'moss': kit.plain('GoldMoss', (0.42, 0.27, 0.05), rough=0.8, noise_amt=0.6, noise_scale=5.0),
        'wisp': kit.glow('Witchlight', (0.52, 0.14, 1.0), 10.0),
        'wispcore': kit.glow('WitchlightCore', (0.86, 0.62, 1.0), 14.0),
    }


def roots(M, rng, n, r0, reach, thick, z0, tag, spread=math.tau, a0=0.0):
    """Great roots down off a trunk and away over the ground, forking, their ends going under."""
    p = []
    for i in range(n):
        a = a0 + (i + rng.uniform(-0.3, 0.3)) / n * spread
        ln = reach * rng.uniform(0.65, 1.15)
        k, d = 11, a
        pts, rad = [], []
        q = Vector((math.cos(a) * r0 * 0.55, math.sin(a) * r0 * 0.55, z0))
        for j in range(k + 1):
            t = j / k
            pts.append(q.copy())
            rad.append(thick * (1 - 0.86 * t ** 0.8) * rng.uniform(0.9, 1.1))
            d += rng.uniform(-0.3, 0.3) + (a - d) * 0.15
            q += Vector((math.cos(d), math.sin(d), 0)) * ln / k
            q.z = z0 * (1 - min(1, t * 1.9 + 0.1)) ** 2.2 + 0.16 * math.sin(t * 9 + i) * (1 - t) * t - 0.1 * t
        p.append(tube(f'{tag}{i}', M['bark'], pts, rad, 9, i * 3.3, gnarl=0.3))
        for _ in range(2):
            j = rng.randrange(3, 8)
            q, d2 = pts[j].copy(), a + rng.choice((-1, 1)) * rng.uniform(0.5, 0.9)
            sub = []
            for m in range(7):
                sub.append(q.copy())
                d2 += rng.uniform(-0.3, 0.3)
                q += Vector((math.cos(d2), math.sin(d2), 0)) * ln * 0.4 / 6
                q.z = max(-0.12, q.z - 0.07)
            p.append(tube(f'{tag}{i}f{j}', M['bark'], sub, [rad[j] * 0.7 * (1 - 0.85 * m / 6) for m in range(7)], 6, i + j, gnarl=0.2))
    return p


def tree(M):
    """An old dead tree: a twisted, hollow-flanked trunk on a skirt of roots, breaking low into bare crooked limbs."""
    rng = random.Random(33)
    p = roots(M, rng, 13, 1.7, 8.2, 0.62, 2.7, 'root')
    trunk = [Vector(v) for v in ((0, 0, -0.4), (0.05, 0, 1.0), (-0.15, 0.1, 2.6), (-0.35, 0.05, 4.4), (-0.1, -0.2, 6.2), (0.35, -0.35, 7.8), (0.5, -0.3, 9.0))]
    p.append(tube('trunk', M['bark'], trunk, [2.5, 2.0, 1.55, 1.3, 1.2, 1.1, 0.8], 20, 1.3, gnarl=0.5))
    # sinews climbing it
    for i in range(7):
        a = i * math.tau / 7
        pts = []
        for j in range(9):
            t = j / 8
            z = 0.4 + t * 7.0
            r = 2.05 - 0.95 * min(1, t * 1.6)
            pts.append(Vector((math.cos(a + t * 1.1) * r - 0.2 * t, math.sin(a + t * 1.1) * r, z)))
        p.append(tube(f'sinew{i}', M['bark'], pts, [0.42 * (1 - 0.6 * j / 8) for j in range(9)], 7, i * 2.1, gnarl=0.25))

    def limb(start, d, r, length, depth):
        n = max(4, int(length / 0.75))
        pts, radii, d = [start], [r], d.normalized()
        kids = []
        for i in range(n):
            t = (i + 1) / n
            d = (d + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.8, 0.7))) * 0.33).normalized()
            pts.append(pts[-1] + d * length / n)
            radii.append(r * (1 - 0.75 * t))
            if depth < 3 and i >= 1 and rng.random() < 0.45:
                kids.append((pts[-1], d.copy(), radii[-1]))
        p.append(tube(f'limb{len(p)}', M['bark'], pts, radii, (9, 7, 5, 4)[depth], len(p) * 1.7, gnarl=(0.3, 0.15, 0, 0)[depth]))
        for q, dd, rr in kids + ([(pts[-1], d, radii[-1])] if depth < 3 else []):
            if rr > 0.03:
                limb(q, dd * 0.7 + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.4, 0.6))) * 0.9, rr * 0.75, length * 0.55, depth + 1)

    for d, r, ln, at in (((-0.9, 0.35, 0.5), 0.75, 6.4, 6), ((0.95, 0.4, 0.45), 0.7, 6.6, 6), ((0.1, -0.9, 0.5), 0.55, 5.2, 5), ((-0.5, -0.7, 0.4), 0.5, 4.6, 4)):
        limb(trunk[at], Vector(d), r, ln, 0)
    return pk.join('Tree', p)


def ragged_stump(M, name, r, h, seed, broken=0.0):
    """A stump: ridged bark, its cut face ringed, or snapped off in splinters."""
    rng = random.Random(seed)
    bm, top = bmesh.new(), bmesh.new()
    n, rows = 40, 7
    rings = []
    off = [rng.uniform(0, 6) for _ in range(3)]
    ridge = [1 + 0.1 * math.sin(i * math.tau / n * 5 + off[0]) + 0.07 * math.sin(i * math.tau / n * 11 + off[1]) for i in range(n)]
    lip = [h * (1 + broken * (0.5 * math.sin(i * math.tau / n * 2 + off[2]) + rng.uniform(-0.35, 0.5))) for i in range(n)]
    for j in range(rows + 1):
        t = j / rows
        ring = []
        for i in range(n):
            a = i * math.tau / n
            rr = r * ridge[i] * (1 + 0.45 * (1 - t) ** 3)
            ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, -0.2 + (lip[i] + 0.2) * t)))
        rings.append(ring)
    for j in range(rows):
        for i in range(n):
            bm.faces.new((rings[j][i], rings[j][(i + 1) % n], rings[j + 1][(i + 1) % n], rings[j + 1][i]))
    a = [top.verts.new(v.co) for v in rings[-1]]
    b = [top.verts.new((v.co.x * 0.86, v.co.y * 0.86, h * (1 - 0.35 * broken))) for v in rings[-1]]
    c = top.verts.new((0, 0, h * (1 - 0.5 * broken) - 0.02))
    for i in range(n):
        k = (i + 1) % n
        top.faces.new((a[i], a[k], b[k], b[i]))
        top.faces.new((b[i], b[k], c))
    return [kit.mesh_object(name, bm, M['bark']), kit.mesh_object(name + 'top', top, M['heart'])]


def moss(M, rng, n, r, z, tag):
    """Gold moss: short blades in a ring."""
    bm = bmesh.new()
    for _ in range(n):
        a, d = rng.uniform(0, math.tau), r * rng.uniform(0.85, 1.2)
        b = Vector((math.cos(a) * d, math.sin(a) * d, z + rng.uniform(-0.05, 0.05)))
        out = Vector((math.cos(a), math.sin(a), 0)) * rng.uniform(0.0, 0.35) + Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), 0))
        h = rng.uniform(0.15, 0.4)
        s = Vector((-math.sin(a), math.cos(a), 0)) * 0.05
        bm.faces.new([bm.verts.new(q) for q in (b - s, b + s, b + out + Vector((0, 0, h)))])
    return kit.mesh_object(tag, bm, M['moss'])


def candle(M):
    """A fat candle burning in a glass (its rim and foot; the glass between is drawn by the game) on a rooted stump."""
    rng = random.Random(12)
    p = ragged_stump(M, 'stump', 1.35, 1.1, 5)
    p += roots(M, rng, 8, 1.4, 2.7, 0.3, 0.75, 'sr')
    p.append(moss(M, rng, 150, 1.42, 0.95, 'moss'))
    p.append(pk.torus('foot', M['brass'], 0.98, 0.06, (0, 0, 1.18), segs=40, minor=6))
    p.append(pk.torus('rim', M['brass'], 1.06, 0.045, (0, 0, 3.05), segs=40, minor=6))
    p.append(pk.lathe('wax', M['wax'], [(0.9, 1.14), (0.92, 1.9), (0.84, 2.02), (0.7, 1.96)], segs=32))
    p.append(pk.lathe('pool', M['lit'], [(0.7, 1.95), (0.35, 1.9), (0.0, 1.9)], segs=32))
    p.append(pk.lathe('flame', M['flame'], [(0.0, 1.95), (0.12, 2.05), (0.17, 2.25), (0.12, 2.55), (0.05, 2.85), (0.0, 3.02)], segs=12))
    return pk.join('Candle', p)


def stump(M):
    """A tree snapped off long ago."""
    rng = random.Random(77)
    p = ragged_stump(M, 'stump', 1.15, 1.7, 9, broken=0.7)
    p += roots(M, rng, 7, 1.2, 3.4, 0.36, 0.9, 'sr')
    p.append(moss(M, rng, 60, 1.35, 0.3, 'moss'))
    return pk.join('Stump', p)


def branch(M):
    """A dead limb lying where it fell."""
    rng = random.Random(15)
    p = []
    main = [Vector((-3.6 + i * 0.8, 0.5 * math.sin(i * 0.9), 0.38 + 0.28 * math.sin(i * 0.7))) for i in range(10)]
    p.append(tube('main', M['bark'], main, [0.42 * (1 - 0.075 * i) for i in range(10)], 9, 4.0, gnarl=0.3))
    for j, s in ((3, 1), (5, -1), (6, 1), (8, -1)):
        q, d, pts = main[j].copy(), Vector((0.6, s, 0.35)), []
        for _ in range(6):
            pts.append(q.copy())
            d = (d.normalized() + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.6, 0.4))) * 0.35).normalized()
            q += d * 0.42
            q.z = max(0.05, q.z)
        p.append(tube(f'twig{j}', M['bark'], pts, [0.2 * (1 - 0.15 * i) for i in range(6)], 5, j, gnarl=0.1))
    return pk.join('Branch', p)


def wisp(M):
    """Witchlight: a low tuft of glowing threads."""
    rng = random.Random(3)
    a, b = bmesh.new(), bmesh.new()
    for i in range(70):
        ang, r = rng.uniform(0, math.tau), 0.5 * math.sqrt(rng.random())
        o = Vector((math.cos(ang) * r * 1.3, math.sin(ang) * r, 0.02))
        tip = o + Vector((math.cos(ang) * rng.uniform(0.1, 0.55), math.sin(ang) * rng.uniform(0.1, 0.45), rng.uniform(0.15, 0.6) * (1.2 - r)))
        s = Vector((-math.sin(ang), math.cos(ang), 0)) * 0.03
        bm = b if r < 0.22 else a
        bm.faces.new([bm.verts.new(q) for q in (o - s, o + s, tip)])
    return pk.join('Wisp', [kit.mesh_object('threads', a, M['wisp']), kit.mesh_object('core', b, M['wispcore'])])


BUILDERS = {'Tree': tree, 'Candle': candle, 'Stump': stump, 'Branch': branch, 'Wisp': wisp}
