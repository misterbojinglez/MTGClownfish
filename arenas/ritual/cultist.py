"""The cultists who chant at the heart of the circle: a robed figure in a deep hood, one skinned body.

    blender -b --factory-startup -P cultist.py               # out/cultist.glb (compressed for the game: README)
    blender -b --factory-startup -P cultist.py -- look       # out/cultist_front.png, out/cultist_side.png

His clothes are lofted, ring by ring, each point knowing the bones it hangs on: a robe, an open cloak over it, a mantle on his
shoulders, a hood, and wide sleeves whose cuffs hang from a bone of their own (Sleeve), so the game can keep them hanging down
however he holds his arms. He faces -y (the game's +z), 4.3 units tall, his feet at z = 0. As with the demon, every bone points
straight up with no turn of its own (scene/cultists.ts mirrors REST).

Vertex colours, for the game's shader: red how open a point is to the sky, green the woven border along the hems, blue how
loosely the cloth hangs there.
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
from demon import Flesh, finish, mir  # noqa: E402

OUT = os.path.join(HERE, 'out')
V = Vector
SHOULDER = V((0.6, 0.02, 3.1))
UPPER, FORE, HAND = (V(d).normalized() for d in ((0.72, -0.3, -0.62), (0.45, -0.72, -0.53), (0.4, -0.8, -0.45)))
ELBOW = SHOULDER + UPPER * 0.92
WRIST = ELBOW + FORE * 0.9
KNUCKLE = WRIST + HAND * 0.3

BONES = {'Root': (None, V((0, 0, 0))), 'Hips': ('Root', V((0, 0, 1.9))), 'Chest': ('Hips', V((0, 0, 2.4))), 'Hood': ('Chest', V((0, 0.05, 3.4)))}
for S, s in (('L', 1), ('R', -1)):
    BONES[f'Arm{S}'] = ('Chest', mir(SHOULDER, s))
    BONES[f'Fore{S}'] = (f'Arm{S}', mir(ELBOW, s))
    BONES[f'Hand{S}'] = (f'Fore{S}', mir(WRIST, s))
    BONES[f'Fing{S}'] = (f'Hand{S}', mir(KNUCKLE, s))
    BONES[f'Sleeve{S}'] = (f'Fore{S}', mir(WRIST, s))


def step(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def along(table, x):
    """A row of (x, value, value...) read smoothly at x."""
    for p, q in zip(table, table[1:]):
        if x <= q[0]:
            t = step(p[0], q[0], x) * 0.5 + 0.5 * max(0.0, (x - p[0]) / (q[0] - p[0]))
            return [a + (b - a) * t for a, b in zip(p[1:], q[1:])]
    return list(table[-1][1:])


def trunk(z):
    """The bones a point of his clothes hangs on, by its height."""
    c, h = step(2.1, 2.8, z), step(1.2, 2.2, z)
    return {'Chest': c, 'Hips': (1 - c) * h, 'Root': (1 - c) * (1 - h)}


class Cloth:
    """Lofted sheets in one mesh, with each point's bones, border and looseness."""

    def __init__(self):
        self.bm, self.w, self.trim, self.loose = bmesh.new(), [], [], []

    def sheet(self, fn, nu, nv, closed, out):
        """fn(u, v) -> point, bones, border, looseness. `out(p)`: a point the outside faces away from."""
        rows = []
        for j in range(nv + 1):
            row = []
            for i in range(nu if closed else nu + 1):
                p, w, trim, loose = fn(i / nu, j / nv)
                row.append(self.bm.verts.new(p))
                self.w.append(w), self.trim.append(trim), self.loose.append(loose)
            rows.append(row)
        faces, m = [], len(rows[0])
        for a, b in zip(rows, rows[1:]):
            for i in range(nu):
                faces.append(self.bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i])))
        facing = 0.0
        for f in faces:
            f.normal_update()
            c = f.calc_center_median()
            facing += f.normal.dot(c - out(c)) * f.calc_area()
        if facing < 0:
            bmesh.ops.reverse_faces(self.bm, faces=faces)


ROBE = [(0.0, 1.0, 0.96), (0.5, 0.88, 0.82), (1.2, 0.72, 0.62), (2.0, 0.54, 0.43), (2.6, 0.62, 0.43), (3.05, 0.6, 0.38), (3.35, 0.3, 0.27)]
CLOAK = [(0.0, 1.34, 1.36), (0.7, 1.16, 1.1), (1.6, 0.96, 0.85), (2.4, 0.86, 0.66), (2.95, 0.8, 0.54), (3.25, 0.56, 0.42), (3.42, 0.36, 0.34)]
MANTLE = [(2.72, 1.0, 0.74), (2.95, 0.93, 0.66), (3.2, 0.7, 0.52), (3.4, 0.46, 0.42), (3.56, 0.36, 0.38)]
# (along the hood, front to back: y, half its width, half its height, its middle's height)
HOOD = [(0.0, -0.56, 0.3, 0.43, 3.76), (0.1, -0.5, 0.37, 0.5, 3.77), (0.35, -0.16, 0.45, 0.56, 3.78), (0.62, 0.18, 0.41, 0.5, 3.74), (0.84, 0.46, 0.24, 0.3, 3.64), (1.0, 0.72, 0.03, 0.04, 3.42)]


