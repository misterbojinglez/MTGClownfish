"""Renders the ritual circle (as arenas/dimir/render.py does the hideout).

    blender -b --factory-startup -P render.py -- floor [dais] [--preview]    its colours, evenly lit
    blender -b --factory-startup -P render.py -- relief [dais] [--preview]   how it leans, how high it stands, the moon on it
    blender -b --factory-startup -P render.py -- maps [dais] [--preview]     glow.png: red the violet magic and its light, green the silver
    blender -b --factory-startup -P render.py -- light                       where the moon gets through, for the mist

each straight down over the whole floor, or with `dais` close up on the medallion (a square maps.DAIS_W wide).
Outputs land in arenas/ritual/out/.
"""
import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import clearing  # noqa: E402
import kit  # noqa: E402
import maps  # noqa: E402

OUT = os.path.join(HERE, 'out')
FLOOR_W, FLOOR_H = maps.FLOOR_W, maps.FLOOR_H


def image(name, a):
    """A numpy map as a Blender image (float, read as it is)."""
    H, W = a.shape[:2]
    im = bpy.data.images.new(name, W, H, float_buffer=True, is_data=True)
    b = np.ones((H, W, 4), np.float32)
    b[..., :3] = a if a.ndim == 3 else a[..., None]
    im.pixels.foreach_set(b.ravel())
    im.update()
    im.pack()
    return im


