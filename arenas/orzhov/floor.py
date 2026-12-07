"""The basilica's floor: white marble tiles, the great medallion under the table (gold rings, a band of runes, a
sixteen-pointed sun, four roundels) set in a black-framed square with gilded corner scrolls, the aisle running up to
the altar, and strips of glowing runes along both sides. Everything is flat inlay with a little relief on the gold,
so a straight-down render of it makes the game's floor texture."""
import math

import bmesh
from mathutils import Vector

import kit
from kit import CENTRE

# medallion radii (game units; the table circle the ritual arena uses is radius 9)
R_RIM = 17.5
SQUARE = 19.6          # half the side of the framed square round the medallion
SIDE_STRIP_X = SQUARE + 3.4


def materials():
    return {
        'white': kit.marble('MarbleWhite', (0.74, 0.74, 0.75), (0.46, 0.46, 0.50), (0.66, 0.66, 0.68), scale=0.12, tiles=(8.0, (0.36, 0.35, 0.34))),
        'white_plain': kit.marble('MarbleWhitePlain', (0.78, 0.78, 0.79), (0.46, 0.46, 0.50), (0.69, 0.69, 0.71), scale=0.12),
        'black': kit.marble('MarbleBlack', (0.006, 0.006, 0.008), (0.24, 0.22, 0.2), (0.012, 0.011, 0.014), rough=0.1, scale=0.1),
        'gold': kit.metal('Gold', (1.0, 0.70, 0.28), rough=0.22),
        'gold_dark': kit.metal('GoldAged', (0.62, 0.42, 0.16), rough=0.38),
        'rune_glow': kit.glow('RuneGlow', (0.72, 0.84, 1.0), 2.2),
    }


