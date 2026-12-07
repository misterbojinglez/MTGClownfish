"""The whole basilica, lit, from the game's camera (duel and four-player framing) and from down the nave.

The props are placed by the same rule the game uses (client/src/scene/orzhov.ts): round the box the players' mats
cover, pillars at its corners, braziers and statues beside them, a candelabrum at each side, pews beyond."""
import math
import os

import bmesh
import bpy
from mathutils import Vector

import church
import floor
import kit
import props
from kit import CENTRE

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

# the mats' boxes (game minX, minZ, maxX, maxZ) from client/src/scene/layout.ts
LAYOUTS = {
    'duel': [(-21.8, -0.6, 21.8, 10.6), (-21.8, -14.8, 21.8, -4.1)],
    'four': [(-21.8, 5.4, 21.8, 16.6), (-36.6, -21.8, -25.9, 21.8), (-21.8, -18.6, 21.8, -7.9), (25.9, -21.8, 36.6, 21.8)],
}


def placements(mats):
    """Where each prop stands, from the mats' boxes: [(kind, blender x, y, yaw)]. Mirrors orzhov.ts."""
    minx = min(m[0] for m in mats)
    maxx = max(m[2] for m in mats)
    # game z to blender y (y = -z)
    miny = min(-m[3] for m in mats)
    maxy = max(-m[1] for m in mats)
    out = []
    for sx, x in ((-1, minx - 7.0), (1, maxx + 7.0)):
        for sy, y in ((-1, miny - 7.0), (1, maxy + 7.0)):
            out.append(('Brazier', x - sx * 6.5, y, 0.0))
            if sy < 0:
                continue  # pillars and statues only at the far corners (blender +y), as in the game
            face = math.atan2(-y + CENTRE.y, -x) - math.pi / 2
            out.append(('Pillar', x, y, face))
            out.append(('Statue', x + sx * 6.5, y, math.atan2(-(y - CENTRE.y), -(x + sx * 6.5)) - math.pi / 2))
        out.append(('Candelabrum', x - sx * 2.0, CENTRE.y, math.pi / 2 * -sx))
        # pews beyond the sides, facing the altar (+y)
        px = x + sx * 11.0
        y = miny - 2.0
        while y < maxy + 2.0:
            out.append(('Pew', px, y, 0.0))
            y += 3.6
    return out


def mats_overlay(mats):
    """The players' mats as the game draws them over the floor: a darkened field inside a gold border."""
    bm = bmesh.new()
    bg = bmesh.new()
    for (x0, z0, x1, z1) in mats:
        y0, y1 = -z1, -z0
        kit.rect_faces(bm, x0, y0, x1, y1, 0.08)
        for (a, b, c, d) in ((x0, y0, x1, y0 + 0.12), (x0, y1 - 0.12, x1, y1), (x0, y0, x0 + 0.12, y1), (x1 - 0.12, y0, x1, y1)):
            kit.rect_faces(bg, a, b, c, d, 0.09)
    dark = bpy.data.materials.new('MatField')
    dark.use_nodes = True
    nt = dark.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.0, 0.0, 0.0, 1)
    bsdf.inputs['Alpha'].default_value = 0.28
    dark.blend_method = 'BLEND' if hasattr(dark, 'blend_method') else None
    kit.mesh_object('Mats', bm, dark)
    kit.mesh_object('MatBorders', bg, kit.glow('MatBorderGlow', (1.0, 0.8, 0.45), 3.0))


def haze(density=0.0035):
    """A faint haze in the nave so the light through the windows shows as shafts."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    ob = kit.mesh_object('Haze', bm)
    ob.scale = (2 * church.WALL_X - 2, 140, church.WALL_H - 1)
    ob.location = (CENTRE.x, CENTRE.y, church.WALL_H / 2)
    m = bpy.data.materials.new('Haze')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    vol = nt.nodes.new('ShaderNodeVolumePrincipled')
    vol.inputs['Density'].default_value = density
    vol.inputs['Anisotropy'].default_value = 0.55
    nt.links.new(vol.outputs['Volume'], out.inputs['Volume'])
    ob.data.materials.append(m)
    return ob


def place_props(templates, mats):
    lights = []
    for kind, x, y, yaw in placements(mats):
        for src in templates[kind]:
            ob = src.copy()
            bpy.context.scene.collection.objects.link(ob)
            ob.location = (x, y, 0)
            ob.rotation_euler = (0, 0, yaw)
        if kind == 'Brazier':
            lights.append(_point(f'BrazierLight', (x, y, 4.6), 1400, (1.0, 0.5, 0.18), 1.0))
        elif kind == 'Candelabrum':
            lights.append(_point(f'CandleLight', (x, y, 6.8), 300, (1.0, 0.7, 0.35), 0.6))
    return lights


def _point(name, loc, energy, col, size):
    ld = bpy.data.lights.new(name, 'POINT')
    ld.energy = energy
    ld.color = col
    ld.shadow_soft_size = size
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    return ob


def build_scene(layout, game_view):
    M = floor.materials()
    M['stone'] = kit.plain('WallStone', (0.12, 0.115, 0.13), rough=0.7, noise_amt=0.3, noise_scale=0.4)
    floor.build(M)
    # the game has no walls or vault (they'd be out of its frame, or over its camera): only their light
    church.build(M, show_to_camera=not game_view)
    church.suns(8.0)
    fill = bpy.data.lights.new('VaultFill', 'AREA')
    fill.energy = 5000
    fill.size = 100
    fill.color = (1.0, 0.9, 0.78)
    fo = bpy.data.objects.new('VaultFill', fill)
    bpy.context.scene.collection.objects.link(fo)
    fo.location = (CENTRE.x, CENTRE.y, church.WALL_H - 2)
    fo.visible_camera = False
    PM = props.materials()
    templates = {}
    for name, fn in props.BUILDERS.items():
        templates[name] = fn(PM)
    place_props(templates, LAYOUTS[layout])
    for group in templates.values():
        for t in group:
            bpy.context.scene.collection.objects.unlink(t)
    mats_overlay(LAYOUTS[layout])
    haze(0.0035 if game_view else 0.009)


def render(preview):
    shots = [('duel', 'game_duel', 1.0), ('four', 'game_four', 1.55), ('four', 'nave', None)]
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
            cam = bpy.data.objects.new('Nave', bpy.data.cameras.new('Nave'))
            scene.collection.objects.link(cam)
            cam.data.lens = 22
            cam.location = (CENTRE.x, CENTRE.y - 62, 46)
            kit.look_at(cam, (CENTRE.x, CENTRE.y + 10, 0))
        scene.camera = cam
        s = 0.4 if preview else 1.0
        scene.render.resolution_x = int(1920 * s)
        scene.render.resolution_y = int(1080 * s)
        scene.render.filepath = os.path.join(OUT, f'{name}{"_preview" if preview else ""}.png')
        bpy.ops.render.render(write_still=True)
