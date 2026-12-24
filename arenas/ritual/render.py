"""Renders the ritual circle (as arenas/dimir/render.py does the hideout).

    blender -b --factory-startup -P render.py -- floor [--preview]   the floor texture, straight down
    blender -b --factory-startup -P render.py -- maps [--preview]    glow.png: red the violet magic and its light, green the silver
    blender -b --factory-startup -P render.py -- light [--preview]   the light on a flat white floor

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


def floor_mesh(m, step=0.08, magic=1.0):
    """The floor displaced by its height map (a grid of `step`), the finest relief as bump, coloured by its maps."""
    x0, x1, y0, y1 = -FLOOR_W / 2, FLOOR_W / 2, -FLOOR_H / 2, FLOOR_H / 2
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
    bsdf.inputs['Specular IOR Level'].default_value = 0.3
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1 / FLOOR_W, 1 / FLOOR_H, 0)
    mp.inputs['Location'].default_value = (0.5, 0.5, 0)
    nt.links.new(geo.outputs['Position'], mp.inputs['Vector'])

    def tex(name):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image(name, m[name])
        nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
        return t.outputs['Color']
    nt.links.new(tex('albedo'), bsdf.inputs['Base Color'])
    silver = tex('silver')
    for name, a, b in (('Metallic', 0.0, 0.55), ('Roughness', 0.78, 0.42)):
        mr = nt.nodes.new('ShaderNodeMapRange')
        mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = a, b
        nt.links.new(silver, mr.inputs['Value'])
        nt.links.new(mr.outputs['Result'], bsdf.inputs[name])
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = 0.8
    bp.inputs['Distance'].default_value = 1.0
    nt.links.new(tex('height'), bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Emission Color'].default_value = (0.42, 0.1, 1.0, 1)
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = magic
    nt.links.new(tex('magic'), mul.inputs[0])
    nt.links.new(mul.outputs[0], bsdf.inputs['Emission Strength'])
    me.materials.append(mat)
    return ob


def top_camera(px):
    scene = bpy.context.scene
    cam = bpy.data.cameras.new('Top')
    cam.type = 'ORTHO'
    cam.ortho_scale = FLOOR_W
    cam.clip_end = 500
    ob = bpy.data.objects.new('Top', cam)
    scene.collection.objects.link(ob)
    ob.location = (0, 0, 60)
    scene.camera = ob
    scene.render.resolution_x = px
    scene.render.resolution_y = int(px * FLOOR_H / FLOOR_W)


def shoot(name, preview=False):
    scene = bpy.context.scene
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = os.path.join(OUT, f'{name}{"_preview" if preview else ""}.png')
    bpy.ops.render.render(write_still=True)


def render_floor(preview):
    kit.use_cycles(samples=32 if preview else 200)
    m = maps.build(2048 if preview else 4096)
    floor_mesh(m, step=0.12 if preview else 0.07, magic=0.25)
    clearing.light()
    top_camera(1600 if preview else 4096)
    shoot('floor', preview)


def render_light(preview):
    import bmesh
    kit.use_cycles(samples=32 if preview else 128)
    bm = bmesh.new()
    kit.rect_faces(bm, -90, -90, 90, 90, 0.0)
    kit.mesh_object('White', bm, kit.plain('LightmapWhite', (0.8, 0.8, 0.8), rough=1.0, noise_amt=0.0))
    clearing.light()
    bpy.context.scene.view_settings.exposure = -1.0
    top_camera(512)
    shoot('light', preview)


def render_maps(preview):
    m = maps.build(1024 if preview else 2048)
    a = np.stack([np.maximum(m['spill'] * 0.6, m['magic']), m['silver'], np.zeros_like(m['silver'])], -1)
    im = bpy.data.images.new('glow', a.shape[1], a.shape[0])
    b = np.ones((*a.shape[:2], 4), np.float32)
    b[..., :3] = a
    im.pixels.foreach_set(b.ravel())
    im.filepath_raw = os.path.join(OUT, 'glow.png')
    im.file_format = 'PNG'
    im.save()


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    mode = args[0] if args else 'floor'
    preview = '--preview' in args
    os.makedirs(OUT, exist_ok=True)
    kit.clear_scene()
    {'floor': render_floor, 'light': render_light, 'maps': render_maps}[mode](preview)


main()
