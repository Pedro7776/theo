import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent, MouseEvent as RMouseEvent } from 'react';
import { DOG_NAME } from '../config';
import { Renderer3D, mat4 } from '../utils/gl3d';
import type { GpuMesh, Vec3 } from '../utils/gl3d';
import { loadSkm, SkinnedRig } from '../utils/skm';
import { soundEngine } from '../utils/soundEngine';
import { RigMap, EVA_NAMES, SACHIEL_NAMES, POSE_LEN } from '../game/rigs';
import type { Pose } from '../game/rigs';
import {
  STANCE, STANCE_BIG, BLOCK, HIT, KO, WIN, EVA_MOVES, SACHIEL_MOVES, sampleMove, walkPose,
} from '../game/moves';
import type { Move } from '../game/moves';
import {
  buildCity, buildMountains, windowsCanvas, fieldCanvas, orbCanvas, sparkCanvas, shieldCanvas,
} from '../game/arena';

/* ------------------------------ parâmetros ------------------------------ */
const EVA_H = 3.4;
const SAC_H = 4.7;
const ARENA = 5.2;       // metade da largura da arena
const MIN_GAP = 1.5;     // distância mínima entre os centros
const EVA_SPEED = 3.3;
const SAC_SPEED = 2.2;
const EVA_HP = 120;
const SAC_HP = 170;
const ASSET = (p: string) => `${import.meta.env.BASE_URL ?? '/'}${p}`;

type Mode = 'idle' | 'attack' | 'hit' | 'ko' | 'win';
interface Fighter {
  id: 'eva' | 'sachiel';
  x: number; dir: 1 | -1; hp: number; maxHp: number; scale: number; half: number; speed: number;
  mode: Mode; move: Move | null; mt: number; fired: boolean; stun: number;
  blocking: boolean; moving: number; phase: number; flash: number; energy: number;
  pose: Pose; target: Pose; scratch: Pose; base: Pose;
  rm: RigMap; mesh: GpuMesh; yaw: number;
}
interface Proj { x: number; dir: 1 | -1; speed: number; dmg: number; kind: 'field' | 'orb'; owner: 'eva' | 'sachiel'; life: number; y: number; age: number; move: Move }
interface Fx { x: number; y: number; t: number; life: number; size: number }

interface Props { onExit: () => void }

