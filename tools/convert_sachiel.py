"""Sachiel (glTF com esqueleto) -> .skm.  Uso: python3 -I tools/convert_sachiel.py <pasta> <saida.skm>"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from skm import normalize_weights, smooth_normals_by_key, srgb, write_skm  # noqa: E402

src, out = sys.argv[1], sys.argv[2]
g = json.load(open(os.path.join(src, 'scene.gltf')))
blob = open(os.path.join(src, 'scene.bin'), 'rb').read()
CT = {5126: ('<f4', 4), 5125: ('<u4', 4), 5123: ('<u2', 2), 5121: ('u1', 1)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read(ai):
    a = g['accessors'][ai]
    bv = g['bufferViews'][a['bufferView']]
    dt, sz = CT[a['componentType']]
    nc = NC[a['type']]
    stride = bv.get('byteStride', sz * nc)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(blob, dtype=np.uint8, count=a['count'] * stride, offset=off).reshape(a['count'], stride)
    return np.ascontiguousarray(raw[:, :sz * nc]).view(dt).reshape(a['count'], nc)


sk = g['skins'][0]
joint_nodes = sk['joints']
jindex = {n: i for i, n in enumerate(joint_nodes)}
ibm = read(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
bind = np.array([np.linalg.inv(m) for m in ibm])
parent_node = {}
for i, n in enumerate(g['nodes']):
    for c in n.get('children', []):
        parent_node[c] = i
parents = [jindex.get(parent_node.get(n), -1) for n in joint_nodes]
names = [g['nodes'][n]['name'] for n in joint_nodes]

P, C, J, W, T = [], [], [], [], []
base = 0
for ni, n in enumerate(g['nodes']):
    if 'mesh' not in n or n.get('skin') is None:
        continue
    for prim in g['meshes'][n['mesh']]['primitives']:
        a = prim['attributes']
        pos = read(a['POSITION']).astype(np.float64)
        idx = read(prim['indices']).reshape(-1, 3).astype(np.int64)
        j = read(a['JOINTS_0']).astype(np.int64)
        w = read(a['WEIGHTS_0']).astype(np.float64)
        f = np.array(g['materials'][prim['material']]['pbrMetallicRoughness']['baseColorFactor'][:3])
        col = np.tile(srgb(f), (len(pos), 1))
        P.append(pos); C.append(col); J.append(j); W.append(w); T.append(idx + base)
        base += len(pos)
pos, col, jn, wt, tris = map(np.concatenate, (P, C, J, W, T))
print('verts', len(pos), 'tris', len(tris))

# normaliza: altura 1, pés em y=0, centro em x/z
lo, hi = pos.min(0), pos.max(0)
scale = 1.0 / (hi[1] - lo[1])
cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
N = np.eye(4)
N[:3, :3] *= scale
N[:3, 3] = [-cx * scale, -lo[1] * scale, -cz * scale]
pos = pos @ N[:3, :3].T + N[:3, 3]
bind = np.array([N @ b for b in bind])

# normais suaves por posição (vértices de uvs diferentes partilham normal)
_, ctrl = np.unique(np.round(pos, 5), axis=0, return_inverse=True)
nrm = smooth_normals_by_key(pos, tris, ctrl.reshape(-1))
j4, w4 = normalize_weights(jn, wt)
size = write_skm(out, pos, nrm, col, j4, w4, tris, names, parents, bind)
print('SKM bytes', size, 'bbox', pos.min(0).round(3), pos.max(0).round(3))