def build(M, rng=None):
    rng = rng or kit.RNG
    c = CENTRE
    obs = []

    # base: white marble tiles to the walls
    bm = bmesh.new()
    kit.rect_faces(bm, -90, -70, 90, 80, 0.0)
    obs.append(kit.mesh_object('FloorTiles', bm, M['white']))

    # the square round the medallion: a black frame edged in gold, white marble inside
    bm = bmesh.new()
    kit.rect_faces(bm, c.x - SQUARE, c.y - SQUARE, c.x + SQUARE, c.y + SQUARE, 0.002)
    obs.append(kit.mesh_object('SquareField', bm, M['white_plain']))
    bm = bmesh.new()
    kit.frame_faces(bm, c.x, c.y, SQUARE, SQUARE + 1.6, 0.003)
    obs.append(kit.mesh_object('SquareFrame', bm, M['black']))
    bm = bmesh.new()
    for h in (SQUARE, SQUARE + 1.6, SQUARE + 0.35):
        kit.frame_faces(bm, c.x, c.y, h - 0.07, h + 0.07, 0.004)
    obs.append(kit.raised(kit.mesh_object('SquareGold', bm, M['gold']), 0.05, 0.02))

    # corner scrolls between the circle and the square's corners: gilded spirals
    bm = bmesh.new()
    for sx in (-1, 1):
        for sy in (-1, 1):
            k = Vector((c.x + sx * (SQUARE - 3.2), c.y + sy * (SQUARE - 3.2)))
            base_a = math.atan2(sy, sx)
            for side in (-1, 1):
                a0 = base_a + side * 0.9
                cc = (k.x + math.cos(a0) * 1.2, k.y + math.sin(a0) * 1.2)
                kit.stroke_faces(bm, kit.spiral_pts(cc, 1.25, 0.15, 1.15, a0 + math.pi, flip=side), 0.13, 0.005)
            kit.stroke_faces(bm, [(k.x - sx * 2.6, k.y + sy * 0.0), (k.x, k.y), (k.x + sx * 0.0, k.y - sy * 2.6)], 0.12, 0.005)
            # a lozenge at the corner's tip
            tip = Vector((c.x + sx * (SQUARE - 1.2), c.y + sy * (SQUARE - 1.2)))
            d = 0.7
            vs = [bm.verts.new((tip.x + dx, tip.y + dy, 0.005)) for dx, dy in ((d, 0), (0, d), (-d, 0), (0, -d))]
            bm.faces.new(vs)
    obs.append(kit.raised(kit.mesh_object('CornerScrolls', bm, M['gold']), 0.04, 0.015))

    # the medallion, outside in: flat marble bands, then the raised gold over them
    flat = [
        ('RuneBand', R_RIM - 0.25, 15.75, 'black'),
        ('DotBand', 15.45, 14.65, 'black'),
        ('BlackRing', 14.35, 11.6, 'black'),
        ('WhiteRing', 11.3, 8.1, 'white_plain'),
        ('InnerDisc', 0.0, 7.8, 'white_plain'),
    ]
    for name, r1, r0, mk in flat:
        bm = bmesh.new()
        kit.ring_faces(bm, c, min(r0, r1), max(r0, r1), 0.006)
        obs.append(kit.mesh_object(name, bm, M[mk]))
    bm = bmesh.new()
    for r, w in ((R_RIM, 0.34), (15.6, 0.22), (14.5, 0.22), (11.45, 0.24), (7.95, 0.2)):
        kit.ring_faces(bm, c, r - w / 2, r + w / 2, 0.008)
    obs.append(kit.raised(kit.mesh_object('MedallionGold', bm, M['gold']), 0.06, 0.025))

    # the band of runes
    bm = bmesh.new()
    kit.rune_band(bm, c, (R_RIM - 0.25 + 15.75) / 2, 1.05, 0.009, rng)
    obs.append(kit.raised(kit.mesh_object('Runes', bm, M['gold']), 0.035, 0.01))

    # a ring of gold dots
    bm = bmesh.new()
    n = 120
    for i in range(n):
        a = math.tau * i / n
        p = Vector((c.x + math.cos(a) * 15.05, c.y + math.sin(a) * 15.05, 0))
        kit.ring_faces(bm, p, 0.0, 0.12, 0.009, segs=10)
    obs.append(kit.raised(kit.mesh_object('Dots', bm, M['gold']), 0.03))

    # the sun: sixteen points, alternately long and short, round a black heart
    bm = bmesh.new()
    kit.star_faces(bm, c, 16, (7.3, 5.2), 2.7, 0.009, rot=math.pi / 2)
    obs.append(kit.raised(kit.mesh_object('Sun', bm, M['gold']), 0.05, 0.02))
    bm = bmesh.new()
    kit.ring_faces(bm, c, 0.0, 2.35, 0.012)
    obs.append(kit.mesh_object('SunHeart', bm, M['black']))
    bm = bmesh.new()
    kit.ring_faces(bm, c, 2.3, 2.6, 0.013)
    obs.append(kit.raised(kit.mesh_object('SunHeartRim', bm, M['gold']), 0.05, 0.02))

    # four roundels in the black ring (the guild's coin, scales, key and sun)
    bm = bmesh.new()
    for i in range(4):
        a = math.pi / 2 + i * math.pi / 2
        p = Vector((c.x + math.cos(a) * 12.95, c.y + math.sin(a) * 12.95, 0))
        kit.ring_faces(bm, p, 1.05, 1.32, 0.012, segs=48)
        kit.ring_faces(bm, p, 0.0, 0.8, 0.012, segs=48)
    obs.append(kit.raised(kit.mesh_object('Roundels', bm, M['gold']), 0.06, 0.02))
    bm = bmesh.new()
    for i in range(4):
        a = math.pi / 2 + i * math.pi / 2
        p = Vector((c.x + math.cos(a) * 12.95, c.y + math.sin(a) * 12.95, 0))
        kit.ring_faces(bm, p, 0.8, 1.05, 0.012, segs=48)
        # an emblem cut into the gold: a bar and post (scales) or a cross, in black
        if i % 2 == 0:
            kit.stroke_faces(bm, [(p.x - 0.55, p.y + 0.2), (p.x + 0.55, p.y + 0.2)], 0.12, 0.075)
            kit.stroke_faces(bm, [(p.x, p.y + 0.45), (p.x, p.y - 0.5)], 0.12, 0.075)
        else:
            kit.stroke_faces(bm, [(p.x - 0.45, p.y), (p.x + 0.45, p.y)], 0.14, 0.075)
            kit.stroke_faces(bm, [(p.x, p.y + 0.5), (p.x, p.y - 0.5)], 0.14, 0.075)
    obs.append(kit.mesh_object('RoundelInlay', bm, M['black']))

    # the aisle up to the altar (away from you: +y) and the sun set in the floor behind you (-y)
    top = c.y + SQUARE + 1.6
    bm = bmesh.new()
    kit.rect_faces(bm, c.x - 3.2, top, c.x + 3.2, top + 60, 0.002)
    obs.append(kit.mesh_object('Aisle', bm, M['black']))
    bm = bmesh.new()
    for x in (-3.2, -2.85, 2.85, 3.2):
        kit.rect_faces(bm, c.x + x - 0.07, top, c.x + x + 0.07, top + 60, 0.003)
    for k in range(9):
        y = top + 3.4 + k * 6.6
        d = 2.1
        vs = [bm.verts.new((c.x + dx, y + dy, 0.003)) for dx, dy in ((d, 0), (0, d * 1.4), (-d, 0), (0, -d * 1.4))]
        bm.faces.new(vs)
    obs.append(kit.raised(kit.mesh_object('AisleGold', bm, M['gold']), 0.04, 0.015))
    bm = bmesh.new()
    for k in range(9):
        y = top + 3.4 + k * 6.6
        d = 1.55
        vs = [bm.verts.new((c.x + dx, y + dy, 0.05)) for dx, dy in ((d, 0), (0, d * 1.4), (-d, 0), (0, -d * 1.4))]
        bm.faces.new(vs)
        kit.ring_faces(bm, Vector((c.x, y, 0)), 0.0, 0.55, 0.051, segs=24)
    obs.append(kit.mesh_object('AisleInlay', bm, M['white_plain']))
    bot = c.y - SQUARE - 1.6
    bm = bmesh.new()
    kit.rect_faces(bm, c.x - 7.5, bot - 30, c.x - 4.5, bot, 0.002)
    kit.rect_faces(bm, c.x + 4.5, bot - 30, c.x + 7.5, bot, 0.002)
    obs.append(kit.mesh_object('NaveBands', bm, M['black']))
    bm = bmesh.new()
    kit.star_faces(bm, Vector((c.x, bot - 9.0, 0)), 8, (4.6, 3.0), 1.3, 0.004, rot=math.pi / 2)
    obs.append(kit.raised(kit.mesh_object('NaveSun', bm, M['gold']), 0.04, 0.02))

    # the glowing rune strips along both sides
    bm = bmesh.new()
    for sx in (-1, 1):
        x = c.x + sx * SIDE_STRIP_X
        kit.rect_faces(bm, x - 0.9, c.y - SQUARE - 8, x + 0.9, c.y + SQUARE + 8, 0.002)
    obs.append(kit.mesh_object('RuneStrips', bm, M['black']))
    bm = bmesh.new()
    for sx in (-1, 1):
        x = c.x + sx * SIDE_STRIP_X
        for dx in (-0.9, 0.9):
            kit.rect_faces(bm, x + dx - 0.06, c.y - SQUARE - 8, x + dx + 0.06, c.y + SQUARE + 8, 0.003)
    obs.append(kit.raised(kit.mesh_object('RuneStripGold', bm, M['gold']), 0.04, 0.012))
    bm = bmesh.new()
    for sx in (-1, 1):
        x = c.x + sx * SIDE_STRIP_X
        kit.rune_row(bm, (x, c.y - SQUARE - 7.5), (0, 1), 2 * SQUARE + 15, 0.95, 0.004, rng)
    obs.append(kit.mesh_object('RuneStripGlyphs', bm, M['rune_glow']))
    return obs
