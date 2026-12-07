"""The basilica round the floor: side walls pierced by tall pointed windows of leaded glass, and a ceiling, so the
low sun outside falls through the glass in coloured shafts. (The props stand inside it: props.py.)"""
import math

import bmesh
import bpy
from mathutils import Vector

import kit
from kit import CENTRE

WALL_X = 58.0
WALL_H = 52.0
SILL = 9.0
WINDOW_W = 9.5
WINDOW_RECT = 17.0
WINDOW_YS = (-27.0, -9.0, 9.0, 27.0)

GOLD_GLASS = [(1.0, 0.82, 0.42), (1.0, 0.62, 0.22), (0.98, 0.93, 0.8), (0.95, 0.5, 0.42), (1.0, 0.74, 0.3), (0.85, 0.55, 0.9)]
VIOLET_GLASS = [(0.55, 0.38, 1.0), (0.78, 0.55, 1.0), (0.92, 0.9, 1.0), (0.42, 0.45, 1.0), (0.66, 0.4, 0.95), (1.0, 0.8, 0.45)]


def glass(name, palette, glow_strength):
    """Leaded glass: tinted where light passes (Transparent BSDF tints the shadow rays Cycles sends through it) and
    glowing to the eye as lit glass does; dark lead lines between the panes."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    vor = nt.nodes.new('ShaderNodeTexVoronoi')
    vor.inputs['Scale'].default_value = 0.55
    vor.inputs['Randomness'].default_value = 0.8
    nt.links.new(tc.outputs['Object'], vor.inputs['Vector'])
    edge = nt.nodes.new('ShaderNodeTexVoronoi')
    edge.feature = 'DISTANCE_TO_EDGE'
    edge.inputs['Scale'].default_value = 0.55
    edge.inputs['Randomness'].default_value = 0.8
    nt.links.new(tc.outputs['Object'], edge.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    els = ramp.color_ramp.elements
    els[0].color = (*palette[0], 1)
    els[1].position = 1.0
    els[1].color = (*palette[-1], 1)
    for i, c in enumerate(palette[1:-1]):
        e = els.new((i + 1) / len(palette))
        e.color = (*c, 1)
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(vor.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Red'], ramp.inputs['Fac'])
    lead = nt.nodes.new('ShaderNodeMapRange')
    lead.inputs['From Min'].default_value = 0.02
    lead.inputs['From Max'].default_value = 0.05
    nt.links.new(edge.outputs['Distance'], lead.inputs['Value'])
    tint = nt.nodes.new('ShaderNodeMix')
    tint.data_type = 'RGBA'
    tint.blend_type = 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1.0
    nt.links.new(ramp.outputs['Color'], tint.inputs['A'])
    nt.links.new(lead.outputs['Result'], tint.inputs['B'])
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    nt.links.new(tint.outputs[2], tr.inputs['Color'])
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = glow_strength
    nt.links.new(tint.outputs[2], em.inputs['Color'])
    add = nt.nodes.new('ShaderNodeAddShader')
    nt.links.new(tr.outputs['BSDF'], add.inputs[0])
    nt.links.new(em.outputs['Emission'], add.inputs[1])
    nt.links.new(add.outputs['Shader'], out.inputs['Surface'])
    return m


def arch_outline(w, rect_h, steps=12):
    """A pointed (equilateral) arch: springers at rect_h, apex w * sin 60 above them. Points (u, v) from the sill."""
    pts = [(-w / 2, 0.0), (w / 2, 0.0), (w / 2, rect_h)]
    for i in range(1, steps + 1):
        a = math.radians(0 + 60 * i / steps)
        pts.append((-w / 2 + w * math.cos(a), rect_h + w * math.sin(a)))
    for i in range(1, steps):
        a = math.radians(120 + 60 * i / steps)
        pts.append((w / 2 + w * math.cos(a), rect_h + w * math.sin(a)))
    pts.append((-w / 2, rect_h))
    return pts


def build(M, show_to_camera=True):
    c = CENTRE
    stone = M['stone']
    obs = []
    cutters = []
    panes = {'gold': bmesh.new(), 'violet': bmesh.new()}
    outline = arch_outline(WINDOW_W, WINDOW_RECT)
    for side in (-1, 1):
        x = c.x + side * WALL_X
        # the wall: a thick slab the windows are cut out of
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        wall = kit.mesh_object(f'Wall{side}', bm, stone)
        wall.scale = (2.0, 140.0, WALL_H)
        wall.location = (x + side * 1.0, c.y, WALL_H / 2)
        obs.append(wall)
        for wy in WINDOW_YS:
            # the window's cutter: its outline pushed through the wall's whole thickness (and a little beyond)
            bm = bmesh.new()
            vs = [bm.verts.new((x - 3.0, c.y + wy + u, SILL + v)) for u, v in outline]
            f = bm.faces.new(vs)
            res = bmesh.ops.extrude_face_region(bm, geom=[f])
            for v in [e for e in res['geom'] if isinstance(e, bmesh.types.BMVert)]:
                v.co.x = x + 3.0
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            cutters.append((wall, kit.mesh_object(f'Cut{side}{wy}', bm)))
            # the glass, flush with the wall's inner face
            pm = panes['gold' if side < 0 else 'violet']
            gx = x
            vs = [pm.verts.new((gx, c.y + wy + u, SILL + v)) for u, v in outline]
            pm.faces.new(vs)
            # stone mullions dividing the light into three lancets
            for k in (-1, 1):
                bmm = bmesh.new()
                bmesh.ops.create_cube(bmm, size=1.0)
                mul = kit.mesh_object(f'Mullion{side}{wy}{k}', bmm, stone)
                mul.scale = (1.4, 0.35, WINDOW_RECT + WINDOW_W * 0.55)
                mul.location = (gx + side * 0.3, c.y + wy + k * WINDOW_W / 6, SILL + (WINDOW_RECT + WINDOW_W * 0.55) / 2)
                obs.append(mul)
            bmt = bmesh.new()
            bmesh.ops.create_cube(bmt, size=1.0)
            tr = kit.mesh_object(f'Transom{side}{wy}', bmt, stone)
            tr.scale = (1.4, WINDOW_W, 0.35)
            tr.location = (gx + side * 0.3, c.y + wy, SILL + WINDOW_RECT * 0.55)
            obs.append(tr)
    for wall, cut in cutters:
        mod = wall.modifiers.new(cut.name, 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.object = cut
        cut.hide_render = True
        cut.hide_viewport = True
    obs.append(kit.mesh_object('GlassGold', panes['gold'], glass('GlassGold', GOLD_GLASS, 2.2)))
    obs.append(kit.mesh_object('GlassViolet', panes['violet'], glass('GlassViolet', VIOLET_GLASS, 2.2)))
    # the vault over it all, flat: only there to keep the sun out except through the glass
    bm = bmesh.new()
    kit.rect_faces(bm, c.x - WALL_X - 3, c.y - 80, c.x + WALL_X + 3, c.y + 80, WALL_H)
    ceil = kit.mesh_object('Ceiling', bm, stone)
    obs.append(ceil)
    # end walls
    for sy in (-1, 1):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        e = kit.mesh_object(f'EndWall{sy}', bm, stone)
        e.scale = (2 * WALL_X + 6, 2.0, WALL_H)
        e.location = (c.x, c.y + sy * 71, WALL_H / 2)
        obs.append(e)
    if not show_to_camera:
        for ob in obs:
            ob.visible_camera = False
    return obs


def suns(strength=5.0):
    """A low sun through each wall's windows: gold from the left, the violet glass on the right lit from that side."""
    c = CENTRE
    out = []
    for side, col in ((-1, (1.0, 0.93, 0.8)), (1, (0.95, 0.92, 1.0))):
        ld = bpy.data.lights.new(f'Sun{side}', 'SUN')
        ld.energy = strength
        ld.color = col
        ld.angle = math.radians(1.2)
        ob = bpy.data.objects.new(f'Sun{side}', ld)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = (c.x + side * 100, c.y + 48, 62)
        kit.look_at(ob, (c.x - side * 10, c.y, 0))
        out.append(ob)
    return out
