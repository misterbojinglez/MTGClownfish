"""The ritual circle's floor as maps, worked out with numpy: how high it stands at every point, its colour, where it's
silver, and where the violet magic lies in it. Everything is a function of the point on the floor in Blender's x and y,
over the area every arena's floor covers (116 x 104, centred on the world's origin). Noise, stones and strokes are the
hideout's (arenas/dimir/maps.py).

From the middle out: the seal (its light is drawn by the game: environments.ts RITUAL_MAIN), an eight-pointed star of
silver on a disc of black slate, a round moulding, a band of framed panels with an amethyst set at each quarter, two
courses of narrow stones; and round it all bare trodden earth, its grain running out from the circle, cracked, crossed
by the roots of the trees."""
import math
import random

import numpy as np

from dimir.maps import CX, CY, FLOOR_H, FLOOR_W, Strokes, blur, cells, fbm, lightning, smooth, vnoise

# the star: its long points (at the quarters), its short ones, and how far out the notches between them lie
STAR_LONG, STAR_SHORT, STAR_IN = 7.5, 6.7, 3.35
# the sunk seal at its heart; the amethysts' ring and size (the game lights them: RITUAL_MAIN mirrors these)
SEAL_R = 2.75
GEM_AT, GEM_R = 11.75, 1.02
DAIS_R = 15.6


def bump(a, b, x, soft):
    """A band from a to b with sloping sides."""
    return smooth(a, a + soft, x) * smooth(b, b - soft, x)


def star(x, y):
    """How far inside the star a point is (negative outside), and how far from the ridge of the point it's in."""
    r, ang = np.hypot(x, y), np.arctan2(y, x)
    k = np.round(ang / (math.pi / 4))
    a = ang - k * (math.pi / 4)
    tip = np.where(k.astype(int) % 2 == 0, STAR_LONG, STAR_SHORT)
    u, v = r * np.cos(a), np.abs(r * np.sin(a))
    # one edge: from the point's tip to the notch, 22.5 degrees round
    nx, ny = STAR_IN * math.cos(math.pi / 8), STAR_IN * math.sin(math.pi / 8)
    dx, dy = nx - tip, ny
    inside = (dx * v - dy * (u - tip)) / np.hypot(dx, dy)
    return inside, v


# the medallion's own close-up maps: a square this wide about its middle
DAIS_W = 34.0


def grid(width, dais=False):
    """The points a map covers, bottom row first: the whole floor, or the square about the medallion."""
    w, h = (DAIS_W, DAIS_W) if dais else (FLOOR_W, FLOOR_H)
    W, H = width, int(width * h / w)
    xs = ((np.arange(W, dtype=np.float32) + 0.5) / W - 0.5) * w + (CX if dais else 0)
    ys = ((np.arange(H, dtype=np.float32) + 0.5) / H - 0.5) * h + (CY if dais else 0)
    return xs, ys


