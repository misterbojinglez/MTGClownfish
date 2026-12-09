"""The 3D pieces of the card effects (client/src/scene/cardFx.ts), built in Blender from code: a phantasmal shield
(indestructible), a void hand with its grab as a shape key (exile), a claw of four talons (a green destroy), a dagger (a
black destroy) and a tornado's funnel (an overloaded Cyclonic Rift). Units are game units (a card is 2.5 by 3.5).

Each builder returns one object at the origin:
  Shield   lying flat in XY, facing +Z (bulging up), its point toward -Y (the card's foot), about 2.1 by 2.6
  Hand     the forearm along +Z from -3 to the wrist at 0, the hand above it, palm facing -Y; shape key "Grab" closes it
  Claw     four talons hanging down (-Z) in a row along X, curving toward +Y, their roots at z = 0
  Dagger   point up (+Z), the guard at 0, about 1.6 long
  Tornado  a funnel round +Z from z = 0 (narrow) to z = 10 (wide): three twisted shells, UVs round (u) and up (v)
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector


def _object(name, bm, mat=None, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def principled(name, base, metal=0.0, rough=0.5, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    return m


# ---- the shield ---------------------------------------------------------------------------------------------------

def _heater(t, n):
    """A heater shield's outline, scaled by t about its centre: a straight top, sides swelling and curving to a point."""
    pts = []
    w, h = 1.05, 1.3
    top = h * 0.62
    for i in range(n + 1):
        u = i / n
        # down the right side from the top corner to the point: nearly upright through its upper half, then curving
        # in to the point
        y = top - (top + h) * u
        x = w * max(0.0, 1.0 - u ** 2.3) ** 0.55
        pts.append((x * t, y * t))
    left = [(-x, y) for x, y in reversed(pts[:-1])]
    # across the top, from the left corner to the right (a slight upward bow)
    across = [(-w * t + 2 * w * t * k / 8, (top + 0.05 * math.sin(math.pi * k / 8)) * t) for k in range(1, 8)]
    return across + pts + left


def shield():
    bm = bmesh.new()
    n = 24
    rings = []
    levels = [1.0, 0.94, 0.8, 0.62, 0.42, 0.22]
    for t in levels:
        pts = _heater(t, n)
        bulge = 0.24 * (1 - t * t) + 0.02
        rings.append([bm.verts.new((x, y, bulge)) for x, y in pts])
    # the rim: a raised lip just outside the face, then down to the back
    lip = [bm.verts.new((x, y, 0.09)) for x, y in _heater(1.05, n)]
    edge = [bm.verts.new((x, y, 0.0)) for x, y in _heater(1.08, n)]
    ring_list = [edge, lip] + rings
    m = len(rings[0])
    for a, b in zip(ring_list, ring_list[1:]):
        for i in range(m):
            j = (i + 1) % m
            bm.faces.new((a[i], a[j], b[j], b[i]))
    centre = bm.verts.new((0, 0, 0.27))
    last = rings[-1]
    for i in range(m):
        bm.faces.new((last[i], last[(i + 1) % m], centre))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # how far out each vertex is (UV u: 0 at the centre, 1 at the outer edge; the lip just inside it), so the game can
    # light the rim alone whatever the angle
    levels = [t for t in levels for _ in range(m)] + [1.05] * m + [1.08] * m + [0.0]
    sh = _object('Shield', bm)
    uv = sh.data.uv_layers.new(name='UVMap')
    for poly in sh.data.polygons:
        for li in poly.loop_indices:
            uv.data[li].uv = (levels[sh.data.loops[li].vertex_index] / 1.08, 0.0)
    sol = sh.modifiers.new('t', 'SOLIDIFY')
    sol.thickness = 0.05
    sol.offset = -1.0
    # the boss: a sunburst raised from the face
    bm = bmesh.new()
    rays = 12
    vs = []
    for i in range(rays * 2):
        a = math.tau * i / (rays * 2) + math.pi / 2
        r = 0.42 if i % 2 == 0 else 0.22
        vs.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r + 0.12, 0.27)))
    mid = bm.verts.new((0, 0.12, 0.33))
    for i in range(len(vs)):
        bm.faces.new((vs[i], vs[(i + 1) % len(vs)], mid))
    boss = _object('ShieldBoss', bm, smooth=False)
    # the boss, marked apart (u -1)
    buv = boss.data.uv_layers.new(name='UVMap')
    for d in buv.data:
        d.uv = (-1.0, 0.0)
    sol = boss.modifiers.new('t', 'SOLIDIFY')
    sol.thickness = 0.04
    return join('Shield', [sh, boss])


