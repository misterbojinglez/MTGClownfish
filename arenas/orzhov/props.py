"""The basilica's furniture, each built at the origin standing on z = 0, facing +y (toward the table when placed):
a compound pillar with gilded base and capital, a pew, a hooded statue holding the guild's scales on a plinth, a
bronze brazier with live coals, and a candelabrum. One function per prop; each returns a joined object."""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

import kit


def materials():
    return {
        'stone': kit.plain('PillarStone', (0.11, 0.105, 0.12), rough=0.55, noise_amt=0.3, noise_scale=0.8),
        'stone_light': kit.plain('StatueStone', (0.30, 0.29, 0.31), rough=0.75, noise_amt=0.35, noise_scale=2.5),
        'black': kit.marble('PropBlackMarble', (0.01, 0.01, 0.012), (0.22, 0.2, 0.18), (0.02, 0.02, 0.024), rough=0.14, scale=0.6),
        'gold': kit.metal('PropGold', (1.0, 0.70, 0.28), rough=0.24),
        'bronze': kit.metal('Bronze', (0.55, 0.36, 0.17), rough=0.36, wear=0.2),
        'wood': kit.wood('PewWood', (0.30, 0.10, 0.045), (0.16, 0.05, 0.02)),
        'coals': kit.glow('Coals', (1.0, 0.36, 0.08), 18.0),
        'wax': kit.plain('Wax', (0.85, 0.80, 0.68), rough=0.5, noise_amt=0.05),
        'flame': kit.glow('Flame', (1.0, 0.72, 0.32), 40.0),
    }


# ---- building blocks ----------------------------------------------------------------------------------------------

def _obj(name, bm, mat):
    return kit.mesh_object(name, bm, mat)


def box(name, mat, size, loc, rot=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    ob = _obj(name, bm, mat)
    ob.location = loc
    ob.rotation_euler = rot
    if bevel:
        m = ob.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = 2
    return ob


def cyl(name, mat, r1, r2, h, loc, segs=32, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=h)
    ob = _obj(name, bm, mat)
    ob.location = (loc[0], loc[1], loc[2] + h / 2)
    ob.rotation_euler = rot
    return ob


def torus(name, mat, R, r, loc, segs=48, minor=12):
    bm = bmesh.new()
    verts = []
    for i in range(segs):
        a = math.tau * i / segs
        ring = []
        for j in range(minor):
            b = math.tau * j / minor
            p = Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
            ring.append(bm.verts.new(p))
        verts.append(ring)
    for i in range(segs):
        for j in range(minor):
            a, b = verts[i][j], verts[(i + 1) % segs][j]
            c, d = verts[(i + 1) % segs][(j + 1) % minor], verts[i][(j + 1) % minor]
            bm.faces.new((a, b, c, d))
    ob = _obj(name, bm, mat)
    ob.location = loc
    return ob


def sphere(name, mat, r, loc, scale=(1, 1, 1), segs=24):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=r)
    ob = _obj(name, bm, mat)
    ob.location = loc
    ob.scale = scale
    return ob


def lathe(name, mat, profile, segs=48, loc=(0, 0, 0)):
    """Spin a profile [(radius, z), ...] round the z axis (closed at both ends when a radius is 0)."""
    bm = bmesh.new()
    rings = []
    for (r, z) in profile:
        ring = []
        for i in range(segs):
            a = math.tau * i / segs
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
    for ring in (rings[0], rings[-1]):
        if len(set(tuple(v.co) for v in ring)) > 1:
            bm.faces.new(ring)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = _obj(name, bm, mat)
    ob.location = loc
    return ob