def moonlight(x, y):
    """How much of the moon gets down to each point (0..1): it stands in pools where the wood opens, and the bare crowns
    of the trees round the clearing lie across them. The mist hangs its shafts on this (mist.ts)."""
    lx, ly = x - CX, y - CY
    v = np.zeros_like(x)
    rag = fbm(x * 0.16, y * 0.16, 201, 5) - 0.5
    for px, py, rx, ry, k, turn in ((-2, 1.5, 17, 13, 1.0, 0.5), (22, 8, 6, 4, 0.8, 0.6), (-24, -7, 6.5, 4, 0.85, 0.4), (15, -12, 7, 4, 0.7, 0.7),
                                    (-22, 15, 5, 7, 0.75, 0.5), (4, 23, 9, 5, 0.8, 0.4), (36, -8, 6, 9, 0.7, 0.5), (-40, 4, 6, 9, 0.75, 0.5),
                                    (34, 24, 8, 6, 0.6, 0.6), (-8, -26, 9, 5, 0.6, 0.4), (-38, -26, 8, 6, 0.55, 0.5), (26, -32, 8, 5, 0.55, 0.6), (-30, 34, 9, 6, 0.6, 0.4)):
        dx, dy, c, q = lx - px, ly - py, math.cos(turn), math.sin(turn)
        d = np.hypot((dx * c + dy * q) / rx, (dy * c - dx * q) / ry) + rag * 1.3
        v = np.maximum(v, k * smooth(1.15, 0.6, d))
    near, far = Strokes(x, y), Strokes(x, y)
    rng = random.Random(23)

    def limb(S, px, py, head, w, n, depth):
        pts = [(px, py)]
        for i in range(n):
            head += rng.uniform(-0.28, 0.28)
            px += math.cos(head) * 0.95
            py += math.sin(head) * 0.95
            pts.append((px, py))
            if depth < 3 and i > 1 and rng.random() < 0.3:
                limb(S, px, py, head + rng.choice((-1, 1)) * rng.uniform(0.45, 1.0), w * (1 - i / n) * 0.6 + 0.02, max(3, int(n * 0.6)), depth + 1)
        S.line(pts, w, w * 0.25, 1.0, soft=0.2 + w * 0.6)
    for i in range(9):
        a = i / 9 * math.tau + rng.uniform(-0.15, 0.15)
        at = (CX + math.cos(a) * rng.uniform(26, 40), CY + math.sin(a) * rng.uniform(20, 32))
        # (all their shade falls the way the moon throws it: away from the far left)
        head = math.atan2(CY - at[1], CX - at[0]) * 0.7 + rng.uniform(-0.4, 0.4) if i % 3 else a + math.pi + rng.uniform(-0.4, 0.4)
        limb(near if i % 2 else far, at[0], at[1], head, rng.uniform(0.7, 1.3), 24, 0)
    px = 1 / float(x[0, 1] - x[0, 0])
    shade = np.maximum(near.v, 0.8 * blur(far.v, max(1.0, 0.22 * px)))
    return np.clip(v * (1 - 0.88 * np.clip(shade, 0, 1)), 0, 1).astype(np.float32)


