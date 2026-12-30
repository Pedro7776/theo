/** Poses e golpes. Tempos em segundos. As poses são relativas ao esqueleto parado (braços para baixo). */
import { mkPose, lerpPose, POSE_LEN } from './rigs';
import type { Pose, PosePartial } from './rigs';

export interface Frame { t: number; pose: Pose }
export interface Move {
  name: string;
  total: number;
  /** instante em que o golpe acerta / o projétil sai (s). */
  hitAt: number;
  reach: number;     // alcance a partir do centro do atacante (unidades do mundo)
  damage: number;
  stun: number;      // tempo de atordoamento do alvo
  knock: number;     // empurrão no alvo
  frames: Frame[];
  projectile?: 'field' | 'orb';
  cost?: number;
}

const F = (t: number, p: PosePartial): Frame => ({ t, pose: mkPose(p) });
const smooth = (x: number) => x * x * (3 - 2 * x);

/** Amostra um golpe no instante t (segundos). */
export function sampleMove(m: Move, t: number, out: Pose): Pose {
  const fr = m.frames;
  if (t <= fr[0].t) { out.splice(0, POSE_LEN, ...fr[0].pose); return out; }
  for (let i = 1; i < fr.length; i++) {
    if (t <= fr[i].t) {
      const a = fr[i - 1], b = fr[i];
      return lerpPose(a.pose, b.pose, smooth((t - a.t) / (b.t - a.t)), out);
    }
  }
  out.splice(0, POSE_LEN, ...fr[fr.length - 1].pose);
  return out;
}

/* ------------------------------ poses base ------------------------------ */

const GUARD_ARMS: PosePartial = {
  shF: [-40, 0, 12], elF: [-100, 0, 0],
  shB: [-30, 0, 12], elB: [-105, 0, 0],
};
export const STANCE: Pose = mkPose({
  spine: [12, 0, 0], head: [-10, 0, 0],
  ...GUARD_ARMS,
  hipF: [-22, 0, 4], kneeF: [38, 0, 0], ankF: [-16, 0, 0],
  hipB: [16, 0, 6], kneeB: [32, 0, 0], ankB: [-14, 0, 0],
});

export const STANCE_BIG: Pose = mkPose({ // Sachiel: pernas mais retas, braços soltos e levemente erguidos
  spine: [14, 0, 0], head: [-14, 0, 0],
  shF: [-18, 0, 14], elF: [-24, 0, 0], shB: [-14, 0, 14], elB: [-22, 0, 0],
  hipF: [-12, 0, 3], kneeF: [22, 0, 0], ankF: [-10, 0, 0],
  hipB: [10, 0, 4], kneeB: [20, 0, 0], ankB: [-10, 0, 0],
});

export function walkPose(base: Pose, phase: number, amp: number, out: Pose): Pose {
  out.splice(0, POSE_LEN, ...base);
  const s = Math.sin(phase), c = Math.cos(phase);
  const idx = (k: number) => k * 3;
  // hipF=7, kneeF=8, hipB=10, kneeB=11 (ordem de ROLE_KEYS)
  out[idx(7)] += -s * 26 * amp;
  out[idx(8)] += Math.max(0, -c) * 28 * amp;
  out[idx(10)] += s * 26 * amp;
  out[idx(11)] += Math.max(0, c) * 28 * amp;
  out[idx(3)] += s * 8 * amp;
  out[idx(5)] += -s * 8 * amp;
  out[POSE_LEN - 2] += Math.abs(c) * 0.012 * amp;
  return out;
}

export const BLOCK: Pose = mkPose({
  spine: [22, 0, 0], head: [-6, 0, 0],
  shF: [-85, 0, -22], elF: [-125, 0, 0],
  shB: [-78, 0, -26], elB: [-128, 0, 0],
  hipF: [-26, 0, 4], kneeF: [50, 0, 0], ankF: [-20, 0, 0],
  hipB: [18, 0, 6], kneeB: [44, 0, 0], ankB: [-18, 0, 0],
  shift: -0.01,
});

