/**
 * rigs.ts — poses por "papéis" (pelve, coluna, braços, pernas) que valem para os dois esqueletos.
 * Rotações em graus em torno dos eixos do mundo do bind (personagem olha para +Z; +X = esquerda dele).
 *  - braço/perna: X negativo leva para a frente, X positivo para trás.
 *  - cotovelo: X negativo dobra para a frente.
 *  - joelho: X positivo dobra (canela vai para trás).
 *  - coluna: X positivo inclina para a frente; Y gira o tronco.
 *  "F" = lado mais perto da câmera (o braço/perna da frente), "B" = o outro.
 */
import { SkinnedRig } from '../utils/skm';
import type { Rot } from '../utils/skm';

export const ROLE_KEYS = [
  'pelvis', 'spine', 'head', 'shF', 'elF', 'shB', 'elB', 'hipF', 'kneeF', 'ankF', 'hipB', 'kneeB', 'ankB',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** Pose achatada: 3 números por papel + hop (y) + shift (z). */
export const POSE_LEN = ROLE_KEYS.length * 3 + 2;
export type Pose = number[];

export interface PosePartial extends Partial<Record<RoleKey, Rot>> {
  hop?: number;
  shift?: number;
}

export const mkPose = (p: PosePartial = {}): Pose => {
  const o = new Array<number>(POSE_LEN).fill(0);
  ROLE_KEYS.forEach((k, i) => {
    const r = p[k];
    if (r) { o[i * 3] = r[0]; o[i * 3 + 1] = r[1]; o[i * 3 + 2] = r[2]; }
  });
  o[POSE_LEN - 2] = p.hop ?? 0;
  o[POSE_LEN - 1] = p.shift ?? 0;
  return o;
};

export const lerpPose = (a: Pose, b: Pose, t: number, out: Pose): Pose => {
  for (let i = 0; i < POSE_LEN; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
};

interface Names {
  pelvis: string;
  spine: string[];
  head: string;
  /** [ombro, cotovelo, lado(-1 direita/+1 esquerda)] por lado */
  armL: [string, string]; armR: [string, string];
  legL: [string, string, string]; legR: [string, string, string];
  /** lado do braço/perna que fica perto da câmera */
  frontIsRight: boolean;
}

export const EVA_NAMES: Names = {
  pelvis: 'Bone',
  spine: ['Bone.001', 'Bone.002', 'Bone.003'],
  head: 'Bone.004',
  armL: ['Bone.009.L', 'Bone.010.L'], armR: ['Bone.009.R', 'Bone.010.R'],
  legL: ['Bone.011.L', 'Bone.012.L', 'Bone.013.L'], legR: ['Bone.011.R', 'Bone.012.R', 'Bone.013.R'],
  frontIsRight: true, // Eva olha para +X: o lado direito dela fica para a câmera
};

export const SACHIEL_NAMES: Names = {
  pelvis: 'controllo_01',
  spine: ['schiena_02', 'schiena.001_03', 'schiena.002_04', 'schiena.003_05'],
  head: 'collo_019',
  armL: ['braccio.l_022', 'avambraccio.l_023'], armR: ['braccio.r_08', 'avambraccio.r_09'],
  legL: ['coscia.l_039', 'gamba.l_040', 'piede.l_041'], legR: ['coscia.r_034', 'gamba.r_035', 'piede.r_036'],
  frontIsRight: false, // Sachiel olha para -X: o lado esquerdo dele fica para a câmera
};

export class RigMap {
  readonly rig: SkinnedRig;
  private ids: {
    pelvis: number; spine: number[]; head: number;
    shF: number; elF: number; shB: number; elB: number;
    hipF: number; kneeF: number; ankF: number; hipB: number; kneeB: number; ankB: number;
    fSide: number; bSide: number; footF: number; footB: number;
  };
  /** altura do pé mais baixo no bind (para "encostar" no chão). */
  private restFoot = 0;
  /** sinal que transforma "girar para o lado F" em rotação Y real. */
  readonly twist: number;

  constructor(rig: SkinnedRig, n: Names) {
    this.rig = rig;
    const id = (s: string) => rig.id(s);
    const fr = n.frontIsRight;
    const armF = fr ? n.armR : n.armL, armB = fr ? n.armL : n.armR;
    const legF = fr ? n.legR : n.legL, legB = fr ? n.legL : n.legR;
    this.ids = {
      pelvis: id(n.pelvis), spine: n.spine.map(id), head: id(n.head),
      shF: id(armF[0]), elF: id(armF[1]), shB: id(armB[0]), elB: id(armB[1]),
      hipF: id(legF[0]), kneeF: id(legF[1]), ankF: id(legF[2]),
      hipB: id(legB[0]), kneeB: id(legB[1]), ankB: id(legB[2]),
      fSide: fr ? -1 : 1, bSide: fr ? 1 : -1,
      footF: id(legF[2]), footB: id(legB[2]),
    };
    this.twist = fr ? 1 : -1;
    rig.resetPose();
    rig.updatePose();
    this.restFoot = Math.min(rig.jointPos(this.ids.footF)[1], rig.jointPos(this.ids.footB)[1]);
  }

  /** Aplica a pose, encosta o pé mais baixo no chão e calcula o skinning. */
  apply(p: Pose): void {
    const rig = this.rig;
    const I = this.ids;
    const g = (k: number): Rot => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2]];
    const set = (j: number, r: Rot, zSide = 0, ySign = 1) => {
      rig.rot[j] = [r[0], r[1] * ySign, r[2] * zSide];
    };
    const K = (name: RoleKey) => ROLE_KEYS.indexOf(name);
    rig.resetPose();
    // pelve muito inclinada = queda: o corpo todo gira em torno dos pés (osso raiz) e não encosta o pé no chão
    const pel = g(K('pelvis'));
    const falling = pel[0] < -30;
    if (falling) rig.rot[0] = [pel[0], 0, 0];
    else { set(I.pelvis, pel, 0, this.twist); rig.rot[I.pelvis][2] = pel[2]; }
    const sp = g(K('spine'));
    const per: Rot = [sp[0] / I.spine.length, (sp[1] * this.twist) / I.spine.length, sp[2] / I.spine.length];
    I.spine.forEach((j) => { rig.rot[j] = [per[0], per[1], per[2]]; });
    set(I.head, g(K('head')), 0, this.twist);
    // Z dos membros = abertura para fora (positivo afasta do corpo)
    set(I.shF, g(K('shF')), I.fSide); set(I.elF, g(K('elF')), I.fSide);
    set(I.shB, g(K('shB')), I.bSide); set(I.elB, g(K('elB')), I.bSide);
    set(I.hipF, g(K('hipF')), I.fSide); set(I.kneeF, g(K('kneeF')), I.fSide); set(I.ankF, g(K('ankF')), I.fSide);
    set(I.hipB, g(K('hipB')), I.bSide); set(I.kneeB, g(K('kneeB')), I.bSide); set(I.ankB, g(K('ankB')), I.bSide);
    const hop = p[POSE_LEN - 2], shift = p[POSE_LEN - 1];
    rig.offset = [0, 0, shift];
    rig.updatePose();
    // chão: o pé mais baixo encosta em y = 0 (ignora quando está pulando)
    const low = Math.min(rig.jointPos(I.footF)[1], rig.jointPos(I.footB)[1]) - this.restFoot;
    rig.offset = [0, (falling ? 0 : -low) + hop, shift];
    rig.updatePose();
    rig.skinMesh();
  }

  /** Posição (espaço do modelo) do pulso/mão da frente, para efeitos. */
  frontHand(): [number, number, number] {
    return this.rig.jointPos(this.ids.elF);
  }
  chest(): [number, number, number] {
    return this.rig.jointPos(this.ids.spine[this.ids.spine.length - 1]);
  }
  frontFoot(): [number, number, number] {
    return this.rig.jointPos(this.ids.footF);
  }
}