def join(name, parts):
    """Join a prop's parts into one object per material (Pillar_PropGold, Pillar_PillarStone, ...), origin at the
    prop's foot. One material per object is how blender-to-web expects parts: its build_web_glb.py copies each object
    and refills the copy's material list, which in Blender 5 resets every face to the first material (a pillar joined
    into a single object baked entirely as stone). It joins each prop back into one mesh itself."""
    by_mat = {}
    for p in parts:
        for m in list(p.modifiers):
            bpy.context.view_layer.objects.active = p
            bpy.ops.object.modifier_apply(modifier=m.name)
        by_mat.setdefault(p.data.materials[0].name, []).append(p)
    out = []
    for mat_name, group in by_mat.items():
        bpy.ops.object.select_all(action='DESELECT')
        for p in group:
            p.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        if len(group) > 1:
            bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = f'{name}_{mat_name}'
        ob.data.name = ob.name
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        # sharp edges by angle written into the mesh (shade_auto_smooth would add a modifier)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
        out.append(ob)
    return out


# ---- the props ----------------------------------------------------------------------------------------------------

PILLAR_H = 30.0


def pillar(M):
    """A compound column: square plinth, gilded base rings, a black marble core ringed with eight colonnettes,
    a gilded bell capital with a ring of leaves, and a square abacus; the shaft goes on up past the capital."""
    p = []
    p.append(box('plinth', M['stone'], (5.8, 5.8, 1.4), (0, 0, 0.7), bevel=0.08))
    p.append(box('plinthCap', M['gold'], (5.2, 5.2, 0.3), (0, 0, 1.55), bevel=0.06))
    p.append(lathe('base', M['gold'], [(0, 1.7), (2.45, 1.7), (2.45, 1.95), (2.15, 2.25), (2.3, 2.55), (1.95, 2.95), (1.8, 3.2), (0, 3.2)]))
    shaft_h = 16.0
    p.append(cyl('core', M['black'], 1.55, 1.55, shaft_h, (0, 0, 3.1), segs=40))
    for i in range(8):
        a = math.tau * i / 8
        p.append(cyl(f'col{i}', M['stone'], 0.42, 0.42, shaft_h, (math.cos(a) * 1.62, math.sin(a) * 1.62, 3.1), segs=16))
    for z in (3.1 + shaft_h * 0.5,):
        p.append(torus('band', M['gold'], 1.95, 0.16, (0, 0, z)))
    cap0 = 3.1 + shaft_h
    p.append(torus('necking', M['gold'], 1.95, 0.2, (0, 0, cap0 + 0.1)))
    p.append(lathe('bell', M['gold'], [(0, cap0), (1.9, cap0), (2.0, cap0 + 0.9), (2.35, cap0 + 1.8), (2.8, cap0 + 2.5), (0, cap0 + 2.5)]))
    # leaves curling out of the bell
    for ring, (r, z, s) in enumerate(((1.95, cap0 + 0.9, 0.55), (2.3, cap0 + 1.75, 0.6))):
        n = 10
        for i in range(n):
            a = math.tau * (i + 0.5 * ring) / n
            leaf = sphere(f'leaf{ring}{i}', M['gold'], s, (math.cos(a) * r, math.sin(a) * r, z), scale=(0.55, 0.3, 1.0), segs=10)
            leaf.rotation_euler = (0.0, 0.5, a)
            p.append(leaf)
    p.append(box('abacus', M['stone'], (6.2, 6.2, 0.7), (0, 0, cap0 + 2.85), bevel=0.08))
    p.append(box('abacusTrim', M['gold'], (6.35, 6.35, 0.18), (0, 0, cap0 + 2.55), bevel=0.04))
    upper = PILLAR_H - (cap0 + 3.2)
    p.append(cyl('upper', M['stone'], 2.3, 2.3, upper, (0, 0, cap0 + 3.2), segs=8))
    return join('Pillar', p)