export default function BattleScreen({ onExit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const evaBar = useRef<HTMLDivElement | null>(null);
  const sacBar = useRef<HTMLDivElement | null>(null);
  const enBar = useRef<HTMLDivElement | null>(null);
  const evaGhost = useRef<HTMLDivElement | null>(null);
  const sacGhost = useRef<HTMLDivElement | null>(null);
  const inp = useRef({ left: false, right: false, block: false });
  const queued = useRef<{ name: string; t: number } | null>(null);
  const resetRef = useRef<() => void>(() => undefined);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [banner, setBanner] = useState<string>('');
  const [result, setResult] = useState<'win' | 'lose' | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let raf = 0;
    let renderer: Renderer3D | null = null;
    const timers: number[] = [];

    const run = async () => {
      let r: Renderer3D;
      try { r = new Renderer3D(canvas); } catch (err) { console.warn('3D indisponível:', err); setStatus('error'); return; }
      renderer = r;
      let eva: Fighter, sac: Fighter;
      let cityMesh: GpuMesh, mountMesh: GpuMesh;
      let texWin: WebGLTexture, texField: WebGLTexture, texOrb: WebGLTexture, texSpark: WebGLTexture, texShield: WebGLTexture;
      try {
        const [ed, sd] = await Promise.all([loadSkm(ASSET('models/eva_battle.skm')), loadSkm(ASSET('models/sachiel.skm'))]);
        if (disposed) return;
        const mk = (id: 'eva' | 'sachiel', data: typeof ed): Fighter => {
          const rig = new SkinnedRig(data);
          const rm = new RigMap(rig, id === 'eva' ? EVA_NAMES : SACHIEL_NAMES);
          const mesh = r.createMesh(rig.toMeshData(), true);
          const base = (id === 'eva' ? STANCE : STANCE_BIG).slice();
          return {
            id, x: id === 'eva' ? -2.6 : 2.6, dir: id === 'eva' ? 1 : -1,
            hp: id === 'eva' ? EVA_HP : SAC_HP, maxHp: id === 'eva' ? EVA_HP : SAC_HP,
            scale: id === 'eva' ? EVA_H : SAC_H, half: id === 'eva' ? 0.55 : 0.7, speed: id === 'eva' ? EVA_SPEED : SAC_SPEED,
            mode: 'idle', move: null, mt: 0, fired: false, stun: 0, blocking: false, moving: 0, phase: 0, flash: 0,
            energy: id === 'eva' ? 60 : 0,
            pose: base.slice(), target: base.slice(), scratch: new Array<number>(POSE_LEN).fill(0), base,
            rm, mesh, yaw: id === 'eva' ? Math.PI / 2 : -Math.PI / 2,
          };
        };
        eva = mk('eva', ed);
        sac = mk('sachiel', sd);
        cityMesh = r.createMesh(buildCity());
        mountMesh = r.createMesh(buildMountains());
        texWin = r.createTexture(windowsCanvas(), false, true);
        texField = r.createTexture(fieldCanvas(), true);
        texOrb = r.createTexture(orbCanvas(), true);
        texSpark = r.createTexture(sparkCanvas(), true);
        texShield = r.createTexture(shieldCanvas(), true);
      } catch (err) {
        console.warn('Falha ao carregar a luta:', err);
        if (!disposed) setStatus('error');
        return;
      }

      const projs: Proj[] = [];
      const fxs: Fx[] = [];
      let shake = 0;
      let state: 'intro' | 'fight' | 'end' = 'intro';
      let introT = 0;
      let aiTimer = 1.2;
      let camX = 0, camDist = 26;
      let last = performance.now();

      const setBars = () => {
        const pe = Math.max(0, eva.hp / eva.maxHp), ps = Math.max(0, sac.hp / sac.maxHp);
        if (evaBar.current) evaBar.current.style.width = `${pe * 100}%`;
        if (sacBar.current) sacBar.current.style.width = `${ps * 100}%`;
        if (enBar.current) enBar.current.style.width = `${Math.max(0, Math.min(100, eva.energy))}%`;
      };
      let gE = 1, gS = 1;
      const ghosts = (dt: number) => {
        const pe = Math.max(0, eva.hp / eva.maxHp), ps = Math.max(0, sac.hp / sac.maxHp);
        gE = Math.max(pe, gE - dt * 0.35); gS = Math.max(ps, gS - dt * 0.35);
        if (evaGhost.current) evaGhost.current.style.width = `${gE * 100}%`;
        if (sacGhost.current) sacGhost.current.style.width = `${gS * 100}%`;
      };

      const reset = () => {
        for (const f of [eva, sac]) {
          f.hp = f.maxHp; f.mode = 'idle'; f.move = null; f.stun = 0; f.flash = 0; f.blocking = false; f.fired = false;
          f.pose = f.base.slice(); f.mt = 0;
        }
        eva.x = -2.6; sac.x = 2.6; eva.energy = 60;
        aiTimer = 1.4; state = 'intro'; introT = 0;
        setResult(null); setBanner('Preparar...');
        setBars();
      };
      resetRef.current = reset;
      reset();
      setStatus('ready');

      const clampX = (f: Fighter) => { f.x = Math.max(-ARENA, Math.min(ARENA, f.x)); };
      const separate = () => {
        const d = sac.x - eva.x;
        if (d < MIN_GAP) { const push = (MIN_GAP - d) / 2; eva.x -= push; sac.x += push; clampX(eva); clampX(sac); if (sac.x - eva.x < MIN_GAP) { if (eva.x <= -ARENA + 0.01) sac.x = eva.x + MIN_GAP; else eva.x = sac.x - MIN_GAP; } }
      };

      const startMove = (f: Fighter, m: Move) => { f.mode = 'attack'; f.move = m; f.mt = 0; f.fired = false; f.blocking = false; };
      const addFx = (x: number, y: number, size: number) => fxs.push({ x, y, t: 0, life: 0.28, size });

      const endGame = (winner: Fighter) => {
        state = 'end';
        const loser = winner === eva ? sac : eva;
        loser.mode = 'ko'; loser.move = null; winner.mode = 'win'; winner.move = null; winner.blocking = false;
        soundEngine.stopSnore();
        soundEngine.play(winner === eva ? 'petHappy' : 'bounce');
        timers.push(window.setTimeout(() => { if (!disposed) setResult(winner === eva ? 'win' : 'lose'); }, 1100));
      };

      const damage = (att: Fighter, def: Fighter, m: Move, hx: number) => {
        if (def.mode === 'ko' || def.mode === 'win' || state !== 'fight') return;
        const blocked = def.id === 'eva' && def.blocking && def.mode === 'idle';
        const dmg = blocked ? Math.max(1, Math.round(m.damage * 0.15)) : m.damage;
        def.hp -= dmg;
        def.flash = 0.18;
        def.x += att.dir * m.knock * (blocked ? 0.25 : 1);
        clampX(def);
        addFx(hx, def.scale * (blocked ? 0.5 : 0.55), blocked ? 1.1 : 1.8);
        shake = Math.max(shake, blocked ? 0.12 : Math.min(0.5, m.damage / 28));
        soundEngine.play(blocked ? 'bounce' : 'chop');
        if (att.id === 'eva') att.energy = Math.min(100, att.energy + (blocked ? 3 : 9));
        if (!blocked && (m.damage >= 10 || def.id === 'eva')) {
          def.mode = 'hit'; def.stun = m.stun; def.move = null; def.fired = false;
        }
        if (def.hp <= 0) { def.hp = 0; endGame(att); }
      };

      const projectileOf = (f: Fighter, m: Move) => {
        const orb = m.projectile === 'orb';
        projs.push({
          x: f.x + f.dir * (orb ? 1.2 : 1.5), dir: f.dir, speed: orb ? 6 : 9, dmg: m.damage, kind: m.projectile ?? 'field',
          owner: f.id, life: orb ? 1.6 : 0.9, y: f.scale * (orb ? 0.62 : 0.55), age: 0, move: m,
        });
      };

      const updateFighter = (f: Fighter, o: Fighter, dt: number) => {
        f.flash = Math.max(0, f.flash - dt);
        let moveDir = 0;
        if (f.mode === 'hit') { f.stun -= dt; if (f.stun <= 0) f.mode = 'idle'; }
        if (f.mode === 'attack' && f.move) {
          f.mt += dt;
          const m = f.move;
          if (!f.fired && f.mt >= m.hitAt) {
            f.fired = true;
            if (m.projectile) projectileOf(f, m);
            else {
              const dx = (o.x - f.x) * f.dir;
              if (dx > -0.2 && dx - o.half <= m.reach * (f.scale / 3.4 > 1.2 ? 1 : 1)) damage(f, o, m, f.x + f.dir * Math.min(dx, m.reach) * 0.9);
            }
          }
          if (f.mt >= m.total) { f.mode = 'idle'; f.move = null; }
        }
        if (f.mode === 'idle') {
          f.dir = o.x >= f.x ? 1 : -1;
          if (f.id === 'eva') {
            f.blocking = inp.current.block;
            if (!f.blocking) moveDir = (inp.current.right ? 1 : 0) - (inp.current.left ? 1 : 0);
          }
        }
        if (f.id === 'eva') f.energy = Math.min(100, f.energy + dt * 3.5);
        // andar
        if (moveDir !== 0 && f.mode === 'idle') {
          f.x += moveDir * f.speed * dt; clampX(f);
          const forward = moveDir === f.dir ? 1 : -1;
          f.phase += dt * 9 * forward;
          f.moving = Math.min(1, f.moving + dt * 8);
        } else f.moving = Math.max(0, f.moving - dt * 8);
        // pose alvo
        const idlePose = f.base;
        let k = 14;
        if (f.mode === 'attack' && f.move) { sampleMove(f.move, f.mt, f.target); k = 38; }
        else if (f.mode === 'hit') { f.target = HIT.slice(); k = 34; }
        else if (f.mode === 'ko') { f.target = KO.slice(); k = 5; }
        else if (f.mode === 'win') { f.target = WIN.slice(); k = 8; }
        else if (f.blocking) { f.target = BLOCK.slice(); k = 22; }
        else {
          walkPose(idlePose, f.phase, f.moving, f.target);
          const br = Math.sin(performance.now() / 380 + (f.id === 'eva' ? 0 : 1.7));
          f.target[0 * 3] += 0; f.target[POSE_LEN - 2] += 0;
          f.target[1 * 3] += br * 1.6; // respiração na coluna
          k = 14;
        }
        const a = 1 - Math.exp(-dt * k);
        for (let i = 0; i < POSE_LEN; i++) f.pose[i] += (f.target[i] - f.pose[i]) * a;
      };

      const updateAI = (dt: number) => {
        if (sac.mode !== 'idle' || state !== 'fight') return;
        aiTimer -= dt;
        const dist = Math.abs(eva.x - sac.x);
        const want = 3.0;
        if (aiTimer <= 0) {
          const rnd = Math.random();
          if (dist <= SACHIEL_MOVES.slam.reach - 0.2) {
            startMove(sac, rnd < 0.55 ? SACHIEL_MOVES.slam : SACHIEL_MOVES.thrust);
            aiTimer = 0.55 + Math.random() * 0.7;
          } else if (dist <= SACHIEL_MOVES.thrust.reach - 0.2) {
            startMove(sac, SACHIEL_MOVES.thrust);
            aiTimer = 0.6 + Math.random() * 0.6;
          } else if (dist > 4.8 && rnd < 0.45) {
            startMove(sac, SACHIEL_MOVES.beam);
            aiTimer = 0.9 + Math.random() * 0.8;
          } else aiTimer = 0.15;
        } else if (dist > want) {
          sac.x += sac.dir * sac.speed * dt; clampX(sac);
          sac.phase += dt * 6; sac.moving = Math.min(1, sac.moving + dt * 8);
        }
        if (dist <= want) sac.moving = Math.max(0, sac.moving - dt * 8);
      };

      const tryAttack = (name: string) => {
        if (state !== 'fight' || eva.mode === 'ko') return false;
        const m = EVA_MOVES[name];
        if (!m) return false;
        const canCancel = eva.mode === 'attack' && eva.move && eva.mt > eva.move.total * 0.75;
        if (eva.mode !== 'idle' && !canCancel) return false;
        if (m.cost && eva.energy < m.cost) return false;
        if (m.cost) eva.energy -= m.cost;
        startMove(eva, m);
        soundEngine.play(m.name === 'Chute' ? 'switch' : 'pop');
        return true;
      };

      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        if (r.lost) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;

        if (state === 'intro') {
          introT += dt;
          setBanner((p) => (introT < 1.1 ? 'Preparar...' : introT < 1.7 ? 'LUTAR!' : p === 'LUTAR!' ? '' : p));
          if (introT >= 1.7) { state = 'fight'; setBanner(''); }
        }
        if (state === 'fight' && queued.current) {
          const q = queued.current;
          if (now - q.t < 220 && tryAttack(q.name)) queued.current = null;
          else if (now - q.t >= 220) queued.current = null;
        }
        updateFighter(eva, sac, dt);
        updateFighter(sac, eva, dt);
        if (state === 'fight') updateAI(dt);
        separate();

        // projéteis
        for (let i = projs.length - 1; i >= 0; i--) {
          const p = projs[i];
          p.x += p.dir * p.speed * dt; p.life -= dt; p.age += dt;
          const tgt = p.owner === 'eva' ? sac : eva;
          const att = p.owner === 'eva' ? eva : sac;
          if (state === 'fight' && Math.abs(p.x - tgt.x) < tgt.half + 0.5) {
            damage(att, tgt, p.move, p.x); projs.splice(i, 1); continue;
          }
          if (p.life <= 0 || Math.abs(p.x) > ARENA + 4) projs.splice(i, 1);
        }
        for (let i = fxs.length - 1; i >= 0; i--) { fxs[i].t += dt; if (fxs[i].t > fxs[i].life) fxs.splice(i, 1); }
        shake = Math.max(0, shake - dt * 1.6);
        setBars(); ghosts(dt);

        /* ---------------------------- desenho ---------------------------- */
        const { w, h } = r.resize();
        const aspect = w / Math.max(1, h);
        const vfov = 40 * Math.PI / 180;
        const mid = (eva.x + sac.x) / 2;
        const gap = Math.abs(sac.x - eva.x);
        const halfW = Math.max(gap / 2 + 3.2, 5.4);
        const wantDist = Math.max(15, Math.min(46, halfW / (Math.tan(vfov / 2) * aspect)));
        const ca = 1 - Math.exp(-dt * 4);
        camX += (mid - camX) * ca; camDist += (wantDist - camDist) * ca;
        const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
        const eye: Vec3 = [camX + sx, 2.4 + sy, camDist];
        const view = mat4.lookAt(eye, [camX + sx, 1.5 + camDist * 0.045, 0]);
        const proj = mat4.perspective(vfov, aspect, 0.5, 400);
        const vp = mat4.multiply(proj, view);
        const fog: Vec3 = [0.55, 0.32, 0.3];
        r.begin(vp, eye, fog, 0.009);
        r.drawSky([0.1, 0.1, 0.3], [1.0, 0.5, 0.3], [0.7, 0.32, 0.9]);
        r.setGround([0.07, 0.07, 0.09], [0.3, 0.3, 0.36], 2.5);
        r.drawFloor(600);
        r.drawModel(mountMesh, mat4.identity(), null, 1, true);
        r.drawModel(cityMesh, mat4.identity(), texWin, 1.15, false);

        for (const f of [eva, sac]) {
          r.drawShadow(f.x, 0, f.scale * 0.32, 0.02);
          f.rm.apply(f.pose);
          r.updateMesh(f.mesh, f.rm.rig.outPos, f.rm.rig.outNrm);
          const model = mat4.compose([f.x, 0, 0], f.yaw, [f.scale, f.scale, f.scale]);
          r.drawModel(f.mesh, model, null, 1.05 + f.flash * 4, true);
        }
        // Campo AT / escudo ao bloquear
        if (eva.blocking && eva.mode === 'idle') {
          r.drawSprite(texShield, [eva.x + eva.dir * 0.5, EVA_H * 0.5, 0.6], 2.8, 2.8, 0, false, 1, 1, true);
        }
        for (const p of projs) {
          if (p.kind === 'field') {
            const s = 1.8 + p.age * 3.2;
            r.drawSprite(texField, [p.x, p.y - s / 2 + 0.2, 0.4], s * 0.6, s, 0, false, 1, 1.2, true);
          } else {
            const pulse = 1 + Math.sin(p.age * 30) * 0.12;
            r.drawSprite(texOrb, [p.x, p.y - 0.7, 0.4], 1.5 * pulse, 1.5 * pulse, 0, false, 1, 1.3, true);
          }
        }
        // carga do raio (Sachiel acumulando)
        if (sac.mode === 'attack' && sac.move?.projectile === 'orb' && !sac.fired) {
          const g = Math.min(1, sac.mt / sac.move.hitAt);
          r.drawSprite(texOrb, [sac.x + sac.dir * 1.0, SAC_H * 0.62 - 0.6, 0.5], 0.4 + g * 1.4, 0.4 + g * 1.4, 0, false, 1, 1.2, true);
        }
        for (const e of fxs) {
          const k = e.t / e.life;
          const s = e.size * (0.5 + k);
          r.drawSprite(texSpark, [e.x, e.y - s / 2, 0.8], s, s, 0, false, 1, 1.4 * (1 - k), true);
        }
      };
      raf = requestAnimationFrame(frame);
    };
    void run();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      soundEngine.stopSnore();
      if (renderer) renderer.dispose();
    };
  }, []);

  /* ------------------------------- entrada ------------------------------- */
  const attack = (name: string) => { soundEngine.unlock(); queued.current = { name, t: performance.now() }; };
  useEffect(() => {
    const map: Record<string, 'left' | 'right'> = { ArrowLeft: 'left', ArrowRight: 'right', a: 'left', d: 'right' };
    const dn = (e: KeyboardEvent) => {
      if (e.repeat) { if (map[e.key] || e.key in { z: 1, x: 1, c: 1, v: 1 }) e.preventDefault(); return; }
      const m = map[e.key];
      if (m) { inp.current[m] = true; e.preventDefault(); }
      const k = e.key.toLowerCase();
      if (k === 'z') attack('punch');
      else if (k === 'x') attack('kick');
      else if (k === 'v') attack('special');
      else if (k === 'c' || e.key === 'ArrowDown') inp.current.block = true;
    };
    const up = (e: KeyboardEvent) => {
      const m = map[e.key];
      if (m) inp.current[m] = false;
      const k = e.key.toLowerCase();
      if (k === 'c' || e.key === 'ArrowDown') inp.current.block = false;
    };
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); };
  }, []);

  const hold = (key: 'left' | 'right' | 'block') => ({
    onPointerDown: (e: RPointerEvent<HTMLButtonElement>) => { e.currentTarget.setPointerCapture(e.pointerId); inp.current[key] = true; soundEngine.unlock(); },
    onPointerUp: () => { inp.current[key] = false; },
    onPointerCancel: () => { inp.current[key] = false; },
    onLostPointerCapture: () => { inp.current[key] = false; },
    onContextMenu: (e: RMouseEvent<HTMLButtonElement>) => e.preventDefault(),
  });
  const press = (name: string) => ({
    onPointerDown: (e: RPointerEvent<HTMLButtonElement>) => { e.preventDefault(); attack(name); },
    onContextMenu: (e: RMouseEvent<HTMLButtonElement>) => e.preventDefault(),
  });
  const btn = 'select-none rounded-2xl text-white font-extrabold shadow-pill active:scale-95 transition';
  const sty = { touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' } as const;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#1b1430]" style={sty}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="Luta do Eva-01 contra o Sachiel" />

      {/* barras de vida */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start gap-3 px-3 pt-2">
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex items-center gap-1.5 text-[12px] font-extrabold text-white drop-shadow">
            <img src={ASSET('images/dog-normal.png')} alt="" className="h-6 w-auto rounded-sm" draggable={false} />
            <span className="truncate">{DOG_NAME} no EVA-01</span>
          </div>
          <div className="relative h-4 overflow-hidden rounded-md border-2 border-white/90 bg-black/60">
            <div ref={evaGhost} className="absolute inset-y-0 left-0 bg-white/70" />
            <div ref={evaBar} className="absolute inset-y-0 left-0 bg-gradient-to-r from-lime-400 to-emerald-500" />
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-md border border-white/70 bg-black/50">
            <div ref={enBar} className="h-full bg-gradient-to-r from-orange-400 to-amber-300" />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 text-right text-[12px] font-extrabold text-white drop-shadow">SACHIEL</div>
          <div className="relative h-4 overflow-hidden rounded-md border-2 border-white/90 bg-black/60">
            <div ref={sacGhost} className="absolute inset-y-0 right-0 bg-white/70" />
            <div ref={sacBar} className="absolute inset-y-0 right-0 bg-gradient-to-l from-red-500 to-rose-600" />
          </div>
        </div>
      </div>

      {banner && (
        <div className="pointer-events-none absolute inset-x-0 top-[30%] z-20 text-center text-5xl font-black tracking-wide text-white drop-shadow-[0_3px_0_rgba(0,0,0,0.6)] animate-pop">
          {banner}
        </div>
      )}

      {status === 'loading' && <div className="absolute inset-0 z-30 grid place-items-center bg-[#1b1430] text-base font-bold text-white/80">Preparando a batalha...</div>}
      {status === 'error' && <div className="absolute inset-0 z-30 grid place-items-center bg-[#1b1430] px-8 text-center text-base font-bold text-white/80">Não deu para abrir o 3D neste aparelho (WebGL indisponível).</div>}

      {result && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-black/55 px-6">
          <div className="w-full max-w-xs rounded-3xl bg-cream p-5 text-center shadow-soft">
            <h2 className="text-2xl font-black text-cocoa">{result === 'win' ? 'Vitória!' : 'Derrota...'}</h2>
            <p className="mt-1 text-sm font-semibold text-cocoa/80">
              {result === 'win' ? `${DOG_NAME} derrotou o Sachiel!` : 'O Sachiel venceu desta vez. Tente de novo!'}
            </p>
            <div className="mt-4 grid gap-2">
              <button type="button" onClick={() => resetRef.current()} className={`${btn} min-h-12 bg-sage`}>Lutar de novo</button>
              <button type="button" onClick={onExit} className={`${btn} min-h-12 bg-cocoa`}>Sair do robô</button>
            </div>
          </div>
        </div>
      )}

      {/* controles */}
      {!result && (
        <>
          <div className="absolute bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-3 z-30 flex gap-2">
            <button type="button" aria-label="Andar para a esquerda" className={`${btn} grid h-16 w-16 place-items-center bg-cocoa/85 text-2xl`} style={sty} {...hold('left')}>&larr;</button>
            <button type="button" aria-label="Andar para a direita" className={`${btn} grid h-16 w-16 place-items-center bg-cocoa/85 text-2xl`} style={sty} {...hold('right')}>&rarr;</button>
          </div>
          <div className="absolute bottom-[max(env(safe-area-inset-bottom),0.75rem)] right-3 z-30 grid grid-cols-2 gap-2">
            <button type="button" className={`${btn} min-h-14 w-[84px] bg-blush text-sm`} style={sty} {...press('punch')}>Soco</button>
            <button type="button" className={`${btn} min-h-14 w-[84px] bg-sage text-sm`} style={sty} {...press('kick')}>Chute</button>
            <button type="button" className={`${btn} min-h-14 w-[84px] bg-cocoa/85 text-sm`} style={sty} {...hold('block')}>Defesa</button>
            <button type="button" className={`${btn} min-h-14 w-[84px] bg-orange-500 text-sm`} style={sty} {...press('special')}>Campo AT</button>
          </div>
        </>
      )}
      <button type="button" onClick={onExit} className="absolute right-2 top-12 z-30 rounded-lg bg-black/40 px-2 py-1 text-[11px] font-bold text-white/80" style={sty}>Sair</button>
      <p className="pointer-events-none absolute inset-x-2 top-[3.6rem] z-10 text-center text-[9px] leading-tight text-white/60">
        Sachiel: Rainbow_Slakot (CC BY 4.0). Teclado: setas, Z soco, X chute, C defesa, V campo AT
      </p>
    </div>
  );
}
