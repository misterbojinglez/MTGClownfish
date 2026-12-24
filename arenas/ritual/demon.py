"""The demon of a lost player's defeat: a black, horned, winged colossus from the waist up, one skinned body.

    blender -b --factory-startup -P demon.py                 # out/demon.glb (compressed for the game: README)
    blender -b --factory-startup -P demon.py -- look         # out/demon_front.png, out/demon_side.png: how he reads

His body is muscles laid on as ellipsoids and tapering limbs, melted into one skin (a voxel remesh, smoothed), then
roughened. Every shape knows which bone it hangs on, so the skin's weights come from the shapes nearest each point. The
wings are bat's: an arm, a wrist, four long fingers and the skin between them, each stretch of it carried by the bones on
either side, so they furl. He faces -y (the game's +z) and stands in a pit whose edge is z = 0, his arms and wings out.
Every bone points straight up with no turn of its own, so the game can pose him in his own axes (scene/demon.ts, which
mirrors the names in BONES).

Vertex colours, for the game's shader: red how open the skin is to the sky (its hollows are dark), green how near the
wing's bones a point of its skin is (1 on them), blue 1 on the wings' skin.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import kit  # noqa: E402
import propkit as pk  # noqa: E402

OUT = os.path.join(HERE, 'out')
V = Vector


def mir(p, s):
    return V((p[0] * s, p[1], p[2]))


ARM = V((0.74, -0.1, -0.665)).normalized()
SHOULDER = V((2.3, 0.05, 4.45))
ELBOW = SHOULDER + ARM * 2.75
WRIST = ELBOW + V((0.7, -0.32, -0.64)).normalized() * 2.7
KNUCKLE = WRIST + V((0.7, -0.3, -0.65)).normalized() * 0.75
W_ROOT, W_ELBOW, W_WRIST = V((0.85, 0.85, 4.4)), V((3.5, 1.25, 7.7)), V((7.6, 1.3, 8.9))
W_TIPS = [V((14.2, 1.2, 8.3)), V((13.0, 1.2, 3.4)), V((9.4, 1.2, 0.1)), V((5.4, 1.2, -1.0))]
W_ANCHOR = V((1.15, 0.85, 1.2))

# name: (parent, where its joint is)
BONES = {'Root': (None, V((0, 0, 0))), 'Spine': ('Root', V((0, 0, 0.6))), 'Chest': ('Spine', V((0, 0, 2.4))), 'Neck': ('Chest', V((0, 0.1, 4.9))),
         'Head': ('Neck', V((0, -0.05, 5.7))), 'Jaw': ('Head', V((0, -0.25, 6.0)))}
for side, s in (('L', 1), ('R', -1)):
    BONES[f'Arm{side}'] = ('Chest', mir(SHOULDER, s))
    BONES[f'Fore{side}'] = (f'Arm{side}', mir(ELBOW, s))
    BONES[f'Hand{side}'] = (f'Fore{side}', mir(WRIST, s))
    BONES[f'Claw{side}'] = (f'Hand{side}', mir(KNUCKLE, s))
    BONES[f'WingA{side}'] = ('Chest', mir(W_ROOT, s))
    BONES[f'WingB{side}'] = (f'WingA{side}', mir(W_ELBOW, s))
    for i in range(4):
        BONES[f'Wing{i + 1}{side}'] = (f'WingB{side}', mir(W_WRIST, s))


# ---- the body -------------------------------------------------------------------------------------------------------

HEAD, HEAD_AT = 1.32, V((0, 0.0, 5.45))


def big(p):
    """A point of the head, as modelled at life size, where it lies on the finished one."""
    return HEAD_AT + (V(p) - HEAD_AT) * HEAD


class Flesh:
    """Shapes to melt together, each with the bones it hangs on."""

    def __init__(self):
        self.bm = bmesh.new()
        self.shapes = []

    def ball(self, c, r, bones, tilt=0.0):
        c, r = V(c), V(r)
        if 'Head' in bones or 'Jaw' in bones:
            c, r = big(c), r * HEAD
        rot = Matrix.Rotation(tilt, 4, 'Y')
        m = Matrix.Translation(c) @ rot @ Matrix.Diagonal((*r, 1))
        bmesh.ops.create_uvsphere(self.bm, u_segments=24, v_segments=14, radius=1.0, matrix=m)
        inv, mean = m.inverted(), min(r)
        self.shapes.append((lambda p: ((inv @ p).length - 1) * mean, bones))

    def limb(self, a, b, ra, rb, bones):
        a, b = V(a), V(b)
        if 'Head' in bones or 'Jaw' in bones:
            a, b, ra, rb = big(a), big(b), ra * HEAD, rb * HEAD
        ax = b - a
        ln = ax.length
        q = ax.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        bmesh.ops.create_cone(self.bm, cap_ends=True, segments=20, radius1=ra, radius2=rb, depth=ln, matrix=Matrix.Translation((a + b) / 2) @ q)
        for c, r in ((a, ra), (b, rb)):
            bmesh.ops.create_uvsphere(self.bm, u_segments=20, v_segments=12, radius=r, matrix=Matrix.Translation(c))

        def dist(p):
            t = max(0.0, min(1.0, (p - a).dot(ax) / (ln * ln)))
            return (p - a - ax * t).length - (ra + (rb - ra) * t)
        self.shapes.append((dist, bones))

    def weights(self, p, soft=0.22):
        ds = [(d(p), b) for d, b in self.shapes]
        lo = min(d for d, _ in ds)
        w = {}
        for d, bones in ds:
            k = math.exp(-((d - lo) / soft) ** 2)
            if k > 0.01:
                for name, share in bones.items():
                    w[name] = w.get(name, 0) + k * share
        top = sorted(w.items(), key=lambda x: -x[1])[:4]
        t = sum(x for _, x in top)
        return {n: x / t for n, x in top}


def body():
    f = Flesh()
    # the trunk, from down in the pit up to the ribs
    f.limb((0, 0.05, -4.5), (0, 0.05, -1.0), 1.9, 1.35, {'Root': 1})
    f.ball((0, 0.05, -0.5), (1.3, 0.95, 1.0), {'Root': 1})
    f.limb((0, 0.0, -0.2), (0, 0.0, 1.4), 0.98, 0.98, {'Spine': 0.8, 'Root': 0.2})
    f.limb((0, 0.05, 1.4), (0, 0.05, 2.6), 0.98, 1.15, {'Spine': 0.7, 'Chest': 0.3})
    f.ball((0, 0.1, 3.4), (1.82, 1.02, 1.6), {'Chest': 1})
    for s in (-1, 1):
        S = 'L' if s > 0 else 'R'
        arm, fore, hand = f'Arm{S}', f'Fore{S}', f'Hand{S}'
        f.limb((s * 0.5, -0.66, 4.25), (s * 1.5, -0.55, 4.2), 0.34, 0.42, {'Chest': 1})
        f.limb((s * 0.42, -0.74, 3.75), (s * 1.42, -0.62, 3.8), 0.32, 0.36, {'Chest': 1})
        f.limb((s * 0.4, -0.8, 3.42), (s * 1.2, -0.7, 3.36), 0.17, 0.2, {'Chest': 1})
        for z, w, r in ((2.35, 0.42, 0.33), (1.68, 0.4, 0.31), (1.02, 0.38, 0.3), (0.3, 0.34, 0.36)):
            f.ball((s * 0.4, -0.86, z), (w, 0.24, r), {'Spine': 1 if z < 2 else 0.5, 'Chest': 0.001 if z < 2 else 0.5})
        for k in range(4):      # ribs' teeth down the flank
            f.limb((s * 1.35, -0.35, 2.9 - k * 0.42), (s * 0.85, -0.8, 2.6 - k * 0.42), 0.2, 0.15, {'Chest': 0.7, 'Spine': 0.3})
        f.limb((s * 0.95, 0.35, 1.7), (s * 1.75, 0.35, 3.9), 0.4, 0.62, {'Chest': 1})
        f.limb((s * 0.35, 0.2, 5.25), (s * 1.95, 0.12, 4.75), 0.42, 0.56, {'Chest': 1})
        f.limb((s * 0.3, -0.55, 4.55), (s * 2.0, -0.35, 4.72), 0.14, 0.17, {'Chest': 1})      # collar bone
        # the arm
        sh, el, wr = mir(SHOULDER, s), mir(ELBOW, s), mir(WRIST, s)
        d1, d2 = (el - sh).normalized(), (wr - el).normalized()
        f.ball(sh + V((s * 0.08, 0, 0.05)), (0.82, 0.76, 0.8), {arm: 0.6, 'Chest': 0.4})
        f.limb(sh, el, 0.5, 0.4, {arm: 1})
        up = V((s * 0.665, 0, 0.74))
        f.limb(sh + d1 * 0.85 + up * 0.18 - V((0, 0.18, 0)), sh + d1 * 1.95 + up * 0.16 - V((0, 0.2, 0)), 0.42, 0.36, {arm: 1})
        f.limb(sh + d1 * 0.7 - up * 0.2 + V((0, 0.15, 0)), sh + d1 * 2.2 - up * 0.16 + V((0, 0.12, 0)), 0.42, 0.28, {arm: 1})
        f.ball(el, (0.4, 0.4, 0.4), {arm: 0.5, fore: 0.5})
        f.limb(el + d2 * 0.1, wr, 0.42, 0.25, {fore: 1})
        f.limb(el + d2 * 0.35 + up * 0.14, el + d2 * 1.3 + up * 0.08, 0.38, 0.3, {fore: 1})
        f.limb(el + d2 * 0.35 - up * 0.16, el + d2 * 1.2 - up * 0.1, 0.32, 0.24, {fore: 1})
        # the hand: a broad palm and long knuckled fingers, spread
        kn = mir(KNUCKLE, s)
        f.limb(wr, kn, 0.3, 0.42, {hand: 1})
        d3 = (kn - wr).normalized()
        across = d3.cross(V((0, 1, 0))).normalized() * s
        for i in range(4):
            o = across * (i - 1.5) * 0.27
            dirn = (d3 + across * (i - 1.5) * 0.24 + V((0, -0.12, 0))).normalized()
            a = kn + o
            ln = (0.62, 0.74, 0.72, 0.58)[i]
            b = a + dirn * ln
            c = b + (dirn + V((0, -0.5, 0))).normalized() * ln * 0.75
            f.limb(a - dirn * 0.15, b, 0.17, 0.135, {f'Claw{S}': 1})
            f.limb(b, c, 0.135, 0.09, {f'Claw{S}': 1})
            f.claws = getattr(f, 'claws', []) + [(c, ((dirn + V((0, -0.8, 0))).normalized()), 0.55, 0.1, f'Claw{S}')]
        th = wr + d3 * 0.35 - across * 0.35
        td = (d3 * 0.6 - across * 1.0 + V((0, -0.35, 0))).normalized()
        f.limb(wr + d3 * 0.2, th + td * 0.35, 0.2, 0.17, {hand: 1})
        f.limb(th + td * 0.35, th + td * 0.8, 0.16, 0.1, {hand: 1})
        f.claws.append((th + td * 0.8, (td + d3 * 0.5).normalized(), 0.45, 0.1, hand))
        f.claws.append((el - d1 * 0.05 + V((0, 0.25, 0)), (V((0, 0.8, 0)) + d1 * 0.9).normalized(), 0.75, 0.17, fore))      # elbow spur
        for k, (px, pz) in enumerate(((2.2, 5.1), (2.75, 4.95), (1.6, 5.2))):
            f.claws.append((V((s * px, 0.15, pz)), V((s * 0.45, 0.35, 0.9)).normalized(), (0.75, 0.6, 0.5)[k], 0.17, 'Chest' if k != 1 else arm))
        # where the wing springs from
        f.limb(mir((0.5, 0.6, 3.6), s), mir(W_ROOT, s) + V((s * 0.2, 0.1, 0.3)), 0.45, 0.4, {'Chest': 1})
    # neck and head (made large, to read from the table's height: HEAD): heavy brow, high cheeks, a long jaw
    f.limb((0, 0.2, 4.7), (0, -0.05, 5.75), 0.72, 0.52, {'Neck': 0.7, 'Chest': 0.3})
    f.ball((0, -0.02, 6.45), (0.64, 0.76, 0.72), {'Head': 1})
    f.limb((0, -0.05, 6.75), (0, 0.45, 6.6), 0.55, 0.45, {'Head': 1})
    f.limb((0, -0.45, 6.15), (0, -0.78, 6.05), 0.4, 0.24, {'Head': 1})
    f.limb((0, -0.66, 6.6), (0, -0.9, 6.18), 0.13, 0.17, {'Head': 1})      # nose
    f.ball((0, -0.42, 5.72), (0.42, 0.42, 0.2), {'Jaw': 1})
    f.limb((0, -0.55, 5.72), (0, -0.82, 5.55), 0.27, 0.16, {'Jaw': 1})      # chin
    for s in (-1, 1):
        f.limb((0, -0.7, 6.62), (s * 0.55, -0.5, 6.92), 0.15, 0.17, {'Head': 1})      # brow, slanting up and out
        f.ball((s * 0.42, -0.5, 6.22), (0.2, 0.22, 0.16), {'Head': 1})
        f.limb((s * 0.45, -0.15, 5.85), (s * 0.18, -0.62, 5.66), 0.17, 0.15, {'Jaw': 1})
        f.limb((s * 0.6, 0.05, 6.4), (s * 1.25, 0.25, 6.95), 0.17, 0.03, {'Head': 1})      # ear
    return f


def horn(p0, d0, length, r, curl, n=16, segs=12, ridges=0.0):
    """A horn from p0 off along d0, curling toward `curl`."""
    pts, rad, d, p = [], [], V(d0).normalized(), V(p0)
    for i in range(n + 1):
        t = i / n
        pts.append(p.copy())
        rad.append(max(0.008, r * (1 - t) ** 0.8 * (1 + ridges * (i % 2))))
        d = (d + V(curl) / n).normalized()
        p += d * length / n
    return pts, rad


def tube_into(bm, pts, rad, segs):
    rings, side = [], V((1, 0, 0))
    n = len(pts)
    for i, p in enumerate(pts):
        t = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        side = side - t * side.dot(t)
        side = side.normalized() if side.length > 1e-4 else t.orthogonal().normalized()
        up = t.cross(side)
        rings.append([bm.verts.new(p + (side * math.cos(a) + up * math.sin(a)) * rad[i]) for a in (k * math.tau / segs for k in range(segs))])
    for a, b in zip(rings, rings[1:]):
        for k in range(segs):
            bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return rings


def finish(ob, weigh):
    """Vertex groups from a function of each point's index."""
    groups = {}
    for v in ob.data.vertices:
        for name, w in weigh(v.index, v.co).items():
            if w < 0.004:
                continue
            g = groups.get(name) or groups.setdefault(name, ob.vertex_groups.new(name=name))
            g.add([v.index], w, 'REPLACE')
    return ob


