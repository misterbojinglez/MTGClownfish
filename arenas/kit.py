"""Shared pieces for the Orzhov basilica: materials, mesh helpers, the game's camera.

Coordinates: Blender is Z-up and the game (three.js) is Y-up. A game point (x, y, z) is Blender (x, -z, y), and one
unit is one game unit (a card is 2.5 wide). The table's centre circle (the floor medallion) is at game (0, 0, -2.35).
"""
import math
import random

import bmesh
import bpy
from mathutils import Vector

# the floor medallion's centre, in Blender coordinates (game z -2.35)
CENTRE = Vector((0.0, 2.35, 0.0))


def game_to_blender(x, y, z):
    return Vector((x, -z, y))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.images, bpy.data.curves):
        for item in list(block):
            block.remove(item)


def use_cycles(samples=256, gpu=True):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    if gpu:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == 'METAL'
        scene.cycles.device = 'GPU'
    # Standard keeps the gold gold (AgX washes bright saturated colours toward white, which made it cream)
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    return scene


# ---- materials ----------------------------------------------------------------------------------------------------

def _mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m, None
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    return m, out


def _node(nt, kind, **inputs):
    n = nt.nodes.new(kind)
    for k, v in inputs.items():
        if k in n.inputs:
            n.inputs[k].default_value = v
        else:
            setattr(n, k, v)
    return n


def _link(nt, a, b):
    nt.links.new(a, b)


def _veins(nt, scale, warp, width):
    """A marble vein mask (0..1): where warped noise crosses its middle value, a thin line that wanders and branches
    (the classic marble trick: ridges of |noise - 0.5|), rather than a network of cells."""
    tc = _node(nt, 'ShaderNodeTexCoord')
    warpn = _node(nt, 'ShaderNodeTexNoise', Scale=scale * 0.5, Detail=2.0, Roughness=0.5)
    _link(nt, tc.outputs['Object'], warpn.inputs['Vector'])
    mix = _node(nt, 'ShaderNodeMix', data_type='VECTOR', blend_type='LINEAR_LIGHT')
    mix.inputs['Factor'].default_value = warp
    _link(nt, tc.outputs['Object'], mix.inputs[4])
    _link(nt, warpn.outputs['Color'], mix.inputs[5])
    n = _node(nt, 'ShaderNodeTexNoise', Scale=scale, Detail=3.0, Roughness=0.5)
    _link(nt, mix.outputs[1], n.inputs['Vector'])
    sub = _node(nt, 'ShaderNodeMath', operation='SUBTRACT')
    sub.inputs[1].default_value = 0.5
    _link(nt, n.outputs['Fac'], sub.inputs[0])
    ab = _node(nt, 'ShaderNodeMath', operation='ABSOLUTE')
    _link(nt, sub.outputs[0], ab.inputs[0])
    mr = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.0, 'From Max': width, 'To Min': 1.0, 'To Max': 0.0})
    _link(nt, ab.outputs[0], mr.inputs['Value'])
    # veins come in drifts: some stretches of stone are heavily veined, others nearly clear
    drift = _node(nt, 'ShaderNodeTexNoise', Scale=scale * 0.18, Detail=1.0)
    _link(nt, tc.outputs['Object'], drift.inputs['Vector'])
    dm = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.42, 'From Max': 0.62, 'To Min': 0.0, 'To Max': 1.0})
    _link(nt, drift.outputs['Fac'], dm.inputs['Value'])
    out = _node(nt, 'ShaderNodeMath', operation='MULTIPLY')
    _link(nt, mr.outputs['Result'], out.inputs[0])
    _link(nt, dm.outputs['Result'], out.inputs[1])
    return out.outputs[0], warpn