# ---- the void hand ------------------------------------------------------------------------------------------------

SIDES = 10


def _tube(verts, faces, frames, radii, cap=True):
    """Rings of SIDES verts at each frame (origin, x axis, y axis), joined into a tube; a point cap at the end."""
    start = len(verts)
    for (o, ax, ay), r in zip(frames, radii):
        for k in range(SIDES):
            a = math.tau * k / SIDES
            verts.append(o + ax * (math.cos(a) * r[0]) + ay * (math.sin(a) * r[1]))
    for f in range(len(frames) - 1):
        for k in range(SIDES):
            a, b = start + f * SIDES + k, start + f * SIDES + (k + 1) % SIDES
            faces.append((a, b, b + SIDES, a + SIDES))
    if cap:
        o, ax, ay = frames[-1]
        d = ax.cross(ay).normalized()
        verts.append(o + d * min(radii[-1]) * 0.9)
        tip = len(verts) - 1
        base = start + (len(frames) - 1) * SIDES
        for k in range(SIDES):
            faces.append((base + k, base + (k + 1) % SIDES, tip))
        verts.append(frames[0][0] - frames[0][1].cross(frames[0][2]).normalized() * min(radii[0]) * 0.6)
        root = len(verts) - 1
        for k in range(SIDES):
            faces.append((start + (k + 1) % SIDES, start + k, root))


def _finger(verts, faces, base, lengths, radius, curl, spread, side_tilt=0.0):
    """A finger from its knuckle at base, its segments bending toward the palm (-Y) by curl (radians per joint), fanned
    by spread about Y."""
    d = Vector((math.sin(spread), 0, math.cos(spread)))
    x = Vector((math.cos(spread), 0, -math.sin(spread)))
    p = base.copy()
    frames, radii = [], []
    bend = 0.0
    rot_axis = x
    for i, L in enumerate(lengths):
        r = radius * (1 - 0.12 * i)
        frames.append((p.copy(), x.copy(), (d.cross(x)).normalized()))
        radii.append((r, r * 0.86))
        bend += curl[i]
        q = Matrix.Rotation(bend, 3, rot_axis)
        seg = q @ d
        p = p + seg * L
        # the frame turns with the segment
    frames.append((p.copy(), x.copy(), (seg.cross(x)).normalized()))
    radii.append((radius * 0.62, radius * 0.55))
    # fix up each frame's y axis to follow its own segment
    fixed = []
    dirs = []
    for i in range(len(frames)):
        a = frames[i][0]
        b = frames[i + 1][0] if i + 1 < len(frames) else frames[i][0] + (frames[i][0] - frames[i - 1][0])
        dirs.append((b - a).normalized())
    for (o, ax, _), dd in zip(frames, dirs):
        fixed.append((o, ax, dd.cross(ax).normalized() * -1.0))
    _tube(verts, faces, fixed, radii)


