"""
Converte o FBX do Eva-01 (≈230 mil triângulos, cores por vértice) em um GLB leve.
Uso: python3 tools/convert_eva.py <Eva01.fbx> <saida.glb> [triangulos_alvo_do_corpo]
A decimação é adaptativa: mais detalhe perto do Eva (centro roxo), menos na estrutura em volta.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from fbx_reader import parse_fbx  # noqa: E402
from mesh_tools import cluster_decimate, smooth_normals, write_glb  # noqa: E402

src, out = sys.argv[1], sys.argv[2]
target = int(sys.argv[3]) if len(sys.argv) > 3 else 60000

_, root = parse_fbx(src)
obj = root.first('Objects')
models = {c.props[0]: c for c in obj.children if c.name == 'Model'}
geos = {c.props[0]: c for c in obj.children if c.name == 'Geometry'}
parent, geo_model = {}, {}
for c in root.first('Connections').children:
    if c.props[0] == 'OO':
        a, b = c.props[1], c.props[2]
        if a in models and b in models:
            parent[a] = b
        if a in geos and b in models:
            geo_model[a] = b


def euler(rx, ry, rz):
    rx, ry, rz = np.radians([rx, ry, rz])
    cx, sx, cy, sy, cz, sz = np.cos(rx), np.sin(rx), np.cos(ry), np.sin(ry), np.cos(rz), np.sin(rz)
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Z @ Y @ X  # ordem XYZ padrão do FBX


def local(model):
    p70 = model.first('Properties70')
    d = {}
    if p70:
        for x in p70.children:
            if x.props and x.props[0] in ('Lcl Translation', 'Lcl Rotation', 'Lcl Scaling', 'PreRotation'):
                d[x.props[0]] = np.array([float(v) for v in x.props[4:7]])
    t = d.get('Lcl Translation', np.zeros(3))
    r = d.get('Lcl Rotation', np.zeros(3))
    s = d.get('Lcl Scaling', np.ones(3))
    pre = d.get('PreRotation', np.zeros(3))
    m = np.eye(4)
    m[:3, :3] = euler(*pre) @ euler(*r) @ np.diag(s)
    m[:3, 3] = t
    return m


def world(mid):
    m = np.eye(4)
    k = mid
    while k in models:
        m = local(models[k]) @ m
        k = parent.get(k)
    return m


P, C, T = [], [], []
base = 0
for gid, geo in geos.items():
    mid = geo_model.get(gid)
    if mid is None:
        continue
    v = geo.first('Vertices').props[0].reshape(-1, 3).astype(np.float64)
    pi = geo.first('PolygonVertexIndex').props[0].astype(np.int64)
    ends = np.where(pi < 0)[0]
    start = np.concatenate([[0], ends[:-1] + 1])
    sizes = ends - start + 1
    idx = np.where(pi < 0, ~pi, pi)
    tri = []
    for k in np.unique(sizes):  # triângulos e quads (fan)
        s0 = start[sizes == k]
        for j in range(1, k - 1):
            tri.append(np.stack([idx[s0], idx[s0 + j], idx[s0 + j + 1]], axis=1))
    tri = np.concatenate(tri)
    colors = None
    lc = geo.first('LayerElementColor')
    if lc is not None:
        cc = lc.first('Colors').props[0].reshape(-1, 4)
        if len(cc) == len(v):
            colors = cc[:, :3]
    if colors is None:
        colors = np.full((len(v), 3), 0.5)
    m = world(mid)
    if np.linalg.det(m[:3, :3]) < 0:  # espelhado: inverte a ordem para manter a face visível
        tri = tri[:, ::-1]
    P.append(v @ m[:3, :3].T + m[:3, 3])
    C.append(colors)
    T.append(tri + base)
    base += len(v)

pos, col, tris = np.concatenate(P), np.concatenate(C), np.concatenate(T)
print('original: verts', len(pos), 'tris', len(tris), 'bbox', pos.min(0).round(2), pos.max(0).round(2))

# centro do "Eva" = região roxa (azul > vermelho e escura/saturada)
purple = (col[:, 2] > col[:, 0] * 1.2) & (col[:, 2] > col[:, 1] * 1.4) & (col.max(1) > 0.05)
core = pos[purple].mean(0) if purple.sum() > 100 else np.median(pos, axis=0)
print('centro do Eva', core.round(2), 'vértices roxos', int(purple.sum()))
R = 5.0
dist = np.linalg.norm(pos - core, axis=1)


def run(base_cell):
    # nível 0 perto do Eva; a cada R além do núcleo o tamanho da célula dobra
    level = np.clip(np.floor(np.log2(np.maximum(dist / R, 1.0)) + 1e-9), 0, 4).astype(np.int64)
    cell = base_cell * (2.0 ** level)
    q = np.floor((pos - pos.min(0)) / cell[:, None]).astype(np.int64)
    cq = np.floor(col * 3).astype(np.int64)  # preserva bordas de cor (olhos, detalhes)
    pk_keys = np.concatenate([level[:, None], q], axis=1)
    _, pk = np.unique(pk_keys, axis=0, return_inverse=True)
    keys = np.concatenate([pk_keys, cq], axis=1)
    return cluster_decimate(pos, tris, {'c': col}, keys, pk.reshape(-1))


lo, hi = 0.003, 0.6
best = None
for _ in range(16):
    mid = (lo * hi) ** 0.5
    r = run(mid)
    cnt = len(r[1])
    if best is None or abs(cnt - target) < abs(len(best[1]) - target):
        best = r
    if cnt > target:
        lo = mid
    else:
        hi = mid
npos, ntris, na = best
nrm = smooth_normals(npos, ntris)
print('final: verts', len(npos), 'tris', len(ntris))
size_b = write_glb(out, npos, nrm, ntris, colors=na['c'], double_sided=True)
print('GLB bytes', size_b)