def fold(a, z, n, seed, deep):
    """How far a hanging cloth's folds stand out: deep at the hem, gone where it's drawn in."""
    w = noise.noise(V((math.cos(a) * 1.3, math.sin(a) * 1.3, z * 0.35 + seed))) * 2.4
    k = math.sin(a * n + w * 2.0 + z * 0.25)
    return deep * (k * abs(k) ** 0.2 + 0.35 * math.sin(a * n * 2.3 + w * 3 + seed)) + 0.03 * noise.noise(V((a * 2, z * 2.5, seed)))


def clothes():
    c = Cloth()
    axis = lambda p: V((0, 0.05, p.z))

    def robe(u, v):
        z, a = 3.35 * v, u * math.tau
        rx, ry = along(ROBE, z)
        k = 1 + fold(a, z, 9, 1.0, 0.11 * (1 - step(0.4, 2.3, z)) + 0.015)
        z0 = z + 0.03 * math.sin(a * 3) * (1 - v)
        return V((math.sin(a) * rx * k, -math.cos(a) * ry * k, z0)), trunk(z), step(0.1, 0.02, abs(z - 0.16)), (1 - step(0.2, 1.9, z)) * 0.7
    c.sheet(robe, 84, 44, True, axis)

    def cloak(u, v):
        z = 3.42 * v
        gap = 0.62 - 0.22 * step(0.3, 3.0, z)
        a = gap + u * (math.tau - 2 * gap)
        rx, ry = along(CLOAK, z)
        low = 1 - step(0.3, 2.5, z)
        k = 1 + fold(a, z, 8, 5.0, 0.12 * low + 0.02)
        back = max(0.0, -math.cos(a))
        p = V((math.sin(a) * rx * k, -math.cos(a) * ry * k + 0.42 * back * back * (1 - step(0, 1.5, z)), z + 0.02))
        # (the edges turned back a little, as a heavy border does)
        edge = min(u, 1 - u)
        p.y -= 0.07 * step(0.05, 0.0, edge)
        side = abs(math.sin(a)) * step(2.4, 3.1, z) * 0.4
        w = trunk(z)
        if side > 0.01:
            w = {n: x * (1 - side) for n, x in w.items()}
            w['ArmL' if p.x > 0 else 'ArmR'] = side
        return p, w, max(step(0.022, 0.012, edge), step(0.2, 0.15, z)), 1 - step(0.2, 2.5, z)
    c.sheet(cloak, 96, 46, False, axis)

    def mantle(u, v):
        z, a = 2.72 + 0.84 * v, u * math.tau
        rx, ry = along(MANTLE, z)
        k = 1 + fold(a, z, 7, 9.0, 0.05 * (1 - v))
        front = max(0.0, math.cos(a))
        p = V((math.sin(a) * rx * k, -math.cos(a) * ry * k + 0.04, z - 0.3 * front ** 4 * (1 - v)))
        side = abs(math.sin(a)) * (1 - v) * 0.4
        w = {'Chest': 1 - side - 0.4 * v, 'Hood': 0.4 * v, 'ArmL' if p.x > 0 else 'ArmR': side}
        return p, w, step(0.17, 0.12, v), 0.15 * (1 - v)
    c.sheet(mantle, 72, 14, True, axis)

    def hood(u, v):
        y, w, h, zc = along(HOOD, v)
        a = u * math.tau
        up = max(0.0, math.cos(a))
        ridge = 0.12 * up ** 6 * math.sin(math.pi * min(1, v * 1.25))
        wrinkle = 0.028 * math.sin(v * 17 + 2.5 * math.sin(a)) * math.sin(math.pi * v) + 0.03 * noise.noise(V((math.sin(a) * 2, v * 5, math.cos(a) * 2)))
        k = 1 + wrinkle * 1.5
        # (its brow overhangs his face)
        return V((math.sin(a) * w * k, y - 0.17 * up * (1 - step(0, 0.35, v)), zc + math.cos(a) * h * k + ridge)), {'Hood': 1.0}, step(0.07, 0.045, v), 0.0
    c.sheet(hood, 56, 34, True, lambda p: V((0, p.y, 3.72)))

    for S, s in (('L', 1), ('R', -1)):
        sh, el, wr = mir(SHOULDER, s), mir(ELBOW, s), mir(WRIST, s)
        u1, u2 = (el - sh).normalized(), (wr - el).normalized()

        def spine(t):
            """Along the arm, 0 shoulder, 0.5 elbow, 1 cuff: the point, and the way it runs."""
            b = step(0.38, 0.62, t)
            p = (sh + u1 * 0.92 * t * 2) * (1 - b) + (el + u2 * 0.86 * (t - 0.5) * 2) * b
            return p, (u1 * (1 - b) + u2 * b).normalized()

        def sleeve(u, v, S=S, s=s):
            p, d = spine(v)
            # (it begins inside the mantle)
            inside = 1 - step(0.0, 0.16, v)
            p = p + V((-s * 0.3, 0, -0.12)) * inside
            a = u * math.tau
            down = (V((0, 0, -1)) - d * -d.z).normalized()
            side = d.cross(down)
            r = 0.27 - 0.04 * math.sin(math.pi * min(1, v * 1.6)) + 0.2 * step(0.55, 1.0, v) - 0.1 * inside
            low = max(0.0, math.cos(a))
            hang = low ** 1.4 * step(0.5, 1.0, v) ** 1.5
            k = 1 + 0.07 * math.sin(v * 22 + math.sin(a) * 2) * (0.4 + 0.6 * math.sin(math.pi * v)) + 0.08 * math.sin(a * 5 + v * 3) * step(0.5, 1, v)
            q = p + (down * math.cos(a) + side * math.sin(a)) * r * k + V((0, 0.12 * hang, -0.85 * hang))
            b = step(0.36, 0.64, v)
            top = 0.55 * (1 - step(0.0, 0.18, v))
            h = min(1.0, hang * 1.25)
            return q, {f'Arm{S}': (1 - b) * (1 - top), 'Chest': top * (1 - b), f'Fore{S}': b * (1 - h), f'Sleeve{S}': b * h}, step(0.93, 0.955, v), 0.3 * hang
        c.sheet(sleeve, 30, 34, True, lambda p, s=s: min((spine(t / 20)[0] for t in range(21)), key=lambda q: (q - p).length))
    return c


