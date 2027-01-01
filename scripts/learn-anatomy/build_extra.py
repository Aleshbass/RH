"""Builds the extra anatomy pack (ligaments, menisci, nerves) from Z-Anatomy, fitted to the base leg.

  blender -b --factory-startup --disable-autoexec Startup.blend --python build_extra.py -- <folder of FJ*.obj> <out.glb>

LICENCE: Z-Anatomy is CC BY-SA 4.0, and its authors want an app that uses it to be shared on the same
terms unless a paid licence is held. So the output is NOT committed and is off by default
(NEXT_PUBLIC_ANATOMY_EXTRA_URL, lib/learn/anatomy.ts). Don't publish it before that is settled.

The two bodies differ a little in size, so each Z-Anatomy bone is fitted to its BodyParts3D twin
(affine, nearest-surface), and every ligament or nerve point moves with the bones nearest to it.
"""
import json, os, sys
import bpy, bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
here = os.path.dirname(os.path.abspath(__file__))
OFFSET = np.array((80.0, 80.0, 72.0))  # same as build_base.py
BONES = {'hip-bone': 'Hip bone', 'femur': 'Femur', 'patella': 'Patella', 'tibia': 'Tibia', 'fibula': 'Fibula',
         'talus': 'Talus', 'calcaneus': 'Calcaneus', 'navicular': 'Navicular'}
PARTS = {
    'atfl': ['Anterior talofibular ligament'], 'cfl': ['Calcaneofibular ligament'], 'ptfl': ['Posterior talofibular ligament'],
    'deltoid-ligament': ['Posterior tibiotalar ligament', 'Tibiocalcaneal ligament', 'Tibionavicular ligament'],
    'aitfl': ['Anterior tibiofibular ligament'], 'pitfl': ['Posterior tibiofibular ligament', 'Transverse tibiofibular ligament'],
    'spring-ligament': ['Plantar calcaneonavicular ligament'],
    'acl': ['Anterior cruciate ligament'], 'pcl': ['Posterior cruciate ligament'],
    'mcl': ['Superficial part of tibial collateral ligament', 'Deep part of tibial collateral ligament'], 'lcl': ['Fibular collateral ligament'],
    'medial-meniscus': ['Medial meniscus'], 'lateral-meniscus': ['Lateral meniscus'],
    'sciatic-nerve': ['Sciatic nerve'], 'tibial-nerve': ['Tibial nerve'],
    'common-fibular-nerve': ['Common fibular nerve', 'Deep fibular nerve', 'Superficial fibular nerve'], 'femoral-nerve': ['Femoral nerve'],
}


# Only the parts used go into an empty scene: working out the whole body each time takes minutes
work = bpy.data.scenes.new('work')
bpy.context.window.scene = work


def evaluated(original):
    """World-space points and triangles, modifiers and curve thickness included."""
    world = original.matrix_world.copy()
    obj = original.copy()
    obj.data = original.data.copy()
    obj.parent = None
    obj.constraints.clear()
    obj.animation_data_clear()
    obj.matrix_world = world
    work.collection.objects.link(obj)
    if obj.type == 'CURVE':
        obj.data.bevel_depth = max(obj.data.bevel_depth, 0.0011)
        obj.data.bevel_resolution = 2
        obj.data.resolution_u = min(obj.data.resolution_u, 6)
    obj.hide_viewport = False
    bpy.context.view_layer.update()
    ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = ev.to_mesh()
    mesh.calc_loop_triangles()
    m = world
    pts = np.array([m @ v.co for v in mesh.vertices]).reshape(-1, 3)
    tris = [tuple(t.vertices) for t in mesh.loop_triangles]
    ev.to_mesh_clear()
    bpy.data.objects.remove(obj)
    return pts, tris


def find(name):
    for o in (name + '.r', name + ' bone.r', name):
        if o in bpy.data.objects and bpy.data.objects[o].type in ('MESH', 'CURVE'):
            return bpy.data.objects[o]
    print('ZX missing', name, [o.name for o in bpy.data.objects if name.lower() in o.name.lower() and o.name.endswith('.r')][:8])
    return None


