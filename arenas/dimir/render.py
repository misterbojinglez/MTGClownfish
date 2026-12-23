"""Renders the Dimir hideout (as arenas/orzhov/render.py does the basilica).

    blender -b --factory-startup -P render.py -- floor [--preview]   the floor texture, straight down, dry: the game floods it
    blender -b --factory-startup -P render.py -- maps [--preview]    height.png (where the water lies) and glow.png (the blue magic),
                                                                     carve.png (the engraving round the eye)
    blender -b --factory-startup -P render.py -- light [--preview]   the light on a flat white floor: the mats, and the game's mist
    blender -b --factory-startup -P render.py -- canopy              what the water mirrors: straight up, branches against the mist
    blender -b --factory-startup -P render.py -- wide [--preview]    the arch from the water's edge, as in the concept art (the chooser's picture)

Outputs land in arenas/dimir/out/.
"""
import math
import os
import random
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# the kit shared by every arena
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import hideout  # noqa: E402
import kit  # noqa: E402
import maps  # noqa: E402
import props  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
FLOOR_W, FLOOR_H = maps.FLOOR_W, maps.FLOOR_H


def image(name, a, srgb=False):
    """A numpy map as a Blender image (float, read as it is)."""
    H, W = a.shape[:2]
    im = bpy.data.images.new(name, W, H, float_buffer=True, is_data=True)
    b = np.ones((H, W, 4), np.float32)
    b[..., :3] = a if a.ndim == 3 else a[..., None]
    im.pixels.foreach_set(b.ravel())
    im.update()
    im.pack()
    return im


def save_grey(name, a):
    """An 8-bit grey PNG of 0..1 values, exactly as they are."""
    im = bpy.data.images.new(name, a.shape[1], a.shape[0])
    b = np.ones((*a.shape, 4), np.float32)
    b[..., :3] = a[..., None]
    im.pixels.foreach_set(b.ravel())
    im.filepath_raw = os.path.join(OUT, name + '.png')
    im.file_format = 'PNG'
    im.save()