def marble(name, base, vein, cloud, rough=0.16, scale=0.09, tiles=None):
    """Polished marble: a clouded base with wandering veins. tiles=(size, grout colour) draws square tiles."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=rough)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    veins, noise = _veins(nt, scale, 0.6, 0.012)
    fine, _ = _veins(nt, scale * 2.6, 0.5, 0.008)
    # clouded base
    cl = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    cl.inputs['A'].default_value = (*base, 1)
    cl.inputs['B'].default_value = (*cloud, 1)
    _link(nt, noise.outputs['Fac'], cl.inputs['Factor'])
    v1 = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    _link(nt, cl.outputs[2], v1.inputs['A'])
    v1.inputs['B'].default_value = (*vein, 1)
    _link(nt, veins, v1.inputs['Factor'])
    fm = _node(nt, 'ShaderNodeMath', operation='MULTIPLY')
    fm.inputs[1].default_value = 0.45
    _link(nt, fine, fm.inputs[0])
    v2 = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    _link(nt, v1.outputs[2], v2.inputs['A'])
    v2.inputs['B'].default_value = (*vein, 1)
    _link(nt, fm.outputs[0], v2.inputs['Factor'])
    col = v2.outputs[2]
    if tiles:
        size, grout = tiles
        tc = _node(nt, 'ShaderNodeTexCoord')
        brick = _node(nt, 'ShaderNodeTexBrick', offset=0.0, squash=1.0, Scale=1.0 / size, **{'Mortar Size': 0.006, 'Brick Width': 1.0, 'Row Height': 1.0})
        _link(nt, tc.outputs['Object'], brick.inputs['Vector'])
        g = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
        _link(nt, col, g.inputs['A'])
        g.inputs['B'].default_value = (*grout, 1)
        _link(nt, brick.outputs['Fac'], g.inputs['Factor'])
        col = g.outputs[2]
    _link(nt, col, bsdf.inputs['Base Color'])
    return m


def metal(name, base, rough=0.26, wear=0.12):
    """Gold, bronze: metallic with a little unevenness in its polish."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Metallic=1.0)
    bsdf.inputs['Base Color'].default_value = (*base, 1)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    n = _node(nt, 'ShaderNodeTexNoise', Scale=2.2, Detail=5.0)
    _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    r = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.3, 'From Max': 0.7, 'To Min': rough - wear * 0.5, 'To Max': rough + wear})
    _link(nt, n.outputs['Fac'], r.inputs['Value'])
    _link(nt, r.outputs['Result'], bsdf.inputs['Roughness'])
    return m


def plain(name, base, rough=0.6, noise_amt=0.18, noise_scale=1.5, coat=0.0):
    """Stone, wood, cloth: a colour broken up by noise."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=rough)
    if coat:
        bsdf.inputs['Coat Weight'].default_value = coat
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    n = _node(nt, 'ShaderNodeTexNoise', Scale=noise_scale, Detail=8.0, Roughness=0.6)
    _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    mix.inputs['Factor'].default_value = noise_amt
    mix.inputs['A'].default_value = (*base, 1)
    _link(nt, n.outputs['Color'], mix.inputs['B'])
    _link(nt, mix.outputs[2], bsdf.inputs['Base Color'])
    return m


def wood(name, base, dark):
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.42)
    bsdf.inputs['Coat Weight'].default_value = 0.6
    bsdf.inputs['Coat Roughness'].default_value = 0.18
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    tc = _node(nt, 'ShaderNodeTexCoord')
    wave = _node(nt, 'ShaderNodeTexWave', wave_type='BANDS', bands_direction='X', Scale=1.6, Distortion=6.0, Detail=4.0)
    _link(nt, tc.outputs['Object'], wave.inputs['Vector'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
    mix.inputs['A'].default_value = (*base, 1)
    mix.inputs['B'].default_value = (*dark, 1)
    _link(nt, wave.outputs['Fac'], mix.inputs['Factor'])
    _link(nt, mix.outputs[2], bsdf.inputs['Base Color'])
    return m


def glow(name, color, strength):
    """Something that gives light: runes, coals, candle flames, glass."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    em = _node(nt, 'ShaderNodeEmission', Strength=strength)
    em.inputs['Color'].default_value = (*color, 1)
    _link(nt, em.outputs['Emission'], out.inputs['Surface'])
    return m


