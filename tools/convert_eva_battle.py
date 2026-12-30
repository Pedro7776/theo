"""Eva-01 (FBX com esqueleto, texturas) -> .skm.  Uso: python3 -I tools/convert_eva_battle.py <pasta_do_zip> <saida.skm>"""
import os
import re
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from fbx_reader import parse_fbx  # noqa: E402
from skm import normalize_weights, smooth_normals_by_key, srgb, write_skm  # noqa: E402

src, out = sys.argv[1], sys.argv[2]
_, root = parse_fbx(os.path.join(src, 'source', 'Eva-01.fbx'))
obj = root.first('Objects')
nm = lambda n: str(n.props[1]).split('\x00')[0]  # noqa: E731
models = {c.props[0]: c for c in obj.children if c.name == 'Model'}
geos = {c.props[0]: c for c in obj.children if c.name == 'Geometry'}
deform = {c.props[0]: c for c in obj.children if c.name == 'Deformer'}
mats = {c.props[0]: c for c in obj.children if c.name == 'Material'}
texs = {c.props[0]: c for c in obj.children if c.name == 'Texture'}

parent, geo_model, skin_geo, cl_skin, cl_bone, model_mats, mat_tex = {}, {}, {}, {}, {}, {}, {}
for c in root.first('Connections').children:
    a, b = c.props[1], c.props[2]
    if a in models and b in models:
        parent[a] = b
    if a in geos and b in models:
        geo_model[a] = b
    if a in deform and b in geos and deform[a].props[2] == 'Skin':
        skin_geo[b] = a
    if a in deform and b in deform and deform[a].props[2] == 'Cluster':
        cl_skin[a] = b
    if a in models and b in deform and models[a].props[2] == 'LimbNode':
        cl_bone[b] = a
    if a in mats and b in models:
        model_mats.setdefault(b, []).append(a)
    if c.props[0] == 'OP' and a in texs and b in mats:
        mat_tex[b] = a


def prop3(node, key):
    pp = node.first('Properties70')
    if pp:
        for x in pp.children:
            if x.props and x.props[0] == key:
                return np.array([float(v) for v in x.props[4:7]])
    return None


# ---- esqueleto: só ossos com pose de bind (TransformLink)
bone_bind = {}
for cid, bid in cl_bone.items():
    tl = deform[cid].first('TransformLink')
    if tl is not None:
        bone_bind[bid] = np.array(tl.props[0], dtype=np.float64).reshape(4, 4).T
order = []


def children_of(mid):
    return [m for m in models if parent.get(m) == mid]


def dfs(mid, par):
    if mid in bone_bind:
        order.append((mid, par))
        par = mid
    for ch in children_of(mid):
        if models[ch].props[2] == 'LimbNode':
            dfs(ch, par)


for mid, m in models.items():
    if m.props[2] == 'LimbNode' and not (parent.get(mid) in models and models[parent[mid]].props[2] == 'LimbNode'):
        dfs(mid, None)
jid = {mid: i for i, (mid, _) in enumerate(order)}
names = [nm(models[mid]) for mid, _ in order]
parents = [jid[p] if p is not None else -1 for _, p in order]
bind = np.array([bone_bind[mid] for mid, _ in order])
# o FBX guarda os ossos com escala 100 (unidade do Blender): tira a escala da rotação, mantém a translação
for b in bind:
    for c in range(3):
        b[:3, c] /= np.linalg.norm(b[:3, c])
print('joints', len(order))

# ---- texturas disponíveis
tex_files = {f.lower(): os.path.join(src, 'textures', f) for f in os.listdir(os.path.join(src, 'textures'))}


def find_tex(tid):
    fn = str(texs[tid].first('RelativeFilename').props[0]) if texs[tid].first('RelativeFilename') else ''
    key = re.split(r'[\\/]', fn)[-1].lower()
    key2 = re.sub(r'[ ()\-]+', '_', key)
    for f, path in tex_files.items():
        if re.sub(r'[ ()\-]+', '_', f) == key2 or re.sub(r'_+', '_', f) == re.sub(r'_+', '_', key2):
            return path
    return None


tex_img = {}
for mid_, tid in mat_tex.items():
    p = find_tex(tid)
    if p:
        tex_img[mid_] = np.asarray(Image.open(p).convert('RGB'), dtype=np.float64) / 255.0
print('texturas encontradas para', [nm(mats[m]) for m in tex_img])

FALLBACK = {  # materiais com textura ausente no zip
    'cuerpo': (0.30, 0.12, 0.62), 'bra': (0.30, 0.12, 0.62), 'casco': (0.9, 0.9, 0.92),
    'porra': (0.6, 0.35, 0.2), 'eyes': (1.0, 0.85, 0.15),
}


def mat_color(mid_):
    m = mats[mid_]
    c = prop3(m, 'DiffuseColor')
    base_name = nm(m).lower()
    if mid_ in mat_tex and mid_ not in tex_img or (c is not None and abs(c - 0.8).max() < 1e-3):
        for k, v in FALLBACK.items():
            if k in base_name:
                return srgb(np.array(v))
        return srgb(np.array([0.3, 0.3, 0.35]))
    return srgb(c if c is not None else np.array([0.5, 0.5, 0.5]))


