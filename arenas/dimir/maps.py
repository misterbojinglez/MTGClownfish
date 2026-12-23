"""The hideout's floor as maps, worked out with numpy: how high the stone stands at every point (the game floods it by
this, and Blender displaces the floor with it), its colour, and where the blue magic glows in it.

Everything is a function of the point on the floor in Blender's x and y, over the area every arena's floor covers
(116 x 104, centred on the world's origin). The water lies at height 0: what's below it is under water.

The pieces: irregular flagstones, some heaved, some sunk, broken into smaller stones in places; at the heart, round the
table's circle, the ring of an ancient arch laid flat, its stones split by blue lightning; inside it a well, the
house's eye alight on its bed and the rest of its sigil engraved round it; long cracks running out from the ring across the paving."""
import math
import random

import numpy as np

FLOOR_W, FLOOR_H = 116.0, 104.0
CX, CY = 0.0, 2.35
# what the height map's black and white stand for (the game reads it back: environments.ts DIMIR_FLOOR)
H_MIN, H_MAX = -1.6, 0.6
RING_IN, RING_OUT = 8.7, 12.6
# the engraving's own map covers this far each way from the well's centre (environments.ts CARVE_GLSL)
CARVE_R = 8.6
KERB_OUT = 14.0


# ---- noise ----------------------------------------------------------------------------------------------------------

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def vnoise(x, y, seed):
    """Value noise, 0..1, one lattice cell per unit."""
    xi, yi = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = (x - xi).astype(np.float32), (y - yi).astype(np.float32)
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    table = np.random.default_rng(seed).random((256, 256), dtype=np.float32)
    x0, x1, y0, y1 = xi & 255, (xi + 1) & 255, yi & 255, (yi + 1) & 255
    top = table[y0, x0] * (1 - fx) + table[y0, x1] * fx
    bot = table[y1, x0] * (1 - fx) + table[y1, x1] * fx
    return top * (1 - fy) + bot * fy


def fbm(x, y, seed, octaves=5, gain=0.5):
    v, a, n = 0.0, 1.0, 0.0
    for o in range(octaves):
        v = v + a * vnoise(x * 2.03 ** o + o * 17.3, y * 2.03 ** o - o * 9.1, seed + o)
        n += a
        a *= gain
    return v / n


# ---- stones ---------------------------------------------------------------------------------------------------------

def cells(x, y, size, seed, jitter=0.92):
    """Irregular stones: for every point the stone it's on (an id, 0..1 random numbers per stone) and how far it is
    from that stone's edge."""
    rng = np.random.default_rng(seed)
    rnd = rng.random((128, 128, 4), dtype=np.float32)
    gx, gy = x / size, y / size
    ix, iy = np.floor(gx).astype(np.int32), np.floor(gy).astype(np.int32)

    def site(i, j):
        r = rnd[j & 127, i & 127]
        return i + 0.5 + (r[..., 0] - 0.5) * jitter, j + 0.5 + (r[..., 1] - 0.5) * jitter

    best = np.full(x.shape, 1e9, np.float32)
    bi, bj = ix.copy(), iy.copy()
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            sx, sy = site(ix + di, iy + dj)
            d = (gx - sx) ** 2 + (gy - sy) ** 2
            m = d < best
            best = np.where(m, d, best)
            bi, bj = np.where(m, ix + di, bi), np.where(m, iy + dj, bj)
    ax, ay = site(bi, bj)
    edge = np.full(x.shape, 1e9, np.float32)
    for dj in (-2, -1, 0, 1, 2):
        for di in (-2, -1, 0, 1, 2):
            if di == 0 and dj == 0:
                continue
            sx, sy = site(bi + di, bj + dj)
            nx, ny = sx - ax, sy - ay
            ln = np.sqrt(nx * nx + ny * ny) + 1e-6
            edge = np.minimum(edge, ((ax + sx) * 0.5 - gx) * nx / ln + ((ay + sy) * 0.5 - gy) * ny / ln)
    r = rnd[bj & 127, bi & 127]
    # the stone's own random numbers (not those that placed it), and the point's place on it
    h = np.random.default_rng(seed + 1).random((128, 128, 4), dtype=np.float32)[bj & 127, bi & 127]
    return edge * size, h, (gx - ax) * size, (gy - ay) * size, r


