/** Cenário da luta (cidade ao entardecer) e texturas de efeitos, tudo gerado por código. */
import type { MeshData } from '../utils/glb';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fachada de prédio com janelas acesas (repete). */
export function windowsCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  if (!g) return c;
  const r = rng(7);
  g.fillStyle = '#5b5f74';
  g.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 8; x++) {
      const lit = r() < 0.38;
      g.fillStyle = lit ? (r() < 0.7 ? '#ffd88a' : '#9fd6ff') : '#242838';
      g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9);
    }
  }
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < 16; y++) g.fillRect(0, y * 16 + 14, 128, 2);
  return c;
}

function radial(size: number, stops: [number, string][]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, col]) => gr.addColorStop(o, col));
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

/** Octógono laranja do Campo AT. */
export function fieldCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (!g) return c;
  const poly = (rad: number) => {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i + Math.PI / 8;
      const x = 128 + Math.cos(a) * rad, y = 128 + Math.sin(a) * rad;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
  };
  const grad = g.createRadialGradient(128, 128, 20, 128, 128, 120);
  grad.addColorStop(0, 'rgba(255,170,60,0.05)');
  grad.addColorStop(1, 'rgba(255,140,40,0.55)');
  poly(112); g.fillStyle = grad; g.fill();
  g.lineWidth = 8; g.strokeStyle = '#ffe2a0'; poly(112); g.stroke();
  g.lineWidth = 3; g.strokeStyle = '#ff9a2e'; poly(96); g.stroke();
  return c;
}

export const orbCanvas = () => radial(128, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,90,70,0.95)'], [0.6, 'rgba(255,30,30,0.35)'], [1, 'rgba(255,0,0,0)']]);
export const sparkCanvas = () => radial(128, [[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,220,120,0.85)'], [1, 'rgba(255,120,0,0)']]);
export const shieldCanvas = () => radial(128, [[0, 'rgba(120,200,255,0)'], [0.75, 'rgba(120,200,255,0.25)'], [0.92, 'rgba(200,240,255,0.9)'], [1, 'rgba(120,200,255,0)']]);

/* ------------------------------ cidade ------------------------------ */

export function buildCity(): MeshData {
  const r = rng(11);
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  let base = 0;
  const box = (cx: number, cz: number, w: number, h: number, d: number, tint: [number, number, number], roof = true) => {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const faces: { n: [number, number, number]; v: number[]; u: [number, number] }[] = [
      { n: [0, 0, 1], v: [x0, 0, z1, x1, 0, z1, x1, h, z1, x0, h, z1], u: [w, h] },
      { n: [0, 0, -1], v: [x1, 0, z0, x0, 0, z0, x0, h, z0, x1, h, z0], u: [w, h] },
      { n: [1, 0, 0], v: [x1, 0, z1, x1, 0, z0, x1, h, z0, x1, h, z1], u: [d, h] },
      { n: [-1, 0, 0], v: [x0, 0, z0, x0, 0, z1, x0, h, z1, x0, h, z0], u: [d, h] },
    ];
    if (roof) faces.push({ n: [0, 1, 0], v: [x0, h, z1, x1, h, z1, x1, h, z0, x0, h, z0], u: [0.001, 0.001] });
    for (const f of faces) {
      for (let k = 0; k < 4; k++) {
        pos.push(f.v[k * 3], f.v[k * 3 + 1], f.v[k * 3 + 2]);
        nrm.push(...f.n);
        const uu = [0, 1, 1, 0][k] * f.u[0] / 4, vv = [0, 0, 1, 1][k] * f.u[1] / 4;
        uv.push(uu, f.n[1] ? 0.02 : vv * 1.0 / 1);
        col.push(Math.round(tint[0] * 255), Math.round(tint[1] * 255), Math.round(tint[2] * 255), 255);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      base += 4;
    }
  };
  // fileiras de prédios atrás da arena (mais altos longe)
  for (let row = 0; row < 7; row++) {
    const z = -9 - row * 9;
    let x = -70;
    while (x < 70) {
      const w = 3 + r() * 5, d = 4 + r() * 4;
      const h = 5 + r() * (8 + row * 3.2);
      const t = 0.75 + r() * 0.35;
      box(x + w / 2, z - r() * 2, w, h, d, [t, t * 0.97, t * 1.05]);
      x += w + 0.6 + r() * 1.6;
    }
  }
  // dois prédios altos nas laterais, para enquadrar
  box(-14, -4, 5, 18, 5, [0.9, 0.9, 1]);
  box(15, -5, 6, 22, 6, [0.85, 0.88, 1]);
  // montanhas distantes (pirâmides baixas, cor chapada com o sinal alpha da textura ignorado)
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    uvs: new Float32Array(uv),
    colors: new Uint8Array(col),
    indices: new Uint16Array(idx),
    min: [0, 0, 0], max: [0, 0, 0],
    image: null,
    doubleSided: false,
  };
}

/** Montanhas ao fundo: pirâmides com cor por vértice. */
export function buildMountains(): MeshData {
  const r = rng(5);
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
  let base = 0;
  for (let i = 0; i < 9; i++) {
    const cx = -110 + i * 28 + r() * 10, z = -150 - r() * 20;
    const w = 40 + r() * 25, h = 22 + r() * 26;
    const pts: [number, number, number][] = [[cx - w, 0, z + w * 0.5], [cx + w, 0, z + w * 0.5], [cx + w, 0, z - w * 0.5], [cx - w, 0, z - w * 0.5]];
    const apex: [number, number, number] = [cx, h, z];
    for (let k = 0; k < 4; k++) {
      const a = pts[k], b = pts[(k + 1) % 4];
      pos.push(...a, ...b, ...apex);
      for (let q = 0; q < 3; q++) nrm.push(0, 0.6, 0.8);
      const shade = 0.22 + r() * 0.06;
      for (let q = 0; q < 3; q++) col.push(Math.round((shade * 0.8 + 0.18) * 255), Math.round(shade * 0.7 * 255 + 30), Math.round((shade + 0.3) * 255), 255);
      idx.push(base, base + 1, base + 2);
      base += 3;
    }
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    uvs: null,
    colors: new Uint8Array(col),
    indices: new Uint16Array(idx),
    min: [0, 0, 0], max: [0, 0, 0],
    image: null,
    doubleSided: true,
  };
}
