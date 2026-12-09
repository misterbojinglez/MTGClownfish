"""The fortress, lit, from the game's camera (duel and four-player framing) and from across the courtyard; and a sheet
of the props side by side.

The props are placed by the same rule the game uses (client/src/scene/arenaSet.ts, BOROS): round the box the players'
mats cover, a winged knight and a banner at each far corner, a brazier at every corner, barrels and crates at the near
corners, a weapon rack, dummies and targets down each side."""
import math
import os

import bmesh
import bpy

import floor
import fortress
import kit
import props
from kit import CENTRE

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

LAYOUTS = {
    'duel': [(-21.8, -0.6, 21.8, 10.6), (-21.8, -14.8, 21.8, -4.1)],
    'four': [(-21.8, 5.4, 21.8, 16.6), (-36.6, -21.8, -25.9, 21.8), (-21.8, -18.6, 21.8, -7.9), (25.9, -21.8, 36.6, 21.8)],
}
CORNER = 7.0


def placements(mats):
    """[(kind, blender x, y, yaw)], mirroring arenaSet.ts BOROS (game z is Blender -y)."""
    minx, maxx = min(m[0] for m in mats), max(m[2] for m in mats)
    # game z range -> blender y range
    gz0, gz1 = min(m[1] for m in mats), max(m[3] for m in mats)
    cgz = (gz0 + gz1) / 2
    cx = (minx + maxx) / 2

    def face(x, gz):
        # turn +y (as built) toward the centre: the game's rotation.y = atan2(-(dx), -(dz)) about its own axes
        return math.atan2(-(cx - x), -(cgz - gz))

    out = []

    def put(kind, x, gz, yaw=0.0):
        out.append((kind, x, -gz, yaw))

    for sx, x in ((-1, minx - CORNER), (1, maxx + CORNER)):
        for gz in (gz0 - CORNER, gz1 + CORNER):
            put('Brazier', x - sx * 6.5, gz)
            if gz > cgz:
                put('Barrels', x, gz, face(x, gz))
                put('Crates', x + sx * 3.2, gz - 2.5, face(x + sx * 3.2, gz - 2.5))
                continue
            put('Statue', x, gz, face(x, gz))
            put('Banner', x + sx * 6.5, gz, face(x + sx * 6.5, gz))
        put('WeaponRack', x - sx * 2.5, cgz, face(x - sx * 2.5, cgz))
        for dz in (-8.5, 8.5):
            put('Dummy', x - sx * 0.5, cgz + dz, face(x - sx * 0.5, cgz + dz))
        for dz in (-4.2, 4.6):
            put('Target', x - sx * 1.5, cgz + dz, face(x - sx * 1.5, cgz + dz))
        z = gz0
        while z < gz1:
            put('Dummy', x + sx * 11.0, z, face(x + sx * 11.0, z))
            z += 8.0
    return out


def yaw_blender(game_yaw):
    """The game turns a prop (built facing -z) by rotation.y; in Blender (built facing +y, z up) that is the same angle
    about z (game y is Blender z, and game -z is Blender +y)."""
    return game_yaw


def mats_overlay(mats):
    """The mats as the game draws them: the floor a little darker inside, a gold edge and a chalk line within it."""
    dark = bmesh.new()
    gold = bmesh.new()
    for (x0, z0, x1, z1) in mats:
        y0, y1 = -z1, -z0
        kit.rect_faces(dark, x0, y0, x1, y1, 0.06)
        for (a, b, c, d) in ((x0, y0, x1, y0 + 0.2), (x0, y1 - 0.2, x1, y1), (x0, y0, x0 + 0.2, y1), (x1 - 0.2, y0, x1, y1)):
            kit.rect_faces(gold, a, b, c, d, 0.07)
    m = kit.plain('MatShade', (0.0, 0.0, 0.0), rough=1.0, noise_amt=0.0)
    m.blend_method = 'BLEND'
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Alpha'].default_value = 0.18
    kit.mesh_object('MatShade', dark, m)
    kit.mesh_object('MatEdge', gold, kit.metal('MatGold', (0.95, 0.64, 0.24), rough=0.3))