# ---- strokes --------------------------------------------------------------------------------------------------------

class Strokes:
    """Glowing lines: the distance to a set of polylines, each with its own width and brightness."""

    def __init__(self, x, y):
        self.x, self.y = x, y
        self.px = float(x[0, 1] - x[0, 0])
        self.x0, self.y0 = float(x[0, 0]) - self.px / 2, float(y[0, 0]) - self.px / 2
        self.v = np.zeros(x.shape, np.float32)

    def line(self, pts, w0, w1=None, bright=1.0, soft=0.06):
        w1 = w0 if w1 is None else w1
        n = len(pts) - 1
        H, W = self.x.shape
        for i in range(n):
            (ax, ay), (bx, by) = pts[i], pts[i + 1]
            wa, wb = w0 + (w1 - w0) * i / n, w0 + (w1 - w0) * (i + 1) / n
            pad = max(wa, wb) + soft + 2 * self.px
            i0 = max(0, int((min(ax, bx) - pad - self.x0) / self.px))
            i1 = min(W, int((max(ax, bx) + pad - self.x0) / self.px) + 1)
            j0 = max(0, int((min(ay, by) - pad - self.y0) / self.px))
            j1 = min(H, int((max(ay, by) + pad - self.y0) / self.px) + 1)
            if i0 >= i1 or j0 >= j1:
                continue
            X, Y = self.x[j0:j1, i0:i1], self.y[j0:j1, i0:i1]
            dx, dy = bx - ax, by - ay
            t = np.clip(((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1)
            d = np.hypot(X - ax - t * dx, Y - ay - t * dy)
            w = wa + (wb - wa) * t
            s = (1 - smooth(w * 0.5, w * 0.5 + soft, d)) * bright
            np.maximum(self.v[j0:j1, i0:i1], s, out=self.v[j0:j1, i0:i1])


def lightning(S, rng, a, b, w, bright=1.0, wander=0.16, branches=2, depth=0):
    """A crack from a to b: jagged, tapering, throwing off smaller ones."""
    pts = [a, b]
    amp = wander * math.dist(a, b)
    while math.dist(pts[0], pts[1]) > 0.32:
        new = [pts[0]]
        for p, q in zip(pts, pts[1:]):
            dx, dy = q[0] - p[0], q[1] - p[1]
            ln = math.hypot(dx, dy) + 1e-9
            k = rng.uniform(-1, 1) * amp
            new += [((p[0] + q[0]) / 2 - dy / ln * k, (p[1] + q[1]) / 2 + dx / ln * k), q]
        pts = new
        amp *= 0.52
    S.line(pts, w, w * 0.3, bright)
    if depth < 2:
        for _ in range(branches):
            i = rng.randrange(len(pts) // 5, max(len(pts) // 5 + 1, len(pts) - 2))
            p = pts[i]
            ang = math.atan2(b[1] - a[1], b[0] - a[0]) + rng.choice((-1, 1)) * rng.uniform(0.5, 1.15)
            ln = math.dist(a, b) * rng.uniform(0.18, 0.42)
            lightning(S, rng, p, (p[0] + math.cos(ang) * ln, p[1] + math.sin(ang) * ln), w * 0.6, bright * 0.8, wander, 1, depth + 1)


def arc(c, r, a0, a1, n=40):
    return [(c[0] + math.cos(a0 + (a1 - a0) * i / n) * r, c[1] + math.sin(a0 + (a1 - a0) * i / n) * r) for i in range(n + 1)]


def eye(S):
    """The heart of the house's sigil, alight on the well's bed: a watching eye, its lids two arcs drawn out to hooked
    points, a slit pupil in an iris."""
    c = (CX, CY)
    w = 0.17
    half, bulge = 5.6, 2.35
    r = (half * half + bulge * bulge) / (2 * bulge)
    a = math.asin(half / r)
    for s in (1, -1):
        mid = (c[0], c[1] - s * (r - bulge))
        S.line(arc(mid, r, s * math.pi / 2 - a, s * math.pi / 2 + a), w)
        # the lids' ends hook on past the corners
        x = s * half
        S.line([(c[0] + x, c[1]), (c[0] + x * 1.13, c[1] + 0.12 * s), (c[0] + x * 1.24, c[1] + 0.55 * s), (c[0] + x * 1.25, c[1] + 1.15 * s)], w, 0.05)
    S.line(arc(c, 1.75, 0, math.tau, 64), w)
    S.line([(c[0], c[1] + 1.35), (c[0] - 0.36, c[1]), (c[0], c[1] - 1.35), (c[0] + 0.36, c[1]), (c[0], c[1] + 1.35)], w)


def marks(S, soft=0.06, wide=0.0):
    """The rest of the sigil, engraved in the stone round the eye: blades standing above and below it, a pair of smaller
    ones leaning off each, and the ring. soft: how wide the cut's sloping sides are; wide: how
    much broader than the floor's own lines."""
    c = (CX, CY)
    for s in (1, -1):
        S.line([(c[0], c[1] + s * 3.0), (c[0] - 0.42, c[1] + s * 4.1), (c[0], c[1] + s * 7.2), (c[0] + 0.42, c[1] + s * 4.1), (c[0], c[1] + s * 3.0)], 0.136 + wide, soft=soft)
        for k in (-1, 1):
            S.line([(c[0] + k * 1.7, c[1] + s * 2.75), (c[0] + k * 2.1, c[1] + s * 3.9), (c[0] + k * 3.3, c[1] + s * 5.6)], 0.153 + wide, 0.05 + wide * 0.4, soft=soft)
            S.line([(c[0] + k * 3.4, c[1] + s * 2.0), (c[0] + k * 4.3, c[1] + s * 2.7), (c[0] + k * 6.0, c[1] + s * 3.3)], 0.136 + wide, 0.05 + wide * 0.4, soft=soft)
    S.line(arc(c, 8.0, 0, math.tau, 240), 0.1 + wide, bright=0.9, soft=soft)


def carving(px=1024):
    """The engraving close up, how deep it's cut at every point (0..1), bottom row first: a square CARVE_R each way from
    the well's centre, far finer than the floor's maps, so the cut stays crisp. Worn shallower in places."""
    a = ((np.arange(px, dtype=np.float32) + 0.5) / px * 2 - 1) * CARVE_R
    x, y = np.meshgrid(a + CX, a + CY)
    S = Strokes(x, y)
    marks(S, soft=0.1, wide=0.09)
    return S.v * (0.62 + 0.38 * smooth(0.35, 0.55, fbm(x * 0.8, y * 0.8, 71, 4)))


def blur(v, radius):
    """A soft blur: three box blurs, on a smaller copy when the radius is wide."""
    k = max(1, int(radius // 6))
    H, W = v.shape
    small = v[:H // k * k, :W // k * k].reshape(H // k, k, W // k, k).mean((1, 3))
    r = max(1, int(radius / k))
    for axis in (0, 1):
        for _ in range(3):
            pad = [(0, 0), (0, 0)]
            pad[axis] = (r + 1, r)
            c = np.cumsum(np.pad(small, pad, mode='edge'), axis=axis, dtype=np.float64)
            n = small.shape[axis]
            hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
            lo = np.take(c, np.arange(0, n), axis=axis)
            small = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    if k == 1:
        return small
    # back up, bilinear
    yy = np.clip((np.arange(H) + 0.5) / k - 0.5, 0, small.shape[0] - 1.001)
    xx = np.clip((np.arange(W) + 0.5) / k - 0.5, 0, small.shape[1] - 1.001)
    y0, x0 = yy.astype(int), xx.astype(int)
    fy, fx = (yy - y0)[:, None].astype(np.float32), (xx - x0)[None, :].astype(np.float32)
    a, b = small[y0][:, x0], small[y0][:, x0 + 1]
    c, d = small[y0 + 1][:, x0], small[y0 + 1][:, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


# ---- the floor --------------------------------------------------------------------------------------------------------

def build(width=4096):
    """{'height': metres above the water, 'albedo': rgb, 'glow': 0..1}, bottom row first (as Blender keeps images)."""
    W, H = width, int(width * FLOOR_H / FLOOR_W)
    xs = ((np.arange(W, dtype=np.float32) + 0.5) / W - 0.5) * FLOOR_W
    ys = ((np.arange(H, dtype=np.float32) + 0.5) / H - 0.5) * FLOOR_H
    x, y = np.meshgrid(xs, ys)
    # points shifted a little, so no edge is straight
    wx = x + (fbm(x * 0.55, y * 0.55, 3, 4) - 0.5) * 0.8
    wy = y + (fbm(x * 0.55, y * 0.55, 9, 4) - 0.5) * 0.8
    rough = fbm(x * 1.1, y * 1.1, 21, 6)
    fine = fbm(x * 5.0, y * 5.0, 31, 4)
    lie = fbm(x * 0.055, y * 0.055, 41, 3)        # how the ground lies: where it's flooded, where it stands proud
    ragged = (fbm(x * 2.6, y * 2.6, 51, 4) - 0.5)

    # the grid the stones are set out on, pushed about broadly: long ones, small ones, none in rows
    big, big2 = fbm(x * 0.07, y * 0.07, 45, 2), fbm(x * 0.07 + 9, y * 0.07, 47, 2)

    def paving(size, seed, wide):
        d, h, lx, ly, _ = cells(wx * 0.84 + (big - 0.5) * 9.0, wy + (big2 - 0.5) * 9.0, size, seed)
        joint = wide * (0.5 + 1.0 * rough) + ragged * 0.35 * wide
        top = (h[..., 0] - 0.5) * 0.5 + (h[..., 1] - 0.5) * lx * 0.07 + (h[..., 2] - 0.5) * ly * 0.07
        return d, h, joint, top

    d1, h1, j1, t1 = paving(6.2, 5, 0.26)
    d2, h2, j2, t2 = paving(2.7, 13, 0.13)
    broken = h1[..., 3] < 0.2      # one stone in five has broken up small
    d = np.where(broken, np.minimum(d1, d2 + 0.04), d1)
    joint = np.where(broken, np.where(d1 < d2, j1, j2), j1)
    top = np.where(broken, t1 * 0.6 + t2 * 0.7 - 0.1, t1)
    tone = np.where(broken, h2[..., 3], h1[..., 2])
    # one in eight has sunk right under: open water
    top = top - 0.42 * ((h1[..., 3] > 0.3) & (h1[..., 3] < 0.43))
    top = top + (lie - 0.5) * 1.5 - 0.02
    bed = -0.62 + (rough - 0.5) * 0.35 + (lie - 0.5) * 0.4
    stone = smooth(0.0, 0.34, d - joint)
    # worn: the tops dished and pitted, their edges chipped
    face = top + (rough - 0.5) * 0.16 + (fine - 0.5) * 0.035 - 0.12 * (1 - smooth(0.0, 0.9, d - joint)) * (0.4 + rough)
    height = bed + (face - bed) * stone

    # ---- the ring of arch stones
    rx, ry = wx * 0.35 + x * 0.65 - CX, wy * 0.35 + y * 0.65 - CY
    r = np.hypot(rx, ry)
    ang = np.arctan2(ry, rx)
    n = 20
    k = np.floor(ang / math.tau * n) % n
    rng = random.Random(4)
    lift = np.array([rng.uniform(-0.1, 0.14) for _ in range(n)], np.float32)
    lift[[3, 14]] = -0.34      # two of them sunk under the water
    slope = np.array([rng.uniform(-0.05, 0.05) for _ in range(n)], np.float32)
    out = np.array([rng.uniform(-0.35, 0.3) for _ in range(n)], np.float32)
    ki = k.astype(int)
    across = np.abs((ang / math.tau * n) % 1.0 - 0.5)
    side = (0.5 - across) * math.tau * r / n
    ds = np.minimum(np.minimum(side - 0.05, r - RING_IN), RING_OUT + out[ki] - r)
    ring = smooth(0.0, 0.3, ds - 0.06 + ragged * 0.12)
    ring_top = 0.2 + lift[ki] + slope[ki] * (r - 10.6) + (rough - 0.5) * 0.13 + (fine - 0.5) * 0.03 - 0.1 * (1 - smooth(0.0, 0.7, ds))
    # its outer kerb: a course of small stones
    n2 = 46
    k2 = (np.floor(ang / math.tau * n2) % n2).astype(int)
    lift2 = np.array([rng.uniform(-0.3, 0.12) for _ in range(n2)], np.float32)
    side2 = (0.5 - np.abs((ang / math.tau * n2) % 1.0 - 0.5)) * math.tau * r / n2
    dk = np.minimum(np.minimum(side2 - 0.04, r - RING_OUT - 0.45), KERB_OUT - r)
    kerb = smooth(0.0, 0.2, dk - 0.04 + ragged * 0.1)
    kerb_top = lift2[k2] + (rough - 0.5) * 0.12 + (fine - 0.5) * 0.03
    inside = smooth(KERB_OUT + 0.5, KERB_OUT + 0.1, r)
    trench = -0.7 + (rough - 0.5) * 0.25
    zone = np.maximum(trench + (kerb_top - trench) * kerb, trench + (ring_top - trench) * ring)
    height = height * (1 - inside) + zone * inside
    # the well: worn steps down to its bed
    well = smooth(RING_IN - 0.15, RING_IN - 0.35, r)
    step = -0.6 - 0.4 * smooth(8.0, 7.75, r) - 0.25 * smooth(6.9, 6.6, r)
    height = height * (1 - well) + (step + (rough - 0.5) * 0.22 + (fine - 0.5) * 0.03) * well
    tone = np.where(inside > 0.5, np.where(ring > 0.3, np.array([rng.random() for _ in range(n)], np.float32)[ki], 0.35), tone)
    stone = np.where(inside > 0.5, np.maximum(ring, kerb), stone)

    # ---- the glow
    S = Strokes(x, y)
    grng = random.Random(12)
    for i in range(n):
        a = math.tau * i / n
        c, s = math.cos(a), math.sin(a)
        br = grng.choice((1.0, 1.0, 0.75, 0.45, 0.2))
        lightning(S, grng, (CX + c * (RING_IN - 0.1), CY + s * (RING_IN - 0.1)), (CX + c * (RING_OUT + 0.4), CY + s * (RING_OUT + 0.4)), 0.2, br, 0.09, 2)
        # cracks across the stones themselves
        if grng.random() < 0.6:
            a1, a2 = a + grng.uniform(0.03, 0.1), a + grng.uniform(0.2, 0.31)
            r1, r2 = grng.uniform(9, 12), grng.uniform(9, 12)
            lightning(S, grng, (CX + math.cos(a1) * r1, CY + math.sin(a1) * r1), (CX + math.cos(a2) * r2, CY + math.sin(a2) * r2), 0.12, 0.9, 0.2, 2)
    # the long ones, out across the paving to either side, and toward the corners
    for (a, ln, w) in ((0.06, 24, 0.2), (3.02, 25, 0.2), (0.62, 26, 0.16), (2.45, 27, 0.16), (3.75, 25, 0.15), (5.6, 26, 0.15), (1.45, 17, 0.12), (4.8, 16, 0.12)):
        p = (CX + math.cos(a) * 12.4, CY + math.sin(a) * 12.4)
        q = (p[0] + math.cos(a) * ln, p[1] + math.sin(a) * ln)
        lightning(S, grng, p, q, w, 0.95, 0.1, 5)
    crack = S.v.copy()
    S.v[:] = 0
    eye(S)
    worn = 0.45 + 0.55 * smooth(0.35, 0.55, fbm(x * 0.8, y * 0.8, 71, 4))
    mark = S.v * worn
    marks(S)
    # the cracks are cut into the stone, the whole sigil into the well's bed; the magic comes and goes along the long cracks
    height = height - 0.22 * crack - 0.08 * S.v
    along = 0.25 + 0.75 * smooth(0.4, 0.6, fbm(x * 0.16, y * 0.16, 81, 3))
    along = np.where(r < 13.2, np.maximum(along, 0.6), along)
    core = np.maximum(crack * along, mark * 0.85)
    px = W / FLOOR_W
    spill = blur(core, 0.35 * px) * 1.0 + blur(core, 1.3 * px) * 1.7
    # the line itself above two thirds, its light on the stone round it below
    glow = np.where(core > 0.05, np.maximum(0.62 * np.clip(spill, 0, 1), 0.62 + 0.38 * core), 0.62 * np.clip(spill, 0, 1))

    # ---- colour: slate, no two stones quite alike, paler where it's worn, silt in the joints, moss where it's damp
    # and out of the water
    slate = np.stack([0.105 + 0.05 * tone, 0.122 + 0.05 * tone, 0.142 + 0.045 * tone], -1)
    pale = np.array([0.27, 0.29, 0.3], np.float32)
    lichen = smooth(0.56, 0.72, fbm(x * 0.9, y * 0.9, 91, 6)) * 0.5
    warm = smooth(0.55, 0.75, fbm(x * 0.25, y * 0.25, 95, 4))[..., None] * 0.35
    col = slate * (0.55 + 0.9 * rough + 0.35 * (fine - 0.5))[..., None]
    col = col * (1 - lichen[..., None]) + pale * lichen[..., None] * (0.6 + 0.8 * fine)[..., None]
    col = col * (1 - warm) + col * np.array([1.18, 1.02, 0.82], np.float32) * warm
    silt = np.array([0.05, 0.052, 0.046], np.float32) * (0.6 + 0.9 * rough)[..., None]
    col = silt + (col - silt) * stone[..., None]
    moss_at = smooth(0.565, 0.67, fbm(x * 0.07 + 31, y * 0.07, 101, 3)) * smooth(-0.12, 0.05, height) * smooth(0.42, 0.6, fbm(x * 1.7, y * 1.7, 111, 5))
    moss_at = moss_at * smooth(13.0, 16.0, r) + 0.4 * smooth(0.62, 0.7, fbm(x * 1.3, y * 1.3, 115, 5)) * smooth(-0.05, 0.05, height) * smooth(0.5, 0.0, d)
    moss = np.stack([0.095 + 0.08 * fine, 0.115 + 0.09 * fine, 0.03 + 0.02 * fine], -1)
    moss_at = np.clip(moss_at, 0, 1)
    col = col * (1 - 0.85 * moss_at[..., None]) + moss * 0.85 * moss_at[..., None]
    height = height + moss_at * (0.03 + 0.05 * fine)
    return {'height': height.astype(np.float32), 'albedo': np.clip(col, 0, 1).astype(np.float32), 'glow': np.clip(glow, 0, 1).astype(np.float32), 'moss': moss_at.astype(np.float32)}