export const HIT: Pose = mkPose({
  pelvis: [0, 0, 0], spine: [-24, 0, 0], head: [22, 0, 0],
  shF: [18, 0, 30], elF: [-30, 0, 0], shB: [14, 0, 30], elB: [-26, 0, 0],
  hipF: [-8, 0, 4], kneeF: [28, 0, 0], ankF: [-8, 0, 0],
  hipB: [12, 0, 6], kneeB: [34, 0, 0], ankB: [-8, 0, 0],
  shift: -0.04,
});

export const KO: Pose = mkPose({
  pelvis: [-88, 0, 0], spine: [-6, 0, 0], head: [10, 0, 0],
  shF: [6, 0, 40], elF: [-20, 0, 0], shB: [6, 0, 40], elB: [-20, 0, 0],
  hipF: [-6, 0, 8], kneeF: [14, 0, 0], hipB: [4, 0, 8], kneeB: [10, 0, 0],
});

export const WIN: Pose = mkPose({
  spine: [-6, 0, 0], head: [-18, 0, 0],
  shF: [-175, 0, 18], elF: [-10, 0, 0], shB: [-170, 0, 18], elB: [-12, 0, 0],
  hipF: [-10, 0, 6], kneeF: [16, 0, 0], hipB: [8, 0, 6], kneeB: [14, 0, 0],
});

/* ------------------------------- Eva-01 ------------------------------- */

const evaStance: PosePartial = {
  spine: [12, 0, 0], head: [-10, 0, 0], ...GUARD_ARMS,
  hipF: [-22, 0, 4], kneeF: [38, 0, 0], ankF: [-16, 0, 0],
  hipB: [16, 0, 6], kneeB: [32, 0, 0], ankB: [-14, 0, 0],
};

export const EVA_MOVES: Record<string, Move> = {
  punch: {
    name: 'Soco', total: 0.46, hitAt: 0.2, reach: 2.1, damage: 7, stun: 0.2, knock: 0.28,
    frames: [
      F(0, evaStance),
      F(0.12, { ...evaStance, shF: [22, 0, 8], elF: [-135, 0, 0], spine: [10, -22, 0], shift: -0.05 }),
      F(0.2, { ...evaStance, shF: [-92, 0, 4], elF: [-4, 0, 0], spine: [16, 30, 0], shift: 0.11,
        hipF: [-34, 0, 4], kneeF: [48, 0, 0], head: [-14, -10, 0] }),
      F(0.3, { ...evaStance, shF: [-88, 0, 4], elF: [-8, 0, 0], spine: [16, 26, 0], shift: 0.1,
        hipF: [-34, 0, 4], kneeF: [48, 0, 0] }),
      F(0.46, evaStance),
    ],
  },
  kick: {
    name: 'Chute', total: 0.7, hitAt: 0.32, reach: 2.5, damage: 13, stun: 0.38, knock: 0.7,
    frames: [
      F(0, evaStance),
      F(0.16, { ...evaStance, hipF: [8, 0, 4], kneeF: [78, 0, 0], ankF: [10, 0, 0], spine: [-6, 0, 0],
        shF: [-30, 0, 30], shB: [-26, 0, 30], elF: [-60, 0, 0], elB: [-60, 0, 0], hop: 0.0 }),
      F(0.32, { ...evaStance, hipF: [-92, 0, 4], kneeF: [4, 0, 0], ankF: [-24, 0, 0], spine: [-16, 0, 0],
        shF: [-30, 0, 40], shB: [-20, 0, 40], elF: [-30, 0, 0], elB: [-30, 0, 0],
        hipB: [10, 0, 6], kneeB: [30, 0, 0], shift: 0.06 }),
      F(0.46, { ...evaStance, hipF: [-86, 0, 4], kneeF: [6, 0, 0], spine: [-14, 0, 0], shift: 0.05,
        shF: [-30, 0, 40], shB: [-20, 0, 40] }),
      F(0.7, evaStance),
    ],
  },
  special: {
    name: 'Campo AT', total: 0.95, hitAt: 0.42, reach: 0, damage: 18, stun: 0.5, knock: 0.9, projectile: 'field', cost: 50,
    frames: [
      F(0, evaStance),
      F(0.22, { ...evaStance, shF: [-70, 0, 36], elF: [-30, 0, 0], shB: [-70, 0, 36], elB: [-30, 0, 0], spine: [-4, 0, 0] }),
      F(0.42, { ...evaStance, shF: [-98, 0, 8], elF: [0, 0, 0], shB: [-98, 0, 8], elB: [0, 0, 0], spine: [18, 0, 0],
        head: [-18, 0, 0], shift: 0.08 }),
      F(0.7, { ...evaStance, shF: [-98, 0, 8], elF: [0, 0, 0], shB: [-98, 0, 8], elB: [0, 0, 0], spine: [18, 0, 0],
        head: [-18, 0, 0], shift: 0.08 }),
      F(0.95, evaStance),
    ],
  },
};