def pew(M):
    """A pew, 9 long, facing +y: seat, a raked back, and carved end panels with scrolled tops."""
    p = []
    L = 9.0
    p.append(box('seat', M['wood'], (L, 1.7, 0.22), (0, 0, 1.25), bevel=0.05))
    p.append(box('apron', M['wood'], (L, 0.12, 0.6), (0, 0.72, 0.95), bevel=0.03))
    back = box('back', M['wood'], (L, 0.2, 2.0), (0, -0.85, 2.3), rot=(math.radians(-8), 0, 0), bevel=0.05)
    p.append(back)
    p.append(box('rail', M['wood'], (L + 0.1, 0.42, 0.18), (0, -1.0, 3.32), bevel=0.06))
    p.append(box('kneeler', M['wood'], (L - 0.4, 0.5, 0.25), (0, 1.9, 0.45), bevel=0.05))
    for sx in (-1, 1):
        x = sx * (L / 2 + 0.12)
        p.append(box(f'end{sx}', M['wood'], (0.3, 2.3, 2.9), (x, -0.1, 1.45), bevel=0.06))
        scroll = cyl(f'scroll{sx}', M['wood'], 0.55, 0.55, 0.34, (x - 0.17 * 0, -0.65, 2.95), segs=20, rot=(0, math.radians(90), 0))
        scroll.location = (x + 0.17 * sx * -1, -0.65, 3.2)
        p.append(scroll)
        p.append(box(f'panel{sx}', M['wood'], (0.36, 1.5, 1.6), (x, 0.0, 1.5), bevel=0.12))
    return join('Pew', p)


def statue(M):
    """A hooded figure on a plinth, holding the guild's scales: a robe falling in folds, a deep hood, hands joined
    at the chest over a gilded balance."""
    p = []
    p.append(box('plinth', M['stone'], (3.6, 3.6, 2.6), (0, 0, 1.3), bevel=0.1))
    p.append(box('plinthTrim', M['gold'], (3.75, 3.75, 0.22), (0, 0, 2.5), bevel=0.05))
    p.append(box('plinthFoot', M['stone'], (4.0, 4.0, 0.4), (0, 0, 0.2), bevel=0.06))
    z0 = 2.6
    # the robe: a lathed bell with folds pressed into it
    prof = [(0, z0), (1.45, z0), (1.4, z0 + 0.8), (1.15, z0 + 2.6), (0.92, z0 + 4.2), (0.86, z0 + 4.9), (0.95, z0 + 5.4), (0.7, z0 + 5.9), (0, z0 + 5.95)]
    robe = lathe('robe', M['stone_light'], prof, segs=64)
    for v in robe.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        r = math.hypot(v.co.x, v.co.y)
        if r > 0.01:
            t = max(0.0, 1.0 - (v.co.z - z0) / 5.0)
            k = 1.0 + 0.07 * t * math.sin(a * 9.0) + 0.03 * math.sin(a * 23.0)
            v.co.x *= k
            v.co.y *= k
    p.append(robe)
    # shoulders and hood
    p.append(sphere('shoulders', M['stone_light'], 1.0, (0, 0, z0 + 5.5), scale=(1.15, 0.85, 0.55)))
    hood = sphere('hood', M['stone_light'], 0.78, (0, -0.05, z0 + 6.5), scale=(0.95, 1.05, 1.15))
    p.append(hood)
    p.append(sphere('hoodTip', M['stone_light'], 0.45, (0, -0.42, z0 + 7.05), scale=(0.8, 0.9, 0.9)))
    # the face in shadow: a dark hollow at the hood's front
    p.append(sphere('face', M['stone'], 0.5, (0, 0.5, z0 + 6.35), scale=(0.75, 0.45, 0.85)))
    # arms folded forward to the chest
    for sx in (-1, 1):
        arm = cyl(f'arm{sx}', M['stone_light'], 0.34, 0.26, 1.7, (sx * 0.7, 0.35, z0 + 4.0), segs=16, rot=(math.radians(-70), 0, math.radians(sx * 25)))
        p.append(arm)
    p.append(sphere('hands', M['stone_light'], 0.32, (0, 1.0, z0 + 4.35), scale=(1.3, 0.9, 0.9)))
    # the scales: a post, a beam, two dishes on cords
    bz = z0 + 4.4
    p.append(cyl('post', M['gold'], 0.06, 0.06, 1.6, (0, 1.15, bz - 0.4), segs=10))
    p.append(cyl('beam', M['gold'], 0.05, 0.05, 2.2, (0, 1.15, bz + 1.15), segs=10, rot=(0, math.radians(90), 0)))
    beam = p[-1]
    beam.location = (0, 1.15, bz + 1.15)
    for sx in (-1, 1):
        x = sx * 1.05
        for k in (-1, 1):
            cord = cyl(f'cord{sx}{k}', M['gold'], 0.015, 0.015, 1.15, (x + k * 0.22, 1.15, bz - 0.05), segs=6,
                       rot=(0, math.radians(k * 11), 0))
            p.append(cord)
        p.append(lathe(f'dish{sx}', M['gold'], [(0, 0), (0.42, 0.12), (0.46, 0.2), (0.0, 0.2)], segs=24, loc=(x, 1.15, bz - 0.25)))
    return join('Statue', p)


