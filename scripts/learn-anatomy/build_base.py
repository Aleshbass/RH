"""Builds public/models/anatomy/<area>-base.v1.glb from BodyParts3D 4.0 (CC BY 4.0).

  blender -b --factory-startup --python build_base.py -- <folder of FJ*.obj> <out.glb> <leg|spine|shoulder|arm|head>

Joins each structure's parts (parts.json), welds and simplifies them, moves the body so the sole is
near the floor (every area shares one space), and writes one Draco mesh per structure, named after its id in lib/learn/anatomy.ts.
Source (142 MB): https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip
"""
import json, os, sys
import bpy, bmesh
import numpy as np

src, out, area = sys.argv[sys.argv.index('--') + 1:][:3]
here = os.path.dirname(os.path.abspath(__file__))
OFFSET = (80.0, 80.0, 72.0)  # mm; build_extra.py uses the same
MAX = {'iliotibial-tract': 2600, 'sacrum': 2600, 'interosseous-membrane': 1200, 'phalanges': 3400}


def limit(name, parts=1):
    if area != 'leg' and parts > 2:
        return min(9000, 1100 * parts)  # ribs, vertebrae, fingers: several shapes in one
    return MAX.get(name, 1300 if any(w in name for w in ('artery', 'arteries', 'vein')) else 2400)


for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
total = 0
for name, parts in json.load(open(os.path.join(here, 'parts.json')))[area].items():
    verts, faces = [], []
    for part in parts:
        base = len(verts)
        for line in open(os.path.join(src, part + '.obj')):
            if line.startswith('v '):
                x, y, z = map(float, line.split()[1:4])
                verts.append(((x + OFFSET[0]) / 1000, (y + OFFSET[1]) / 1000, (z + OFFSET[2]) / 1000))
            elif line.startswith('f '):
                faces.append([base + int(p.split('/')[0]) - 1 for p in line.split()[1:]])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00005)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    count = len(mesh.polygons)
    most = limit(name, len(parts))
    if count > most:
        mod = obj.modifiers.new('d', 'DECIMATE')
        mod.ratio = most / count
        obj.data = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        obj.modifiers.clear()
        obj.data.name = name
    obj.data.shade_smooth()
    total += len(obj.data.polygons)


def patellar_ligament():
    """Our own shape (neither source has one): a flat band from the tip of the patella to the tuberosity."""
    patella = np.array([v.co for v in bpy.data.objects['patella'].data.vertices])
    tibia = np.array([v.co for v in bpy.data.objects['tibia'].data.vertices])
    tip = patella[patella[:, 2] < patella[:, 2].min() + 0.007].mean(0)
    top = tibia[:, 2].max()
    band = tibia[(tibia[:, 2] < top - 0.036) & (tibia[:, 2] > top - 0.055)]
    bump = band[band[:, 1] < np.quantile(band[:, 1], 0.06)].mean(0)
    rings, around, verts, faces = 12, 14, [], []
    for i in range(rings + 1):
        t = i / rings
        centre = tip * (1 - t) + bump * t + np.array((0, -0.003 * np.sin(np.pi * t) - 0.0015, 0))
        wide, thick = 0.0125 * (1 - t) + 0.0105 * t, 0.0026
        for k in range(around):
            a = 2 * np.pi * k / around
            verts.append(tuple(centre + np.array((wide * np.cos(a), thick * np.sin(a), 0))))
    for i in range(rings):
        for k in range(around):
            a, b = i * around + k, i * around + (k + 1) % around
            faces.append((a, b, b + around, a + around))
    faces += [tuple(range(around)), tuple(range(rings * around, (rings + 1) * around))]
    mesh = bpy.data.meshes.new('patellar-ligament')
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.shade_smooth()
    bpy.context.collection.objects.link(bpy.data.objects.new('patellar-ligament', mesh))
    print('BUILT patellar ligament', tip, bump)


if area == 'leg':
    patellar_ligament()
bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', export_materials='NONE', export_texcoords=False, export_animations=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=13, export_draco_normal_quantization=9,
)
print('BUILT', len(bpy.data.objects), 'structures', total, 'triangles', os.path.getsize(out), 'bytes')