def build():
    kit.clear_scene()
    M = {'skin': kit.plain('DemonSkin', (0.02, 0.017, 0.022), rough=0.5, noise_amt=0.0), 'horn': kit.plain('DemonHorn', (0.05, 0.04, 0.038), rough=0.35, noise_amt=0.0),
         'wing': kit.plain('DemonWing', (0.03, 0.02, 0.03), rough=0.6, noise_amt=0.0), 'eye': kit.glow('DemonEyes', (1.0, 0.75, 0.25), 12.0)}
    parts = []
    f = body()
    ob = kit.mesh_object('Body', f.bm, M['skin'])
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    rm = ob.modifiers.new('melt', 'REMESH')
    rm.mode, rm.voxel_size = 'VOXEL', 0.05
    sm = ob.modifiers.new('smooth', 'SMOOTH')
    sm.factor, sm.iterations = 0.5, 7
    for m in ('melt', 'smooth'):
        bpy.ops.object.modifier_apply(modifier=m)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -4.2], context='VERTS')
    bm.normal_update()
    moves = []
    for v in bm.verts:
        p = v.co
        # sinews drawn along the body, and a hide of small folds
        n = noise.ridged_multi_fractal(V((p.x * 2.6, p.y * 2.6, p.z * 0.9)) + V((abs(p.x), 0, 0)), 0.9, 2.1, 4, 0.9, 2.0) - 1.0
        k = noise.fractal(p * 7.0, 0.8, 2.0, 3)
        fine = 0.35 if p.z > 5.3 else 1.0
        moves.append(v.normal * (0.028 * n + 0.014 * k) * fine)
    for v, d in zip(bm.verts, moves):
        v.co += d
    bm.to_mesh(ob.data)
    bm.free()
    dc = ob.modifiers.new('thin', 'DECIMATE')
    dc.ratio = 0.3
    bpy.ops.object.modifier_apply(modifier='thin')
    ob.data.shade_smooth()
    finish(ob, lambda i, p: f.weights(p))
    parts.append(ob)

    # horns, claws and spurs
    bm = bmesh.new()
    owner = []

    def spike(pts, rad, segs, bone):
        if bone in ('Head', 'Jaw'):
            pts, rad = [big(p) for p in pts], [r * HEAD for r in rad]
        n0 = len(bm.verts)
        tube_into(bm, pts, rad, segs)
        owner.extend([bone] * (len(bm.verts) - n0))
    for s in (-1, 1):
        spike(*horn((s * 0.42, 0.0, 6.95), (s * 0.95, 0.1, 0.55), 3.4, 0.31, (s * -1.5, -0.25, 1.9), n=26, ridges=0.12), 14, 'Head')
        spike(*horn((s * 0.25, -0.35, 7.05), (s * 0.4, -0.35, 0.8), 0.75, 0.12, (0, 0.3, 0.3), n=8), 8, 'Head')
        for k in range(4):
            u = 0.12 + 0.24 * k
            x, yy, z = 0.46 * u, -0.965 + 0.42 * u * u, 5.88 + 0.14 * u * u
            spike(*horn((s * x, yy, z + 0.1), (0, -0.05, -1), 0.15 + 0.13 * (k == 2), 0.05, (0, 0, 0), n=4), 6, 'Head')
            spike(*horn((s * (x + 0.05), yy + 0.02, z - 0.11), (0, -0.05, 1), 0.12 + 0.08 * (k == 1), 0.045, (0, 0, 0), n=4), 6, 'Jaw')
    for (p, d, ln, r, bone) in f.claws:
        spike(*horn(p - d * 0.08, d, ln, r, (0, -0.35 if 'Claw' in bone else 0, -0.2), n=8), 8, bone)
    for k in range(6):      # down the spine
        spike(*horn((0, 0.75 + 0.25 * math.sin(k * 0.6), 5.0 - k * 0.75), (0, 0.9, 0.5), 0.6, 0.15, (0, 0, 0.3), n=6), 7, 'Chest' if k < 3 else 'Spine')
    hb = kit.mesh_object('Horns', bm, M['horn'])
    hb.data.shade_smooth()
    parts.append(finish(hb, lambda i, p: {owner[i]: 1.0}))

    # eyes: slanting almonds under the brow; and the fire down his throat
    bm = bmesh.new()
    eyes = []
    for s in (-1, 1):
        c = V((s * 0.28, -0.755, 6.5))
        u, w = V((s * 0.185, 0.06, 0.095)), V((0, -0.02, 0.062))
        ring = [bm.verts.new(big(c + u * math.cos(a) + w * math.sin(a) * (1.0 if math.sin(a) < 0 else 0.55))) for a in (k * math.tau / 14 for k in range(14))]
        mid = bm.verts.new(big(c + V((0, -0.035, 0))))
        for k in range(14):
            bm.faces.new((ring[k], ring[(k + 1) % 14], mid) if s < 0 else (ring[(k + 1) % 14], ring[k], mid))
        eyes += ['Head'] * 15
    # (a grin drawn up at the corners, wrapped round the muzzle)
    grin = []
    for i in range(13):
        a = (i / 12 - 0.5) * 2
        x, yy = 0.46 * a, -0.94 + 0.42 * a * a
        up = 0.14 * a * a
        half = 0.1 * (1 - a * a) ** 0.5 + 0.004
        grin.append([bm.verts.new(big((x, yy, 5.88 + up + k * half))) for k in (-1, 1)])
    for g, h in zip(grin, grin[1:]):
        bm.faces.new((g[0], h[0], h[1], g[1]))
    eyes += ['Head'] * 26
    eo = kit.mesh_object('Eyes', bm, M['eye'])
    parts.append(finish(eo, lambda i, p: {eyes[i]: 1.0}))

    # ---- wings
    bones_bm, skin_bm = bmesh.new(), bmesh.new()
    bw, sw, near = [], [], []

    def bar(pts, rad, bone_at):
        for ring, pt in zip(tube_into(bones_bm, pts, rad, 9), range(len(pts))):
            bw.extend([bone_at(pt / (len(pts) - 1))] * len(ring))
    for s in (-1, 1):
        S = 'L' if s > 0 else 'R'
        A, B = f'WingA{S}', f'WingB{S}'
        root, elbow, wrist, anchor = (mir(p, s) for p in (W_ROOT, W_ELBOW, W_WRIST, W_ANCHOR))
        tips = [mir(p, s) for p in W_TIPS]
        lerp = lambda a, b, t: a + (b - a) * t
        smooth = lambda t: t * t * (3 - 2 * t)
        # the wing's arm in one piece, its joint a knuckle
        pts = [lerp(root, elbow, t / 10) + V((0, 0, 0.35 * math.sin(math.pi * t / 10))) for t in range(10)] + [lerp(elbow, wrist, t / 10) + V((0, 0, 0.4 * math.sin(math.pi * t / 10))) for t in range(11)]
        rad = [0.42 - 0.012 * t + 0.08 * math.sin(math.pi * t / 10) for t in range(10)] + [0.36 - 0.016 * t for t in range(11)]

        def hang(t):
            b = smooth(max(0.0, min(1.0, (t * 20 - 8) / 4)))
            w = {A: 1 - b, B: b}
            return {A: 0.6, 'Chest': 0.4} if t < 0.08 else w
        bar(pts, rad, hang)
        # each finger bows a little, away from the next below it
        bows = [V((0, 0, 1.0)), V((s * 0.9, 0, 0.5)), V((s * 0.8, 0, 0.1)), V((0, 0, 0))]

        def ray(i, t):
            return lerp(wrist, tips[i], t) + bows[i] * math.sin(math.pi * t) * 0.9 + V((0, 0.35 * t * t, 0))
        for i in range(4):
            bar([ray(i, t / 16) for t in range(17)], [0.2 * (1 - t / 16) ** 0.7 + 0.025 for t in range(17)], lambda t, i=i: {f'Wing{i + 1}{S}': 1.0})
            spike_pts, spike_rad = horn(tips[i] + V((0, 0.35, 0)), tips[i] - wrist, 0.7, 0.07, (0, -0.3, -0.3), n=5)
            bar(spike_pts, spike_rad, lambda t, i=i: {f'Wing{i + 1}{S}': 1.0})
        cl, cr = horn(wrist, (s * 0.25, -0.2, 1), 1.5, 0.2, (s * 0.9, -0.6, 0.1), n=8)
        bar(cl, cr, lambda t: {B: 1.0})

        def panel(fn, wt, nu, nv):
            grid = []
            for j in range(nv + 1):
                row = []
                for i in range(nu + 1):
                    u, v = i / nu, j / nv
                    row.append(skin_bm.verts.new(fn(u, v)))
                    sw.append(wt(u, v))
                    near.append(max(0.0, 1 - 14 * min(u, 1 - u) * (0.25 + v)))
                grid.append(row)
            for j in range(nv):
                for i in range(nu):
                    q = (grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])
                    skin_bm.faces.new(q)
        for i in range(3):
            def fn(u, v, i=i):
                reach = v * (1 - 0.2 * math.sin(math.pi * u) ** 0.8) * (1 - 0.02 * math.sin(u * 31))
                p = lerp(ray(i, reach), ray(i + 1, reach), u)
                return p + V((0, 0.75 * math.sin(math.pi * u) * math.sin(math.pi * min(1, v * 0.62 + 0.05)), 0))
            panel(fn, lambda u, v, i=i: {f'Wing{i + 1}{S}': 1 - smooth(u), f'Wing{i + 2}{S}': smooth(u)}, 14, 18)

        def arm(u):
            return lerp(wrist, elbow, u / 0.55) + V((0, 0, 0.4 * math.sin(math.pi * u / 0.55))) if u < 0.55 else lerp(elbow, root, (u - 0.55) / 0.45) + V((0, 0, 0.35 * math.sin(math.pi * (u - 0.55) / 0.45)))

        def last(u, v):
            low = lerp(tips[3] + V((0, 0.35, 0)), anchor, u) + V((0, 0, 1.5 * math.sin(math.pi * u)))
            p = lerp(arm(u), low, v)
            return p + V((0, 0.6 * math.sin(math.pi * u) * math.sin(math.pi * v * 0.7), 0))

        def lastw(u, v):
            top = {B: 1.0} if u < 0.5 else ({B: 0.5, A: 0.5} if u < 0.6 else {A: 1.0})
            low = {f'Wing4{S}': 1 - smooth(u), 'Chest': smooth(u)}
            k = v if u > 0.12 else max(v, 1 - u / 0.12)
            w = {}
            for d, m in ((top, 1 - k), (low, k)):
                for n, x in d.items():
                    w[n] = w.get(n, 0) + x * m
            return w
        panel(last, lastw, 18, 16)
    wb = kit.mesh_object('WingBones', bones_bm, M['skin'])
    wb.data.shade_smooth()
    parts.append(finish(wb, lambda i, p: bw[i]))
    ws = kit.mesh_object('WingSkin', skin_bm, M['wing'])
    ws.data.shade_smooth()
    parts.append(finish(ws, lambda i, p: sw[i]))

    # ---- vertex colours: how open each point is
    solid = [o for o in parts if o.name.split('.')[0] in ('Body', 'WingBones', 'Horns')]
    vv, ff = [], []
    for o in solid:
        k = len(vv)
        vv += [v.co.copy() for v in o.data.vertices]
        ff += [[i + k for i in p.vertices] for p in o.data.polygons]
    tree = BVHTree.FromPolygons(vv, ff)
    rng = random.Random(4)
    rays = []
    while len(rays) < 28:
        d = V((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
        if 0.1 < d.length < 1:
            rays.append(d.normalized())
    for o in parts:
        skin = o.name.startswith('WingSkin')
        at = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for v in o.data.vertices:
            open_, n = 0.0, v.normal
            if skin or o.name.startswith('Eyes'):
                open_ = 1.0
            else:
                tot = 0.0
                for d in rays:
                    k = d.dot(n)
                    if k > 0.08:
                        tot += k
                        if tree.ray_cast(v.co + n * 0.03, d, 1.6)[0] is None:
                            open_ += k
                open_ /= tot or 1
            at.data[v.index].color = (open_, near[v.index] if skin else 0.0, 1.0 if skin else 0.0, 1.0)

    # ---- the skeleton
    arm_d = bpy.data.armatures.new('Demon')
    rig = bpy.data.objects.new('Demon', arm_d)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (par, at) in BONES.items():
        e = arm_d.edit_bones.new(name)
        e.head, e.tail = at, at + V((0, 0, 0.5))
        e.roll = 0
        if par:
            e.parent = arm_d.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in parts:
        o.parent = rig
        o.modifiers.new('rig', 'ARMATURE').object = rig
    return rig, parts


def main():
    rig, parts = build()
    os.makedirs(OUT, exist_ok=True)
    print('triangles', {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in parts})
    if 'look' not in sys.argv:
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'demon.glb'), export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
                                  export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_texcoords=False, export_yup=True)
        return
    sc = kit.use_cycles(48)
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.09, 0.07, 0.13, 1)
    for o in parts:
        for m in o.data.materials:
            for n in m.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED' and 'look' in sys.argv:
                    n.inputs['Base Color'].default_value = (0.13, 0.11, 0.13, 1)
                    for l in list(n.inputs['Base Color'].links):
                        m.node_tree.links.remove(l)
    for col, e, at in (((1, 0.42, 0.12), 5200, (3, -7, -4)), ((0.55, 0.3, 1.0), 6000, (-9, 6, 13)), ((1, 0.6, 0.3), 1500, (10, -10, 9))):
        ld = bpy.data.lights.new('l', 'AREA')
        ld.energy, ld.color, ld.size = e, col, 4
        lo = bpy.data.objects.new('l', ld)
        lo.location = at
        kit.look_at(lo, (0, 0, 4))
        sc.collection.objects.link(lo)
    for tag, at, tgt, lens, res in (('front', (0, -40, 7), (0, 0, 4), 45, (1500, 900)), ('head', (2.6, -9, 7.2), (0, 0, 5.4), 45, (900, 900))):
        cam = bpy.data.objects.new(tag, bpy.data.cameras.new(tag))
        cam.data.lens = lens
        cam.location = at
        kit.look_at(cam, tgt)
        sc.collection.objects.link(cam)
        sc.camera = cam
        sc.render.resolution_x, sc.render.resolution_y = res
        sc.render.filepath = os.path.join(OUT, f'demon_{tag}.png')
        bpy.ops.render.render(write_still=True)


main()
