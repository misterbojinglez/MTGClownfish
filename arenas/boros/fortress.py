"""The fortress round the courtyard: crenellated curtain walls with arches through the side walls, square towers at
the corners, the gatehouse at the far end with its two towers and barred doors, a low parapet at the near end, and
red banners hung from the walls. The sun is low, late in the day (as in the concept art), standing over the right-hand
wall a little toward the gatehouse: the right wall and its towers throw a long crenellated shadow across that side
of the courtyard, the left wall's face is in full sun, and everything casts a long shadow toward the near left.
In the floor render the walls are hidden from the camera: only their light and shadow reach the game (as the
basilica's do). The lookdev's wide view shows them. The clouds passing over are the game's (the boros floor shader
in client/src/scene/environments.ts), drifting across the floor this sun lights."""
import math

import bmesh
import bpy
from mathutils import Vector

import kit
from kit import CENTRE

WALL_X = 58.0          # the side walls' inner faces
WALL_T = 4.0
WALL_H = 13.0
BACK_Y = 52.0          # the gatehouse wall's inner face (Blender y, the floor render's top edge)
FRONT_Y = -52.0
FRONT_H = 4.5          # the parapet at the near end
MERLON = (2.0, 1.5, 2.4)   # width, gap, height
ARCH_W, ARCH_RECT = 6.5, 6.0  # round-headed arches: width, height to the springing
ARCH_YS = (-24.0, -4.0, 16.0)  # along the side walls, from the dais centre
GATE_TOWER_X = 9.0
GATE_TOWER = (9.0, 9.0, 22.0)
CORNER_TOWER = (11.0, 11.0, 19.0)

# the sun: where it shines from (late afternoon, 17 degrees up, over the right wall and a little toward the gatehouse,
# so the right wall's shadow, merlons and all, reaches some 40 to 48 across the courtyard: over the right-hand ends of
# the rings, about the right third of the game's view, as in the concept art; client/src/scene/stage.ts, arenaSet.ts's
# beams and the boros floor shader use the same direction)
SUN_FROM = Vector((95.0, 31.0, 30.6))


def materials():
    return {
        'wall': kit.plain('WallStone', (0.6, 0.53, 0.42), rough=0.85, noise_amt=0.3, noise_scale=0.6),
        'banner': kit.plain('BannerRed', (0.42, 0.05, 0.035), rough=0.75, noise_amt=0.15, noise_scale=3.0),
        'trim': kit.metal('BannerGold', (1.0, 0.7, 0.28), rough=0.3),
        'door': kit.wood('GateWood', (0.22, 0.12, 0.06), (0.12, 0.06, 0.03)),
        'iron': kit.metal('GateIron', (0.18, 0.18, 0.2), rough=0.5),
    }


