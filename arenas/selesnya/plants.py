"""The enclave's plant life, small and real: grass tufts of separate blades, ferns whose fronds carry rows of
leaflets, clover, fallen leaves, pebbles, moss clumps, flowers and mushrooms. Each builder returns one object at the
origin (on z = 0); floor.py scatters them over the ground by the ten thousand (particle instances), props.py gathers
them into bushes and clumps. Leaves are translucent, so the low sun glows through them, and each instance picks its
own shade (Object Info's Random), so a field of them isn't one colour."""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

import kit
from kit import _link, _mat, _node

RNG = random.Random(11)


# ---- materials ----------------------------------------------------------------------------------------------------

def foliage(name, colors, translucency=0.35, rough=0.55):
    """Leaves and blades: a colour per instance from `colors` (Object Info Random through a ramp), darker toward the
    base, light coming through from behind."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    info = _node(nt, 'ShaderNodeObjectInfo')
    ramp = _node(nt, 'ShaderNodeValToRGB')
    els = ramp.color_ramp.elements
    els[0].color = (*colors[0], 1)
    els[1].position, els[1].color = 1.0, (*colors[-1], 1)
    for i, c in enumerate(colors[1:-1]):
        e = els.new((i + 1) / (len(colors) - 1))
        e.color = (*c, 1)
    _link(nt, info.outputs['Random'], ramp.inputs['Fac'])
    # darker at the base (generated z: 0 at the bottom of each instance)
    tc = _node(nt, 'ShaderNodeTexCoord')
    sep = _node(nt, 'ShaderNodeSeparateXYZ')
    _link(nt, tc.outputs['Generated'], sep.inputs['Vector'])
    base = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.0, 'From Max': 0.6, 'To Min': 0.45, 'To Max': 1.0})
    _link(nt, sep.outputs['Z'], base.inputs['Value'])
    shade = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    shade.inputs['Factor'].default_value = 1.0
    _link(nt, ramp.outputs['Color'], shade.inputs['A'])
    comb = _node(nt, 'ShaderNodeCombineColor')
    for i in range(3):
        _link(nt, base.outputs['Result'], comb.inputs[i])
    _link(nt, comb.outputs['Color'], shade.inputs['B'])
    bsdf = _node(nt, 'ShaderNodeBsdfDiffuse')
    _link(nt, shade.outputs[2], bsdf.inputs['Color'])
    gloss = _node(nt, 'ShaderNodeBsdfGlossy', Roughness=rough)
    tr = _node(nt, 'ShaderNodeBsdfTranslucent')
    _link(nt, shade.outputs[2], tr.inputs['Color'])
    mix1 = _node(nt, 'ShaderNodeMixShader')
    mix1.inputs['Fac'].default_value = translucency
    _link(nt, bsdf.outputs['BSDF'], mix1.inputs[1])
    _link(nt, tr.outputs['BSDF'], mix1.inputs[2])
    mix2 = _node(nt, 'ShaderNodeMixShader')
    mix2.inputs['Fac'].default_value = 0.12
    _link(nt, mix1.outputs['Shader'], mix2.inputs[1])
    _link(nt, gloss.outputs['BSDF'], mix2.inputs[2])
    _link(nt, mix2.outputs['Shader'], out.inputs['Surface'])
    return m


def stone(name, base, bump=0.6):
    """Pebbles and rocks: grey with grain, a bumpy surface, each its own shade."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.8)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    info = _node(nt, 'ShaderNodeObjectInfo')
    tc = _node(nt, 'ShaderNodeTexCoord')
    n = _node(nt, 'ShaderNodeTexNoise', Scale=6.0, Detail=10.0)
    _link(nt, tc.outputs['Object'], n.inputs['Vector'])
    shade = _node(nt, 'ShaderNodeMapRange', **{'From Min': 0.0, 'From Max': 1.0, 'To Min': 0.7, 'To Max': 1.15})
    _link(nt, info.outputs['Random'], shade.inputs['Value'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    mix.inputs['Factor'].default_value = 0.4
    mix.inputs['A'].default_value = (*base, 1)
    _link(nt, n.outputs['Color'], mix.inputs['B'])
    tone = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    tone.inputs['Factor'].default_value = 1.0
    _link(nt, mix.outputs[2], tone.inputs['A'])
    comb = _node(nt, 'ShaderNodeCombineColor')
    for i in range(3):
        _link(nt, shade.outputs['Result'], comb.inputs[i])
    _link(nt, comb.outputs['Color'], tone.inputs['B'])
    _link(nt, tone.outputs[2], bsdf.inputs['Base Color'])
    bp = _node(nt, 'ShaderNodeBump', Strength=bump, Distance=0.05)
    _link(nt, n.outputs['Fac'], bp.inputs['Height'])
    _link(nt, bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def moss_material(name):
    """Cushion moss: deep green, a dense fine fuzz (a strong fine bump), paler tips, soft sheen."""
    m, out = _mat(name)
    if out is None:
        return m
    nt = m.node_tree
    bsdf = _node(nt, 'ShaderNodeBsdfPrincipled', Roughness=0.95)
    bsdf.inputs['Sheen Weight'].default_value = 0.6
    bsdf.inputs['Sheen Tint'].default_value = (0.6, 0.9, 0.4, 1)
    _link(nt, bsdf.outputs['BSDF'], out.inputs['Surface'])
    info = _node(nt, 'ShaderNodeObjectInfo')
    tc = _node(nt, 'ShaderNodeTexCoord')
    fine = _node(nt, 'ShaderNodeTexNoise', Scale=60.0, Detail=4.0)
    mid = _node(nt, 'ShaderNodeTexNoise', Scale=9.0, Detail=6.0)
    for x in (fine, mid):
        _link(nt, tc.outputs['Object'], x.inputs['Vector'])
    ramp = _node(nt, 'ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.03, 0.08, 0.012, 1)
    ramp.color_ramp.elements[1].color = (0.2, 0.32, 0.05, 1)
    tone = _node(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    _link(nt, mid.outputs['Fac'], tone.inputs[0])
    tone.inputs[1].default_value = 0.7
    _link(nt, info.outputs['Random'], tone.inputs[2])
    _link(nt, tone.outputs[0], ramp.inputs['Fac'])
    mix = _node(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    mix.inputs['Factor'].default_value = 0.45
    _link(nt, ramp.outputs['Color'], mix.inputs['A'])
    _link(nt, fine.outputs['Color'], mix.inputs['B'])
    _link(nt, mix.outputs[2], bsdf.inputs['Base Color'])
    bp = _node(nt, 'ShaderNodeBump', Strength=1.0, Distance=0.04)
    _link(nt, fine.outputs['Fac'], bp.inputs['Height'])
    _link(nt, bp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def materials():
    return {
        'grass': foliage('Grass', [(0.08, 0.2, 0.03), (0.16, 0.3, 0.05), (0.26, 0.38, 0.08), (0.36, 0.4, 0.12)], 0.4),
        'fern': foliage('Fern', [(0.06, 0.18, 0.03), (0.12, 0.28, 0.05), (0.2, 0.36, 0.07)], 0.45),
        'clover': foliage('Clover', [(0.08, 0.22, 0.04), (0.14, 0.3, 0.06)], 0.3),
        'litter': foliage('Litter', [(0.36, 0.2, 0.06), (0.55, 0.32, 0.08), (0.62, 0.48, 0.12), (0.3, 0.32, 0.08), (0.48, 0.16, 0.05)], 0.25, rough=0.7),
        'moss': moss_material('MossClump'),
        'petals': foliage('Petals', [(0.95, 0.92, 0.85), (0.95, 0.75, 0.25), (0.9, 0.5, 0.6), (0.75, 0.6, 0.95), (0.98, 0.98, 0.95)], 0.3),
        'stem': foliage('Stem', [(0.12, 0.26, 0.05), (0.18, 0.32, 0.06)], 0.3),
        'pebble': stone('Pebble', (0.5, 0.48, 0.44)),
        'cap': foliage('MushroomCap', [(0.55, 0.25, 0.1), (0.72, 0.5, 0.25), (0.85, 0.8, 0.7)], 0.1, rough=0.6),
    }


# ---- shapes -------------------------------------------------------------------------------------------------------

def leaf_faces(bm, base, direction, up, length, width, steps=6, fold=0.12, curl=0.0):
    """A leaf: a pointed oval from base along direction, the blade rising off the midrib a little (folded), its tip
    curling down by `curl`."""
    d = direction.normalized()
    side = d.cross(up).normalized()
    left, right, mid = [], [], []
    for i in range(steps + 1):
        t = i / steps
        w = width * math.sin(math.pi * t) ** 0.75 * (1.0 - 0.25 * t)
        c = base + d * length * t + up * (-curl * t * t * length)
        mid.append(bm.verts.new(c))
        left.append(bm.verts.new(c + side * w + up * fold * w))
        right.append(bm.verts.new(c - side * w + up * fold * w))
    for i in range(steps):
        bm.faces.new((mid[i], left[i], left[i + 1], mid[i + 1]))
        bm.faces.new((mid[i], mid[i + 1], right[i + 1], right[i]))


def finish(name, bm, mat):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = kit.mesh_object(name, bm, mat)
    ob.data.shade_smooth()
    return ob


def grass_tuft(M, blades=11):
    """A tuft of grass: separate blades, each a tapered curve leaning out and bending over."""
    bm = bmesh.new()
    for b in range(blades):
        a = RNG.uniform(0, math.tau)
        lean = RNG.uniform(0.15, 0.6)
        h = RNG.uniform(0.5, 1.1)
        w = RNG.uniform(0.035, 0.06)
        root = Vector((math.cos(a) * 0.08, math.sin(a) * 0.08, 0))
        out = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-out.y, out.x, 0))
        pts = []
        for k in range(5):
            t = k / 4
            pts.append(root + out * lean * h * t * t + Vector((0, 0, h * t * (1 - 0.25 * t * lean))))
        verts = []
        for k, p in enumerate(pts):
            ww = w * (1 - k / 4) + 0.003
            verts.append((bm.verts.new(p + side * ww), bm.verts.new(p - side * ww)))
        for k in range(4):
            bm.faces.new((verts[k][0], verts[k][1], verts[k + 1][1], verts[k + 1][0]))
    return finish('GrassTuft', bm, M['grass'])


def fern(M, fronds=9, size=1.0, name='Fern'):
    """A fern: fronds arching out of a crown, each a rachis carrying pairs of leaflets that shrink toward its tip."""
    bm = bmesh.new()
    up = Vector((0, 0, 1))
    for f in range(fronds):
        a = math.tau * f / fronds + RNG.uniform(-0.25, 0.25)
        L = RNG.uniform(1.8, 2.6) * size
        rise = RNG.uniform(0.8, 1.3) * size
        out = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-out.y, out.x, 0))
        prev = None
        n = 16
        for k in range(n + 1):
            t = k / n
            p = out * L * t + up * rise * math.sin(math.pi * t * 0.85) * (1 - 0.35 * t)
            if prev is not None and 0 < k < n:
                d = (p - prev).normalized()
                nrm = d.cross(side).normalized()
                if nrm.z < 0:
                    nrm = -nrm
                ll = 0.42 * size * math.sin(math.pi * (0.15 + 0.85 * t)) * (1 - 0.6 * t) + 0.05
                for s in (-1, 1):
                    leaf_faces(bm, p, side * s * 0.85 + d * 0.5, nrm, ll, ll * 0.22, steps=3, fold=0.2, curl=0.15)
            prev = p
        # the rachis itself, thin
        pts = [out * L * (k / 10) + up * rise * math.sin(math.pi * (k / 10) * 0.85) * (1 - 0.35 * k / 10) for k in range(11)]
        for k in range(10):
            p0, p1 = pts[k], pts[k + 1]
            w = 0.025 * size
            vs = [bm.verts.new(p0 + side * w), bm.verts.new(p0 - side * w), bm.verts.new(p1 - side * w), bm.verts.new(p1 + side * w)]
            bm.faces.new(vs)
    return finish(name, bm, M['fern'])


def turf(M, blades=42):
    """A patch of short, dense grass: many blades in a small disc, so scattered thickly it makes a carpet."""
    bm = bmesh.new()
    for b in range(blades):
        a = RNG.uniform(0, math.tau)
        rr = math.sqrt(RNG.random()) * 0.38
        root = Vector((math.cos(a) * rr, math.sin(a) * rr, 0))
        out = Vector((math.cos(RNG.uniform(0, math.tau)), math.sin(RNG.uniform(0, math.tau)), 0))
        side = Vector((-out.y, out.x, 0))
        h = RNG.uniform(0.18, 0.42)
        lean = RNG.uniform(0.2, 0.7)
        w = RNG.uniform(0.03, 0.05)
        p0, p1, p2 = root, root + out * lean * h * 0.3 + Vector((0, 0, h * 0.6)), root + out * lean * h + Vector((0, 0, h))
        v = [bm.verts.new(p0 + side * w), bm.verts.new(p0 - side * w), bm.verts.new(p1 - side * w * 0.6), bm.verts.new(p1 + side * w * 0.6), bm.verts.new(p2)]
        bm.faces.new((v[0], v[1], v[2], v[3]))
        bm.faces.new((v[3], v[2], v[4]))
    return finish('Turf', bm, M['grass'])


def clover(M):
    """A sprig of clover: three round leaves on a short stalk."""
    bm = bmesh.new()
    up = Vector((0, 0, 1))
    top = Vector((0, 0, 0.18))
    for i in range(3):
        a = math.tau * i / 3 + 0.3
        leaf_faces(bm, top, Vector((math.cos(a), math.sin(a), 0.15)), up, 0.16, 0.09, steps=4, fold=0.05)
    return finish('Clover', bm, M['clover'])


def fallen_leaf(M):
    """A leaf lying on the ground, slightly cupped."""
    bm = bmesh.new()
    leaf_faces(bm, Vector((-0.2, 0, 0.01)), Vector((1, 0, 0)), Vector((0, 0, 1)), 0.42, 0.15, steps=6, fold=0.35)
    return finish('FallenLeaf', bm, M['litter'])


def pebble(M):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.12)
    for v in bm.verts:
        v.co.x *= RNG.uniform(1.0, 1.6)
        v.co.z *= 0.55
        v.co += v.co.normalized() * RNG.uniform(-0.015, 0.015)
        v.co.z += 0.03
    return finish('Pebble', bm, M['pebble'])


def moss_clump(M):
    """A cushion of moss: a squat lumpy dome."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=0.35)
    for v in bm.verts:
        n = math.sin(v.co.x * 13) * math.cos(v.co.y * 11) * 0.03
        v.co += v.co.normalized() * n
        v.co.z = max(0.0, v.co.z) * 0.5
    return finish('MossClump', bm, M['moss'])


def flower(M):
    """A small flower: a stem, five petals round a centre, a leaf or two."""
    bm = bmesh.new()
    h = 0.45
    side = Vector((1, 0, 0))
    for k in range(4):
        z0, z1 = h * k / 4, h * (k + 1) / 4
        w = 0.012
        bm.faces.new([bm.verts.new(p) for p in ((-w, 0, z0), (w, 0, z0), (w, 0, z1), (-w, 0, z1))])
    stem = finish('Stem', bm, M['stem'])
    bm = bmesh.new()
    top = Vector((0, 0, h))
    for i in range(5):
        a = math.tau * i / 5
        leaf_faces(bm, top, Vector((math.cos(a), math.sin(a), 0.25)), Vector((0, 0, 1)), 0.11, 0.06, steps=3, fold=0.1)
    bloom = finish('Bloom', bm, M['petals'])
    for ob in (stem, bloom):
        ob.select_set(True)
    return [stem, bloom]


def mushroom(M, scale=1.0):
    """A mushroom: a pale stalk and a domed cap."""
    from propkit import lathe
    stalk = lathe('stalk', M['cap'], [(0, 0), (0.07 * scale, 0), (0.06 * scale, 0.3 * scale), (0, 0.3 * scale)], segs=10)
    cap = lathe('cap', M['cap'], [(0, 0.27 * scale), (0.24 * scale, 0.27 * scale), (0.2 * scale, 0.36 * scale), (0.1 * scale, 0.42 * scale), (0, 0.43 * scale)], segs=14)
    return [stalk, cap]


def library(M, hide_at=(0, 0, -200)):
    """Every instance shape, parked out of sight (particle systems instance them where they fall)."""
    lib = {
        'grass': grass_tuft(M),
        'turf': turf(M),
        'grass_tall': grass_tuft(M, blades=16),
        'fern': fern(M, fronds=7, size=0.55, name='SmallFern'),
        'clover': clover(M),
        'leaf': fallen_leaf(M),
        'pebble': pebble(M),
        'moss': moss_clump(M),
    }
    fl = flower(M)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in fl:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = fl[0]
    bpy.ops.object.join()
    lib['flower'] = bpy.context.view_layer.objects.active
    for ob in lib.values():
        ob.location = hide_at
        ob.hide_render = False
    return lib