def build(width=4096, dais=False):
    """{'height', 'albedo' (rgb), 'silver', 'magic'}, bottom row first (as Blender keeps images)."""
    xs, ys = grid(width, dais)
    x, y = np.meshgrid(xs, ys)
    rough = fbm(x * 1.1, y * 1.1, 21, 6)
    fine = fbm(x * 5.0, y * 5.0, 31, 4)
    lx, ly = x - CX, y - CY
    # carved long ago by hand: no circle quite true
    r = np.hypot(lx, ly) + (fbm(x * 0.4, y * 0.4, 7, 3) - 0.5) * 0.16 + (fine - 0.5) * 0.05
    ang = np.arctan2(ly, lx)
    # grain along the radius (chisel marks, trodden earth): noise fine across it and long along it
    turn = ang / math.tau * 256.0
    grain = np.zeros_like(x)
    for n, (f, a) in enumerate(((2.0, 0.5), (4.0, 0.3), (1.0, 0.35))):
        # (wrapped: the noise's own table repeats every 256 cells, so whole multiples join up behind)
        grain += a * vnoise(turn * f, r * (0.22 + 0.13 * n) + 3.0 * vnoise(x * 0.25, y * 0.25, 60 + n), 61 + n)
    grain /= 1.15

    # ---- the earth
    wx = x + (fbm(x * 0.5, y * 0.5, 3, 4) - 0.5) * 2.4
    wy = y + (fbm(x * 0.5, y * 0.5, 9, 4) - 0.5) * 2.4
    lie = fbm(x * 0.06, y * 0.06, 41, 3)
    e1, h1, _, _, _ = cells(wx, wy, 4.6, 5)
    e2, h2, _, _, _ = cells(wx, wy, 1.7, 13)
    crack = smooth(0.13, 0.0, e1) * smooth(0.42, 0.6, fbm(x * 0.13, y * 0.13, 43, 3))
    crack = np.maximum(crack, 0.6 * smooth(0.08, 0.0, e2) * smooth(0.52, 0.66, fbm(x * 0.17, y * 0.17, 47, 3)))
    stones = smooth(0.18, 0.42, e2) * (h2[..., 2] > 0.86) * smooth(0.45, 0.6, fbm(x * 0.2, y * 0.2, 53, 3))
    earth = (lie - 0.5) * 0.7 + (rough - 0.5) * 0.3 + (grain - 0.5) * 0.34 + (fine - 0.5) * 0.07 - 0.22 * crack + 0.22 * stones

    # the trees' roots, coming in over it from all round and sinking into it
    S = Strokes(x, y)
    rng = random.Random(5)
    # (where trees stand, round the clearing's edge; the game's own trees stand by the mats, wherever those are)
    spots = [(-41, 20), (-20, 27), (4, 29), (27, 26), (43, 14), (45, -10), (30, -24), (8, -29), (-17, -27), (-37, -19), (-47, 2)]
    for tx, ty in spots:
        inward = math.atan2(-ty, -tx)
        n = rng.randrange(6, 9)
        for i in range(n):
            head = inward + (i / (n - 1) - 0.5) * 3.6 + rng.uniform(-0.2, 0.2)
            p = [tx + math.cos(head) * 0.8, ty + math.sin(head) * 0.8]
            keep, pts = head, []
            for _ in range(int(rng.uniform(9, 24))):
                pts.append((CX + p[0], CY + p[1]))
                head += rng.uniform(-0.3, 0.3) + (keep - head) * 0.12
                p[0] += math.cos(head) * 0.75
                p[1] += math.sin(head) * 0.75
                if math.hypot(*p) < DAIS_R + 1.2:
                    break
            if len(pts) < 4:
                continue
            w = rng.uniform(0.32, 0.7)
            S.line(pts, w, 0.05, 1.0, soft=w * 0.55)
            for _ in range(2):
                if len(pts) < 9:
                    break
                j = rng.randrange(3, len(pts) - 4)
                q, hd, side = [pts[j][0], pts[j][1]], head + rng.choice((-1, 1)) * 0.75, []
                for _ in range(rng.randrange(6, 13)):
                    side.append(tuple(q))
                    hd += rng.uniform(-0.3, 0.3)
                    q[0] += math.cos(hd) * 0.6
                    q[1] += math.sin(hd) * 0.6
                S.line(side, w * 0.5 * (1 - j / len(pts)) + 0.1, 0.03, 0.8, soft=w * 0.35)
    root = S.v
    earth = earth + 0.4 * np.sqrt(np.clip(root, 0, 1)) * smooth(0, 0.2, root) * (0.35 + 0.65 * smooth(0.35, 0.6, lie))

    # ---- the dais
    chip = (rough - 0.5) * 0.09 + (fine - 0.5) * 0.035
    # the disc under the star, chiselled in rays
    h = np.full_like(x, -0.16) + (grain - 0.5) * 0.13
    # the moulding: two round mouldings and a fillet between
    h = np.maximum(h, -0.2 + 0.62 * np.sqrt(np.clip(1 - ((r - 8.95) / 0.42) ** 2, 0, 1)))
    h = np.maximum(h, -0.2 + 0.34 * np.sqrt(np.clip(1 - ((r - 8.32) / 0.2) ** 2, 0, 1)))
    h = np.where((r > 9.4) & (r < 10.05), -0.34 + (rough - 0.5) * 0.1, h)
    # the panels, each framed, its field chiselled
    rs = random.Random(8)
    n = 24
    cut = np.array([0.0] + [rs.uniform(-0.18, 0.18) for _ in range(n - 1)] + [0.0], np.float32)
    # (none runs under an amethyst: the joints there are at the quarters' sides)
    for q in (0, 6, 12, 18, 24):
        cut[q] = 0.0
    t = (ang / math.tau * n + 0.5) % n
    k = np.minimum(np.floor(t).astype(int), n - 1)
    f = t - k
    lo, hi = cut[k], 1.0 + cut[np.minimum(k + 1, n)]
    side = np.minimum(f - lo, hi - f) * math.tau * r / n
    lift = np.array([rs.uniform(-0.07, 0.08) for _ in range(n)], np.float32)[k]
    tone = np.array([rs.random() for _ in range(n)], np.float32)[k]
    dp = np.minimum(np.minimum(side, r - 10.1), 13.35 - r)
    panel = smooth(0.02, 0.16, dp)
    frame = 0.12 * bump(0.02, 0.42, dp, 0.12)
    band = -0.3 + (0.3 + lift) * panel + frame + (grain - 0.5) * 0.17 * smooth(0.4, 0.6, dp)
    h = np.where((r >= 10.05) & (r < 13.42), band, h)
    # the outer courses: narrow stones, a rim either side
    n2 = 40
    t2 = ang / math.tau * n2
    j2 = np.array([rs.uniform(-0.14, 0.06) for _ in range(n2)], np.float32)[(np.floor(t2) % n2).astype(int)]
    s2 = (0.5 - np.abs(t2 % 1.0 - 0.5)) * math.tau * r / n2
    outer = -0.28 + (0.24 + j2) * smooth(0.0, 0.14, np.minimum(np.minimum(s2 - 0.03, r - 13.85), 15.0 - r))
    h = np.where(r >= 13.42, outer, h)
    for at, w, up in ((13.62, 0.2, 0.36), (15.25, 0.3, 0.4)):
        h = np.maximum(h, -0.24 + up * np.sqrt(np.clip(1 - ((r - at) / w) ** 2, 0, 1)))
    h = h + chip
    # broken in places: whole stones of the courses gone to earth
    gone = smooth(0.66, 0.72, fbm(x * 0.19, y * 0.19, 77, 3)) * smooth(13.9, 14.3, r)
    # a crack or two right across
    K = Strokes(x, y)
    for (a0, r0, a1, r1, w) in ((0.7, 15.5, 1.05, 8.6, 0.13), (3.6, 15.5, 3.35, 8.8, 0.12), (5.3, 15.5, 5.05, 9.6, 0.1), (2.4, 8.0, 2.1, 3.6, 0.07), (5.8, 8.2, 5.95, 5.0, 0.07)):
        lightning(K, rng, (CX + math.cos(a0) * r0, CY + math.sin(a0) * r0), (CX + math.cos(a1) * r1, CY + math.sin(a1) * r1), w, 1.0, 0.09, 2)
    h = h - 0.16 * K.v

    # the star: each point a ridge between two bevels, a violet pane let into its foot
    ins, ridge = star(lx, ly)
    on = smooth(-0.02, 0.05, ins)
    sh = 0.02 + 0.5 * np.minimum(ins, 0.62) + 0.1 * smooth(0.12, 0.0, ridge)
    pane = smooth(0.62, 0.7, ins) * smooth(4.95, 4.7, r)
    sh = sh - 0.3 * pane
    seal = smooth(SEAL_R + 0.12, SEAL_R, r)
    lip = np.sqrt(np.clip(1 - ((r - SEAL_R - 0.22) / 0.24) ** 2, 0, 1))
    sh = np.maximum(sh, 0.12 + 0.34 * lip) * (1 - seal) - 0.04 * seal
    on = np.maximum(on, seal)
    h = h * (1 - on) + (sh + chip * 0.45) * on
    silver = np.clip(on * (1 - pane) * (1 - seal), 0, 1)

    # over the star's heart, three long loops interlaced round the seal
    L = Strokes(x, y)
    for q in range(3):
        a0 = q * math.pi / 3 + math.pi / 6
        L.line([(CX + 4.35 * math.cos(u) * math.cos(a0) - 2.95 * math.sin(u) * math.sin(a0), CY + 4.35 * math.cos(u) * math.sin(a0) + 2.95 * math.sin(u) * math.cos(a0))
                for u in (math.tau * i / 90 for i in range(91))], 0.13, soft=0.09)
    loop = L.v * smooth(SEAL_R + 0.1, SEAL_R + 0.3, r)
    h = np.maximum(h, h * (1 - loop) + 0.42 * loop)
    silver = np.maximum(silver, loop)

    # the amethysts, each in its collar, a bar either side to the mouldings
    gem = np.zeros_like(x)
    for q in range(4):
        gx, gy = math.cos(q * math.pi / 2) * GEM_AT, math.sin(q * math.pi / 2) * GEM_AT
        dx, dy = lx - gx, ly - gy
        # (a little broader along the ring than across it)
        along, over = (dy, dx) if q % 2 == 0 else (dx, dy)
        d = np.hypot(along / 1.16, over)
        bar = smooth(0.17, 0.09, np.abs(along)) * bump(9.2, 13.6, r, 0.1)
        h = np.maximum(h, -0.3 + 0.52 * bar + chip * 0.3 * bar)
        silver = np.maximum(silver, bar * 0.8)
        c = smooth(GEM_R + 0.62, GEM_R + 0.5, d)
        collar = 0.3 * np.sqrt(np.clip(1 - ((d - GEM_R - 0.27) / 0.3) ** 2, 0, 1))
        g = smooth(GEM_R + 0.03, GEM_R - 0.05, d)
        dome = 0.02 + 0.3 * np.sqrt(np.clip(1 - (d / (GEM_R + 0.05)) ** 2, 0, 1))
        h = h * (1 - c) + np.where(g > 0.5, dome, 0.04 + collar) * c
        silver = np.maximum(silver * (1 - c), c * (1 - g))
        gem = np.maximum(gem, g)

    dais = smooth(DAIS_R + 0.25, DAIS_R - 0.05, r + (rough - 0.5) * 0.3) * (1 - gone)
    # it stands a little proud of the earth, which has washed up against it
    height = np.where(dais > 0, np.maximum(earth - 0.24, -0.4) * (1 - dais) + (h + 0.1) * dais, earth)
    height = height - (1 - dais) * 0.18 * smooth(DAIS_R + 2.2, DAIS_R, r)

    # ---- colour
    dirt = np.array([0.082, 0.064, 0.062], np.float32) * (0.45 + 0.75 * rough + 0.55 * grain)[..., None]
    warm = smooth(0.45, 0.7, fbm(x * 0.1, y * 0.1, 95, 3))[..., None]
    dirt = dirt * (1 - warm * 0.5) + dirt * np.array([1.25, 0.98, 0.78], np.float32) * warm * 0.5
    dirt = dirt * (1 - 0.7 * crack)[..., None]
    dirt = dirt * (1 - stones)[..., None] + np.array([0.17, 0.165, 0.19], np.float32) * (stones * (0.6 + 0.8 * fine))[..., None]
    bark = np.array([0.13, 0.098, 0.088], np.float32) * (0.4 + 1.1 * fbm(x * 2.6, y * 2.6, 97, 4))[..., None]
    rt = smooth(0.12, 0.4, root)[..., None]
    dirt = dirt * (1 - rt) + bark * rt
    slate = np.array([0.135, 0.135, 0.168], np.float32) * (0.5 + 0.75 * rough + 0.4 * (grain - 0.3) + 0.25 * (tone - 0.5) * (r > 10))[..., None]
    # the disc is blacker, the mouldings and frames worn pale
    slate = slate * (1 - 0.62 * smooth(8.2, 8.0, r))[..., None]
    worn = np.clip(smooth(0.08, 0.3, h) * smooth(8.0, 8.2, r) * (0.45 + 0.9 * fine), 0, 1)[..., None]
    slate = slate * (1 - worn * 0.6) + np.array([0.36, 0.36, 0.42], np.float32) * worn * 0.6
    lichen = (smooth(0.6, 0.74, fbm(x * 0.8, y * 0.8, 91, 6)) * smooth(9.0, 12.0, r))[..., None] * 0.35
    slate = slate * (1 - lichen) + np.array([0.24, 0.2, 0.1], np.float32) * lichen
    slate = slate * (1 - 0.75 * K.v)[..., None]
    metal = np.array([0.56, 0.56, 0.64], np.float32) * (0.62 + 0.5 * rough - 0.35 * smooth(0.6, 0.75, fbm(x * 1.9, y * 1.9, 99, 4)))[..., None]
    violet = np.array([0.1, 0.02, 0.2], np.float32) * (0.5 + rough)[..., None]
    col = slate * (1 - silver)[..., None] + metal * silver[..., None]
    pv = np.clip(np.maximum(pane * smooth(-0.02, 0.05, ins), np.maximum(seal, gem)), 0, 1)
    col = col * (1 - pv)[..., None] + violet * pv[..., None]
    col = dirt * (1 - dais)[..., None] + col * dais[..., None]

    magic = np.clip(np.maximum(np.maximum(seal, gem * 0.9), pane * on * (1 - loop) * 0.35), 0, 1)
    px = 1 / float(xs[1] - xs[0])
    spill = np.clip(blur(magic, 0.5 * px) * 0.6 + blur(magic, 1.6 * px) * 0.9, 0, 1)
    return {'height': height.astype(np.float32), 'albedo': np.clip(col, 0, 1).astype(np.float32),
            'silver': np.clip(silver * dais, 0, 1).astype(np.float32), 'magic': magic.astype(np.float32), 'spill': spill.astype(np.float32)}
