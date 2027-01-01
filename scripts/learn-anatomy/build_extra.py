"""Builds the extra anatomy packs (ligaments, nerves, missing muscles) from Z-Anatomy, fitted to the base models.

  blender -b --factory-startup --disable-autoexec Startup.blend --python build_extra.py -- <folder of FJ*.obj> <out folder> <leg|upper>

"upper" builds the spine, shoulder, arm and head packs in one go, so a nerve shared by two areas is the same in both.

LICENCE: Z-Anatomy is CC BY-SA 4.0, so the files this makes are shared on the same terms
(public/models/anatomy/LICENSE.txt). NEXT_PUBLIC_ANATOMY_EXTRA=off leaves them out (lib/learn/anatomy.ts).

The two bodies differ a little in size, so each Z-Anatomy bone is fitted to its BodyParts3D twin
(affine, nearest-surface), and every ligament or nerve point moves with the bones nearest to it.
"""
import json, os, sys
import bpy, bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, out, body = sys.argv[sys.argv.index('--') + 1:][:3]
here = os.path.dirname(os.path.abspath(__file__))
OFFSET = np.array((80.0, 80.0, 72.0))  # same as build_base.py
LEG_BONES = {'hip-bone': 'Hip bone', 'femur': 'Femur', 'patella': 'Patella', 'tibia': 'Tibia', 'fibula': 'Fibula',
         'talus': 'Talus', 'calcaneus': 'Calcaneus', 'navicular': 'Navicular'}