def brazier(M):
    """A bronze bowl of live coals on three curved legs."""
    p = []
    for i in range(3):
        a = math.tau * i / 3
        leg = cyl(f'leg{i}', M['bronze'], 0.12, 0.09, 3.2, (math.cos(a) * 0.95, math.sin(a) * 0.95, 0.0), segs=10,
                  rot=(math.radians(-12) * math.sin(a) * -1, math.radians(12) * math.cos(a), 0))
        p.append(leg)
        p.append(sphere(f'foot{i}', M['bronze'], 0.2, (math.cos(a) * 1.15, math.sin(a) * 1.15, 0.12)))
    p.append(torus('ring', M['bronze'], 0.85, 0.07, (0, 0, 1.3), segs=32, minor=8))
    p.append(lathe('bowl', M['bronze'], [(0.0, 2.6), (0.55, 2.62), (1.1, 2.9), (1.45, 3.35), (1.55, 3.6), (1.62, 3.68), (1.5, 3.7), (1.42, 3.62), (0.0, 3.4)], segs=40))
    coals = lathe('coals', M['coals'], [(0, 3.55), (1.3, 3.5), (1.0, 3.62), (0.5, 3.72), (0, 3.75)], segs=24)
    for v in coals.data.vertices:
        v.co.z += 0.05 * math.sin(v.co.x * 7) * math.cos(v.co.y * 6)
    p.append(coals)
    p.append(torus('lip', M['gold'], 1.58, 0.07, (0, 0, 3.66), segs=40, minor=8))
    return join('Brazier', p)


def candelabrum(M):
    """A tall gilded stand of five candles."""
    p = []
    p.append(lathe('foot', M['gold'], [(0, 0), (1.0, 0), (0.9, 0.2), (0.35, 0.5), (0.2, 0.9), (0, 0.9)], segs=32))
    p.append(cyl('stem', M['gold'], 0.1, 0.1, 5.2, (0, 0, 0.9), segs=12))
    for z in (2.2, 4.0):
        p.append(sphere(f'knop{z}', M['gold'], 0.22, (0, 0, z)))
    top = 6.1
    xs = (-1.4, -0.7, 0.0, 0.7, 1.4)
    p.append(box('arm', M['gold'], (2.95, 0.14, 0.14), (0, 0, top - 0.25), bevel=0.04))
    for i, x in enumerate(xs):
        h = top + (0.35 if x == 0 else 0.0)
        p.append(cyl(f'cup{i}', M['gold'], 0.12, 0.22, 0.25, (x, 0, h - 0.25), segs=12))
        p.append(cyl(f'candle{i}', M['wax'], 0.1, 0.1, 0.9, (x, 0, h), segs=12))
        p.append(cyl(f'flame{i}', M['flame'], 0.075, 0.0, 0.32, (x, 0, h + 0.92), segs=8))
    return join('Candelabrum', p)


BUILDERS = {'Pillar': pillar, 'Pew': pew, 'Statue': statue, 'Brazier': brazier, 'Candelabrum': candelabrum}
