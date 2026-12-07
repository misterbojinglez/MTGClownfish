"""Building blocks for arena props (shared by every arena's props.py): boxes, cones, tori, spheres, lathes, and the
join that leaves a prop as one object per material, as blender-to-web expects."""
import math

import bmesh
import bpy
from mathutils import Vector

import kit


def _obj(name, bm, mat):
    return kit.mesh_object(name, bm, mat)


def box(name, mat, size, loc, rot=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    ob = _obj(name, bm, mat)
    ob.location = loc
    ob.rotation_euler = rot
    if bevel:
        m = ob.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = 2
    return ob


def cyl(name, mat, r1, r2, h, loc, segs=32, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=h)
    ob = _obj(name, bm, mat)
    ob.location = (loc[0], loc[1], loc[2] + h / 2)
    ob.rotation_euler = rot
    return ob


def torus(name, mat, R, r, loc, segs=48, minor=12):
    bm = bmesh.new()
    verts = []
    for i in range(segs):
        a = math.tau * i / segs
        ring = []
        for j in range(minor):
            b = math.tau * j / minor
            p = Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
            ring.append(bm.verts.new(p))
        verts.append(ring)
    for i in range(segs):
        for j in range(minor):
            a, b = verts[i][j], verts[(i + 1) % segs][j]
            c, d = verts[(i + 1) % segs][(j + 1) % minor], verts[i][(j + 1) % minor]
            bm.faces.new((a, b, c, d))
    ob = _obj(name, bm, mat)
    ob.location = loc
    return ob


def sphere(name, mat, r, loc, scale=(1, 1, 1), segs=24):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=r)
    ob = _obj(name, bm, mat)
    ob.location = loc
    ob.scale = scale
    return ob


def lathe(name, mat, profile, segs=48, loc=(0, 0, 0)):
    """Spin a profile [(radius, z), ...] round the z axis (closed at both ends when a radius is 0)."""
    bm = bmesh.new()
    rings = []
    for (r, z) in profile:
        ring = []
        for i in range(segs):
            a = math.tau * i / segs
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
    for ring in (rings[0], rings[-1]):
        if len(set(tuple(v.co) for v in ring)) > 1:
            bm.faces.new(ring)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = _obj(name, bm, mat)
    ob.location = loc
    return ob


def join(name, parts):
    """Join a prop's parts into one object per material (Pillar_PropGold, Pillar_PillarStone, ...), origin at the
    prop's foot. One material per object is how blender-to-web expects parts: its build_web_glb.py copies each object
    and refills the copy's material list, which in Blender 5 resets every face to the first material (a pillar joined
    into a single object baked entirely as stone). It joins each prop back into one mesh itself."""
    by_mat = {}
    for p in parts:
        for m in list(p.modifiers):
            bpy.context.view_layer.objects.active = p
            bpy.ops.object.modifier_apply(modifier=m.name)
        by_mat.setdefault(p.data.materials[0].name, []).append(p)
    out = []
    for mat_name, group in by_mat.items():
        bpy.ops.object.select_all(action='DESELECT')
        for p in group:
            p.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        if len(group) > 1:
            bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = f'{name}_{mat_name}'
        ob.data.name = ob.name
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        # sharp edges by angle written into the mesh (shade_auto_smooth would add a modifier)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
        out.append(ob)
    return out