LEG = {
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
# Ours can be both sides of the body in one piece; then theirs is the right half ("half")
UPPER_BONES = {
    **{f'vertebra-l{n}': [f'Vertebra L{n}'] for n in range(1, 6)}, 'sacrum': ['Sacrum'], 'hip-bone': ['Hip bone'],
    'thoracic-vertebrae': [f'Vertebra T{n}' for n in range(1, 13)], 'cervical-vertebrae': [f'Vertebra C{n}' for n in range(3, 7)],
    'vertebra-c7': ['Vertebra C7'], 'atlas': ['Atlas (C1)'], 'axis': ['Axis (C2)'],
    'rib-1': ['First rib'], 'ribs-true': ['Second rib', 'Third rib', 'Fourth rib', 'Fifth rib', 'Sixth rib', 'Seventh rib'],
    'ribs-false': ['Eighth rib', 'Ninth rib', 'Tenth rib'], 'ribs-floating': ['Eleventh rib', 'Twelfth rib'],
    'occipital-bone': ['Occipital bone'], 'mandible': ['Mandible'], 'sphenoid-bone': ['Sphenoid bone'],
    'temporal-bone': ['Temporal bone'], 'zygomatic-bone': ['Zygomatic bone'], 'maxilla': ['Maxilla'], 'parietal-bone': ['Parietal bone'], 'frontal-bone': ['Frontal bone'],
    'clavicle': ['Clavicle'], 'scapula': ['Scapula'], 'humerus': ['Humerus'], 'radius': ['Radius'], 'ulna': ['Ulna'],
    'scaphoid': ['Scaphoid'], 'lunate': ['Lunate'], 'triquetrum': ['Triquetrum'], 'pisiform': ['Pisiform'],
    'trapezium': ['Trapezium'], 'trapezoid': ['Trapezoid'], 'capitate': ['Capitate'], 'hamate': ['Hamate'],
    **{f'metacarpal-{n}': [f'{w} metacarpal'] for n, w in enumerate(('First', 'Second', 'Third', 'Fourth', 'Fifth'), 1)},
    'finger-phalanges': [f'Proximal phalanx of {w} finger of hand' for w in ('second', 'third', 'fourth', 'fifth')]
    + [f'{p} phalanx of {w} finger of hand' for p in ('Middle', 'Distal') for w in ('second', 'third', 'fourth', 'fifth')],
}
HALF = {'rib-1', 'ribs-true', 'ribs-false', 'ribs-floating', 'temporal-bone', 'zygomatic-bone', 'maxilla', 'parietal-bone', 'clavicle', 'hip-bone'}
MIDLINE = 0.08
BOTH_WRISTS = {'median-nerve': ['Median nerve'], 'ulnar-nerve': ['Ulnar nerve', 'Deep branch of ulnar nerve', 'Superficial branch of ulnar nerve'],
               'radial-nerve': ['Radial nerve', 'Deep branch of radial nerve', 'Superficial branch of radial nerve', 'Posterior interosseous nerve of forearm']}
PLEXUS = {'brachial-plexus': [f'{p} of brachial plexus' for p in ('Roots', 'Superior trunk', 'Middle trunk', 'Inferior trunk', 'Anterior division of superior trunk', 'Anterior division of middle trunk', 'Anterior division of inferior trunk', 'Posterior division of superior trunk', 'Posterior division of middle trunk', 'Posterior division of inferior trunk', 'Lateral cord', 'Medial cord', 'Posterior cord')]}
LATS = {'latissimus-dorsi': ['Latissimus dorsi muscle']}
UPPER = {
    'spine': {
        **LATS, 'rectus-abdominis': ['Rectus abdominis muscle'], 'internal-oblique': ['Internal abdominal oblique muscle'],
        'transversus-abdominis': ['Transversus abdominis muscle'], 'quadratus-lumborum': ['Quadratus lumborum muscle'],
        'multifidus': ['Multifidus lumborum muscle', 'Multifidus thoracis muscle'],
        'anterior-longitudinal-ligament': ['Anterior longitudinal ligament'], 'posterior-longitudinal-ligament': ['Posterior longitudinal ligament'],
        'ligamenta-flava': ['Ligamenta flava'], 'interspinous-ligaments': ['Interspinous ligaments', 'Supraspinous ligament'],
        'iliolumbar-ligament': ['Iliolumbar ligament'], 'sacrotuberous-ligament': ['Sacrotuberous ligament'], 'sacrospinous-ligament': ['Sacrospinous ligament'],
        'spinal-cord': ['White matter of spinal cord'], 'cauda-equina': ['Cauda equina'],
    },
    'shoulder': {
        **LATS, **PLEXUS, **BOTH_WRISTS, 'glenoid-labrum': ['Glenoid labrum'], 'coracoacromial-ligament': ['Coraco-acromial ligament'],
        'acromioclavicular-ligament': ['Acromioclavicular ligament'], 'coracoclavicular-ligament': ['Conoid ligament', 'Trapezoid ligament'],
        'coracohumeral-ligament': ['Coracohumeral ligament'],
        'glenohumeral-ligaments': ['Superior glenohumeral ligament', 'Middle glenohumeral ligament', 'Inferior glenohumeral ligament'],
        'axillary-nerve': ['Axillary nerve'], 'suprascapular-nerve': ['Suprascapular nerve'], 'long-thoracic-nerve': ['Long thoracic nerve'],
        'musculocutaneous-nerve': ['Musculocutaneous nerve'],
    },
    'arm': {
        **BOTH_WRISTS, 'lumbricals-hand': ['Lumbrical muscles of hand'], 'dorsal-interossei-hand': ['Dorsal interossei muscles of hand'],
        'palmar-interossei': ['Palmar interossei muscles'], 'ulnar-collateral-ligament': ['Ulnar collateral ligament'],
        'radial-collateral-ligament': ['Radial collateral ligament'], 'annular-ligament': ['Annular ligament of radius'],
        'flexor-retinaculum-wrist': ['Flexor retinaculum of wrist'], 'extensor-retinaculum-wrist': ['Extensor retinaculum of wrist'],
        'tfcc-disc': ['Articular disc of distal radio-ulnar joint'], 'scapholunate-ligament': ['Scapholunate interosseous ligament'],
    },
    'head': {
        **PLEXUS, 'masseter': ['Superficial part of masseter', 'Deep part of masseter'], 'temporalis': ['Temporalis muscle'],
        'lateral-pterygoid': ['Superior head of lateral pterygoid muscle', 'Inferior head of lateral pterygoid muscle'],
        'medial-pterygoid': ['Medial pterygoid muscle'], 'orbicularis-oculi': ['Orbital part of orbicularis oculi', 'Palpebral part of orbicularis oculi'],
        'orbicularis-oris': ['Orbicularis oris muscle'], 'tmj-disc': ['Articular disc of temporomandibular joint'], 'nuchal-ligament': ['Nuchal ligament'],
        'accessory-nerve': ['Accessory nerve (XI)'], 'facial-nerve': ['Facial nerve (VII)'],
    },
}
BONES = {k: [v] for k, v in LEG_BONES.items()} if body == 'leg' else UPPER_BONES
PACKS = {'leg': LEG} if body == 'leg' else UPPER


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


def fit(a, b, btris, half=False):
    """The affine map taking bone a onto bone b. Returns (3x4 matrix, typical gap in mm)."""
    tree = BVHTree.FromPolygons([Vector(p) for p in b], btris)
    if half:
        b = b[b[:, 0] < MIDLINE]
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


base = {k: v for area in json.load(open(os.path.join(here, 'parts.json'))).values() for k, v in area.items()}
fits = []
for ours, theirs in BONES.items():
    pts, atris = [], []
    for name in theirs:
        obj = find(name)
        if obj:
            p, t = evaluated(obj)
            atris += [tuple(i + sum(map(len, pts)) for i in f) for f in t]
            pts.append(p)
    if not pts:
        continue
    a = np.vstack(pts)
    b, btris = load(base[ours])
    M, gap = fit(a, b, btris, ours in HALF and body != 'leg')
    fits.append((M, BVHTree.FromPolygons([Vector(p) for p in a], atris)))
    print('ZX fitted', ours, 'median gap %.2f mm' % gap, flush=True)


def carry(pts):
    h = np.hstack([pts, np.ones((len(pts), 1))])
    moved = np.stack([h @ M.T for M, _ in fits])
    d = np.array([[t.find_nearest(Vector(p))[3] for p in pts] for _, t in fits])
    w = 1 / (d + 0.002) ** 3
    return (moved * (w / w.sum(0))[:, :, None]).sum(0)


made = {}
for name, parts in {k: v for pack in PACKS.values() for k, v in pack.items()}.items():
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
        made[name] = (verts, faces)


def write(area, results):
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
    path = os.path.join(out, f'{area}-extra.v1.glb')
    for obj in scene.objects:
        obj.name = obj.name.split('.')[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_active_scene=True, export_materials='NONE', export_texcoords=False, export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=13, export_draco_normal_quantization=9,
    )
    print('ZX BUILT', area, len(results), total, os.path.getsize(path), 'bytes')


for area, parts in PACKS.items():
    write(area, {k: made[k] for k in parts if k in made})
