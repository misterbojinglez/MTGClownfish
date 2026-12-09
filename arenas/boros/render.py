"""Renders the Boros fortress (as arenas/orzhov/render.py does the basilica).

    blender -b --factory-startup -P render.py -- floor [--preview]     the game's floor texture (straight down)
    blender -b --factory-startup -P render.py -- light [--preview]     the same light on a white floor (1024 wide)
    blender -b --factory-startup -P render.py -- gold                  where the floor's gold is (white), for the game's metal
    blender -b --factory-startup -P render.py -- crop X Y SIZE         a close look at part of the floor (1024 square)
    blender -b --factory-startup -P render.py -- lookdev [--preview]   the courtyard from the game's camera, and wide

Outputs land in arenas/boros/out/.
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# the kit shared by every arena
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import floor  # noqa: E402
import fortress  # noqa: E402
import kit  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
FLOOR_W, FLOOR_H = 116.0, 104.0


def light_the_courtyard():
    fortress.build(show_to_camera=False)
    fortress.sun()
    fortress.sky()


def render_floor(preview, lightmap=False):
    scene = kit.use_cycles(samples=(32 if lightmap else 48) if preview else (128 if lightmap else 512))
    M = floor.materials()
    obs = floor.build(M, plants=not lightmap)
    if lightmap:
        # the light alone: everything a plain white (relief and all), so the game can light the mats with it
        white = kit.plain('LightmapWhite', (0.8, 0.8, 0.8), rough=1.0, noise_amt=0.0)
        for ob in obs:
            ob.data.materials.clear()
            ob.data.materials.append(white)
        scene.view_settings.exposure = -0.6
    light_the_courtyard()
    cam = bpy.data.cameras.new('Top')
    cam.type = 'ORTHO'
    cam.ortho_scale = FLOOR_W
    cam.clip_end = 500
    ob = bpy.data.objects.new('Top', cam)
    scene.collection.objects.link(ob)
    ob.location = (0, 0, 120)
    scene.camera = ob
    scale = (0.25 if preview else 1.0) * (0.25 if lightmap else 1.0)
    scene.render.resolution_x = int(4096 * scale)
    scene.render.resolution_y = int(4096 * FLOOR_H / FLOOR_W * scale)
    scene.render.image_settings.file_format = 'PNG'
    name = 'light' if lightmap else 'floor'
    scene.render.filepath = os.path.join(OUT, f'{name}_preview.png' if preview else f'{name}.png')
    bpy.ops.render.render(write_still=True)


def render_gold_mask():
    """Where the floor's gold is, straight down as the floor is rendered: white on the gold (both its golds), black
    elsewhere, 2048 wide. The game shades those pixels as metal (the boros floor shader)."""
    scene = kit.use_cycles(samples=16)
    obs = floor.build(floor.materials(), plants=False)
    white = kit.glow('MaskGold', (1.0, 1.0, 1.0), 1.0)
    black = kit.glow('MaskNone', (0.0, 0.0, 0.0), 0.0)
    for ob in obs:
        gold = any(m and m.name.startswith('Gold') for m in ob.data.materials)
        ob.data.materials.clear()
        ob.data.materials.append(white if gold else black)
    scene.cycles.use_denoising = False
    cam = bpy.data.cameras.new('Top')
    cam.type = 'ORTHO'
    cam.ortho_scale = FLOOR_W
    cam.clip_end = 500
    ob = bpy.data.objects.new('Top', cam)
    scene.collection.objects.link(ob)
    ob.location = (0, 0, 120)
    scene.camera = ob
    scene.render.resolution_x = 2048
    scene.render.resolution_y = int(2048 * FLOOR_H / FLOOR_W)
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'BW'
    scene.render.filepath = os.path.join(OUT, 'gold.png')
    bpy.ops.render.render(write_still=True)


def render_crop(cx, cy, size):
    scene = kit.use_cycles(samples=96)
    floor.build(floor.materials())
    light_the_courtyard()
    cam = bpy.data.cameras.new('Crop')
    cam.type = 'ORTHO'
    cam.ortho_scale = size
    ob = bpy.data.objects.new('Crop', cam)
    scene.collection.objects.link(ob)
    ob.location = (cx, cy, 120)
    scene.camera = ob
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.render.filepath = os.path.join(OUT, 'crop.png')
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    mode = args[0] if args else 'floor'
    preview = '--preview' in args
    os.makedirs(OUT, exist_ok=True)
    kit.clear_scene()
    if mode == 'floor':
        render_floor(preview)
    elif mode == 'light':
        render_floor(preview, lightmap=True)
    elif mode == 'gold':
        render_gold_mask()
    elif mode == 'crop':
        render_crop(float(args[1]), float(args[2]), float(args[3]))
    elif mode == 'lookdev':
        import lookdev
        lookdev.render(preview)
    elif mode == 'props':
        import lookdev
        lookdev.render_props()


main()