def stained_glass(name, palette, sun=True):
    """Leaded glass: cells of coloured glass between dark lead lines, with a radiant sun in the upper part."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    tc = _node(nt, 'ShaderNodeTexCoord')
    vor = _node(nt, 'ShaderNodeTexVoronoi', Scale=3.2, Randomness=0.85)
    _link(nt, tc.outputs['Generated'], vor.inputs['Vector'])
    edge = _node(nt, 'ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE', Scale=3.2, Randomness=0.85)
    _link(nt, tc.outputs['Generated'], edge.inputs['Vector'])
    ramp = _node(nt, 'ShaderNodeValToRGB')
    els = ramp.color_ramp.elements
    els[0].color = (*palette[0], 1)
    els[1].color = (*palette[-1], 1)
    for i, c in enumerate(palette[1:-1]):
        e = els.new((i + 1) / (len(palette) - 1))
        e.color = (*c, 1)
    ramp.color_ramp.interpolation = 'CONSTANT'
    sep = _node(nt, 'ShaderNodeSeparateColor')
    _link(nt, vor.outputs['Color'], sep.inputs['Color'])
    _link(nt, sep.outputs['Red'], ramp.inputs['Fac'])
    lead = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.015, 'From Max': 0.04, 'To Min': 0.0, 'To Max': 1.0})
    _link(nt, edge.outputs['Distance'], lead.inputs['Value'])
    col = ramp.outputs['Color']
    if sun:
        # a sun: rays round a disc, centred in the upper third (generated coords: 0..1 across the pane)
        sub = _node(nt, 'ShaderNodeVectorMath', operation='SUBTRACT')
        sub.inputs[1].default_value = (0.5, 0.5, 0.72)
        _link(nt, tc.outputs['Generated'], sub.inputs[0])
        sx = _node(nt, 'ShaderNodeSeparateXYZ')
        _link(nt, sub.outputs[0], sx.inputs['Vector'])
        ang = _node(nt, 'ShaderNodeMath', operation='ARCTAN2')
        _link(nt, sx.outputs['Z'], ang.inputs[0])
        _link(nt, sx.outputs['X'], ang.inputs[1])
        rays = _node(nt, 'ShaderNodeMath', operation='SINE')
        mul = _node(nt, 'ShaderNodeMath', operation='MULTIPLY')
        mul.inputs[1].default_value = 12.0
        _link(nt, ang.outputs[0], mul.inputs[0])
        _link(nt, mul.outputs[0], rays.inputs[0])
        ln = _node(nt, 'ShaderNodeVectorMath', operation='LENGTH')
        sc = _node(nt, 'ShaderNodeVectorMath', operation='MULTIPLY')
        sc.inputs[1].default_value = (1.0, 1.0, 0.55)
        _link(nt, sub.outputs[0], sc.inputs[0])
        _link(nt, sc.outputs[0], ln.inputs[0])
        disc = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.11, 'From Max': 0.1, 'To Min': 0.0, 'To Max': 1.0})
        _link(nt, ln.outputs['Value'], disc.inputs['Value'])
        rayr = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.3, 'From Max': 0.16, 'To Min': 0.0, 'To Max': 1.0})
        _link(nt, ln.outputs['Value'], rayr.inputs['Value'])
        rmask = _node(nt, 'ShaderNodeMath', operation='MULTIPLY')
        rs = _node(nt, 'ShaderNodeMath', operation='GREATER_THAN')
        rs.inputs[1].default_value = 0.35
        _link(nt, rays.outputs[0], rs.inputs[0])
        _link(nt, rs.outputs[0], rmask.inputs[0])
        _link(nt, rayr.outputs['Result'], rmask.inputs[1])
        smask = _node(nt, 'ShaderNodeMath', operation='MAXIMUM')
        _link(nt, disc.outputs['Result'], smask.inputs[0])
        _link(nt, rmask.outputs[0], smask.inputs[1])
        smix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MIX')
        _link(nt, smask.outputs[0], smix.inputs['Factor'])
        _link(nt, col, smix.inputs['A'])
        smix.inputs['B'].default_value = (1.0, 0.78, 0.3, 1)
        col = smix.outputs[2]
    leaded = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    leaded.inputs['Factor'].default_value = 1.0
    _link(nt, col, leaded.inputs['A'])
    _link(nt, lead.outputs['Result'], leaded.inputs['B'])
    em = _node(nt, 'ShaderNodeEmission', Strength=7.0)
    _link(nt, leaded.outputs[2], em.inputs['Color'])
    _link(nt, em.outputs['Emission'], out.inputs['Surface'])
    return m


# ---- meshes -------------------------------------------------------------------------------------------------------

def mesh_object(name, bm, mat=None, collection=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def ring_faces(bm, centre, r0, r1, z, segs=256, a0=0.0, a1=math.tau):
    """An annulus (or a part of one) at height z: r0 = 0 makes a disc."""
    full = abs(a1 - a0 - math.tau) < 1e-6
    n = segs if full else max(2, int(segs * (a1 - a0) / math.tau))
    steps = n if full else n + 1
    outer, inner = [], []
    for i in range(steps):
        a = a0 + (a1 - a0) * i / n
        c, s = math.cos(a), math.sin(a)
        outer.append(bm.verts.new((centre.x + c * r1, centre.y + s * r1, z)))
        if r0 > 0:
            inner.append(bm.verts.new((centre.x + c * r0, centre.y + s * r0, z)))
    if r0 <= 0:
        mid = bm.verts.new((centre.x, centre.y, z))
        for i in range(n if full else n):
            j = (i + 1) % steps
            bm.faces.new((mid, outer[i], outer[j]))
        return
    for i in range(n):
        j = (i + 1) % steps
        bm.faces.new((inner[i], outer[i], outer[j], inner[j]))


def raised(ob, height, bevel=0.0):
    """Give a flat inlay some height (and bevelled edges that catch the light)."""
    sol = ob.modifiers.new('height', 'SOLIDIFY')
    sol.thickness = height
    sol.offset = 1.0
    if bevel:
        bev = ob.modifiers.new('bevel', 'BEVEL')
        bev.width = bevel
        bev.segments = 2
        bev.limit_method = 'ANGLE'
    return ob


def rect_faces(bm, x0, y0, x1, y1, z):
    vs = [bm.verts.new(p) for p in ((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z))]
    bm.faces.new(vs)


def frame_faces(bm, cx, cy, half_in, half_out, z):
    """A square frame (band) round (cx, cy)."""
    rect_faces(bm, cx - half_out, cy + half_in, cx + half_out, cy + half_out, z)
    rect_faces(bm, cx - half_out, cy - half_out, cx + half_out, cy - half_in, z)
    rect_faces(bm, cx - half_out, cy - half_in, cx - half_in, cy + half_in, z)
    rect_faces(bm, cx + half_in, cy - half_in, cx + half_out, cy + half_in, z)


def stroke_faces(bm, pts, width, z):
    """A strip of the given width along a polyline (for runes, filigree, lead lines)."""
    left, right = [], []
    for i, p in enumerate(pts):
        a = pts[max(0, i - 1)]
        b = pts[min(len(pts) - 1, i + 1)]
        d = Vector((b[0] - a[0], b[1] - a[1]))
        if d.length == 0:
            d = Vector((1, 0))
        d.normalize()
        nrm = Vector((-d.y, d.x)) * width * 0.5
        left.append(bm.verts.new((p[0] + nrm.x, p[1] + nrm.y, z)))
        right.append(bm.verts.new((p[0] - nrm.x, p[1] - nrm.y, z)))
    for i in range(len(pts) - 1):
        bm.faces.new((left[i], right[i], right[i + 1], left[i + 1]))


def rune(rng):
    """One made-up rune: a stave with two or three branches (strokes in a unit box, -0.5..0.5)."""
    pts = [(0, -0.5), (0, 0.5)]
    strokes = [pts]
    anchors = [(0, 0.5), (0, 0.15), (0, -0.15), (0, -0.5)]
    for _ in range(rng.choice((1, 2, 2, 3))):
        a = rng.choice(anchors)
        dx = rng.choice((-0.38, 0.38))
        dy = rng.choice((-0.3, 0.0, 0.3))
        strokes.append([a, (a[0] + dx, max(-0.5, min(0.5, a[1] + dy)))])
    if rng.random() < 0.25:
        strokes.append([(-0.3, 0.2), (0.3, -0.2)])
    return strokes


def rune_band(bm, centre, radius, height, z, rng, gap=0.55, width=0.1):
    """Runes round a circle, upright to its rim."""
    circ = math.tau * radius
    n = int(circ / (height * gap + height * 0.55))
    for i in range(n):
        a = math.tau * i / n
        tang = Vector((-math.sin(a), math.cos(a)))
        rad = Vector((math.cos(a), math.sin(a)))
        for s in rune(rng):
            pts = []
            for (u, v) in s:
                p = centre.xy + rad * (radius + v * height) + tang * (u * height * 0.7)
                pts.append((p.x, p.y))
            stroke_faces(bm, pts, width * height, z)


def rune_row(bm, start, direction, length, height, z, rng, width=0.11):
    """Runes in a straight line (the glowing strips along the floor's sides)."""
    d = Vector(direction).normalized()
    side = Vector((-d.y, d.x))
    n = int(length / (height * 1.1))
    for i in range(n):
        c = Vector(start) + d * (height * 1.1 * (i + 0.5))
        for s in rune(rng):
            pts = []
            for (u, v) in s:
                p = c + side * (v * height) + d * (u * height * 0.7)
                pts.append((p.x, p.y))
            stroke_faces(bm, pts, width * height, z)


def star_faces(bm, centre, points, r_out, r_in, z, rot=0.0):
    """A many-pointed star (points alternate long and short when r_in is a pair)."""
    verts = []
    n = points * 2
    for i in range(n):
        a = rot + math.tau * i / n
        r = r_out if i % 2 == 0 else r_in
        if isinstance(r_out, tuple):
            r = r_out[(i // 2) % 2] if i % 2 == 0 else r_in
        verts.append(bm.verts.new((centre.x + math.cos(a) * r, centre.y + math.sin(a) * r, z)))
    mid = bm.verts.new((centre.x, centre.y, z))
    for i in range(n):
        bm.faces.new((mid, verts[i], verts[(i + 1) % n]))


def spiral_pts(c, r0, r1, turns, a0, steps=60, flip=1):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        a = a0 + flip * turns * math.tau * t
        r = r0 + (r1 - r0) * t
        pts.append((c[0] + math.cos(a) * r, c[1] + math.sin(a) * r))
    return pts


def look_at(ob, target):
    d = Vector(target) - ob.location
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def game_camera(name='GameCam', dist_scale=1.0, fov_deg=34.0, target=(0, 0, 0.71), pos=(0, 47.5, 18)):
    """The game's default view (stage.ts CAMERA_POS / CAMERA_TARGET, vertical FOV 34), optionally pulled back."""
    t = game_to_blender(*target)
    p = game_to_blender(*pos)
    p = t + (p - t) * dist_scale
    cam = bpy.data.cameras.new(name)
    cam.sensor_fit = 'VERTICAL'
    cam.angle = math.radians(fov_deg)
    cam.clip_end = 1000
    ob = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = p
    look_at(ob, t)
    return ob


RNG = random.Random(7)
