"""The fortress's furniture, each built at the origin standing on z = 0, facing +y (toward the table when placed):
a winged knight in stone on a pedestal, holding a burning sword point-down; an iron brazier with live coals and flames;
a rack of spears; a training dummy; an archery target on its easel; barrels; crates with a shield against them; and a
Legion banner on its pole. One function per prop; each returns its parts joined into one object per material."""
import math

import bmesh
from mathutils import Matrix, Vector

import kit
from propkit import box, cyl, join, lathe, sphere, torus


def materials():
    return {
        'stone': kit.plain('PedestalStone', (0.58, 0.51, 0.4), rough=0.85, noise_amt=0.3, noise_scale=1.2),
        'statue': kit.plain('StatueStone', (0.6, 0.6, 0.58), rough=0.55, noise_amt=0.28, noise_scale=3.0),
        'steel': kit.metal('Steel', (0.6, 0.61, 0.64), rough=0.32, wear=0.18),
        'iron': kit.metal('Iron', (0.13, 0.12, 0.12), rough=0.55, wear=0.2),
        'gold': kit.metal('PropGold', (0.95, 0.64, 0.24), rough=0.3),
        'wood': kit.wood('Wood', (0.42, 0.25, 0.12), (0.24, 0.13, 0.06)),
        'wood_dark': kit.wood('WoodDark', (0.24, 0.14, 0.07), (0.12, 0.06, 0.03)),
        'burlap': kit.plain('Burlap', (0.5, 0.39, 0.23), rough=0.95, noise_amt=0.4, noise_scale=9.0),
        'leather': kit.plain('Leather', (0.26, 0.14, 0.07), rough=0.7, noise_amt=0.25, noise_scale=5.0),
        'red': kit.plain('LegionRed', (0.45, 0.05, 0.035), rough=0.7, noise_amt=0.18, noise_scale=4.0),
        'white': kit.plain('TargetWhite', (0.8, 0.76, 0.67), rough=0.85, noise_amt=0.2, noise_scale=4.0),
        'coals': kit.glow('Coals', (1.0, 0.3, 0.06), 10.0),
        'flame': kit.glow('Flame', (1.0, 0.48, 0.12), 9.0),
        'blade': kit.glow('Blade', (1.0, 0.5, 0.12), 10.0),
    }


def rod(name, mat, r1, r2, start, end, segs=10):
    """A cylinder (or cone) from start to end, r1 at start, r2 at end."""
    a, b = Vector(start), Vector(end)
    d = b - a
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=d.length)
    ob = kit.mesh_object(name, bm, mat)
    ob.location = (a + b) / 2
    ob.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    return ob


def feather(name, mat, root, length, width, angle, sweep, droop=0.0):
    """A long flight feather from root: a flattened, tapering ellipsoid pointing along `angle` (up from horizontal,
    outward) and swept back by `sweep`."""
    ob = sphere(name, mat, 0.5, (0, 0, 0), scale=(length, 0.07, width), segs=12)
    d = Vector((math.cos(angle) * math.cos(sweep), -math.cos(angle) * math.sin(sweep), math.sin(angle)))
    ob.location = Vector(root) + d * (length * 0.5)
    ob.rotation_euler = (droop, -angle, -sweep)
    return ob


# ---- the props --------------------------------------------------------------------------------------------------------

