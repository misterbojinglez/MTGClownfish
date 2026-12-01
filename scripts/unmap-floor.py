# Paints the glowing ritual circle out of the floor painting (client/public/table-floor.jpg): its gilt rings, the
# inscription between the outer pair, its spokes and the coastline-like "map" cracks across it, leaving bare stone
# inside the ring of rune stones. With --keep-circle only the map goes and the rings and spokes stay. Run after
# despeck-floor.py when regenerating the floor from the design painting.
# Usage: python unmap-floor.py <in.jpg> <out.jpg> [preview.png] [--keep-circle]
import sys, cv2, numpy as np

args = [a for a in sys.argv[1:] if not a.startswith('--')]
keep_circle = '--keep-circle' in sys.argv
src, dst = args[:2]
preview = args[2] if len(args) > 2 else None
img = cv2.imread(src)
H, W = img.shape[:2]
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
h, s, v = (hsv[..., i].astype(int) for i in range(3))

# the circle, as measured on the painting: its centre, rings and spokes
CX, CY = 1385 * W / 2752, 616 * H / 1536
k = W / 2752
RINGS = [116 * k, 311 * k, 334.5 * k]
SPOKES = [24.5, 54.0, 84.75, 146.0, 175.0, 203.5, 233.5, 295.5, 326.25, 355.4]
REACH = 455 * k  # inside the rune ring's stones

yy, xx = np.mgrid[:H, :W]
dx, dy = xx - CX, yy - CY
r = np.sqrt(dx * dx + dy * dy)

# what stays: the rings (and the inscription between the outer two), the spokes between the inner and outer rings,
# each with the glow it casts (`near`: distance in pixels from the nearest of them)
near = np.full((H, W), 1e9)
near = np.minimum(near, np.abs(r - RINGS[0]))
near = np.minimum(near, np.where((r >= RINGS[1]) & (r <= RINGS[2]), 0, np.minimum(np.abs(r - RINGS[1]), np.abs(r - RINGS[2]))))
for a in SPOKES:
    t = np.radians(a)
    along = dx * np.cos(t) + dy * np.sin(t)
    across = np.abs(-dx * np.sin(t) + dy * np.cos(t))
    inside = (along >= RINGS[0]) & (along <= RINGS[1])
    near = np.minimum(near, np.where(inside, across, 1e9))
near /= k

# 1. every glow inside the circle's reach painted out, generously, so the fill draws only on clean stone
local = cv2.medianBlur(hsv[..., 2], 21).astype(int)
glowing = (h <= 32) & (s >= 30) & (v - local >= 8) & (v >= 65)
glowing |= near <= 3.5  # the rings and spokes themselves (pale cores), restored below
lines = glowing & (r <= REACH)
mask = cv2.dilate(lines.astype(np.uint8) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19)))
mask[r > REACH + 12 * k] = 0
n, lab, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] < 150:
        mask[lab == i] = 0
clean = cv2.inpaint(img, mask, 11, cv2.INPAINT_TELEA).astype(np.float32)
# the stone's grain back into the filled strips, borrowed from the cleaned stone a little way off
shifted = np.roll(np.roll(clean, 61, axis=0), 97, axis=1)
grain = shifted - cv2.GaussianBlur(shifted, (0, 0), 2.5)
soft = cv2.GaussianBlur(mask.astype(np.float32) / 255.0, (0, 0), 3.0)[..., None]
clean = clean + grain * soft * 0.9

# 2. (--keep-circle) the rings and spokes back as painted, glow and all, fading out a few pixels from their lines
back = np.clip(1.0 - (near - 6.0) / 6.0, 0.0, 1.0)
# ...but not the map's lines where they cross them: bright saturated orange off the lines' own cores
maplike = ((h <= 32) & (s >= 55) & (v - local >= 12) & (near > 2.2)).astype(np.uint8)
maplike = cv2.GaussianBlur(cv2.dilate(maplike, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))).astype(np.float32), (0, 0), 1.5)
back = (back * np.clip(1.0 - maplike * 1.5, 0.0, 1.0) * (near > 2.2) + (near <= 2.2)) * (1.0 if keep_circle else 0.0)
back = back[..., None]
res = img.astype(np.float32) * back + clean * (1 - back)
res = img.astype(np.float32) * (1 - soft) + res * soft
cv2.imwrite(dst, np.clip(res, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])
print('painted out', int((mask > 0).sum()), 'pixels')
if preview:
    x0, y0 = int(CX - REACH - 20), int(CY - REACH - 20)
    x1, y1 = int(CX + REACH + 20), int(CY + REACH + 20)
    cv2.imwrite(preview, np.hstack([img[y0:y1, x0:x1], cv2.imread(dst)[y0:y1, x0:x1]]))