def hands():
    f = Flesh()
    for S, s in (('L', 1), ('R', -1)):
        wr, kn = mir(WRIST, s), mir(KNUCKLE, s)
        d = (kn - wr).normalized()
        across = d.cross(V((0, 0, 1))).normalized()      # (palms down)
        H, F = {f'Hand{S}': 1}, {f'Fing{S}': 1}
        f.limb(wr - d * 0.45, wr, 0.1, 0.075, {f'Fore{S}': 1})
        for i in range(4):
            x = (i - 1.5) * 0.068
            a = kn + across * x
            f.limb(wr + across * x * 0.5, a, 0.062, 0.052, H)
            dd = (d + across * (i - 1.5) * 0.1).normalized()
            ln = (0.2, 0.235, 0.225, 0.17)[i]
            b = a + dd * ln
            f.limb(a, b, 0.043, 0.036, F)
            f.limb(b, b + (dd + V((0, 0, -0.35))).normalized() * ln * 0.75, 0.034, 0.022, F)
        t = across * -s
        a = wr + d * 0.08 + t * 0.06
        b = a + (d * 0.7 + t * 0.8).normalized() * 0.18
        f.limb(a, b, 0.05, 0.04, H)
        f.limb(b, b + (d + t * 0.3).normalized() * 0.14, 0.038, 0.024, H)
    # a gaunt face, deep in the hood
    f.ball((0, -0.08, 3.78), (0.24, 0.27, 0.32), {'Hood': 1})
    f.limb((0, -0.16, 3.56), (0, -0.27, 3.5), 0.13, 0.075, {'Hood': 1})
    f.limb((0, -0.33, 3.82), (0, -0.39, 3.7), 0.03, 0.042, {'Hood': 1})
    for s in (-1, 1):
        f.limb((s * 0.17, -0.22, 3.7), (s * 0.09, -0.3, 3.64), 0.05, 0.03, {'Hood': 1})
        f.limb((s * 0.03, -0.31, 3.87), (s * 0.18, -0.24, 3.89), 0.04, 0.045, {'Hood': 1})
    f.limb((0, 0.05, 3.1), (0, 0, 3.6), 0.16, 0.14, {'Chest': 0.5, 'Hood': 0.5})
    return f