def statue(M):
    """A winged knight in pale stone on a sandstone pedestal: armoured, helmed, both hands on the pommel of a sword
    held point-down before him, its blade burning; great wings rising behind."""
    p = []
    # the pedestal
    p.append(box('plinth', M['stone'], (3.6, 3.6, 0.5), (0, 0, 0.25), bevel=0.06))
    p.append(box('die', M['stone'], (2.9, 2.9, 2.4), (0, 0, 1.7), bevel=0.05))
    p.append(box('cap', M['stone'], (3.4, 3.4, 0.4), (0, 0, 3.1), bevel=0.06))
    p.append(box('band', M['gold'], (2.96, 2.96, 0.14), (0, 0, 2.6), bevel=0.02))
    # a gold shield plaque on the front of the die
    sh = lathe('plaque', M['gold'], [(0, 0), (0.42, 0), (0.42, 0.07), (0, 0.07)], segs=5)
    sh.rotation_euler = (math.radians(-90), 0, math.radians(90))
    sh.location = (0, 1.46, 1.8)
    sh.scale = (1.0, 1.25, 1.0)
    p.append(sh)
    z0 = 3.3
    S = M['statue']
    # legs, armoured
    for sx in (-1, 1):
        p.append(cyl(f'leg{sx}', S, 0.3, 0.36, 1.9, (sx * 0.36, 0, z0 + 0.15), segs=16))
        p.append(box(f'boot{sx}', S, (0.42, 0.7, 0.3), (sx * 0.36, 0.12, z0 + 0.15), bevel=0.06))
        p.append(sphere(f'knee{sx}', S, 0.22, (sx * 0.36, 0.12, z0 + 1.0), segs=12))
    # the skirt of the hauberk, then the breastplate and the shoulders
    p.append(lathe('skirt', S, [(0.0, z0 + 1.55), (0.78, z0 + 1.55), (0.66, z0 + 2.4), (0.0, z0 + 2.4)], segs=28))
    chest = lathe('chest', S, [(0.0, z0 + 2.3), (0.62, z0 + 2.3), (0.74, z0 + 2.9), (0.8, z0 + 3.45), (0.55, z0 + 3.75), (0.0, z0 + 3.8)], segs=28)
    chest.scale = (1.15, 0.78, 1.0)
    p.append(chest)
    p.append(torus('belt', M['gold'], 0.7, 0.07, (0, 0, z0 + 2.35), segs=28, minor=8))
    for sx in (-1, 1):
        pa = sphere(f'pauldron{sx}', S, 0.46, (sx * 0.86, 0, z0 + 3.55), scale=(1.0, 0.9, 0.75), segs=16)
        p.append(pa)
        # the arm down and in to the pommel
        elbow = (sx * 0.86, 0.1, z0 + 2.6)
        p.append(rod(f'upperarm{sx}', S, 0.21, 0.18, (sx * 0.88, 0.0, z0 + 3.45), elbow, segs=12))
        p.append(rod(f'forearm{sx}', S, 0.18, 0.15, elbow, (sx * 0.16, 0.62, z0 + 2.72), segs=12))
        p.append(sphere(f'elbow{sx}', S, 0.2, elbow, segs=10))
        p.append(sphere(f'gauntlet{sx}', S, 0.17, (sx * 0.15, 0.62, z0 + 2.68), segs=10))
    # the helm: rounded, with a brow ridge, a cheek guard either side and a gold crest
    p.append(sphere('helm', S, 0.36, (0, 0, z0 + 4.15), scale=(0.9, 1.0, 1.08), segs=18))
    p.append(cyl('neck', S, 0.22, 0.22, 0.35, (0, 0, z0 + 3.7), segs=12))
    p.append(box('brow', S, (0.62, 0.2, 0.1), (0, 0.28, z0 + 4.2), bevel=0.03))
    p.append(box('crest', M['gold'], (0.1, 0.7, 0.32), (0, -0.05, z0 + 4.55), bevel=0.04))
    # the sword, point-down before him: pommel and grip in his hands, the guard, the burning blade
    p.append(sphere('pommel', M['gold'], 0.13, (0, 0.66, z0 + 3.02), segs=10))
    p.append(cyl('grip', M['leather'], 0.07, 0.07, 0.5, (0, 0.66, z0 + 2.5), segs=10))
    p.append(box('guard', M['gold'], (0.9, 0.14, 0.14), (0, 0.66, z0 + 2.46), bevel=0.04))
    blade = bmesh.new()
    w, t = 0.15, 0.05
    top, tip = z0 + 2.4, z0 + 0.06
    vs = [blade.verts.new(v) for v in ((-w, -t, top), (w, -t, top), (w, t, top), (-w, t, top),
                                        (-w * 0.9, -t, tip + 0.5), (w * 0.9, -t, tip + 0.5), (w * 0.9, t, tip + 0.5), (-w * 0.9, t, tip + 0.5))]
    tipv = blade.verts.new((0, 0, tip))
    for f in ((0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        blade.faces.new([vs[i] for i in f])
    for a, b in ((4, 5), (5, 6), (6, 7), (7, 4)):
        blade.faces.new((vs[a], vs[b], tipv))
    bmesh.ops.recalc_face_normals(blade, faces=blade.faces)
    bo = kit.mesh_object('blade', blade, M['blade'])
    bo.location = (0, 0.66, 0)
    p.append(bo)
    # the wings: from his shoulder blades, raised behind him and a little to the sides, swept back: a leading edge
    # arching up and out to a tip above his head, broad flight feathers hanging from it in an overlapping fan, shorter
    # coverts over their roots
    for sx in (-1, 1):
        root = Vector((sx * 0.38, -0.5, z0 + 3.4))
        out = Vector((sx * math.cos(math.radians(38)), -math.sin(math.radians(38)), 0.0))
        up = Vector((0, 0, 1))
        normal = out.cross(up).normalized()

        def at(u, v):
            return root + out * u + up * v
        wrist, tip = at(1.0, 1.7), at(1.55, 3.7)
        p.append(rod(f'arm{sx}', S, 0.2, 0.15, root, wrist, segs=10))
        p.append(rod(f'hand{sx}', S, 0.15, 0.06, wrist, tip, segs=10))
        p.append(sphere(f'wrist{sx}', S, 0.18, tuple(wrist), segs=10))

        def plume(name, base, ang, length, width, lift=0.0):
            d = (out * math.cos(ang) + up * math.sin(ang)).normalized()
            y = normal - d * normal.dot(d)
            y.normalize()
            x = y.cross(d)
            f = sphere(name, S, 0.5, (0, 0, 0), scale=(width, 0.12, length), segs=12)
            f.matrix_world = Matrix((
                (x.x, y.x, d.x, 0), (x.y, y.y, d.y, 0), (x.z, y.z, d.z, 0), (0, 0, 0, 1))) @ Matrix.Diagonal((width, 0.12, length, 1.0))
            f.location = base + d * (length * 0.5) + normal * lift
            p.append(f)
        n = 10
        for i in range(n):
            t = i / (n - 1)
            base = root.lerp(wrist, t / 0.55) if t < 0.55 else wrist.lerp(tip, (t - 0.55) / 0.45)
            # inner feathers hang straight down, the outer ones fan out and up toward the tip
            ang = math.radians(-92 + 92 * t ** 1.3)
            length = 1.5 + 1.3 * math.sin(math.pi * (0.2 + 0.65 * t))
            plume(f'primary{sx}{i}', base, ang, length, 0.62)
        for i in range(7):
            t = i / 6
            base = root.lerp(wrist, 0.15 + 0.85 * t / 0.7) if t < 0.7 else wrist.lerp(tip, (t - 0.7) / 0.3 * 0.6)
            ang = math.radians(-96 + 70 * t)
            plume(f'covert{sx}{i}', base, ang, 0.95 + 0.3 * math.sin(math.pi * t), 0.6, lift=0.08)
    return join('Statue', p)


def brazier(M):
    """A deep iron bowl on three splayed legs, banded in gold, heaped with coals and burning."""
    p = []
    for i in range(3):
        a = math.tau * i / 3 + math.pi / 2
        p.append(rod(f'leg{i}', M['iron'], 0.09, 0.07, (math.cos(a) * 0.95, math.sin(a) * 0.95, 0.1), (math.cos(a) * 0.5, math.sin(a) * 0.5, 2.05), segs=10))
        p.append(sphere(f'foot{i}', M['iron'], 0.13, (math.cos(a) * 0.95, math.sin(a) * 0.95, 0.1), segs=8))
    p.append(torus('ring', M['iron'], 0.55, 0.05, (0, 0, 0.9), segs=24, minor=6))
    p.append(lathe('bowl', M['iron'], [(0.0, 1.9), (0.45, 1.92), (0.85, 2.15), (1.08, 2.55), (1.12, 2.75), (1.0, 2.72), (0.8, 2.4), (0.0, 2.38)], segs=36))
    p.append(torus('rim', M['gold'], 1.1, 0.06, (0, 0, 2.74), segs=40, minor=8))
    p.append(torus('band', M['gold'], 0.92, 0.04, (0, 0, 2.3), segs=36, minor=6))
    coals = sphere('coals', M['coals'], 0.9, (0, 0, 2.55), scale=(1.0, 1.0, 0.28), segs=20)
    p.append(coals)
    # the fire: tongues of flame, tallest in the middle
    for i, (x, y, h, r) in enumerate(((0, 0, 1.6, 0.42), (0.38, 0.12, 1.1, 0.3), (-0.34, 0.22, 1.0, 0.28), (0.1, -0.4, 1.2, 0.3), (-0.25, -0.25, 0.9, 0.26))):
        p.append(lathe(f'flame{i}', M['flame'], [(0.0, 2.6), (r, 2.65), (r * 0.9, 2.6 + h * 0.35), (r * 0.45, 2.6 + h * 0.7), (0.0, 2.6 + h)], segs=12, loc=(x, y, 0)))
    return join('Brazier', p)


def weapon_rack(M):
    """A rack of spears: two posts on feet, a slotted lower rail and an upper bar, six spears standing in it."""
    p = []
    for sx in (-1, 1):
        p.append(box(f'post{sx}', M['wood'], (0.22, 0.22, 2.6), (sx * 1.7, 0, 1.3), bevel=0.03))
        p.append(box(f'foot{sx}', M['wood'], (0.3, 1.3, 0.18), (sx * 1.7, 0, 0.09), bevel=0.03))
        p.append(sphere(f'knob{sx}', M['wood'], 0.14, (sx * 1.7, 0, 2.65), segs=10))
    p.append(box('rail', M['wood'], (3.6, 0.32, 0.16), (0, 0, 0.5), bevel=0.03))
    p.append(box('bar', M['wood'], (3.6, 0.16, 0.16), (0, -0.12, 2.15), bevel=0.03))
    for i in range(6):
        x = -1.25 + i * 0.5
        lean = math.radians(5)
        foot = Vector((x, 0.0, 0.2))
        top = Vector((x, -math.sin(lean) * 3.5, 0.2 + math.cos(lean) * 3.5))
        p.append(rod(f'shaft{i}', M['wood_dark'], 0.045, 0.045, foot, top, segs=8))
        tipv = top + (top - foot).normalized() * 0.5
        p.append(rod(f'head{i}', M['steel'], 0.1, 0.0, top, tipv, segs=4))
        p.append(torus(f'collar{i}', M['iron'], 0.055, 0.02, tuple(top - Vector((0, -0.01, 0.05))), segs=10, minor=4))
    return join('WeaponRack', p)


def dummy(M):
    """A training dummy: a post on a crossed foot, a padded body and head of sacking, wooden arms, a red sash."""
    p = []
    p.append(box('footA', M['wood'], (1.6, 0.24, 0.2), (0, 0, 0.1), bevel=0.03))
    p.append(box('footB', M['wood'], (0.24, 1.6, 0.2), (0, 0, 0.1), bevel=0.03))
    p.append(cyl('post', M['wood'], 0.13, 0.11, 1.5, (0, 0, 0.2), segs=12))
    p.append(lathe('body', M['burlap'], [(0.0, 1.35), (0.42, 1.4), (0.5, 1.8), (0.52, 2.3), (0.46, 2.6), (0.2, 2.72), (0.0, 2.72)], segs=20))
    p.append(sphere('head', M['burlap'], 0.3, (0, 0, 3.0), scale=(1.0, 0.95, 1.05), segs=14))
    p.append(torus('rope', M['leather'], 0.47, 0.04, (0, 0, 1.95), segs=20, minor=6))
    p.append(rod('arms', M['wood'], 0.08, 0.08, (-0.95, 0.05, 2.35), (0.95, 0.05, 2.35), segs=10))
    sash = box('sash', M['red'], (0.16, 0.08, 1.4), (0.0, 0.47, 2.05), rot=(0, math.radians(32), 0))
    p.append(sash)
    return join('Dummy', p)


def target(M):
    """An archery target: a straw boss painted in red and white rings on a wooden easel, leaning back, two arrows in it."""
    p = []
    # the easel: two front legs and one behind
    for sx in (-1, 1):
        p.append(rod(f'leg{sx}', M['wood'], 0.06, 0.06, (sx * 0.7, 0.35, 0.0), (sx * 0.5, -0.05, 2.35), segs=8))
    p.append(rod('legBack', M['wood'], 0.06, 0.06, (0, -0.95, 0.0), (0, -0.15, 2.2), segs=8))
    p.append(box('ledge', M['wood'], (1.5, 0.22, 0.1), (0, 0.18, 0.75), bevel=0.02))
    tilt = math.radians(-14)
    centre = Vector((0, 0.32, 1.6))
    normal = Vector((0, math.cos(tilt), -math.sin(tilt)))
    for i, (r, mat) in enumerate(((0.85, 'white'), (0.68, 'red'), (0.51, 'white'), (0.34, 'red'), (0.17, 'gold'))):
        d = cyl(f'ring{i}', M[mat], r, r, 0.12 + i * 0.012, (0, 0, 0), segs=36)
        d.rotation_euler = (math.radians(90) + tilt, 0, 0)
        d.location = centre - normal * 0.06
        p.append(d)
    for k, (u, v) in enumerate(((0.22, 0.18), (-0.3, -0.1))):
        hit = centre + Vector((u, 0, v)) + normal * 0.02
        p.append(rod(f'arrow{k}', M['wood_dark'], 0.02, 0.02, hit, hit + normal * 0.9 + Vector((0.08 * (0.5 - k), 0, 0.05)), segs=6))
        fl = box(f'fletch{k}', M['red'], (0.02, 0.18, 0.12), tuple(centre + Vector((u, 0, v)) + normal * 0.85))
        p.append(fl)
    return join('Target', p)


def barrels(M):
    """Three barrels: hooped staves, two standing and one smaller in front."""
    p = []
    prof = [(0.0, 0.0), (0.5, 0.0), (0.6, 0.35), (0.64, 0.7), (0.6, 1.05), (0.5, 1.4), (0.0, 1.4)]
    for k, (x, y, s) in enumerate(((-0.7, -0.2, 1.0), (0.65, -0.35, 1.05), (0.05, 0.75, 0.8))):
        b = lathe(f'barrel{k}', M['wood'], [(r * s, z * s) for r, z in prof], segs=20, loc=(x, y, 0))
        p.append(b)
        for z in (0.18, 0.5, 0.9, 1.22):
            r = 0.5 + 0.14 * math.sin(math.pi * z / 1.4)
            p.append(torus(f'hoop{k}{z}', M['iron'], (r + 0.012) * s, 0.025 * s, (x, y, z * s), segs=20, minor=5))
        p.append(cyl(f'lid{k}', M['wood_dark'], 0.48 * s, 0.48 * s, 0.03, (x, y, 1.39 * s), segs=20))
    return join('Barrels', p)


def crates(M):
    """Crates stacked by the wall, framed in darker planks, a round Legion shield leaning on them."""
    p = []
    for k, (x, y, z, s, rz) in enumerate(((-0.65, 0, 0, 1.2, 0.05), (0.62, 0.1, 0, 1.1, -0.12), (-0.4, 0.05, 1.2, 1.0, 0.3))):
        p.append(box(f'crate{k}', M['wood'], (s, s, s), (x, y, z + s / 2), rot=(0, 0, rz), bevel=0.03))
        # the frame: battens round each face
        for (dx, dy, sx_, sy_) in ((0, s / 2, s + 0.04, 0.06), (0, -s / 2, s + 0.04, 0.06), (s / 2, 0, 0.06, s + 0.04), (-s / 2, 0, 0.06, s + 0.04)):
            for zz in (z + 0.06, z + s - 0.06):
                b = box(f'batten{k}{dx}{dy}{zz}', M['wood_dark'], (sx_, sy_, 0.12), (0, 0, 0))
                c, sn = math.cos(rz), math.sin(rz)
                b.location = (x + dx * c - dy * sn, y + dx * sn + dy * c, zz)
                b.rotation_euler = (0, 0, rz)
                p.append(b)
    # the shield: red, a gold rim and boss, tipped back against the crates
    sh = cyl('shield', M['red'], 0.72, 0.72, 0.1, (0, 0, 0), segs=32)
    sh.rotation_euler = (math.radians(70), 0, math.radians(8))
    sh.location = (0.75, 0.75, 0.68)
    p.append(sh)
    rim = torus('shieldRim', M['gold'], 0.72, 0.05, (0, 0, 0), segs=32, minor=6)
    rim.rotation_euler = sh.rotation_euler
    rim.location = (0.75, 0.73, 0.69)
    p.append(rim)
    boss = sphere('boss', M['gold'], 0.16, (0.75, 0.8, 0.7), scale=(1, 0.6, 1), segs=12)
    p.append(boss)
    return join('Crates', p)


def banner(M):
    """A Legion banner on its pole: a stone foot, a dark pole with a gold spear-point, a crossbar, and the long red
    cloth hanging from it, stirring a little, a gold sun on it and gold down its edges."""
    p = []
    p.append(box('foot', M['stone'], (1.0, 1.0, 0.45), (0, 0, 0.225), bevel=0.05))
    p.append(cyl('pole', M['wood_dark'], 0.08, 0.07, 6.6, (0, 0, 0.4), segs=10))
    p.append(cyl('point', M['gold'], 0.14, 0.0, 0.55, (0, 0, 7.0), segs=6))
    p.append(sphere('knop', M['gold'], 0.13, (0, 0, 6.98), segs=10))
    p.append(rod('bar', M['wood_dark'], 0.05, 0.05, (-1.15, 0.1, 6.55), (1.15, 0.1, 6.55), segs=8))
    for sx in (-1, 1):
        p.append(sphere(f'barEnd{sx}', M['gold'], 0.09, (sx * 1.18, 0.1, 6.55), segs=8))
    # the cloth: a grid hanging from the bar, a swallowtail at the bottom, rippled gently
    W, L, nu, nv = 1.9, 3.6, 10, 18
    bm = bmesh.new()
    grid = []
    for j in range(nv + 1):
        v = j / nv
        row = []
        for i in range(nu + 1):
            u = i / nu
            x = (u - 0.5) * W
            drop = L * v
            if v > 0.82:
                # the swallowtail: the middle rises as it nears the bottom
                notch = (v - 0.82) / 0.18 * max(0.0, 1.0 - abs(u - 0.5) * 4.0) * L * 0.18
                drop -= notch
            wave = 0.08 * math.sin(u * 5.0 + v * 3.0) * v
            row.append(bm.verts.new((x, 0.16 + wave, 6.45 - drop)))
        grid.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    cloth = kit.mesh_object('cloth', bm, M['red'])
    sol = cloth.modifiers.new('t', 'SOLIDIFY')
    sol.thickness = 0.04
    p.append(cloth)
    # the gold: the sun on the front, the edges
    g = bmesh.new()
    cz, n = 6.45 - L * 0.32, 12
    mid = g.verts.new((0, 0.22 + 0.08 * math.sin(2.5 + 1.0) * 0.32, cz))
    ring = []
    for i in range(n * 2):
        a = math.tau * i / (n * 2)
        r = 0.62 if i % 2 == 0 else 0.36
        x, z = math.cos(a) * r, cz + math.sin(a) * r
        u, v = x / W + 0.5, (6.45 - z) / L
        ring.append(g.verts.new((x, 0.22 + 0.08 * math.sin(u * 5.0 + v * 3.0) * v, z)))
    for i in range(len(ring)):
        g.faces.new((mid, ring[i], ring[(i + 1) % len(ring)]))
    sun = kit.mesh_object('sun', g, M['gold'])
    p.append(sun)
    for sx in (-1, 1):
        edge = box(f'edge{sx}', M['gold'], (0.08, 0.05, L * 0.8), (sx * (W / 2 - 0.04), 0.2, 6.45 - L * 0.4))
        p.append(edge)
    return join('Banner', p)


BUILDERS = {
    'Statue': statue,
    'Brazier': brazier,
    'WeaponRack': weapon_rack,
    'Dummy': dummy,
    'Target': target,
    'Barrels': barrels,
    'Crates': crates,
    'Banner': banner,
}
