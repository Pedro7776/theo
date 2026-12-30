"""Formato simples de malha com esqueleto (.skm) usado pelo jogo de luta.

Arquivo: [u32 tamanho_json][json (preenchido até múltiplo de 4)][dados binários]
Os dados ficam em "sections": nome -> [offset, bytes]. Matrizes em ordem de coluna (como no WebGL).
Convenção do modelo: Y para cima, olhando para +Z, altura 1, pés em y=0.
"""
import json
import struct
import numpy as np


def srgb(lin):
    return np.power(np.clip(lin, 0, 1), 1 / 2.2)


def smooth_normals_by_key(pos, tris, ctrl):
    """Normais suaves agrupando vértices que partilham o mesmo ponto de controle (ctrl)."""
    p = pos.astype(np.float64)
    fn = np.cross(p[tris[:, 1]] - p[tris[:, 0]], p[tris[:, 2]] - p[tris[:, 0]])
    ncl = ctrl.max() + 1
    acc = np.zeros((ncl, 3))
    for i in range(3):
        for c in range(3):
            acc[:, c] += np.bincount(ctrl[tris[:, i]], weights=fn[:, c], minlength=ncl)
    n = acc[ctrl]
    l = np.linalg.norm(n, axis=1, keepdims=True)
    l[l == 0] = 1
    return n / l


def normalize_weights(joints, weights):
    """Mantém os 4 maiores pesos por vértice (joints/weights: (n,k))."""
    order = np.argsort(-weights, axis=1)[:, :4]
    j = np.take_along_axis(joints, order, axis=1)
    w = np.take_along_axis(weights, order, axis=1)
    if j.shape[1] < 4:
        pad = 4 - j.shape[1]
        j = np.pad(j, ((0, 0), (0, pad)))
        w = np.pad(w, ((0, 0), (0, pad)))
    s = w.sum(1, keepdims=True)
    s[s == 0] = 1
    w = w / s
    return j.astype(np.uint8), w.astype(np.float32)


def rigidify(bind):
    """Tira escala da parte de rotação dos ossos (mantém a translação)."""
    out = bind.copy()
    for b in out:
        for c in range(3):
            b[:3, c] /= np.linalg.norm(b[:3, c])
    return out


def write_skm(path, pos, nrm, col, joints4, weights4, tris, names, parents, bind_world):
    """bind_world: (J,4,4) matrizes linha-maior (joint -> mundo no bind). Salva em coluna-maior."""
    bind_world = rigidify(bind_world)
    n = len(pos)
    idx32 = n > 65535
    sections = {}
    blobs = []
    off = 0

    def add(name, arr):
        nonlocal off
        b = np.ascontiguousarray(arr).tobytes()
        pad = (-len(b)) % 4
        sections[name] = [off, len(b)]
        blobs.append(b + b'\0' * pad)
        off += len(b) + pad

    add('pos', pos.astype('<f4'))
    add('nrm', nrm.astype('<f4'))
    add('col', np.clip(np.round(col * 255), 0, 255).astype('u1').reshape(n, -1)[:, :4] if col.shape[1] == 4
        else np.concatenate([np.clip(np.round(col * 255), 0, 255).astype('u1'), np.full((n, 1), 255, 'u1')], axis=1))
    add('jnt', joints4.astype('u1'))
    add('wgt', weights4.astype('<f4'))
    add('idx', tris.reshape(-1).astype('<u4' if idx32 else '<u2'))
    add('bind', np.transpose(bind_world, (0, 2, 1)).astype('<f4'))
    meta = {
        'vertexCount': n,
        'indexCount': int(tris.size),
        'idx32': idx32,
        'joints': [{'n': nm, 'p': int(p)} for nm, p in zip(names, parents)],
        'sections': sections,
    }
    j = json.dumps(meta).encode()
    j += b' ' * ((-len(j)) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<I', len(j)))
        f.write(j)
        for b in blobs:
            f.write(b)
    return 4 + len(j) + off
