"""A Boros legionnaire, in the pieces the game moves (client/src/scene/legion.ts): a crested helm over a steel and gold
cuirass, red tabard and cape, a round sun shield, and a long spear.

Each piece is built with the joint it turns on at the origin, facing +y, so the game only has to place it: Torso (the
hips' centre; it carries the head), Cape (between the shoulder blades), UpperArm, ForeArm, Thigh and Shin (their upper
joint, hanging down -z; the same piece serves both sides), Shield (its grip, facing +y) and Spear (its grip, pointing
+y). JOINTS are the distances between them, which legion.ts mirrors."""
import math

import bmesh
from mathutils import Vector

import kit
from propkit import box, cyl, join, lathe, sphere, torus
from props import rod

JOINTS = {
    'hip': 1.86,                       # the hips' height, standing
    'hip_x': 0.27, 'thigh': 0.92, 'shin': 0.98,
    'shoulder': (0.66, 0.0, 1.24),     # from the hips' centre
    'upper': 0.62, 'fore': 0.66,
    'cape': (0.0, -0.42, 1.38),
}


def materials():
    return {
        'steel': kit.metal('LegionSteel', (0.66, 0.67, 0.7), rough=0.34, wear=0.16),
        'gold': kit.metal('LegionGold', (0.98, 0.66, 0.24), rough=0.3),
        'red': kit.plain('LegionCloth', (0.36, 0.02, 0.016), rough=0.8, noise_amt=0.2, noise_scale=4.0),
        'plume': kit.plain('LegionPlume', (0.46, 0.02, 0.014), rough=0.9, noise_amt=0.55, noise_scale=16.0),
        'white': kit.plain('LegionLinen', (0.78, 0.73, 0.63), rough=0.85, noise_amt=0.15, noise_scale=5.0),
        'leather': kit.plain('LegionLeather', (0.2, 0.1, 0.05), rough=0.7, noise_amt=0.25, noise_scale=5.0),
        'dark': kit.plain('LegionShadow', (0.012, 0.01, 0.01), rough=0.9),
        'wood': kit.wood('LegionWood', (0.3, 0.17, 0.08), (0.16, 0.085, 0.04)),
    }