def floor_mesh(m, dais=False, step=0.08, white=False):
    """The floor displaced by its height map (a grid of `step`), the finest relief as bump, coloured by its maps (or white)."""
    w, h = (maps.DAIS_W, maps.DAIS_W) if dais else (FLOOR_W, FLOOR_H)
    cx, cy = (maps.CX, maps.CY) if dais else (0.0, 0.0)
    nx, ny = int(w / step), int(h / step)
    H, W = m['height'].shape
    xs, ys = np.linspace(-w / 2, w / 2, nx, dtype=np.float32), np.linspace(-h / 2, h / 2, ny, dtype=np.float32)
    ix = np.clip(((xs / w + 0.5) * W).astype(int), 0, W - 1)
    iy = np.clip(((ys / h + 0.5) * H).astype(int), 0, H - 1)
    gx, gy = np.meshgrid(xs + cx, ys + cy)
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
    bsdf.inputs['Specular IOR Level'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = 1.0
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1 / w, 1 / h, 0)
    mp.inputs['Location'].default_value = (0.5 - cx / w, 0.5 - cy / h, 0)
    nt.links.new(geo.outputs['Position'], mp.inputs['Vector'])

    def tex(name):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image(name, m[name])
        nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
        return t.outputs['Color']
    if white:
        bsdf.inputs['Base Color'].default_value = (0.8, 0.8, 0.8, 1)
    else:
        nt.links.new(tex('albedo'), bsdf.inputs['Base Color'])
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = 0.8
    bp.inputs['Distance'].default_value = 1.0
    nt.links.new(tex('height'), bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    me.materials.append(mat)
    return ob


def top_camera(px, dais=False):
    scene = bpy.context.scene
    cam = bpy.data.cameras.new('Top')
    cam.type = 'ORTHO'
    cam.ortho_scale = maps.DAIS_W if dais else FLOOR_W
    cam.clip_end = 500
    ob = bpy.data.objects.new('Top', cam)
    scene.collection.objects.link(ob)
    ob.location = (maps.CX if dais else 0, maps.CY if dais else 0, 60)
    scene.camera = ob
    scene.render.resolution_x = px
    scene.render.resolution_y = px if dais else int(px * FLOOR_H / FLOOR_W)


def shoot(name, preview=False):
    scene = bpy.context.scene
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = os.path.join(OUT, f'{name}{"_preview" if preview else ""}.png')
    bpy.ops.render.render(write_still=True)


def suffix(dais):
    return '_dais' if dais else ''


def render_floor(preview, dais):
    """Its colours under an even sky: only the hollows darker. The game lights it."""
    kit.use_cycles(samples=24 if preview else 96)
    size = 2048 if dais or preview else 4096
    floor_mesh(maps.build(size, dais), dais, (0.034 if preview else 0.017) if dais else (0.12 if preview else 0.07))
    clearing.sky()
    top_camera(1024 if preview else size, dais)
    shoot('floor' + suffix(dais), preview)


def save_grey(name, a):
    """A map (0..1, bottom row first) as a grey picture, its values as they are."""
    H, W = a.shape
    im = bpy.data.images.new(name, W, H, is_data=True)
    b = np.ones((H, W, 4), np.float32)
    b[..., :3] = np.clip(a, 0, 1)[..., None]
    im.pixels.foreach_set(b.ravel())
    im.filepath_raw = os.path.join(OUT, name + '.png')
    im.file_format = 'PNG'
    im.save()


def render_relief(preview, dais):
    """relief.png, four grey pictures in one (all brightness, which a WebP keeps sharp; colour it halves):
    top left how the ground leans east, top right how it leans north, bottom left how high it stands, bottom right the
    moonlight on it (what of the moon gets through the trees, and the relief's own shading and shadows)."""
    size = 1024 if preview else 2048
    m = maps.build(size * 2, dais)
    h = m['height']
    step = (maps.DAIS_W if dais else FLOOR_W) / (size * 2)
    gy, gx = np.gradient(h, step)
    half = lambda a: (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
    gx, gy, h2 = half(gx), half(gy), half(h)
    kit.use_cycles(samples=24 if preview else 64)
    floor_mesh(m, dais, 0.034 if dais else 0.09, white=True)
    clearing.moon()
    top_camera(size, dais)
    scene = bpy.context.scene
    scene.view_settings.view_transform = 'Raw'
    shoot('moon' + suffix(dais), False)
    im = bpy.data.images.load(os.path.join(OUT, f'moon{suffix(dais)}.png'))
    im.colorspace_settings.name = 'Non-Color'
    H, W = h2.shape
    lit = np.empty(W * H * 4, np.float32)
    im.pixels.foreach_get(lit)
    lit = lit.reshape(H, W, 4)[..., 0]
    xs, ys = maps.grid(size, dais)
    x, y = np.meshgrid(xs, ys)
    moon = np.sqrt(np.clip(lit * maps.moonlight(x, y), 0, 1))
    # (a slope as its sine's sign and size: steep ones squeezed, so gentle ones keep their steps)
    lean = lambda g: 0.5 + 0.5 * np.tanh(g * 0.8)
    top = np.concatenate([lean(gx), lean(gy)], 1)
    bottom = np.concatenate([(h2 + 0.6) / 1.6, moon], 1)
    save_grey('relief' + suffix(dais), np.concatenate([bottom, top], 0))


def render_light(preview, dais):
    """The moonlight on the ground, small and soft: where the mist's shafts stand."""
    xs, ys = maps.grid(512)
    x, y = np.meshgrid(xs, ys)
    v = maps.moonlight(x, y)
    # (read as a colour picture: eased the way the eye does)
    save_grey('light', np.clip(maps.blur(v, 1.5), 0, 1) ** (1 / 2.2))


def render_maps(preview, dais):
    """glow.png: red the violet magic and the light it throws (up to 0.6), green the silver."""
    m = maps.build(1024 if preview else 2048, dais)
    a = np.stack([np.maximum(m['spill'] * 0.6, m['magic']), m['silver'], np.zeros_like(m['silver'])], -1)
    im = bpy.data.images.new('glow', a.shape[1], a.shape[0])
    b = np.ones((*a.shape[:2], 4), np.float32)
    b[..., :3] = a
    im.pixels.foreach_set(b.ravel())
    im.filepath_raw = os.path.join(OUT, f'glow{suffix(dais)}.png')
    im.file_format = 'PNG'
    im.save()


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    mode = args[0] if args else 'floor'
    preview = '--preview' in args
    os.makedirs(OUT, exist_ok=True)
    kit.clear_scene()
    {'floor': render_floor, 'light': render_light, 'maps': render_maps, 'relief': render_relief}[mode](preview, 'dais' in args)


main()
