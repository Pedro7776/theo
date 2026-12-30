/**
 * skm.ts — personagens com esqueleto: leitor do formato .skm (ver tools/skm.py),
 * posição dos ossos e skinning por CPU.
 *
 * Convenção: no bind o personagem olha para +Z, Y para cima, +X é a ESQUERDA dele.
 * As rotações dos ossos são dadas em graus, em torno de eixos do MUNDO (alinhados ao bind),
 * o que torna as mesmas poses reutilizáveis nos dois esqueletos.
 */
import type { MeshData } from './glb';

export interface SkinnedData {
  vertexCount: number;
  bindPositions: Float32Array;
  bindNormals: Float32Array;
  colors: Uint8Array;
  joints: Uint8Array;
  weights: Float32Array;
  indices: Uint16Array | Uint32Array;
  names: string[];
  parents: Int16Array;
  bindWorld: Float32Array[]; // mat4 (coluna-maior) por osso
}

/* ---------------------------- mat4 mínimo ---------------------------- */
const mul = (a: Float32Array, b: Float32Array, o: Float32Array): Float32Array => {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    o[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return o;
};

/** Inversa de uma matriz rígida (rotação + translação, sem escala). */
const invRigid = (m: Float32Array): Float32Array => {
  const o = new Float32Array(16);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  o[15] = 1;
  return o;
};

/** Rotação (graus) X depois Y depois Z em torno dos eixos do mundo: R = Rz * Ry * Rx. */
const rotXYZ = (rx: number, ry: number, rz: number, o: Float32Array): Float32Array => {
  const d = Math.PI / 180;
  const cx = Math.cos(rx * d), sx = Math.sin(rx * d);
  const cy = Math.cos(ry * d), sy = Math.sin(ry * d);
  const cz = Math.cos(rz * d), sz = Math.sin(rz * d);
  // linha-maior R = Rz*Ry*Rx
  const r00 = cz * cy, r01 = cz * sy * sx - sz * cx, r02 = cz * sy * cx + sz * sx;
  const r10 = sz * cy, r11 = sz * sy * sx + cz * cx, r12 = sz * sy * cx - cz * sx;
  const r20 = -sy, r21 = cy * sx, r22 = cy * cx;
  o.fill(0);
  o[0] = r00; o[4] = r01; o[8] = r02;
  o[1] = r10; o[5] = r11; o[9] = r12;
  o[2] = r20; o[6] = r21; o[10] = r22;
  o[15] = 1;
  return o;
};

export async function loadSkm(url: string): Promise<SkinnedData> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Falha ao baixar ${url} (${r.status})`);
  const buf = await r.arrayBuffer();
  const dv = new DataView(buf);
  const jl = dv.getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl))) as {
    vertexCount: number;
    indexCount: number;
    idx32: boolean;
    joints: { n: string; p: number }[];
    sections: Record<string, [number, number]>;
  };
  const base = 4 + jl;
  const sec = (k: string): [number, number] => meta.sections[k];
  const f32 = (k: string) => new Float32Array(buf.slice(base + sec(k)[0], base + sec(k)[0] + sec(k)[1]));
  const u8 = (k: string) => new Uint8Array(buf.slice(base + sec(k)[0], base + sec(k)[0] + sec(k)[1]));
  const bindAll = f32('bind');
  const J = meta.joints.length;
  const bindWorld: Float32Array[] = [];
  for (let j = 0; j < J; j++) bindWorld.push(bindAll.slice(j * 16, j * 16 + 16));
  const idxBytes = buf.slice(base + sec('idx')[0], base + sec('idx')[0] + sec('idx')[1]);
  return {
    vertexCount: meta.vertexCount,
    bindPositions: f32('pos'),
    bindNormals: f32('nrm'),
    colors: u8('col'),
    joints: u8('jnt'),
    weights: f32('wgt'),
    indices: meta.idx32 ? new Uint32Array(idxBytes) : new Uint16Array(idxBytes),
    names: meta.joints.map((j) => j.n),
    parents: Int16Array.from(meta.joints.map((j) => j.p)),
    bindWorld,
  };
}

/* ------------------------------ personagem ------------------------------ */

export type Rot = [number, number, number];

export class SkinnedRig {
  readonly data: SkinnedData;
  readonly J: number;
  private invBind: Float32Array[] = [];
  private bindRot: Float32Array[] = []; // rotação 3x3 do bind em mat4
  private bindRotInv: Float32Array[] = [];
  private localBind: Float32Array[] = [];
  private pose: Float32Array[] = [];
  private skin: Float32Array[] = [];
  private tmp = new Float32Array(16);
  private tmp2 = new Float32Array(16);
  private tmp3 = new Float32Array(16);
  /** rotações atuais (graus, mundo) e deslocamento do osso raiz. */
  rot: Rot[];
  offset: [number, number, number] = [0, 0, 0];
  readonly index = new Map<string, number>();
  readonly outPos: Float32Array;
  readonly outNrm: Float32Array;

  constructor(data: SkinnedData) {
    this.data = data;
    this.J = data.names.length;
    this.rot = data.names.map(() => [0, 0, 0] as Rot);
    data.names.forEach((n, i) => this.index.set(n, i));
    for (let j = 0; j < this.J; j++) {
      this.invBind.push(invRigid(data.bindWorld[j]));
      const br = new Float32Array(16);
      br.set(data.bindWorld[j]);
      br[12] = br[13] = br[14] = 0;
      this.bindRot.push(br);
      this.bindRotInv.push(invRigid(br));
      const p = data.parents[j];
      this.localBind.push(p >= 0 ? mul(invRigid(data.bindWorld[p]), data.bindWorld[j], new Float32Array(16)) : data.bindWorld[j].slice());
      this.pose.push(new Float32Array(16));
      this.skin.push(new Float32Array(16));
    }
    this.outPos = new Float32Array(data.bindPositions.length);
    this.outNrm = new Float32Array(data.bindNormals.length);
  }

  id(name: string): number {
    const i = this.index.get(name);
    if (i === undefined) throw new Error(`osso não encontrado: ${name}`);
    return i;
  }

  resetPose(): void {
    for (const r of this.rot) { r[0] = r[1] = r[2] = 0; }
    this.offset = [0, 0, 0];
  }

  /** Calcula as matrizes de pele a partir de this.rot. */
  updatePose(rootJoint = 0): void {
    const { tmp, tmp2, tmp3 } = this;
    for (let j = 0; j < this.J; j++) {
      const r = this.rot[j];
      let local = this.localBind[j];
      if (r[0] !== 0 || r[1] !== 0 || r[2] !== 0) {
        // C = B^-1 * R * B   (rotação do mundo expressa no referencial do osso)
        rotXYZ(r[0], r[1], r[2], tmp);
        mul(tmp, this.bindRot[j], tmp2);
        mul(this.bindRotInv[j], tmp2, tmp3);
        local = mul(this.localBind[j], tmp3, new Float32Array(16));
      }
      const p = this.data.parents[j];
      if (p >= 0) mul(this.pose[p], local, this.pose[j]);
      else this.pose[j].set(local);
      if (j === rootJoint) {
        this.pose[j][12] += this.offset[0];
        this.pose[j][13] += this.offset[1];
        this.pose[j][14] += this.offset[2];
      }
      mul(this.pose[j], this.invBind[j], this.skin[j]);
    }
  }

  /** Posição do mundo (espaço do modelo) de um osso na pose atual. */
  jointPos(j: number): [number, number, number] {
    const m = this.pose[j];
    return [m[12], m[13], m[14]];
  }

  /** Skinning por CPU. */
  skinMesh(): void {
    const d = this.data;
    const S = this.skin;
    const bp = d.bindPositions, bn = d.bindNormals, jt = d.joints, wt = d.weights;
    const op = this.outPos, on = this.outNrm;
    for (let v = 0; v < d.vertexCount; v++) {
      const px = bp[v * 3], py = bp[v * 3 + 1], pz = bp[v * 3 + 2];
      const nx = bn[v * 3], ny = bn[v * 3 + 1], nz = bn[v * 3 + 2];
      let ox = 0, oy = 0, oz = 0, mx = 0, my = 0, mz = 0;
      for (let k = 0; k < 4; k++) {
        const w = wt[v * 4 + k];
        if (w === 0) continue;
        const m = S[jt[v * 4 + k]];
        ox += w * (m[0] * px + m[4] * py + m[8] * pz + m[12]);
        oy += w * (m[1] * px + m[5] * py + m[9] * pz + m[13]);
        oz += w * (m[2] * px + m[6] * py + m[10] * pz + m[14]);
        mx += w * (m[0] * nx + m[4] * ny + m[8] * nz);
        my += w * (m[1] * nx + m[5] * ny + m[9] * nz);
        mz += w * (m[2] * nx + m[6] * ny + m[10] * nz);
      }
      op[v * 3] = ox; op[v * 3 + 1] = oy; op[v * 3 + 2] = oz;
      const l = Math.hypot(mx, my, mz) || 1;
      on[v * 3] = mx / l; on[v * 3 + 1] = my / l; on[v * 3 + 2] = mz / l;
    }
  }

  /** Dados prontos para Renderer3D.createMesh (buffers de posição/normal são dinâmicos). */
  toMeshData(): MeshData {
    return {
      positions: this.outPos,
      normals: this.outNrm,
      uvs: null,
      colors: this.data.colors,
      indices: this.data.indices,
      min: [0, 0, 0],
      max: [0, 0, 0],
      image: null,
      doubleSided: true,
    };
  }
}
