import type { MeshData } from './glb';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * A Asuka vem em T-pose (sem esqueleto). Aqui "baixamos" os braços direto nos vértices:
 * cada vértice do braço gira em torno do ombro, com peso suave (como uma skin simples).
 * Os eixos são os do GLB convertido: Y = altura, Z = envergadura dos braços.
 */
export function lowerArms(d: MeshData, degrees = 87): void {
  const SHOULDER_Y = 0.29;
  const SHOULDER_Z = 0.13;
  const phi = (degrees * Math.PI) / 180;
  const p = d.positions;
  const n = d.normals;
  for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1];
    const z = p[i + 2];
    const az = Math.abs(z);
    const w = smooth(0.11, 0.17, az) * smooth(0.18, 0.23, y) * (1 - smooth(0.335, 0.37, y));
    if (w <= 0) continue;
    const s = z < 0 ? -1 : 1;
    const a = w * phi;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const dz = az - SHOULDER_Z;
    const dy = y - SHOULDER_Y;
    p[i + 2] = s * (SHOULDER_Z + dz * c + dy * sn);
    p[i + 1] = SHOULDER_Y - dz * sn + dy * c;
    const nz = n[i + 2] * s;
    const ny = n[i + 1];
    n[i + 2] = s * (nz * c + ny * sn);
    n[i + 1] = -nz * sn + ny * c;
  }
  // recalcula a caixa envolvente
  const mn: [number, number, number] = [Infinity, Infinity, Infinity];
  const mx: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (p[i + k] < mn[k]) mn[k] = p[i + k];
      if (p[i + k] > mx[k]) mx[k] = p[i + k];
    }
  }
  d.min = mn;
  d.max = mx;
}
