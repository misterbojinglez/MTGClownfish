"""The enclave, lit, from the game's camera (duel and four-player framing) and from across the clearing.

The props are placed by the same rule the game uses (client/src/scene/arenaSet.ts, SELESNYA): round the box the
players' mats cover, an ancient tree and a dryad's statue at each far corner, a lantern at every corner, a fern off
each side, benches beyond."""
import math
import os

import bmesh
import bpy

import floor
import grove
import kit
import props
from kit import CENTRE

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

LAYOUTS = {
    'duel': [(-21.8, -0.6, 21.8, 10.6), (-21.8, -14.8, 21.8, -4.1)],
    'four': [(-21.8, 5.4, 21.8, 16.6), (-36.6, -21.8, -25.9, 21.8), (-21.8, -18.6, 21.8, -7.9), (25.9, -21.8, 36.6, 21.8)],
}


def placements(mats):
    """[(kind, blender x, y, yaw)], mirroring arenaSet.ts."""
    minx, maxx = min(m[0] for m in mats), max(m[2] for m in mats)
    miny, maxy = min(-m[3] for m in mats), max(-m[1] for m in mats)
    face = lambda x, y: math.atan2(-(y - CENTRE.y), -x) - math.pi / 2  # noqa: E731
    out = []
    for sx, x in ((-1, minx - 7.0), (1, maxx + 7.0)):
        for sy, y in ((-1, miny - 7.0), (1, maxy + 7.0)):
            out.append(('Lantern', x - sx * 6.5, y, 0.0))
            if sy < 0:
                continue
            out.append(('Tree', x, y, face(x, y)))
            out.append(('Statue', x + sx * 6.5, y, face(x + sx * 6.5, y)))
        out.append(('Fern', x - sx * 2.0, CENTRE.y, 0.0))
        y = miny
        while y < maxy:
            out.append(('Bench', x + sx * 11.0, y, -sx * math.pi / 2))
            y += 9.0
    return out


def mats_overlay(mats):
    bm = bmesh.new()
    for (x0, z0, x1, z1) in mats:
        kit.rect_faces(bm, x0, -z1, x1, -z0, 0.08)
    kit.mesh_object('Mats', bm, kit.plain('MossBed', (0.1, 0.2, 0.05), rough=0.95, noise_amt=0.5, noise_scale=3.0))


def build_scene(layout, game_view):
    M = floor.materials()
    floor.build(M)
    grove.build(show_to_camera=not game_view)
    grove.suns()
    fl = bpy.data.lights.new('CanopyFill', 'AREA')
    fl.energy = 2600
    fl.size = 110
    fl.color = (0.85, 1.0, 0.7)
    fo = bpy.data.objects.new('CanopyFill', fl)
    bpy.context.scene.collection.objects.link(fo)
    fo.location = (CENTRE.x, CENTRE.y, grove.CANOPY_Z - 2)
    fo.visible_camera = False
    PM = props.materials()
    templates = {name: fn(PM) for name, fn in props.BUILDERS.items()}
    for kind, x, y, yaw in placements(LAYOUTS[layout]):
        for src in templates[kind]:
            ob = src.copy()
            bpy.context.scene.collection.objects.link(ob)
            ob.location = (x, y, 0)
            ob.rotation_euler = (0, 0, yaw)
        if kind == 'Lantern':
            ld = bpy.data.lights.new('LanternLight', 'POINT')
            ld.energy = 600
            ld.color = (1.0, 0.8, 0.45)
            lo = bpy.data.objects.new('LanternLight', ld)
            bpy.context.scene.collection.objects.link(lo)
            lo.location = (x, y, 4.3)
    for group in templates.values():
        for t in group:
            bpy.context.scene.collection.objects.unlink(t)
    mats_overlay(LAYOUTS[layout])


def render(preview):
    shots = [('duel', 'game_duel', 1.0), ('four', 'game_four', 1.55), ('four', 'wide', None)]
    for layout, name, scale in shots:
        kit.clear_scene()
        scene = kit.use_cycles(samples=64 if preview else 384)
        scene.world = bpy.data.worlds.new('W')
        scene.world.use_nodes = True
        scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0
        build_scene(layout, game_view=scale is not None)
        if scale is not None:
            cam = kit.game_camera(dist_scale=scale)
        else:
            cam = bpy.data.objects.new('Wide', bpy.data.cameras.new('Wide'))
            scene.collection.objects.link(cam)
            cam.data.lens = 20
            cam.location = (CENTRE.x + 10, CENTRE.y - 60, 38)
            kit.look_at(cam, (CENTRE.x, CENTRE.y + 8, 0))
        scene.camera = cam
        s = 0.4 if preview else 1.0
        scene.render.resolution_x = int(1920 * s)
        scene.render.resolution_y = int(1080 * s)
        scene.render.filepath = os.path.join(OUT, f'{name}{"_preview" if preview else ""}.png')
        bpy.ops.render.render(write_still=True)
