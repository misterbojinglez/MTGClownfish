"""Renders the Orzhov basilica.

    blender -b --factory-startup -P render.py -- floor [--preview]     the game's floor texture (straight down)
    blender -b --factory-startup -P render.py -- light [--preview]     the same light on a white floor (1024 wide)
    blender -b --factory-startup -P render.py -- lookdev [--preview]   the whole church from the game's camera

Outputs land in arenas/orzhov/out/.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# the kit shared by every arena
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import church  # noqa: E402
import floor  # noqa: E402
import kit  # noqa: E402
from kit import CENTRE  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

# what the floor texture covers (Blender x and y; the game's x and -z), centred on the world origin
FLOOR_W, FLOOR_H = 116.0, 104.0


def world(strength=0.12, color=(0.16, 0.14, 0.12)):
    w = bpy.data.worlds.new('World')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*color, 1)
    bg.inputs['Strength'].default_value = strength


def light(kind, name, loc, energy, color, size=1.0, target=None, spot=None, blend=0.6):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = color
    if kind in ('POINT', 'SPOT'):
        ld.shadow_soft_size = size
    if kind == 'AREA':
        ld.size = size
    if kind == 'SPOT':
        ld.spot_size = math.radians(spot)
        ld.spot_blend = blend
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    if target is not None:
        kit.look_at(ob, target)
    return ob


def reflection_sky():
    """A warm, mottled glowing ceiling only reflections see, so the gold has bright and dim patches to mirror."""
    import bmesh
    bm = bmesh.new()
    kit.rect_faces(bm, -100, -80, 100, 90, 0.0)
    mat = bpy.data.materials.new('SkyGlow')
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 0.06
    noise.inputs['Detail'].default_value = 2.0
    nt.links.new(tc.outputs['Object'], noise.inputs['Vector'])
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = 0.35
    mr.inputs['From Max'].default_value = 0.7
    mr.inputs['To Min'].default_value = 0.15
    mr.inputs['To Max'].default_value = 2.6
    nt.links.new(noise.outputs['Fac'], mr.inputs['Value'])
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (1.0, 0.8, 0.5, 1)
    nt.links.new(mr.outputs['Result'], em.inputs['Strength'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    ob = kit.mesh_object('ReflectionSky', bm, mat)
    ob.location.z = church.WALL_H - 1
    ob.rotation_euler.x = math.pi  # face down
    ob.visible_camera = False
    ob.visible_diffuse = False
    ob.visible_shadow = False
    return ob


def floor_lights():
    """The floor as the church lights it: the low sun through the side windows (coloured shafts with the lead
    lines in them) and a dim fill under the vault, low enough that the shafts stand out of the shadow."""
    c = CENTRE
    church.suns(SUN)
    fill = light('AREA', 'VaultFill', (c.x, c.y, church.WALL_H - 2), 2400, (1.0, 0.9, 0.78), size=100)
    fill.visible_camera = False
    # (no braziers here: the game moves them with the seats, and draws their warm pools where they stand)
    reflection_sky()


SUN = 11.0


def render_floor(preview, lightmap=False):
    """The floor texture; lightmap=True renders the same light falling on a plain white floor instead (the game
    lights its carpets and dust with it, so they brighten where the window light lies)."""
    scene = kit.use_cycles(samples=(32 if lightmap else 48) if preview else (128 if lightmap else 512))
    world()
    M = floor.materials()
    M['stone'] = kit.plain('Stone', (0.16, 0.15, 0.17), rough=0.7)
    obs = floor.build(M)
    if lightmap:
        white = kit.plain('LightmapWhite', (0.8, 0.8, 0.8), rough=1.0, noise_amt=0.0)
        for ob in obs:
            ob.data.materials.clear()
            ob.data.materials.append(white)
        # the vault fill at about a quarter of white, the window pools near the top
        scene.view_settings.exposure = -0.6
    church.build(M, show_to_camera=False)
    floor_lights()
    cam = bpy.data.cameras.new('Top')
    cam.type = 'ORTHO'
    cam.ortho_scale = FLOOR_W
    cam.clip_end = 500
    ob = bpy.data.objects.new('Top', cam)
    scene.collection.objects.link(ob)
    ob.location = (0, 0, 120)
    ob.rotation_euler = (0, 0, 0)
    scene.camera = ob
    scale = (0.25 if preview else 1.0) * (0.25 if lightmap else 1.0)
    scene.render.resolution_x = int(4096 * scale)
    scene.render.resolution_y = int(4096 * FLOOR_H / FLOOR_W * scale)
    scene.render.image_settings.file_format = 'PNG'
    name = 'light' if lightmap else 'floor'
    scene.render.filepath = os.path.join(OUT, f'{name}_preview.png' if preview else f'{name}.png')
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
    elif mode == 'lookdev':
        import lookdev
        lookdev.render(preview)


main()
