"""The enclave's furniture, each built at the origin standing on z = 0 and facing -y (toward the table when placed):
an ancient tree whose roots spread over the ground, a stone lantern with a light in it, a dryad's statue crowned
with leaves on a mossy plinth, a bench of living wood, and a fern. One function per prop; each returns its objects,
one per material (propkit.join)."""
import math

import bmesh
from mathutils import Vector

import kit
from propkit import box, cyl, join, lathe, sphere, torus


def materials():
    import floor
    return {
        'bark': floor.bark('TreeBark'),
        'rock': kit.plain('BoulderStone', (0.36, 0.36, 0.33), rough=0.85, noise_amt=0.45, noise_scale=1.8),
        'cap': kit.plain('MushroomCap', (0.62, 0.32, 0.12), rough=0.55, noise_amt=0.25, noise_scale=6.0),
        'stalk': kit.plain('MushroomStalk', (0.82, 0.78, 0.68), rough=0.7, noise_amt=0.1),
        'leaf_dark': kit.plain('LeafDark', (0.08, 0.2, 0.04), rough=0.6, noise_amt=0.4, noise_scale=5.0),
        'moss': kit.plain('PropMoss', (0.13, 0.24, 0.05), rough=0.95, noise_amt=0.45, noise_scale=3.0),
        'stone': kit.plain('LanternStone', (0.42, 0.42, 0.38), rough=0.8, noise_amt=0.35, noise_scale=2.5),
        'statue': kit.plain('DryadStone', (0.55, 0.55, 0.5), rough=0.75, noise_amt=0.3, noise_scale=2.0),
        'wood': kit.wood('BenchWood', (0.3, 0.19, 0.1), (0.16, 0.1, 0.05)),
        'leaf': kit.plain('Leaf', (0.18, 0.36, 0.08), rough=0.6, noise_amt=0.3, noise_scale=4.0),
        'glow': kit.glow('LanternGlow', (1.0, 0.82, 0.45), 12.0),
    }


def tube(name, mat, pts, r0, r1, segs=10):
    """A tapered tube along a polyline of (x, y, z): a root, a vine, a branch."""
    bm = bmesh.new()
    rings = []
    n = len(pts)
    for i, p in enumerate(pts):
        p = Vector(p)
        a = Vector(pts[max(0, i - 1)])
        b = Vector(pts[min(n - 1, i + 1)])
        t = (b - a).normalized()
        side = t.cross(Vector((0, 0, 1)))
        if side.length < 1e-4:
            side = Vector((1, 0, 0))
        side.normalize()
        up = side.cross(t).normalized()
        r = r0 + (r1 - r0) * i / (n - 1)
        rings.append([bm.verts.new(p + (side * math.cos(k * math.tau / segs) + up * math.sin(k * math.tau / segs)) * r) for k in range(segs)])
    for i in range(n - 1):
        for k in range(segs):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return kit.mesh_object(name, bm, mat)


def tree(M):
    """An ancient tree: a broad trunk flaring into five great roots that arch over the ground and dive into it, moss
    on its windward side, the trunk rising on up out of sight."""
    p = []
    trunk = lathe('trunk', M['bark'], [(0, 0), (4.6, 0), (3.6, 1.2), (3.0, 3.0), (2.7, 8.0), (2.5, 20.0), (2.3, 34.0), (0, 34.0)], segs=24)
    for v in trunk.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        k = 1.0 + 0.09 * math.sin(a * 5.0 + v.co.z * 0.3) + 0.05 * math.sin(a * 13.0)
        v.co.x *= k
        v.co.y *= k
    p.append(trunk)
    rng = kit.RNG
    for i in range(5):
        a = math.tau * i / 5 + rng.uniform(-0.25, 0.25)
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = []
        L = rng.uniform(7.5, 10.0)
        for k in range(9):
            t = k / 8
            r = 2.2 + L * t
            z = 2.6 * (1 - t) ** 1.5 + 0.9 * math.sin(math.pi * t)
            q = d * r + Vector((-d.y, d.x, 0)) * math.sin(t * 3.0) * 0.8
            pts.append((q.x, q.y, max(0.1, z)))
        p.append(tube(f'root{i}', M['bark'], pts, 1.2, 0.18))
    # moss over the trunk's foot and the roots' tops on one side
    for k in range(7):
        a = rng.uniform(-0.6, 1.4)
        p.append(sphere(f'moss{k}', M['moss'], 1.0, (math.cos(a) * 3.2, math.sin(a) * 3.2, rng.uniform(0.6, 4.0)), scale=(1.3, 0.6, 0.8), segs=12))
    return join('Tree', p)