def hand_geometry(grab):
    """The hand and forearm, open (grab 0) or closed in a grasp (grab 1): the same vertices, moved."""
    verts, faces = [], []
    # the forearm: from the elbow (z -3) up to the wrist, a little flattened
    fr = []
    rr = []
    for i in range(9):
        z = -3.0 + 3.0 * i / 8
        fr.append((Vector((0, 0, z)), Vector((1, 0, 0)), Vector((0, 1, 0))))
        w = 0.42 - 0.12 * (i / 8) + 0.03 * math.sin(i / 8 * math.pi)
        rr.append((w, w * 0.78))
    _tube(verts, faces, fr, rr)
    # the palm: a flattened block from the wrist to the knuckles, cupping as it closes
    fr, rr = [], []
    for i in range(6):
        t = i / 5
        z = 0.0 + 1.05 * t
        cup = -0.06 * grab * math.sin(math.pi * t)
        fr.append((Vector((0, cup, z)), Vector((1, 0, 0)), Vector((0, 1, 0))))
        rr.append((0.34 + 0.18 * min(1.0, t * 1.6), 0.16 + 0.03 * math.sin(math.pi * t)))
    _tube(verts, faces, fr, rr)
    # the fingers: index to little, each curling at its three joints
    curl_open = (0.12, 0.14, 0.1)
    curl_shut = (1.35, 1.5, 1.2)
    curl = tuple(a + (b - a) * grab for a, b in zip(curl_open, curl_shut))
    for i, (x, L, r, spread) in enumerate(((-0.36, 0.42, 0.095, -0.12), (-0.12, 0.47, 0.1, -0.04), (0.12, 0.45, 0.097, 0.04), (0.35, 0.36, 0.085, 0.13))):
        base = Vector((x, 0.0, 1.05 + (0.02 if i in (1, 2) else -0.03)))
        _finger(verts, faces, base, (L, L * 0.68, L * 0.52), r, curl, spread * (1 - 0.6 * grab))
    # the thumb: from the side of the palm, out and up when open, folded across the fingers when closed
    tb = Vector((-0.45, -0.08, 0.35))
    spread = -0.75 + 0.55 * grab
    _finger(verts, faces, tb, (0.36, 0.3, 0.24), 0.11, (0.15 + 0.6 * grab, 0.2 + 0.7 * grab, 0.15 + 0.6 * grab), spread)
    return verts, faces


def hand():
    v0, f = hand_geometry(0.0)
    v1, _ = hand_geometry(1.0)
    me = bpy.data.meshes.new('Hand')
    me.from_pydata([tuple(v) for v in v0], [], f)
    me.update()
    me.shade_smooth()
    ob = bpy.data.objects.new('Hand', me)
    bpy.context.scene.collection.objects.link(ob)
    ob.shape_key_add(name='Basis')
    sk = ob.shape_key_add(name='Grab')
    for i, v in enumerate(v1):
        sk.data[i].co = v
    # normals out (the tubes are built consistently, but let Blender settle any cap)
    bpy.context.view_layer.objects.active = ob
    return ob


# ---- the claw ------------------------------------------------------------------------------------------------------