def block(name, mat, x0, y0, z0, x1, y1, z1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    ob = kit.mesh_object(name, bm, mat)
    ob.scale = (x1 - x0, y1 - y0, z1 - z0)
    ob.location = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    return ob


def merlons_along(name, mat, a, b, fixed, z, axis, depth, inner):
    """A row of merlons on a wall top from a to b along `axis` ('x' or 'y'), `depth` thick at the inner edge."""
    out = []
    w, gap, h = MERLON
    n = int((b - a) / (w + gap))
    start = a + ((b - a) - (n * (w + gap) - gap)) / 2
    for i in range(n):
        s = start + i * (w + gap)
        if axis == 'y':
            out.append(block(f'{name}{i}', mat, fixed, s, z, fixed + depth * inner, s + w, z + h))
        else:
            out.append(block(f'{name}{i}', mat, s, fixed, z, s + w, fixed + depth * inner, z + h))
    for ob in out:
        # normalise negative extents (block takes corners in any order)
        ob.scale = (abs(ob.scale.x), abs(ob.scale.y), abs(ob.scale.z))
    return out


def arch_outline(w, rect_h, steps=14):
    pts = [(-w / 2, 0.0), (w / 2, 0.0), (w / 2, rect_h)]
    for i in range(1, steps):
        a = math.pi * i / steps
        pts.append((math.cos(a) * w / 2, rect_h + math.sin(a) * w / 2))
    pts.append((-w / 2, rect_h))
    return pts


def tower(name, mat, cx, cy, size):
    w, d, h = size
    obs = [block(f'{name}Body', mat, cx - w / 2, cy - d / 2, 0, cx + w / 2, cy + d / 2, h)]
    # a cornice, then merlons round the top
    obs.append(block(f'{name}Cornice', mat, cx - w / 2 - 0.4, cy - d / 2 - 0.4, h - 0.6, cx + w / 2 + 0.4, cy + d / 2 + 0.4, h))
    t = 1.2
    for side in (-1, 1):
        obs += merlons_along(f'{name}MX{side}', mat, cx - w / 2 - 0.4, cx + w / 2 + 0.4, cy + side * (d / 2 + 0.4), h, 'x', t, -side)
        obs += merlons_along(f'{name}MY{side}', mat, cy - d / 2 + 0.8, cy + d / 2 - 0.8, cx + side * (w / 2 + 0.4), h, 'y', t, -side)
    return obs


def banner(bm_cloth, bm_gold, x, y, z_top, length, width, normal_x):
    """A long red banner hanging flat against a wall face (x), a gold bar at the top and a gold stripe down each edge."""
    x = x + normal_x * 0.05
    kit_pts = [(y - width / 2, z_top), (y + width / 2, z_top), (y + width / 2, z_top - length + 0.8), (y, z_top - length), (y - width / 2, z_top - length + 0.8)]
    vs = [bm_cloth.verts.new((x, py, pz)) for py, pz in kit_pts]
    bm_cloth.faces.new(vs)
    xg = x + normal_x * 0.03
    for (y0, y1, z0, z1) in ((y - width / 2 - 0.2, y + width / 2 + 0.2, z_top - 0.1, z_top + 0.25),
                             (y - width / 2, y - width / 2 + 0.18, z_top - length + 0.9, z_top),
                             (y + width / 2 - 0.18, y + width / 2, z_top - length + 0.9, z_top)):
        vs = [bm_gold.verts.new((xg, py, pz)) for py, pz in ((y0, z0), (y1, z0), (y1, z1), (y0, z1))]
        bm_gold.faces.new(vs)
    # the sunburst on it: a gold star a third of the way down
    cy, cz = y, z_top - length * 0.38
    n = 12
    mid = bm_gold.verts.new((xg, cy, cz))
    ring = []
    for i in range(n * 2):
        a = math.tau * i / (n * 2)
        r = width * (0.36 if i % 2 == 0 else 0.2)
        ring.append(bm_gold.verts.new((xg, cy + math.cos(a) * r, cz + math.sin(a) * r)))
    for i in range(len(ring)):
        bm_gold.faces.new((mid, ring[i], ring[(i + 1) % len(ring)]))


def build(M=None, show_to_camera=True):
    M = M or materials()
    c = CENTRE
    stone = M['wall']
    obs = []
    cutters = []
    # the side walls, merlons along their inner edge, arches through them
    for side in (-1, 1):
        x_in = c.x + side * WALL_X
        x_out = x_in + side * WALL_T
        wall = block(f'SideWall{side}', stone, min(x_in, x_out), FRONT_Y - 4, 0, max(x_in, x_out), BACK_Y + 4, WALL_H)
        obs.append(wall)
        obs += merlons_along(f'SideMerlon{side}', stone, FRONT_Y + 6, BACK_Y - 6, x_in, WALL_H, 'y', 1.4, side)
        for ay in ARCH_YS:
            bm = bmesh.new()
            vs = [bm.verts.new((x_in - side * 1.0, c.y + ay + u, v)) for u, v in arch_outline(ARCH_W, ARCH_RECT)]
            f = bm.faces.new(vs)
            res = bmesh.ops.extrude_face_region(bm, geom=[f])
            for v in [e for e in res['geom'] if isinstance(e, bmesh.types.BMVert)]:
                v.co.x = x_out + side * 1.0
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            cutters.append((wall, kit.mesh_object(f'ArchCut{side}{ay}', bm)))
    # the gatehouse wall at the far end, its towers and the gate
    back = block('BackWall', stone, -WALL_X - WALL_T, BACK_Y, 0, WALL_X + WALL_T, BACK_Y + WALL_T, WALL_H + 1)
    obs.append(back)
    for sx in (-1, 1):
        a, b = sorted((sx * (GATE_TOWER_X + GATE_TOWER[0] / 2 + 0.5), sx * (WALL_X - 6)))
        obs += merlons_along(f'BackMerlon{sx}', stone, a, b, BACK_Y, WALL_H + 1, 'x', 1.4, 1)
        obs += tower(f'GateTower{sx}', stone, sx * GATE_TOWER_X, BACK_Y + GATE_TOWER[1] / 2 + 0.6, GATE_TOWER)
    bm = bmesh.new()
    vs = [bm.verts.new((u, BACK_Y - 1.0, v)) for u, v in arch_outline(7.0, 6.5)]
    f = bm.faces.new(vs)
    res = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in res['geom'] if isinstance(e, bmesh.types.BMVert)]:
        v.co.y = BACK_Y + WALL_T + 1.0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    cutters.append((back, kit.mesh_object('GateCut', bm)))
    # the barred doors, set back in the gateway
    obs.append(block('GateDoors', M['door'], -3.6, BACK_Y + 1.6, 0, 3.6, BACK_Y + 2.2, 10.2))
    for i in range(7):
        x = -3.0 + i
        obs.append(block(f'GateBar{i}', M['iron'], x - 0.08, BACK_Y + 1.4, 0, x + 0.08, BACK_Y + 1.6, 9.8))
    # the parapet at the near end
    front = block('FrontWall', stone, -WALL_X - WALL_T, FRONT_Y - WALL_T, 0, WALL_X + WALL_T, FRONT_Y, FRONT_H)
    obs.append(front)
    obs += merlons_along('FrontMerlon', stone, -WALL_X + 4, WALL_X - 4, FRONT_Y, FRONT_H, 'x', 1.4, -1)
    # the corner towers
    for sx in (-1, 1):
        # just outside the floor's corners (anything inside would leave a dark patch: hidden, it still blocks the sky)
        for sy, y in ((1, BACK_Y + CORNER_TOWER[1] / 2 + 0.6), (-1, FRONT_Y - CORNER_TOWER[1] / 2 - 0.6)):
            size = CORNER_TOWER if sy > 0 else (CORNER_TOWER[0], CORNER_TOWER[1], 11.0)
            obs += tower(f'CornerTower{sx}{sy}', stone, sx * (WALL_X + CORNER_TOWER[0] / 2 + 0.6), y, size)
    for wall, cut in cutters:
        mod = wall.modifiers.new(cut.name, 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.object = cut
        cut.hide_render = True
        cut.hide_viewport = True
    # banners on the walls' inner faces, between the arches, and on the gate towers
    cloth, gold = bmesh.new(), bmesh.new()
    for side in (-1, 1):
        for by in (-34.0, -14.0, 6.0, 26.0):
            banner(cloth, gold, c.x + side * WALL_X, c.y + by, WALL_H - 0.6, 8.0, 2.8, -side)
    for sx in (-1, 1):
        x = sx * GATE_TOWER_X
        vs = []
        for (u, z) in ((-1.5, 19.5), (1.5, 19.5), (1.5, 11.5), (0, 10.5), (-1.5, 11.5)):
            vs.append(cloth.verts.new((x + u, BACK_Y - 1.05, z)))
        cloth.faces.new(vs)
    obs.append(kit.mesh_object('WallBanners', cloth, M['banner']))
    obs.append(kit.mesh_object('WallBannerGold', gold, M['trim']))
    if not show_to_camera:
        for ob in obs:
            ob.visible_camera = False
    return obs


def sun(strength=10.0):
    """The low afternoon sun, golden. (Low, it lights the floor at a slant: stronger, to light the stone as brightly.)"""
    ld = bpy.data.lights.new('Sun', 'SUN')
    ld.energy = strength
    ld.color = (1.0, 0.8, 0.55)
    # a little soft at the far end of a long shadow, as a real sun's are
    ld.angle = math.radians(1.6)
    ob = bpy.data.objects.new('Sun', ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = CENTRE + SUN_FROM
    kit.look_at(ob, CENTRE)
    return ob


def sky(strength=0.3):
    """Open sky: a pale blue over everything, so the shade under the walls is cool and still readable (the sunlit walls
    bounce their own warm light into it too)."""
    w = bpy.data.worlds.new('Sky')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.62, 0.7, 0.86, 1)
    bg.inputs['Strength'].default_value = strength
    return w