def lantern(M):
    """A stone lantern: a footing, a post, a light-box glowing through its windows, a curved roof and a finial."""
    p = []
    p.append(box('foot', M['stone'], (2.2, 2.2, 0.5), (0, 0, 0.25), bevel=0.08))
    p.append(cyl('post', M['stone'], 0.5, 0.42, 2.8, (0, 0, 0.5), segs=12))
    p.append(box('platform', M['stone'], (2.0, 2.0, 0.35), (0, 0, 3.45), bevel=0.06))
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box(f'corner{sx}{sy}', M['stone'], (0.32, 0.32, 1.4), (sx * 0.72, sy * 0.72, 4.3), bevel=0.04))
    p.append(box('light', M['glow'], (1.25, 1.25, 1.2), (0, 0, 4.25)))
    p.append(lathe('roof', M['stone'], [(0, 4.95), (1.65, 4.95), (1.75, 5.05), (1.2, 5.35), (0.45, 5.75), (0, 5.85)], segs=4))
    p.append(sphere('finial', M['stone'], 0.28, (0, 0, 6.05), scale=(1, 1, 1.4), segs=10))
    p.append(sphere('mossCap', M['moss'], 0.7, (0.5, 0.3, 5.35), scale=(1.2, 0.8, 0.35), segs=10))
    return join('Lantern', p)


def statue(M):
    """A dryad on a mossy plinth: robed, a crown of leaves, a vine trailing round her, hands cupped before her."""
    p = []
    p.append(box('plinth', M['stone'], (3.4, 3.4, 2.2), (0, 0, 1.1), bevel=0.1))
    p.append(sphere('plinthMoss', M['moss'], 1.6, (0.6, -0.4, 2.2), scale=(1.2, 1.0, 0.25), segs=14))
    z0 = 2.2
    prof = [(0, z0), (1.3, z0), (1.15, z0 + 1.0), (0.85, z0 + 3.2), (0.7, z0 + 4.4), (0.82, z0 + 5.0), (0.55, z0 + 5.5), (0, z0 + 5.55)]
    robe = lathe('robe', M['statue'], prof, segs=48)
    for v in robe.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        if math.hypot(v.co.x, v.co.y) > 0.01:
            t = max(0.0, 1.0 - (v.co.z - z0) / 4.5)
            k = 1.0 + 0.06 * t * math.sin(a * 8.0)
            v.co.x *= k
            v.co.y *= k
    p.append(robe)
    p.append(sphere('head', M['statue'], 0.55, (0, 0, z0 + 6.1), scale=(0.9, 0.95, 1.1)))
    p.append(sphere('hair', M['statue'], 0.6, (0, 0.18, z0 + 6.0), scale=(0.95, 0.8, 1.15)))
    for k in range(9):
        a = math.tau * k / 9
        leaf = sphere(f'crown{k}', M['leaf'], 0.28, (math.cos(a) * 0.55, math.sin(a) * 0.55, z0 + 6.55), scale=(0.5, 0.25, 1.0), segs=8)
        leaf.rotation_euler = (0.3, 0, a)
        p.append(leaf)
    for sx in (-1, 1):
        p.append(cyl(f'arm{sx}', M['statue'], 0.26, 0.2, 1.6, (sx * 0.6, -0.3, z0 + 3.6), segs=12, rot=(math.radians(70), 0, math.radians(-sx * 25))))
    p.append(sphere('hands', M['statue'], 0.32, (0, -1.0, z0 + 3.9), scale=(1.3, 0.9, 0.8)))
    # a vine spiralling up the robe
    pts = [(math.cos(t * 5.0) * (1.2 - t * 0.5), math.sin(t * 5.0) * (1.2 - t * 0.5), z0 + 0.2 + t * 5.0) for t in [i / 30 for i in range(31)]]
    p.append(tube('vine', M['leaf'], pts, 0.09, 0.05, segs=6))
    return join('Statue', p)