def claw():
    """Four talons in a row, hanging down and hooking forward: tapered, curved horns of keratin."""
    verts, faces = [], []
    for i, x in enumerate((-0.48, -0.16, 0.16, 0.48)):
        L = 1.25 + (0.12 if i in (1, 2) else 0.0)
        frames, radii = [], []
        n = 10
        for k in range(n + 1):
            t = k / n
            # down and curving forward (+Y), the curve tightening toward the tip
            ang = 1.15 * t ** 1.4
            p = Vector((x + 0.04 * (i - 1.5) * t, math.sin(ang) * L * 0.55, -math.sin(t * math.pi * 0.5) * L))
            tang = Vector((0.0, math.cos(ang) * 0.55 * 1.15 * 1.4 * max(t, 0.05) ** 0.4, -math.cos(t * math.pi * 0.5) * math.pi * 0.5)).normalized()
            ax = Vector((1, 0, 0))
            ay = tang.cross(ax).normalized()
            frames.append((p, ax, ay))
            r = 0.13 * (1 - t) ** 0.85 + 0.008
            radii.append((r * 0.8, r))
        _tube(verts, faces, frames, radii)
    me = bpy.data.meshes.new('Claw')
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    me.shade_smooth()
    ob = bpy.data.objects.new('Claw', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---- the dagger ----------------------------------------------------------------------------------------------------

def dagger():
    steel = principled('DaggerSteel', (0.78, 0.78, 0.8), metal=1.0, rough=0.22)
    iron = principled('DaggerIron', (0.07, 0.065, 0.075), metal=1.0, rough=0.38)
    leather = principled('DaggerGrip', (0.06, 0.03, 0.025), rough=0.7)
    gem = principled('DaggerGem', (0.25, 0.04, 0.4), rough=0.2, emit=(0.6, 0.12, 1.0), strength=4.0)
    parts = []
    # the blade: a diamond section narrowing to the point, a fuller line in its middle third
    bm = bmesh.new()
    rings = []
    n = 8
    for k in range(n + 1):
        t = k / n
        z = 0.05 + 1.0 * t
        w = 0.085 * (1 - t ** 1.6) + 0.004
        th = 0.022 * (1 - t) + 0.003
        rings.append([bm.verts.new(v) for v in ((w, 0, z), (0, th, z), (-w, 0, z), (0, -th, z))])
    for a, b in zip(rings, rings[1:]):
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(rings[0])))
    tip = bm.verts.new((0, 0, 1.1))
    for i in range(4):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % 4], tip))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts.append(_object('Blade', bm, steel, smooth=False))
    # the guard: a bar with its ends swept toward the point
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.5, 0.07, 0.06), verts=bm.verts)
    for v in bm.verts:
        v.co.z += 0.06 * (abs(v.co.x) / 0.25) ** 2
    parts.append(_object('Guard', bm, iron, smooth=False))
    # the grip, wrapped, and the pommel with its gem
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.042, radius2=0.048, depth=0.36)
    for v in bm.verts:
        v.co.z -= 0.2
    parts.append(_object('Grip', bm, leather))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.07)
    for v in bm.verts:
        v.co.z -= 0.42
    parts.append(_object('Pommel', bm, iron))
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.035)
    for v in bm.verts:
        v.co.z -= 0.42
        v.co.y -= 0.055
    parts.append(_object('Gem', bm, gem, smooth=False))
    return join('Dagger', parts)


# ---- the tornado ---------------------------------------------------------------------------------------------------

def tornado():
    """A funnel: three shells, each twisted as it rises and wobbling a little, narrow at the ground and opening out,
    UVs round it (u, 0..1) and up it (v, 0..1) for the game's scrolling shader. Open at both ends."""
    verts, faces, uvs = [], [], []
    H = 10.0
    seg, rings = 40, 26
    for s, (scale, twist, phase) in enumerate(((1.0, 2.6, 0.0), (0.82, 3.2, 1.7), (0.62, 3.8, 3.4))):
        start = len(verts)
        for j in range(rings + 1):
            v = j / rings
            z = H * v
            r = (0.35 + 3.4 * v ** 1.7) * scale
            wob = 0.18 * math.sin(v * 7.0 + phase) * v
            for i in range(seg + 1):
                u = i / seg
                a = math.tau * u + twist * v + phase
                verts.append(Vector((math.cos(a) * r + wob, math.sin(a) * r, z)))
                uvs.append((u, v))
        for j in range(rings):
            for i in range(seg):
                a = start + j * (seg + 1) + i
                faces.append((a, a + 1, a + seg + 2, a + seg + 1))
    me = bpy.data.meshes.new('Tornado')
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            uv.data[li].uv = uvs[me.loops[li].vertex_index]
    me.shade_smooth()
    ob = bpy.data.objects.new('Tornado', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---- joining --------------------------------------------------------------------------------------------------------

def join(name, parts):
    for p in parts:
        bpy.context.view_layer.objects.active = p
        for m in list(p.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


BUILDERS = {'Shield': shield, 'Hand': hand, 'Claw': claw, 'Dagger': dagger, 'Tornado': tornado}