def build():
    kit.clear_scene()
    M = {'cloth': kit.plain('CultCloth', (0.035, 0.02, 0.05), rough=0.8, noise_amt=0.0), 'skin': kit.plain('CultSkin', (0.36, 0.3, 0.3), rough=0.6, noise_amt=0.0),
         'glow': kit.glow('CultGlow', (0.6, 0.3, 1.0), 6.0)}
    c = clothes()
    cl = kit.mesh_object('Clothes', c.bm, M['cloth'])
    finish(cl, lambda i, p: c.w[i])
    f = hands()
    sk = kit.mesh_object('Skin', f.bm, M['skin'])
    bpy.context.view_layer.objects.active = sk
    sk.select_set(True)
    rm = sk.modifiers.new('melt', 'REMESH')
    rm.mode, rm.voxel_size = 'VOXEL', 0.014
    sm = sk.modifiers.new('smooth', 'SMOOTH')
    sm.factor, sm.iterations = 0.5, 4
    dc = sk.modifiers.new('thin', 'DECIMATE')
    dc.ratio = 0.2
    for m in ('melt', 'smooth', 'thin'):
        bpy.ops.object.modifier_apply(modifier=m)
    finish(sk, lambda i, p: f.weights(p, 0.03))
    # his eyes, two slits; and the stone he wears
    bm, on = bmesh.new(), []
    for s in (-1, 1):
        n0 = len(bm.verts)
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1, matrix=Matrix.Translation((s * 0.095, -0.315, 3.8)) @ Matrix.Diagonal((0.036, 0.02, 0.014, 1)))
        on += ['Hood'] * (len(bm.verts) - n0)
    n0 = len(bm.verts)
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1, matrix=Matrix.Translation((0, -0.7, 2.5)) @ Matrix.Diagonal((0.07, 0.04, 0.1, 1)))
    on += ['Chest'] * (len(bm.verts) - n0)
    gl = finish(kit.mesh_object('Glow', bm, M['glow']), lambda i, p: {on[i]: 1.0})
    parts = [cl, sk, gl]
    vv, ff = [], []
    for o in parts[:2]:
        o.data.shade_smooth()
        k = len(vv)
        vv += [v.co.copy() for v in o.data.vertices]
        ff += [[i + k for i in p.vertices] for p in o.data.polygons]
    tree = BVHTree.FromPolygons(vv, ff)
    rng, rays = random.Random(4), []
    while len(rays) < 40:
        d = V((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
        if 0.1 < d.length < 1:
            rays.append(d.normalized())
    for o in parts:
        at = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for v in o.data.vertices:
            open_, tot = 0.0, 0.0
            for d in rays:
                k = d.dot(v.normal)
                if k > 0.08:
                    tot += k
                    if tree.ray_cast(v.co + v.normal * 0.02, d, 1.0)[0] is None:
                        open_ += k
            mine = o is cl
            at.data[v.index].color = (open_ / (tot or 1), c.trim[v.index] if mine else 0.0, c.loose[v.index] if mine else 0.0, 1.0)
    arm_d = bpy.data.armatures.new('Cultist')
    rig = bpy.data.objects.new('Cultist', arm_d)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (par, at) in BONES.items():
        e = arm_d.edit_bones.new(name)
        e.head, e.tail, e.roll = at, at + V((0, 0, 0.3)), 0
        if par:
            e.parent = arm_d.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in parts:
        o.parent = rig
        o.modifiers.new('rig', 'ARMATURE').object = rig
    return parts


def main():
    parts = build()
    os.makedirs(OUT, exist_ok=True)
    print('triangles', {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in parts})
    print('REST', {n: tuple(round(x, 3) for x in (d.x, d.z, -d.y)) for n, d in (('Arm', UPPER), ('Fore', FORE), ('Hand', HAND))})
    if 'look' not in sys.argv:
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'cultist.glb'), export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
                                  export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_texcoords=False, export_yup=True)
        return
    sc = kit.use_cycles(24)
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.12, 0.11, 0.16, 1)
    for o in parts[:1]:
        for n in o.data.materials[0].node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                for l in list(n.inputs['Base Color'].links):
                    o.data.materials[0].node_tree.links.remove(l)
                n.inputs['Base Color'].default_value = (0.16, 0.11, 0.22, 1)
    for col, e, at in (((0.55, 0.3, 1.0), 260, (0, -4, 0.6)), ((0.7, 0.75, 1.0), 900, (-6, 4, 8)), ((1, 0.6, 0.3), 300, (5, -4, 5))):
        ld = bpy.data.lights.new('l', 'AREA')
        ld.energy, ld.color, ld.size = e, col, 1.5
        lo = bpy.data.objects.new('l', ld)
        lo.location = at
        kit.look_at(lo, (0, 0, 2))
        sc.collection.objects.link(lo)
    for tag, at in (('front', (3.5, -12, 5.5)), ('side', (11, 1.0, 9))):
        cam = bpy.data.objects.new(tag, bpy.data.cameras.new(tag))
        cam.data.lens, cam.location = 75, at
        kit.look_at(cam, (0, 0, 2.05))
        sc.collection.objects.link(cam)
        sc.camera = cam
        sc.render.resolution_x, sc.render.resolution_y = 600, 760
        sc.render.filepath = os.path.join(OUT, f'cultist_{tag}.png')
        bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main()
