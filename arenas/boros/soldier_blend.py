"""Builds the legionnaire's pieces into out/soldier.blend, one collection each (the sections soldier.json names), for
blender-to-web; and, given `look`, stands them together in out/soldier_look.png to see how they read.

    blender -b --factory-startup -P soldier_blend.py [-- look]
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import kit  # noqa: E402
import soldier  # noqa: E402

OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)
kit.clear_scene()
M = soldier.materials()
pieces = {}
for i, (name, fn) in enumerate(soldier.BUILDERS.items()):
    col = bpy.data.collections.new(f'{(i + 1) * 10}_{name.lower()}')
    bpy.context.scene.collection.children.link(col)
    pieces[name] = fn(M)
    for ob in pieces[name]:
        for c in list(ob.users_collection):
            c.objects.unlink(ob)
        col.objects.link(ob)

if 'look' not in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'soldier.blend'))
    print('saved')
    sys.exit(0)

J = soldier.JOINTS
T, R = Matrix.Translation, lambda deg, ax: Matrix.Rotation(math.radians(deg), 4, ax)


def put(name, m):
    for ob in pieces[name]:
        c = ob.copy()
        bpy.context.scene.collection.objects.link(c)
        c.matrix_world = m


def stand(base):
    hip = base @ T((0, 0, J['hip']))
    put('Torso', hip)
    put('Cape', hip @ T(J['cape']))
    for sx in (-1, 1):
        t = hip @ T((sx * J['hip_x'], 0, 0)) @ R(sx * -16, 'X')
        put('Thigh', t)
        put('Shin', t @ T((0, 0, -J['thigh'])) @ R(-8, 'X'))
        x, y, z = J['shoulder']
        a = hip @ T((sx * x, y, z)) @ R(35 if sx > 0 else 20, 'X') @ R(sx * -14, 'Y')
        put('UpperArm', a)
        f = a @ T((0, 0, -J['upper'])) @ R(70, 'X')
        put('ForeArm', f)
        hand = (f @ T((0, 0, -J['fore']))).translation
        put('Spear' if sx > 0 else 'Shield', T(hand) @ (base.to_3x3().to_4x4()) @ (R(62, 'X') if sx > 0 else R(0, 'X')))


stand(T((-3.2, 0, 0)) @ R(180, 'Z'))
stand(T((0, 0, 0)) @ R(145, 'Z'))
stand(T((3.4, 0, 0)))
for col in [c for c in bpy.data.collections if c.name[0].isdigit()]:
    col.hide_render = True
bpy.ops.mesh.primitive_plane_add(size=40)
bpy.context.object.data.materials.append(kit.plain('Ground', (0.42, 0.33, 0.22), rough=0.9))
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy, sun.angle, sun.color = 4.0, 0.02, (1, 0.9, 0.72)
so = bpy.data.objects.new('sun', sun)
so.rotation_euler = (math.radians(48), math.radians(20), math.radians(40))
bpy.context.scene.collection.objects.link(so)
w = bpy.data.worlds.new('w')
bpy.context.scene.world = w
w.use_nodes = True
next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.5, 0.55, 0.65, 1)
sc = bpy.context.scene
kit.use_cycles(48)
sc.render.resolution_x, sc.render.resolution_y = 1500, 760
for tag, pos, tgt, lens in (('front', (0, -13, 5.5), (0, 0, 2.1), 45), ('game', (0, -9.5, 25), (0, 0, 1.5), 85)):
    cam = bpy.data.objects.new(tag, bpy.data.cameras.new(tag))
    cam.data.lens = lens
    cam.location = pos
    cam.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.filepath = os.path.join(OUT, f'soldier_{tag}.png')
    bpy.ops.render.render(write_still=True)