def slab(name, mat, outline, depth, at=(0, 0, 0), axis='y'):
    """A flat shape cut from an outline [(across, up), ...] and given a thickness, facing +y (or +z)."""
    bm = bmesh.new()
    def v(p, d):
        return (p[0], d, p[1]) if axis == 'y' else (p[0], p[1], d)
    front = [bm.verts.new(v(p, depth)) for p in outline]
    back = [bm.verts.new(v(p, 0.0)) for p in outline]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(outline)
    for i in range(n):
        bm.faces.new((front[i], front[(i + 1) % n], back[(i + 1) % n], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = kit.mesh_object(name, bm, mat)
    ob.location = at
    return ob


def sun(name, mat, r, depth, at, rays=12, axis='y'):
    """The Legion's sun: long and short points by turns."""
    pts = []
    for i in range(rays * 2):
        a = math.tau * i / (rays * 2) + math.pi / 2
        k = r * ((1.0 if i % 4 == 0 else 0.78) if i % 2 == 0 else 0.5)
        pts.append((math.cos(a) * k, math.sin(a) * k))
    return slab(name, mat, pts, depth, at, axis)


def torso(M):
    p = []
    # the tabard and the leather straps of the skirt, flaring from the belt
    p.append(lathe('hips', M['leather'], [(0.0, -0.12), (0.4, -0.12), (0.44, 0.1), (0.42, 0.3), (0.0, 0.3)], segs=20))
    for i in range(14):
        a = math.tau * i / 14
        out = Vector((math.sin(a), math.cos(a), 0))
        s = box(f'strap{i}', M['red'] if i % 2 else M['leather'], (0.19, 0.05, 0.62), tuple(out * 0.47 + Vector((0, 0, -0.14))), rot=(math.radians(13), 0, -a), bevel=0.015)
        p.append(s)
        p.append(box(f'stud{i}', M['gold'], (0.16, 0.06, 0.09), tuple(out * 0.545 + Vector((0, 0, -0.4))), rot=(math.radians(13), 0, -a), bevel=0.01))
    p.append(box('tabard', M['white'], (0.36, 0.05, 0.95), (0, 0.54, -0.26), rot=(math.radians(8), 0, 0), bevel=0.015))
    p.append(box('tabardHem', M['gold'], (0.38, 0.06, 0.08), (0, 0.6, -0.7), rot=(math.radians(8), 0, 0), bevel=0.01))
    p.append(torus('belt', M['gold'], 0.44, 0.06, (0, 0, 0.27), segs=24, minor=8))
    p.append(sun('buckle', M['gold'], 0.17, 0.08, (0, 0.44, 0.27), rays=6))
    # the cuirass: waisted, deep in the chest
    chest = lathe('cuirass', M['steel'], [(0.0, 0.26), (0.41, 0.28), (0.43, 0.5), (0.55, 0.85), (0.58, 1.1), (0.46, 1.32), (0.24, 1.42), (0.0, 1.44)], segs=28)
    chest.scale = (1.06, 0.8, 1.0)
    p.append(chest)
    # a gold sun on the breast, and the gold edges of the plate
    p.append(sun('breast', M['gold'], 0.27, 0.06, (0, 0.425, 0.92), rays=8))
    p.append(lathe('collar', M['gold'], [(0.2, 1.38), (0.36, 1.34), (0.33, 1.47), (0.22, 1.5)], segs=24))
    # pauldrons: three lames each, the upper rimmed in gold, riding high over the arms
    for sx in (-1, 1):
        for k, (dx, dz, r, tilt) in enumerate(((0.0, 0.0, 0.33, 20), (0.1, -0.13, 0.3, 38), (0.165, -0.27, 0.26, 54))):
            # a dished plate, open beneath, with a rolled gold edge
            plate = lathe(f'lame{sx}{k}', M['steel'], [(0.0, 0.15), (r * 0.45, 0.13), (r * 0.8, 0.07), (r, -0.03), (r * 0.94, -0.05), (0.0, 0.04)], segs=22)
            edge = torus(f'edge{sx}{k}', M['gold'], r, 0.022, (0, 0, -0.03), segs=22, minor=6)
            for o in (plate, edge):
                o.scale = (1.0, 1.15, 1.0)
                o.rotation_euler = (0, sx * math.radians(tilt), 0)
                o.location = (sx * (0.6 + dx), 0, 1.36 + dz)
                p.append(o)
        p.append(sphere(f'bossP{sx}', M['gold'], 0.075, (sx * 0.65, 0, 1.5), scale=(1, 1, 0.6), segs=10))
        # the clasps the cape hangs from
        p.append(sphere(f'clasp{sx}', M['gold'], 0.1, (sx * 0.34, 0.2, 1.4), segs=10))
    # the cape's fold over the shoulders
    roll = torus('mantle', M['red'], 0.36, 0.13, (0, -0.06, 1.4), segs=24, minor=8)
    roll.scale = (1.15, 0.9, 0.7)
    p.append(roll)
    # the head: a closed helm with a T of shadow, cheek plates, a gold brow and a tall crest
    hz = 1.8
    p.append(cyl('neck', M['leather'], 0.17, 0.17, 0.3, (0, 0, 1.36), segs=12))
    p.append(sphere('face', M['dark'], 0.265, (0, 0.03, hz - 0.03), scale=(0.95, 1.05, 1.1), segs=16))
    p.append(lathe('dome', M['steel'], [(0.325, hz - 0.02), (0.335, hz + 0.08), (0.28, hz + 0.25), (0.15, hz + 0.36), (0.0, hz + 0.39)], segs=24))
    # the back and sides of it, open at the face
    bm = bmesh.new()
    n, a0 = 18, math.radians(28)
    rows = [(0.325, hz + 0.0), (0.325, hz - 0.2), (0.3, hz - 0.36), (0.38, hz - 0.46)]
    grid = [[bm.verts.new((r * math.sin(a0 + (math.tau - 2 * a0) * i / n), r * math.cos(a0 + (math.tau - 2 * a0) * i / n), z)) for i in range(n + 1)] for r, z in rows]
    for a, b in zip(grid, grid[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    guard = kit.mesh_object('guard', bm, M['steel'])
    sol = guard.modifiers.new('t', 'SOLIDIFY')
    sol.thickness = 0.04
    p.append(guard)
    for sx in (-1, 1):
        p.append(slab(f'cheek{sx}', M['steel'], [(sx * 0.05, hz - 0.42), (sx * 0.2, hz - 0.4), (sx * 0.22, hz - 0.02), (sx * 0.13, hz - 0.13), (sx * 0.05, hz - 0.16)], 0.05, (0, 0.27, 0)))
    p.append(torus('brow', M['gold'], 0.335, 0.035, (0, 0, hz + 0.0), segs=28, minor=6))
    p.append(slab('nasal', M['gold'], [(-0.05, hz + 0.1), (0.05, hz + 0.1), (0.035, hz - 0.2), (-0.035, hz - 0.2)], 0.06, (0, 0.29, 0)))
    # the crest runs front to back: a gold holder, and the red horsehair standing from it, ragged at its edge
    m = 16
    bm = bmesh.new()
    ring = []
    for i in range(m + 1):
        a = math.radians(8 + 172 * i / m)             # from over the brow to the nape
        c, s = math.cos(a), math.sin(a)
        tall = 0.27 + 0.09 * math.sin(math.pi * i / m) + (0.035 if i % 2 else 0.0)
        w = 0.085 + 0.03 * math.sin(math.pi * i / m)
        lo, hi = 0.33, 0.33 + tall
        y = lambda r: math.cos(a + math.radians(20)) * r
        z = lambda r: hz + math.sin(a + math.radians(20)) * r * 1.05
        ring.append([bm.verts.new((-w * 0.55, y(lo), z(lo))), bm.verts.new((-w, y(hi - 0.05), z(hi - 0.05))), bm.verts.new((0, y(hi), z(hi))),
                     bm.verts.new((w, y(hi - 0.05), z(hi - 0.05))), bm.verts.new((w * 0.55, y(lo), z(lo)))])
    for a, b in zip(ring, ring[1:]):
        for j in range(5):
            bm.faces.new((a[j], a[(j + 1) % 5], b[(j + 1) % 5], b[j]))
    bm.faces.new(ring[0])
    bm.faces.new(list(reversed(ring[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    p.append(kit.mesh_object('crest', bm, M['plume']))
    hold = torus('holder', M['gold'], 0.345, 0.045, (0, 0, 0), segs=28, minor=6)
    hold.rotation_euler = (0, math.radians(90), 0)
    hold.scale = (1.05, 1.0, 1.0)
    hold.location = (0, 0, hz)
    p.append(hold)
    return join('Torso', p)


def cape(M):
    """The cape, hanging from the shoulders and flaring as it falls, in deep folds, a gold hem and the sun on its back."""
    p = []
    W, L, nu, nv = 0.62, 2.55, 22, 16

    def at(u, v, lift=0.0):
        half = W * (0.85 + 0.75 * v)
        x = (u - 0.5) * 2 * half
        fold = 0.085 * math.sin(u * math.tau * 3.5 + 0.6) * (0.25 + v) * min(1.0, 0.12 + (abs(u - 0.5) * 2) ** 1.5 * 2.2 + max(0.0, v - 0.62) * 2)
        return (x, -0.05 - 0.34 * v ** 1.1 - fold - lift + 0.2 * ((u - 0.5) * 2) ** 2 * (1 - 0.6 * v), -L * v)

    def sheet(name, mat, u0, u1, v0, v1, n, m, lift, thick):
        bm = bmesh.new()
        g = [[bm.verts.new(at(u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * j / m, lift)) for i in range(n + 1)] for j in range(m + 1)]
        for j in range(m):
            for i in range(n):
                bm.faces.new((g[j][i], g[j + 1][i], g[j + 1][i + 1], g[j][i + 1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        ob = kit.mesh_object(name, bm, mat)
        s = ob.modifiers.new('t', 'SOLIDIFY')
        s.thickness = thick
        s.offset = 0
        return ob
    p.append(sheet('cloth', M['red'], 0, 1, 0, 1, nu, nv, 0.0, 0.035))
    p.append(sheet('hem', M['gold'], 0, 1, 0.95, 1.0, nu, 1, 0.0, 0.06))
    for a, b in ((0, 0.045), (0.955, 1)):
        p.append(sheet(f'edge{a}', M['gold'], a, b, 0, 0.96, 1, nv, 0.0, 0.06))
    # the sun, laid over the folds
    bm = bmesh.new()
    mid = bm.verts.new(at(0.5, 0.42, 0.06))
    ring = []
    for i in range(32):
        a = math.tau * i / 32
        r = 0.42 if i % 4 == 0 else (0.33 if i % 2 == 0 else 0.2)
        v = 0.42 + math.sin(a) * r / L
        ring.append(bm.verts.new(at(0.5 + math.cos(a) * r / (2 * W * (0.85 + 0.75 * v)), v, 0.06)))
    for i in range(32):
        bm.faces.new((mid, ring[i], ring[(i + 1) % 32]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    s = kit.mesh_object('sun', bm, M['gold'])
    sol = s.modifiers.new('t', 'SOLIDIFY')
    sol.thickness = 0.04
    p.append(s)
    return join('Cape', p)


def upper_arm(M):
    L = JOINTS['upper']
    return join('UpperArm', [
        rod('sleeve', M['red'], 0.17, 0.145, (0, 0, 0.0), (0, 0, -L), segs=14),
        torus('band', M['gold'], 0.16, 0.03, (0, 0, -L * 0.62), segs=16, minor=6),
        sphere('elbow', M['steel'], 0.165, (0, 0, -L), segs=14),
    ])


def fore_arm(M):
    L = JOINTS['fore']
    p = [
        rod('vambrace', M['steel'], 0.16, 0.115, (0, 0, -0.08), (0, 0, -L + 0.12), segs=14),
        torus('cuffTop', M['gold'], 0.155, 0.025, (0, 0, -0.12), segs=16, minor=6),
        torus('cuff', M['gold'], 0.13, 0.028, (0, 0, -L + 0.17), segs=16, minor=6),
        sphere('fist', M['leather'], 0.135, (0, 0, -L), scale=(1.0, 1.15, 0.95), segs=12),
        box('knuckles', M['steel'], (0.2, 0.12, 0.17), (0, 0.09, -L + 0.02), bevel=0.03),
    ]
    return join('ForeArm', p)


def thigh(M):
    L = JOINTS['thigh']
    return join('Thigh', [
        rod('breeches', M['leather'], 0.225, 0.165, (0, 0, 0.05), (0, 0, -L), segs=14),
        box('cuisse', M['steel'], (0.3, 0.12, 0.5), (0, 0.15, -0.5), rot=(math.radians(-4), 0, 0), bevel=0.05),
    ])


def shin(M):
    L = JOINTS['shin']
    greave = lathe('greave', M['steel'], [(0.0, -0.02), (0.17, -0.04), (0.185, -0.25), (0.145, -0.6), (0.14, -0.78), (0.0, -0.78)], segs=18)
    knee = sphere('knee', M['steel'], 0.185, (0, 0.05, 0.0), scale=(1.0, 1.0, 1.1), segs=14)
    return join('Shin', [
        greave, knee,
        torus('kneeRim', M['gold'], 0.175, 0.028, (0, 0.02, -0.12), segs=18, minor=6),
        torus('ankle', M['gold'], 0.145, 0.028, (0, 0, -0.76), segs=16, minor=6),
        box('boot', M['leather'], (0.29, 0.6, 0.22), (0, 0.12, -L + 0.11), bevel=0.06),
        box('toe', M['steel'], (0.27, 0.26, 0.17), (0, 0.3, -L + 0.12), bevel=0.06),
    ])


def shield(M):
    """A round, dished shield: red, a broad gold rim, the sun raised in gold round a steel boss."""
    R = 0.92
    face = lathe('face', M['red'], [(0.0, 0.2), (0.3, 0.185), (0.6, 0.12), (R, 0.0), (R, -0.05), (0.6, 0.06), (0.0, 0.13)], segs=40)
    rim = torus('rim', M['gold'], R, 0.07, (0, 0, -0.01), segs=40, minor=8)
    band = torus('band', M['white'], 0.72, 0.028, (0, 0, 0.085), segs=36, minor=6)
    rays = sun('rays', M['gold'], 0.62, 0.05, (0, 0, 0.15), rays=16, axis='z')
    boss = sphere('boss', M['steel'], 0.2, (0, 0, 0.2), scale=(1, 1, 0.75), segs=18)
    grip = box('strap', M['leather'], (0.12, 0.5, 0.05), (0, 0, -0.02))
    parts = join('Shield', [face, rim, band, rays, boss, grip])
    import bpy
    # built facing up; stood to face +y, and out in front of the fist
    for ob in parts:
        ob.rotation_euler = (math.radians(-90), 0, 0)
        ob.location = (0, 0.12, 0)
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return parts


def spear(M):
    """Pointing +y, the grip at the origin: 1.75 behind the hand, the blade's tip 2.95 ahead of it."""
    p = [
        rod('shaft', M['wood'], 0.055, 0.055, (0, -1.75, 0), (0, 2.2, 0), segs=10),
        rod('butt', M['steel'], 0.02, 0.075, (0, -1.98, 0), (0, -1.68, 0), segs=8),
        rod('wrap', M['red'], 0.07, 0.07, (0, -0.28, 0), (0, 0.28, 0), segs=10),
        rod('socket', M['gold'], 0.075, 0.1, (0, 1.98, 0), (0, 2.26, 0), segs=10),
        sphere('collar', M['gold'], 0.125, (0, 2.0, 0), segs=12),
        rod('tassel', M['plume'], 0.15, 0.05, (0, 1.5, 0), (0, 1.95, 0), segs=9),
    ]
    # a broad leaf blade with a ridge down it
    bm = bmesh.new()
    out = [(0.0, 2.2), (0.12, 2.28), (0.2, 2.45), (0.13, 2.72), (0.0, 2.95)]
    left = [bm.verts.new((-x, y, 0)) for x, y in out[1:-1]]
    right = [bm.verts.new((x, y, 0)) for x, y in out[1:-1]]
    foot, tip = bm.verts.new((0, 2.2, 0)), bm.verts.new((0, 2.95, 0))
    for sz in (-1, 1):
        ridge = [foot] + [bm.verts.new((0, y, sz * h)) for (_, y), h in zip(out[1:-1], (0.055, 0.06, 0.04))] + [tip]
        for side in (left, right):
            edge = [foot] + side + [tip]
            for i in range(4):
                vs = []
                for v in (edge[i], edge[i + 1], ridge[i + 1], ridge[i]):
                    if v not in vs:
                        vs.append(v)
                bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    p.append(kit.mesh_object('blade', bm, M['steel']))
    return join('Spear', p)


BUILDERS = {'Torso': torso, 'Cape': cape, 'UpperArm': upper_arm, 'ForeArm': fore_arm, 'Thigh': thigh, 'Shin': shin, 'Shield': shield, 'Spear': spear}
