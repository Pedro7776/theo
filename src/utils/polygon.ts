/** Geometria 2D usada no corte da maçã (polígonos convexos + corte por reta). */

export interface Vec {
  x: number;
  y: number;
}

/** Lado do ponto p em relação à reta que passa por `a` com direção unitária `d` (>0 = lado de n=(-d.y, d.x)). */
export function sideOf(p: Vec, a: Vec, d: Vec): number {
  return d.x * (p.y - a.y) - d.y * (p.x - a.x);
}

/** Sutherland–Hodgman contra um semiplano da reta (a, d). */
export function clipHalfPlane(poly: Vec[], a: Vec, d: Vec, keepPositive: boolean): Vec[] {
  const out: Vec[] = [];
  const n = poly.length;
  if (n < 3) return out;
  const sgn = keepPositive ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const cur = poly[i];
    const prev = poly[(i + n - 1) % n];
    const sc = sgn * sideOf(cur, a, d);
    const sp = sgn * sideOf(prev, a, d);
    if (sc >= 0) {
      if (sp < 0) out.push(intersect(prev, cur, sp, sc));
      out.push(cur);
    } else if (sp >= 0) {
      out.push(intersect(prev, cur, sp, sc));
    }
  }
  return out;
}

function intersect(p: Vec, q: Vec, sp: number, sq: number): Vec {
  const t = sp / (sp - sq);
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

export function polygonArea(poly: Vec[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Divide um polígono pela reta (a, d). Retorna [ladoPositivo, ladoNegativo] ou null se a reta não o atravessa. */
export function splitPolygon(poly: Vec[], a: Vec, d: Vec, minArea = 6): [Vec[], Vec[]] | null {
  const pos = clipHalfPlane(poly, a, d, true);
  const neg = clipHalfPlane(poly, a, d, false);
  if (pos.length < 3 || neg.length < 3) return null;
  if (polygonArea(pos) < minArea || polygonArea(neg) < minArea) return null;
  return [pos, neg];
}

export function rectPolygon(x: number, y: number, w: number, h: number): Vec[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}