def floor_mesh(m, x0=-FLOOR_W / 2, x1=FLOOR_W / 2, y0=-FLOOR_H / 2, y1=FLOOR_H / 2, step=0.08, magic=0.0):
    """The floor displaced by its height map (a grid of `step`), the finest relief as bump, coloured by its map."""
    nx, ny = int((x1 - x0) / step), int((y1 - y0) / step)
    H, W = m['height'].shape
    xs, ys = np.linspace(x0, x1, nx, dtype=np.float32), np.linspace(y0, y1, ny, dtype=np.float32)
    ix = np.clip(((xs / FLOOR_W + 0.5) * W).astype(int), 0, W - 1)
    iy = np.clip(((ys / FLOOR_H + 0.5) * H).astype(int), 0, H - 1)
    gx, gy = np.meshgrid(xs, ys)
    co = np.stack([gx, gy, m['height'][iy][:, ix]], -1).reshape(-1, 3)
    a = (np.arange(nx - 1)[None, :] + np.arange(ny - 1)[:, None] * nx).ravel()
    quads = np.stack([a, a + 1, a + nx + 1, a + nx], -1).astype(np.int32)
    me = bpy.data.meshes.new('Floor')
    me.vertices.add(len(co))
    me.vertices.foreach_set('co', co.ravel())
    me.loops.add(quads.size)
    me.loops.foreach_set('vertex_index', quads.ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
    me.update(calc_edges=True)
    me.shade_smooth()
    ob = bpy.data.objects.new('Floor', me)
    bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new('Floor')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.8
    bsdf.inputs['Specular IOR Level'].default_value = 0.2
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1 / FLOOR_W, 1 / FLOOR_H, 0)
    mp.inputs['Location'].default_value = (0.5, 0.5, 0)
    nt.links.new(geo.outputs['Position'], mp.inputs['Vector'])

    def tex(a, name):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image(name, a)
        nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
        return t
    nt.links.new(tex(m['albedo'], 'albedo').outputs['Color'], bsdf.inputs['Base Color'])
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = 0.8
    bp.inputs['Distance'].default_value = 1.0
    nt.links.new(tex(m['height'], 'height').outputs['Color'], bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    if magic:
        bsdf.inputs['Emission Color'].default_value = (0.1, 0.24, 1.0, 1)
        mul = nt.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = magic
        nt.links.new(tex(m['glow'] ** 2, 'glow').outputs['Color'], mul.inputs[0])
        nt.links.new(mul.outputs[0], bsdf.inputs['Emission Strength'])
    me.materials.append(mat)
    return ob


def grasses(m, M, count=90):
    """Marsh grass on the mossy stones standing out of the water, clear of the well."""
    rng = random.Random(2)
    obs = props.tussock(M)
    src = next(o for o in obs if 'Grass' in o.name)
    for o in obs:
        if o is not src:
            bpy.data.objects.remove(o)
    H, W = m['height'].shape
    n = 0
    for _ in range(60000):
        if n >= count:
            break
        x, y = rng.uniform(-57, 57), rng.uniform(-51, 51)
        j, i = int((y / FLOOR_H + 0.5) * H), int((x / FLOOR_W + 0.5) * W)
        h = m['height'][j, i]
        if m['moss'][max(0, j - 6):j + 7, max(0, i - 6):i + 7].mean() < 0.42 or h < 0.02 or math.hypot(x - maps.CX, y - maps.CY) < 17:
            continue
        ob = src.copy()
        bpy.context.scene.collection.objects.link(ob)
        ob.location = (x, y, h - 0.03)
        ob.rotation_euler.z = rng.uniform(0, math.tau)
        s = rng.uniform(0.28, 0.6)
        ob.scale = (s, s, s * 0.8)
        n += 1
    bpy.data.objects.remove(src)


def top_camera(width, px, up=False, z=60):
    scene = bpy.context.scene
    cam = bpy.data.cameras.new('Top')
    cam.type = 'ORTHO'
    cam.ortho_scale = width
    cam.clip_end = 500
    ob = bpy.data.objects.new('Top', cam)
    scene.collection.objects.link(ob)
    ob.location = (0, 0, z)
    scene.camera = ob
    scene.render.resolution_x = px
    scene.render.resolution_y = int(px * FLOOR_H / FLOOR_W)
    return ob


def shoot(name, preview=False):
    scene = bpy.context.scene
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = os.path.join(OUT, f'{name}{"_preview" if preview else ""}.png')
    bpy.ops.render.render(write_still=True)


def render_floor(preview):
    kit.use_cycles(samples=48 if preview else 256)
    m = maps.build(1024 if preview else 4096)
    floor_mesh(m, step=0.16 if preview else 0.07)
    M = props.materials()
    grasses(m, M)
    hideout.canopy()
    hideout.branches(M)
    hideout.light()
    top_camera(FLOOR_W, 1024 if preview else 4096)
    shoot('floor', preview)


def render_light(preview):
    import bmesh
    scene = kit.use_cycles(samples=32 if preview else 256)
    bm = bmesh.new()
    kit.rect_faces(bm, -90, -90, 90, 90, 0.0)
    kit.mesh_object('White', bm, kit.plain('LightmapWhite', (0.8, 0.8, 0.8), rough=1.0, noise_amt=0.0))
    M = props.materials()
    hideout.canopy()
    hideout.branches(M)
    hideout.light()
    scene.view_settings.exposure = -1.2
    top_camera(FLOOR_W, 512 if preview else 1024)
    shoot('light', preview)


def render_maps(preview):
    m = maps.build(1024 if preview else 2048)
    save_grey('height', np.clip((m['height'] - maps.H_MIN) / (maps.H_MAX - maps.H_MIN), 0, 1))
    save_grey('glow', m['glow'])
    save_grey('carve', maps.carving())


def render_canopy():
    """Straight up from the water, laid out as the floor is (so its left is the floor's left): the pale mist where the
    canopy opens, dead branches across it, dark rock and thick wood round the edges."""
    scene = kit.use_cycles(samples=64)
    M = props.materials()
    black = kit.glow('Shade', (0.012, 0.016, 0.022), 1.0)
    obs = hideout.branches(M, z=10.0, scale=2.5, shown=True)
    obs[0].data.materials.clear()
    obs[0].data.materials.append(black)
    w = bpy.data.worlds.new('Up')
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    import bmesh
    bm = bmesh.new()
    kit.rect_faces(bm, -120, -120, 120, 120, 80.0)
    m = bpy.data.materials.new('MistAbove')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    ns = nt.nodes.new('ShaderNodeTexNoise')
    ns.inputs['Scale'].default_value = 0.035
    ns.inputs['Detail'].default_value = 5.0
    nt.links.new(geo.outputs['Position'], ns.inputs['Vector'])
    r = nt.nodes.new('ShaderNodeValToRGB')
    r.color_ramp.elements[0].position, r.color_ramp.elements[0].color = 0.36, (0.02, 0.03, 0.042, 1)
    r.color_ramp.elements[1].position, r.color_ramp.elements[1].color = 0.68, (0.62, 0.72, 0.76, 1)
    e = r.color_ramp.elements.new(0.52)
    e.color = (0.17, 0.23, 0.28, 1)
    nt.links.new(ns.outputs['Fac'], r.inputs['Fac'])
    nt.links.new(r.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    kit.mesh_object('MistAbove', bm, m)
    # seen from above through the branches would be the same picture as from below, mirrored: so look down on them with
    # the mist beneath
    bpy.data.objects['MistAbove'].location.z = -90
    top_camera(FLOOR_W, 1024, z=120)
    shoot('canopy')


def render_wide(preview):
    """The arch from the water's edge: the concept art's view."""
    import bmesh
    scene = kit.use_cycles(samples=96 if preview else 200)
    m = maps.build(2048)
    floor_mesh(m, step=0.12, magic=5.0)
    M = props.materials()
    C = kit.CENTRE

    def put(kind, x, y, r=0.0, s=1.0, z=0.0):
        for o in props.BUILDERS[kind](M):
            o.location = (x + C.x, y + C.y, z)
            o.rotation_euler.z = r
            o.scale = (s, s, s)
    put('Arch', 3.0, 23, math.pi + 0.06, 1.15)
    for (x, y, r, s) in ((-13, 14, 2.6, 1.15), (17, 13, -2.7, 1.25), (-24, 24, 2.2, 1.4), (30, 26, -2.4, 1.5)):
        put('Tree', x, y, r, s)
    for (x, y, r, s) in ((-9.5, 20, 0.5, 1.1), (-16, 8, 0.2, 1.05), (15, 24, 2.6, 1.3), (-22, 16, 1.0, 1.5), (24, 16, 2.0, 1.4), (-12, 34, 0, 1.6), (18, 36, 1, 1.7), (2, 44, 0.2, 2.0), (-28, 38, 0, 2), (34, 40, 0, 2)):
        put('Slab', x, y, r, s)
    put('Rubble', -7, 13, 1.0)
    put('Rubble', 12, 17, 2.0, 1.2)
    put('Thicket', 11, 11, 0.0, 1.2)
    put('Tussock', -11.5, 3, 0.4, 1.3)
    put('Tussock', -13.5, 0.5, 1.4, 1.1)
    put('Shard', 8.5, 15, 0.7)
    # the water
    bm = bmesh.new()
    kit.rect_faces(bm, -58, -52, 58, 60, 0.0)
    wm = bpy.data.materials.new('Water')
    wm.use_nodes = True
    nt = wm.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (0.25, 0.36, 0.42, 1)
    b.inputs['Roughness'].default_value = 0.04
    b.inputs['Transmission Weight'].default_value = 1.0
    b.inputs['IOR'].default_value = 1.33
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = 0.9
    n.inputs['Detail'].default_value = 3.0
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    nt.links.new(geo.outputs['Position'], n.inputs['Vector'])
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = 0.1
    nt.links.new(n.outputs['Fac'], bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])
    kit.mesh_object('Water', bm, wm)
    # the mist, and the shafts in it
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    vm = bpy.data.materials.new('MistVolume')
    vm.use_nodes = True
    nt = vm.node_tree
    for x in list(nt.nodes):
        nt.nodes.remove(x)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    v = nt.nodes.new('ShaderNodeVolumeScatter')
    v.inputs['Density'].default_value = 0.014
    v.inputs['Anisotropy'].default_value = 0.35
    nt.links.new(v.outputs['Volume'], out.inputs['Volume'])
    box = kit.mesh_object('MistVolume', bm, vm)
    box.scale = (130, 130, 40)
    box.location = (0, 10, 19)
    hideout.light(strength=0.0, sky=0.13)
    # (x, y, z of each lamp, off the picture's top left, where it points, strength, colour, how wide, how sharp)
    for (x, y, z, tx, ty, e, col, size) in ((-52, 34, 60, -6, 15, 150000, (0.85, 0.94, 1.0), 7), (-60, 40, 60, 4, 30, 170000, (0.9, 0.95, 1.0), 9), (-46, 20, 58, -15, 6, 90000, (0.9, 0.95, 1.0), 6),
                                            (-30, 90, 70, 6, 34, 420000, (0.95, 0.93, 0.86), 26)):
        ld = bpy.data.lights.new('Shaft', 'SPOT')
        ld.energy, ld.color, ld.shadow_soft_size = e, col, 0.4
        ld.spot_size, ld.spot_blend = math.radians(size), 0.4
        lo = bpy.data.objects.new('Shaft', ld)
        scene.collection.objects.link(lo)
        lo.location = (x, y + C.y, z)
        kit.look_at(lo, (tx, ty + C.y, 2))
    cam = bpy.data.objects.new('Wide', bpy.data.cameras.new('Wide'))
    scene.collection.objects.link(cam)
    cam.data.lens = 25
    cam.data.clip_end = 1000
    cam.location = (-2.5, C.y - 7, 4.4)
    kit.look_at(cam, (1.0, C.y + 20, 5.2))
    scene.camera = cam
    s = 0.5 if preview else 1.0
    scene.render.resolution_x, scene.render.resolution_y = int(1920 * s), int(1080 * s)
    shoot('wide', preview)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    mode = args[0] if args else 'floor'
    preview = '--preview' in args
    os.makedirs(OUT, exist_ok=True)
    kit.clear_scene()
    {'floor': lambda: render_floor(preview), 'light': lambda: render_light(preview), 'maps': lambda: render_maps(preview),
     'canopy': render_canopy, 'wide': lambda: render_wide(preview)}[mode]()


main()
