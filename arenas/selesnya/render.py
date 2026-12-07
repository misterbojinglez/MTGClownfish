"""Renders the Selesnya enclave (as arenas/orzhov/render.py does the basilica).

    blender -b --factory-startup -P render.py -- floor [--preview]     the game's floor texture (straight down)
    blender -b --factory-startup -P render.py -- light [--preview]     the same light on a white floor (1024 wide)
    blender -b --factory-startup -P render.py -- lookdev [--preview]   the clearing from the game's camera, and a wide view

Outputs land in arenas/selesnya/out/.
"""
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# the kit shared by every arena
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import floor  # noqa: E402
import grove  # noqa: E402
import kit  # noqa: E402
from kit import CENTRE  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
FLOOR_W, FLOOR_H = 116.0, 104.0


def world(strength=0.0):
    w = bpy.data.worlds.new('World')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.5, 0.62, 0.42, 1)
    bg.inputs['Strength'].default_value = strength


def reflection_sky():
    """A warm green-gold glow only reflections see (as the canopy lit by the sun would be), for the gold to mirror."""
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
    noise.inputs['Scale'].default_value = 0.08
    nt.links.new(tc.outputs['Object'], noise.inputs['Vector'])
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = 0.35
    mr.inputs['From Max'].default_value = 0.7
    mr.inputs['To Min'].default_value = 0.2
    mr.inputs['To Max'].default_value = 2.4
    nt.links.new(noise.outputs['Fac'], mr.inputs['Value'])
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (1.0, 0.88, 0.55, 1)
    nt.links.new(mr.outputs['Result'], em.inputs['Strength'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    ob = kit.mesh_object('ReflectionSky', bm, mat)
    ob.location.z = grove.CANOPY_Z - 1
    ob.rotation_euler.x = math.pi
    ob.visible_camera = False
    ob.visible_diffuse = False
    ob.visible_shadow = False
    return ob


def fill():
    """Soft green-gold light under the canopy, low enough that the sunlight stands out of the shade."""
    ld = bpy.data.lights.new('CanopyFill', 'AREA')
    ld.energy = 2600
    ld.size = 110
    ld.color = (0.85, 1.0, 0.7)
    ob = bpy.data.objects.new('CanopyFill', ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = (CENTRE.x, CENTRE.y, grove.CANOPY_Z - 2)
    ob.visible_camera = False
    return ob


def render_floor(preview, lightmap=False):
    scene = kit.use_cycles(samples=(32 if lightmap else 48) if preview else (128 if lightmap else 512))
    world()
    M = floor.materials()
    obs = floor.build(M)
    if lightmap:
        white = kit.plain('LightmapWhite', (0.8, 0.8, 0.8), rough=1.0, noise_amt=0.0)
        for ob in obs:
            ob.data.materials.clear()
            ob.data.materials.append(white)
        scene.view_settings.exposure = -0.6
    grove.build(show_to_camera=False)
    grove.suns()
    fill()
    reflection_sky()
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