def load(parts):
    pts, tris = [], []
    for part in parts:
        base = len(pts)
        for line in open(os.path.join(src, part + '.obj')):
            if line.startswith('v '):
                pts.append([float(x) for x in line.split()[1:4]])
            elif line.startswith('f '):
                tris.append(tuple(base + int(p.split('/')[0]) - 1 for p in line.split()[1:4]))
    return (np.array(pts) + OFFSET) / 1000, tris


def fit(a, b, btris):
    """The affine map taking bone a onto bone b. Returns (3x4 matrix, typical gap in mm)."""
    tree = BVHTree.FromPolygons([Vector(p) for p in b], btris)
    scale = (b.max(0) - b.min(0)) / (a.max(0) - a.min(0))
    M = np.hstack([np.diag(scale), (b.min(0) - a.min(0) * scale)[:, None]])
    pick = a[np.random.default_rng(1).permutation(len(a))[:900]]
    h = np.hstack([pick, np.ones((len(pick), 1))])
    for _ in range(60):
        moved = h @ M.T
        near = np.array([tree.find_nearest(Vector(p))[0] for p in moved])
        gap = np.linalg.norm(near - moved, axis=1)
        w = (gap < np.quantile(gap, 0.92))[:, None]
        M = np.linalg.lstsq(h * w, near * w, rcond=None)[0].T
    return M, float(np.median(gap) * 1000)


base = json.load(open(os.path.join(here, 'base.json')))
fits = []
for ours, theirs in BONES.items():
    obj = find(theirs)
    if not obj:
        continue
    a, atris = evaluated(obj)
    b, btris = load(base[ours])
    M, gap = fit(a, b, btris)
    fits.append((M, BVHTree.FromPolygons([Vector(p) for p in a], atris)))
    print('ZX fitted', ours, 'median gap %.2f mm' % gap, flush=True)


def carry(pts):
    h = np.hstack([pts, np.ones((len(pts), 1))])
    moved = np.stack([h @ M.T for M, _ in fits])
    d = np.array([[t.find_nearest(Vector(p))[3] for p in pts] for _, t in fits])
    w = 1 / (d + 0.002) ** 3
    return (moved * (w / w.sum(0))[:, :, None]).sum(0)


results = {}
for name, parts in PARTS.items():
    verts, faces = [], []
    for part in parts:
        obj = find(part)
        if not obj:
            continue
        pts, tris = evaluated(obj)
        if len(tris) == 0:
            print('ZX empty', part)
            continue
        faces += [tuple(i + len(verts) for i in t) for t in tris]
        verts += [tuple(p) for p in carry(pts)]
    if faces:
        results[name] = (verts, faces)

scene = bpy.data.scenes.new('out')
bpy.context.window.scene = scene
total = 0
for name, (verts, faces) in results.items():
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00003)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    if name in bpy.data.objects:
        bpy.data.objects[name].name = name + ' (source)'
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    count = len(mesh.polygons)
    if count < 700 and 'nerve' not in name:
        # Some ligaments are only a few flat triangles: round them, and give the thinnest a little body
        obj.modifiers.new('s', 'SUBSURF').levels = 2
        thin = obj.modifiers.new('t', 'DISPLACE')
        thin.mid_level, thin.strength = 0, 0.0005
        obj.data = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        obj.modifiers.clear()
        count = len(obj.data.polygons)
    if count > 3500:
        obj.modifiers.new('d', 'DECIMATE').ratio = 3500 / count
        obj.data = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        obj.modifiers.clear()
    obj.data.materials.clear()
    obj.data.shade_smooth()
    total += len(obj.data.polygons)
    lo, hi = np.min(verts, 0), np.max(verts, 0)
    print('ZX', name, len(obj.data.polygons), (lo * 1000).round().tolist(), (hi * 1000).round().tolist())
bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_active_scene=True, export_materials='NONE', export_texcoords=False, export_animations=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=13, export_draco_normal_quantization=9,
)
print('ZX BUILT', len(results), total, os.path.getsize(out), 'bytes')