def bench(M):
    """A bench of living wood: a curved seat and back grown from two root-legs."""
    p = []
    seat = [(x, 0.15 * x * x / 10.0, 1.4) for x in [-4.0 + i * 0.5 for i in range(17)]]
    p.append(tube('seat', M['wood'], seat, 0.45, 0.45, segs=8))
    back = [(x, 0.85 + 0.15 * x * x / 10.0, 2.4 + 0.25 * math.cos(x * 0.6)) for x in [-3.8 + i * 0.475 for i in range(17)]]
    p.append(tube('back', M['wood'], back, 0.3, 0.3, segs=8))
    for sx in (-1, 1):
        leg = [(sx * 3.2 + sx * 0.6 * t, 0.2 * t, 1.4 * (1 - t)) for t in [i / 6 for i in range(7)]]
        p.append(tube(f'leg{sx}', M['bark'] if 'bark' in M else M['wood'], leg, 0.45, 0.3, segs=8))
        rail = [(sx * 3.4, 0.0, 1.4), (sx * 3.6, 0.5, 2.0), (sx * 3.5, 0.85, 2.5)]
        p.append(tube(f'arm{sx}', M['wood'], rail, 0.28, 0.22, segs=8))
    return join('Bench', p)


def fern(M):
    """A fern: fronds arching out of a crown, each carrying pairs of leaflets that shrink toward its tip."""
    import plants
    ob = plants.fern({'fern': M['leaf']}, fronds=11, size=1.5, name='frond')
    return join('Fern', [ob])


def bush(M):
    """A leafy bush: a dome of overlapping leaves, darker within, round a few woody stems."""
    import plants
    from mathutils import Vector
    bm = bmesh.new()
    rng = kit.RNG
    for _ in range(420):
        # a point on a squat dome, the leaf lying along its surface, pointing outward and a little down
        a = rng.uniform(0, math.tau)
        el = math.acos(rng.uniform(0.05, 1.0))
        r = 1.7 * rng.uniform(0.85, 1.05)
        n = Vector((math.cos(a) * math.sin(el), math.sin(a) * math.sin(el), math.cos(el)))
        p = Vector((n.x * r * 1.2, n.y * r * 1.2, 0.2 + n.z * r * 0.9))
        tangent = Vector((-math.sin(a), math.cos(a), 0)).lerp(Vector((0, 0, -1)), 0.3).normalized()
        plants.leaf_faces(bm, p, tangent.cross(n).normalized() * rng.choice((-1, 1)) + n * 0.4, n, rng.uniform(0.45, 0.7), rng.uniform(0.16, 0.24), steps=4, fold=0.2, curl=0.2)
    leaves = plants.finish('leaves', bm, M['leaf'])
    inner = sphere('inner', M['leaf_dark'], 1.5, (0, 0, 1.0), scale=(1.15, 1.15, 0.75), segs=16)
    stems = [tube(f'stem{i}', M['wood'], [(0, 0, 0), (math.cos(i) * 0.4, math.sin(i) * 0.4, 0.8), (math.cos(i) * 0.8, math.sin(i) * 0.8, 1.5)], 0.12, 0.05, segs=6) for i in range(4)]
    return join('Bush', [leaves, inner] + stems)


def mushrooms(M):
    """A cluster of mushrooms at the foot of things: five of them, big and small, leaning."""
    p = []
    rng = kit.RNG
    for i in range(6):
        a = math.tau * i / 6 + rng.uniform(-0.3, 0.3)
        d = rng.uniform(0.0, 0.7)
        k = rng.uniform(0.6, 1.4)
        x, y = math.cos(a) * d, math.sin(a) * d
        p.append(lathe(f'stalk{i}', M['stalk'], [(0, 0), (0.12 * k, 0), (0.1 * k, 0.55 * k), (0, 0.55 * k)], segs=12, loc=(x, y, 0)))
        p.append(lathe(f'cap{i}', M['cap'], [(0, 0.5 * k), (0.42 * k, 0.5 * k), (0.36 * k, 0.65 * k), (0.18 * k, 0.76 * k), (0, 0.78 * k)], segs=18, loc=(x, y, 0)))
    return join('Mushrooms', p)


def boulder(M):
    """A mossy boulder: a rounded rock, moss over its top and down its shaded side."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.4)
    rng = kit.RNG
    for v in bm.verts:
        v.co.x *= 1.3
        v.co += v.co.normalized() * (math.sin(v.co.x * 2.1) * math.cos(v.co.y * 1.7) * 0.18 + rng.uniform(-0.04, 0.04))
        v.co.z = v.co.z * 0.75 + 0.7
    rock = kit.mesh_object('rock', bm, M['rock'])
    moss = sphere('moss', M['moss'], 1.45, (0.1, 0.2, 1.25), scale=(1.25, 1.0, 0.45), segs=18)
    return join('Boulder', [rock, moss])


BUILDERS = {'Tree': tree, 'Lantern': lantern, 'Statue': statue, 'Bench': bench, 'Fern': fern,
            'Bush': bush, 'Mushrooms': mushrooms, 'Boulder': boulder}
