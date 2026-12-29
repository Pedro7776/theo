"""
Converte o modelo glTF da Asuka (≈1 milhão de triângulos, 55 MB) em um GLB leve.
Uso: python3 tools/convert_asuka.py <pasta_do_scene.gltf> <saida.glb> [triangulos_alvo]
"""
import io
import json
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from mesh_tools import cluster_decimate, write_glb  # noqa: E402

src, out = sys.argv[1], sys.argv[2]
target = int(sys.argv[3]) if len(sys.argv) > 3 else 55000

g = json.load(open(os.path.join(src, 'scene.gltf')))
blob = open(os.path.join(src, 'scene.bin'), 'rb').read()
CT = {5126: ('<f4', 4), 5125: ('<u4', 4), 5123: ('<u2', 2), 5121: ('u1', 1)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read(ai):
    a = g['accessors'][ai]
    bv = g['bufferViews'][a['bufferView']]
    dt, sz = CT[a['componentType']]
    nc = NC[a['type']]
    stride = bv.get('byteStride', sz * nc)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(blob, dtype=np.uint8, count=a['count'] * stride, offset=off).reshape(a['count'], stride)
    return np.ascontiguousarray(raw[:, :sz * nc]).view(dt).reshape(a['count'], nc)


def node_matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], dtype=np.float64).reshape(4, 4).T
    return np.eye(4)


parent = {}
for i, n in enumerate(g['nodes']):
    for c in n.get('children', []):
        parent[c] = i

P, N, UV, T = [], [], [], []
base = 0
for i, n in enumerate(g['nodes']):
    if 'mesh' not in n:
        continue
    m = np.eye(4)
    k = i
    while k is not None:
        m = node_matrix(g['nodes'][k]) @ m
        k = parent.get(k)
    nm = np.linalg.inv(m[:3, :3]).T
    for prim in g['meshes'][n['mesh']]['primitives']:
        a = prim['attributes']
        p = read(a['POSITION']).astype(np.float64)
        nn = read(a['NORMAL']).astype(np.float64)
        uv = read(a['TEXCOORD_0']).astype(np.float64)
        idx = read(prim['indices']).reshape(-1, 3).astype(np.int64)
        P.append(p @ m[:3, :3].T + m[:3, 3])
        nr = nn @ nm.T
        N.append(nr / np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-9))
        UV.append(uv)
        T.append(idx + base)
        base += len(p)
pos, nrm, uv, tris = np.concatenate(P), np.concatenate(N), np.concatenate(UV), np.concatenate(T)
print('original: verts', len(pos), 'tris', len(tris), 'bbox', pos.min(0).round(3), pos.max(0).round(3))

# deixa em pé (Y para cima) se o modelo veio deitado
ext = np.ptp(pos, axis=0)
print('extensão XYZ', ext.round(3))

lo = pos.min(0)
size = ext.max()


# cor por vértice: amostra a textura original em cada vértice (sem UV no resultado -> sem frestas)
tex_name = [f for f in os.listdir(os.path.join(src, 'textures')) if f.endswith('baseColor.png')][0]
img = Image.open(os.path.join(src, 'textures', tex_name)).convert('RGB')
print('textura original', img.size)
arr = np.asarray(img, dtype=np.float64) / 255.0
H, W = arr.shape[:2]
px = np.clip((uv[:, 0] % 1.0) * W, 0, W - 1).astype(np.int64)
py = np.clip((uv[:, 1] % 1.0) * H, 0, H - 1).astype(np.int64)
col = arr[py, px]


def run(cell):
    q = np.floor((pos - lo) / cell).astype(np.int64)
    _, pk = np.unique(q, axis=0, return_inverse=True)
    return cluster_decimate(pos, tris, {'n': nrm, 'c': col}, q, pk.reshape(-1))


lo_c, hi_c = size / 2000, size / 40
best = None
for _ in range(14):
    mid = (lo_c * hi_c) ** 0.5
    r = run(mid)
    count = len(r[1])
    best = r if best is None or abs(count - target) < abs(len(best[1]) - target) else best
    if count > target:
        lo_c = mid
    else:
        hi_c = mid
npos, ntris, na = best
n = na['n']
n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
print('final: verts', len(npos), 'tris', len(ntris))
size_b = write_glb(out, npos, n, ntris, colors=np.clip(na['c'], 0, 1), double_sided=True)
print('GLB bytes', size_b)