/* ------------------------------- Sachiel ------------------------------- */

const sStance: PosePartial = {
  spine: [14, 0, 0], head: [-14, 0, 0],
  shF: [-18, 0, 14], elF: [-24, 0, 0], shB: [-14, 0, 14], elB: [-22, 0, 0],
  hipF: [-12, 0, 3], kneeF: [22, 0, 0], ankF: [-10, 0, 0],
  hipB: [10, 0, 4], kneeB: [20, 0, 0], ankB: [-10, 0, 0],
};

export const SACHIEL_MOVES: Record<string, Move> = {
  slam: {
    name: 'Pancada', total: 1.15, hitAt: 0.62, reach: 3.3, damage: 11, stun: 0.3, knock: 0.7,
    frames: [
      F(0, sStance),
      F(0.4, { ...sStance, shF: [-165, 0, 8], elF: [-18, 0, 0], spine: [-10, 0, 0], head: [-6, 0, 0], shift: -0.06 }),
      F(0.62, { ...sStance, shF: [-32, 0, 4], elF: [-8, 0, 0], spine: [40, -16, 0], head: [-26, 0, 0], shift: 0.13,
        hipF: [-30, 0, 3], kneeF: [36, 0, 0] }),
      F(0.8, { ...sStance, shF: [-28, 0, 4], elF: [-6, 0, 0], spine: [38, -14, 0], head: [-26, 0, 0], shift: 0.12,
        hipF: [-30, 0, 3], kneeF: [36, 0, 0] }),
      F(1.15, sStance),
    ],
  },
  thrust: {
    name: 'Estaca', total: 1.0, hitAt: 0.52, reach: 4.0, damage: 14, stun: 0.34, knock: 0.9,
    frames: [
      F(0, sStance),
      F(0.34, { ...sStance, shF: [34, 0, 8], elF: [-70, 0, 0], shB: [30, 0, 8], elB: [-70, 0, 0], spine: [-6, 0, 0], shift: -0.08 }),
      F(0.52, { ...sStance, shF: [-92, 0, 4], elF: [-2, 0, 0], shB: [-92, 0, 4], elB: [-2, 0, 0], spine: [34, 0, 0],
        head: [-24, 0, 0], shift: 0.2, hipF: [-36, 0, 3], kneeF: [46, 0, 0] }),
      F(0.7, { ...sStance, shF: [-90, 0, 4], elF: [-2, 0, 0], shB: [-90, 0, 4], elB: [-2, 0, 0], spine: [32, 0, 0],
        head: [-24, 0, 0], shift: 0.18, hipF: [-36, 0, 3], kneeF: [46, 0, 0] }),
      F(1.0, sStance),
    ],
  },
  beam: {
    name: 'Raio', total: 1.6, hitAt: 0.95, reach: 0, damage: 13, stun: 0.3, knock: 0.6, projectile: 'orb',
    frames: [
      F(0, sStance),
      F(0.5, { ...sStance, shF: [-150, 0, 50], elF: [-10, 0, 0], shB: [-150, 0, 50], elB: [-10, 0, 0], spine: [-14, 0, 0], head: [-4, 0, 0] }),
      F(0.95, { ...sStance, shF: [-150, 0, 60], elF: [-10, 0, 0], shB: [-150, 0, 60], elB: [-10, 0, 0], spine: [-20, 0, 0], head: [8, 0, 0] }),
      F(1.2, { ...sStance, shF: [-150, 0, 60], elF: [-10, 0, 0], shB: [-150, 0, 60], elB: [-10, 0, 0], spine: [-20, 0, 0], head: [8, 0, 0] }),
      F(1.6, sStance),
    ],
  },
};
