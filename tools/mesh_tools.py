"""Decimação por agrupamento de vértices + escrita de GLB (somente numpy/PIL)."""
import io
import json
import struct
import numpy as np


def cluster_decimate(pos, tris, attrs, keys, pos_key):
    """
    pos: (n,3) float; tris: (m,3) int; attrs: dict nome -> (n,k) float (média por grupo)
    keys: (n,j) int  — vértices com a mesma linha viram um só
    pos_key: (n,) int — id da célula de posição (triângulos com 2 vértices na mesma célula somem)
    """
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    ncl = inv.max() + 1
    cnt = np.bincount(inv, minlength=ncl).astype(np.float64)

    def avg(a):
        out = np.zeros((ncl, a.shape[1]))
        for c in range(a.shape[1]):
            out[:, c] = np.bincount(inv, weights=a[:, c], minlength=ncl) / cnt
        return out

    new_pos = avg(pos.astype(np.float64))
    new_attrs = {k: avg(v.astype(np.float64)) for k, v in attrs.items()}

    t = inv[tris]
    pk = pos_key[tris]
    ok = (pk[:, 0] != pk[:, 1]) & (pk[:, 1] != pk[:, 2]) & (pk[:, 0] != pk[:, 2])
    t = t[ok]
    s = np.sort(t, axis=1)
    _, first = np.unique(s, axis=0, return_index=True)
    t = t[np.sort(first)]

    used = np.unique(t)
    remap = -np.ones(ncl, dtype=np.int64)
    remap[used] = np.arange(len(used))
    t = remap[t]
    return new_pos[used], t, {k: v[used] for k, v in new_attrs.items()}


def smooth_normals(pos, tris):
    n = np.zeros_like(pos, dtype=np.float64)
    p = pos.astype(np.float64)
    fn = np.cross(p[tris[:, 1]] - p[tris[:, 0]], p[tris[:, 2]] - p[tris[:, 0]])
    for i in range(3):
        for c in range(3):
            n[:, c] += np.bincount(tris[:, i], weights=fn[:, c], minlength=len(pos))
    l = np.linalg.norm(n, axis=1, keepdims=True)
    l[l == 0] = 1
    return n / l


def write_glb(path, pos, normals, tris, uv=None, colors=None, jpeg_bytes=None, double_sided=False):
    """Escreve um GLB com 1 malha / 1 primitiva. colors: (n,3|4) float 0..1 (COLOR_0 ubyte normalizado)."""
    bin_parts = []
    views = []
    accessors = []

    def add(data, target=None):
        off = sum(len(b) for b in bin_parts)
        pad = (-off) % 4
        if pad:
            bin_parts.append(b'\0' * pad)
            off += pad
        bin_parts.append(data)
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data), **({'target': target} if target else {})})
        return len(views) - 1

    pos32 = pos.astype('<f4')
    attrs = {}
    v = add(pos32.tobytes(), 34962)
    accessors.append({'bufferView': v, 'componentType': 5126, 'count': len(pos32), 'type': 'VEC3',
                      'min': pos32.min(0).tolist(), 'max': pos32.max(0).tolist()})
    attrs['POSITION'] = len(accessors) - 1
    v = add(normals.astype('<f4').tobytes(), 34962)
    accessors.append({'bufferView': v, 'componentType': 5126, 'count': len(pos32), 'type': 'VEC3'})
    attrs['NORMAL'] = len(accessors) - 1
    if uv is not None:
        v = add(uv.astype('<f4').tobytes(), 34962)
        accessors.append({'bufferView': v, 'componentType': 5126, 'count': len(pos32), 'type': 'VEC2'})
        attrs['TEXCOORD_0'] = len(accessors) - 1
    if colors is not None:
        c = colors[:, :3] if colors.shape[1] > 3 else colors
        c4 = np.concatenate([np.clip(c, 0, 1), np.ones((len(c), 1))], axis=1)
        v = add((c4 * 255 + 0.5).astype(np.uint8).tobytes(), 34962)
        accessors.append({'bufferView': v, 'componentType': 5121, 'normalized': True, 'count': len(pos32), 'type': 'VEC4'})
        attrs['COLOR_0'] = len(accessors) - 1
    if len(pos32) < 65536:
        idx = tris.astype('<u2').reshape(-1)
        ctype = 5123
    else:
        idx = tris.astype('<u4').reshape(-1)
        ctype = 5125
    v = add(idx.tobytes(), 34963)
    accessors.append({'bufferView': v, 'componentType': ctype, 'count': int(idx.size), 'type': 'SCALAR'})
    ind = len(accessors) - 1

    material = {'pbrMetallicRoughness': {'metallicFactor': 0.0, 'roughnessFactor': 0.85}, 'doubleSided': double_sided}
    gltf = {'asset': {'version': '2.0', 'generator': 'carinho-dog tools'}, 'scene': 0,
            'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
            'meshes': [{'primitives': [{'attributes': attrs, 'indices': ind, 'material': 0}]}],
            'materials': [material]}
    if jpeg_bytes is not None:
        iv = add(jpeg_bytes)
        gltf['images'] = [{'bufferView': iv, 'mimeType': 'image/jpeg'}]
        gltf['textures'] = [{'source': 0}]
        material['pbrMetallicRoughness']['baseColorTexture'] = {'index': 0}
    gltf['accessors'] = accessors
    gltf['bufferViews'] = views
    blob = b''.join(bin_parts)
    blob += b'\0' * ((-len(blob)) % 4)
    gltf['buffers'] = [{'byteLength': len(blob)}]
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(blob))
    out += struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + blob
    open(path, 'wb').write(out)
    return len(out)