def place_props(layout):
    PM = props.materials()
    templates = {name: fn(PM) for name, fn in props.BUILDERS.items()}
    for kind, x, y, yaw in placements(LAYOUTS[layout]):
        for src in templates[kind]:
            ob = src.copy()
            bpy.context.scene.collection.objects.link(ob)
            ob.location = (x, y, 0)
            ob.rotation_euler = (0, 0, yaw_blender(yaw))
        if kind == 'Brazier':
            ld = bpy.data.lights.new('BrazierLight', 'POINT')
            ld.energy = 500
            ld.color = (1.0, 0.55, 0.22)
            lo = bpy.data.objects.new('BrazierLight', ld)
            bpy.context.scene.collection.objects.link(lo)
            lo.location = (x, y, 3.6)
    for group in templates.values():
        for t in group:
            bpy.context.scene.collection.objects.unlink(t)


def build_scene(layout, game_view):
    floor.build(floor.materials())
    fortress.build(show_to_camera=not game_view)
    fortress.sun()
    fortress.sky()
    place_props(layout)
    mats_overlay(LAYOUTS[layout])


def render(preview):
    shots = [('duel', 'game_duel', 1.0), ('four', 'game_four', 1.55), ('four', 'wide', None)]
    for layout, name, scale in shots:
        kit.clear_scene()
        scene = kit.use_cycles(samples=64 if preview else 384)
        build_scene(layout, game_view=scale is not None)
        if scale is not None:
            cam = kit.game_camera(dist_scale=scale)
        else:
            cam = bpy.data.objects.new('Wide', bpy.data.cameras.new('Wide'))
            scene.collection.objects.link(cam)
            cam.data.lens = 18
            cam.data.clip_end = 1000
            cam.location = (CENTRE.x + 6, CENTRE.y - 72, 44)
            kit.look_at(cam, (CENTRE.x, CENTRE.y + 10, 0))
        scene.camera = cam
        s = 0.4 if preview else 1.0
        scene.render.resolution_x = int(1920 * s)
        scene.render.resolution_y = int(1080 * s)
        scene.render.filepath = os.path.join(OUT, f'{name}{"_preview" if preview else ""}.png')
        bpy.ops.render.render(write_still=True)


def render_props():
    """Every prop side by side on plain paving, in the same sun, seen from the front and a little above."""
    kit.clear_scene()
    scene = kit.use_cycles(samples=96)
    bm = bmesh.new()
    kit.rect_faces(bm, -40, -20, 40, 30, 0.0)
    kit.mesh_object('Ground', bm, floor.flagstones('Flagstone', (0.57, 0.49, 0.37), (0.45, 0.39, 0.3)))
    fortress.sun()
    fortress.sky()
    PM = props.materials()
    spots = {'Statue': (-13.5, 9), 'Banner': (-4.5, 9), 'WeaponRack': (4.5, 9), 'Brazier': (13.5, 9),
             'Dummy': (-12, 0), 'Target': (-4, 0), 'Barrels': (4, 0), 'Crates': (12, 0)}
    for name, fn in props.BUILDERS.items():
        x, y = spots[name]
        for ob in fn(PM):
            ob.location.x += x
            ob.location.y += y
            ob.rotation_euler.z = math.radians(180 - 18)
    cam = bpy.data.objects.new('Sheet', bpy.data.cameras.new('Sheet'))
    scene.collection.objects.link(cam)
    cam.data.lens = 32
    cam.location = (0, -30, 11)
    kit.look_at(cam, (0, 4.5, 3.4))
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 2000, 1100
    scene.render.filepath = os.path.join(OUT, 'props_sheet.png')
    bpy.ops.render.render(write_still=True)