P, C, CTRL, J, W, T = [], [], [], [], [], []
base = 0
ctrl_base = 0
for gid, geo in geos.items():
    mid = geo_model.get(gid)
    if mid is None or geo.first('Vertices') is None or len(geo.first('Vertices').props[0]) == 0:
        continue
    skin = skin_geo.get(gid)
    if skin is None:
        continue
    cls = [c for c, s in cl_skin.items() if s == skin and c in cl_bone and cl_bone[c] in jid]
    if not cls:
        continue
    xf = np.array(deform[cls[0]].first('Transform').props[0], dtype=np.float64).reshape(4, 4).T
    v = geo.first('Vertices').props[0].reshape(-1, 3).astype(np.float64)
    pi = geo.first('PolygonVertexIndex').props[0].astype(np.int64)
    ends = np.where(pi < 0)[0]
    starts = np.concatenate([[0], ends[:-1] + 1])
    sizes = ends - starts + 1
    cidx = np.where(pi < 0, ~pi, pi)
    poly_of_corner = np.repeat(np.arange(len(sizes)), sizes)
    tri_corner = []
    for k in np.unique(sizes):
        s0 = starts[sizes == k]
        for j in range(1, k - 1):
            tri_corner.append(np.stack([s0, s0 + j, s0 + j + 1], axis=1))
    tc = np.concatenate(tri_corner)  # (m,3) índices de "corner"

    # material por polígono
    slots = model_mats.get(mid, [])
    lm = geo.first('LayerElementMaterial')
    if lm is not None and lm.first('MappingInformationType').props[0] == 'ByPolygon':
        slot_poly = lm.first('Materials').props[0].astype(np.int64)
    else:
        slot_poly = np.zeros(len(sizes), dtype=np.int64)
    corner_slot = slot_poly[poly_of_corner]
    # UV por corner
    lu = geo.first('LayerElementUV')
    uv = None
    if lu is not None:
        uvs = lu.first('UV').props[0].reshape(-1, 2)
        ui = lu.first('UVIndex')
        uv = uvs[ui.props[0]] if ui is not None else uvs[cidx]
    # cor por corner
    ccol = np.zeros((len(cidx), 3))
    for s in np.unique(corner_slot):
        sel = corner_slot == s
        mid_ = slots[s] if s < len(slots) else None
        if mid_ is None:
            ccol[sel] = 0.5
        elif mid_ in tex_img and uv is not None:
            img = tex_img[mid_]
            H, Wd = img.shape[:2]
            px = np.clip(((uv[sel, 0] % 1.0) * Wd).astype(int), 0, Wd - 1)
            py = np.clip((((1 - uv[sel, 1]) % 1.0) * H).astype(int), 0, H - 1)
            ccol[sel] = img[py, px]
        else:
            ccol[sel] = mat_color(mid_)
    # vértices = (ponto de controle, slot)
    key = cidx * 64 + corner_slot
    ukeys, inv = np.unique(key, return_inverse=True)
    cnt = np.bincount(inv).astype(np.float64)
    vcol = np.stack([np.bincount(inv, weights=ccol[:, c]) / cnt for c in range(3)], axis=1)
    vctrl = ukeys // 64
    vpos_local = v[vctrl]
    vpos = 100.0 * (vpos_local @ xf[:3, :3].T + xf[:3, 3])  # a matriz do cluster não traz a escala 100 do modelo
    tris = inv[tc]
    if np.linalg.det(xf[:3, :3]) < 0:
        tris = tris[:, ::-1]
    # pesos por ponto de controle
    k_j = np.zeros((len(v), 8), dtype=np.int64)
    k_w = np.zeros((len(v), 8))
    fill = np.zeros(len(v), dtype=np.int64)
    for c in cls:
        ix = deform[c].first('Indexes')
        wg = deform[c].first('Weights')
        if ix is None:
            continue
        ix, wg = ix.props[0].astype(np.int64), wg.props[0].astype(np.float64)
        for i, w_ in zip(ix, wg):
            f = fill[i]
            if f < 8:
                k_j[i, f] = jid[cl_bone[c]]
                k_w[i, f] = w_
                fill[i] += 1
    T.append(tris + base)
    CTRL.append(vctrl + ctrl_base)
    ctrl_base += len(v)
    base += len(vpos)
    P.append(vpos); C.append(vcol)
    J.append(k_j[vctrl]); W.append(k_w[vctrl])
    print(nm(models[mid]), len(vpos), 'verts', len(tris), 'tris')

pos, col, ctrl, jn, wt, tris = map(np.concatenate, (P, C, CTRL, J, W, T))
# peso do vértice sem influência -> raiz (osso 0)
noinf = wt.sum(1) == 0
wt[noinf, 0] = 1
print('verts', len(pos), 'tris', len(tris), 'sem peso', int(noinf.sum()))
lo, hi = pos.min(0), pos.max(0)
print('bbox', lo.round(1), hi.round(1))
scale = 1.0 / (hi[1] - lo[1])
cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
N = np.eye(4)
N[:3, :3] *= scale
N[:3, 3] = [-cx * scale, -lo[1] * scale, -cz * scale]
pos = pos @ N[:3, :3].T + N[:3, 3]
bind = np.array([N @ b for b in bind])
nrm = smooth_normals_by_key(pos, tris, ctrl)
j4, w4 = normalize_weights(jn, wt)
size = write_skm(out, pos, nrm, col, j4, w4, tris, names, parents, bind)
print('SKM bytes', size, 'bbox', pos.min(0).round(3), pos.max(0).round(3))
