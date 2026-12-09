"""Builds the card effects' 3D pieces (models.py) and exports them for the game.

    blender -b --factory-startup -P build.py -- sheet    out/sheet.png: every piece side by side (the hand open and gripping)
    blender -b --factory-startup -P build.py -- export   out/effects_raw.glb: one node per piece under FX, the hand's grab
                                                          as a morph target

Then, from the blender-to-web skill's scripts folder (meshopt, as the arenas' props are):
    node gltf_tools.mjs compress <repo>/effects/out/effects_raw.glb <repo>/client/public/fx/effects.glb
"""
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import models  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def ghost(name, color, strength=1.6):
    """For the sheet only: a pale, faintly glowing surface, so the shapes read (the game shades them itself)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = 0.4
    b.inputs['Emission Color'].default_value = (*color, 1)
    b.inputs['Emission Strength'].default_value = strength * 0.15
    return m


def sheet():
    clear()
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 48
    scene.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('W')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.08, 0.08, 0.1, 1)
    obs = {name: fn() for name, fn in models.BUILDERS.items()}
    tints = {'Shield': (0.6, 0.8, 1.0), 'Hand': (0.7, 0.5, 1.0), 'Claw': (0.5, 1.0, 0.5), 'Tornado': (0.6, 0.85, 1.0)}
    for name, ob in obs.items():
        if name in tints:
            ob.data.materials.clear()
            ob.data.materials.append(ghost(name + 'Ghost', tints[name]))
    # a second hand, gripping
    grab = obs['Hand'].copy()
    grab.data = obs['Hand'].data.copy()
    scene.collection.objects.link(grab)
    grab.shape_key_clear() if False else None
    grab.data.shape_keys.key_blocks['Grab'].value = 1.0 if grab.data.shape_keys else 0.0
    # (a copied mesh shares no shape key datablock with the original; set the original's back to open)
    obs['Hand'].data.shape_keys.key_blocks['Grab'].value = 0.0
    place = {'Shield': (-9.5, 0, 0.3, (math.radians(70), 0, 0)), 'Hand': (-5.5, 0, 3.0, (0, 0, math.radians(20))),
             'Claw': (3.2, 0, 2.2, (0, 0, math.radians(-30))), 'Dagger': (6.0, 0, 0.6, (0, 0, 0)), 'Tornado': (10.5, 3, 0, (0, 0, 0))}
    for name, (x, y, z, rot) in place.items():
        obs[name].location = (x, y, z)
        obs[name].rotation_euler = rot
        if name == 'Tornado':
            obs[name].scale = (0.4, 0.4, 0.4)
    grab.location = (-1.5, 0, 3.0)
    grab.rotation_euler = (0, 0, math.radians(20))
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy = 3.0
    so = bpy.data.objects.new('Sun', sun)
    scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(40), math.radians(10), math.radians(30))
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    cam.data.lens = 30
    cam.location = (0, -24, 6)
    d = (0 - cam.location.x, 0 - cam.location.y, 2.2 - cam.location.z)
    from mathutils import Vector
    cam.rotation_euler = Vector(d).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 2000, 800
    os.makedirs(OUT, exist_ok=True)
    scene.render.filepath = os.path.join(OUT, 'sheet.png')
    bpy.ops.render.render(write_still=True)


def export():
    clear()
    root = bpy.data.objects.new('FX', None)
    bpy.context.scene.collection.objects.link(root)
    for name, fn in models.BUILDERS.items():
        ob = fn()
        ob.parent = root
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'effects_raw.glb'), export_format='GLB', export_yup=True,
                              export_morph=True, export_morph_normal=True, export_apply=False, export_animations=False,
                              export_texcoords=True, export_normals=True, export_materials='EXPORT')
    print('exported', os.path.join(OUT, 'effects_raw.glb'))


args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
{'sheet': sheet, 'export': export}[args[0] if args else 'sheet']()
