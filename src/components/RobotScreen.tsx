import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent, MouseEvent as RMouseEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { DOG_NAME } from '../config';
import { loadGlb } from '../utils/glb';
import { lowerArms } from '../utils/pose';
import type { MeshData } from '../utils/glb';
import { Renderer3D, mat4, project } from '../utils/gl3d';
import type { GpuMesh, Vec3 } from '../utils/gl3d';
import { loadImage } from '../utils/assets';
import { soundEngine } from '../utils/soundEngine';
import type { ImageName } from '../utils/assets';

/** Fala da Asuka. */
const ASUKA_LINE = 'É pra entrar no Eva Unidade 01, seu idiota!!';

/* ---- cena: o modelo do Eva-01 é o cenário (corredor + ponte); tudo fica em cima da ponte ---- */
const BRIDGE_Y = 0.67; // topo da ponte verde que cruza o "rio" roxo
const ASUKA_HEIGHT = 1.35;
const ASUKA_POS: Vec3 = [0.45, BRIDGE_Y, 2.5];
const DOG_H = 0.7;
const DOG_RATIO = 0.47;
const BOUNDS = { minX: -3.0, maxX: 3.0, minZ: 2.2, maxZ: 2.85 };
const SPEED = 2.6;
const TALK_RANGE = 1.5; // distância máxima do Theo até a Asuka para conversar
const TALK_MS = 3600;

type Dir = 'up' | 'down' | 'left' | 'right';
const KEYS: Record<string, Dir> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
};

interface Props {
  active: boolean;
  onEnterEva?: () => void;
}

export default function RobotScreen({ active, onEnterEva }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const dirs = useRef<Record<Dir, boolean>>({ up: false, down: false, left: false, right: false });
  const activeRef = useRef(active);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [showBubble, setShowBubble] = useState(false);
  const [near, setNear] = useState(false);
  const nearRef = useRef(false);
  const hideTimer = useRef(0);
  const [nearEva, setNearEva] = useState(false);
  const nearEvaRef = useRef(false);
  const [entering, setEntering] = useState(false);
  const enterTimer = useRef(0);
  const [pressed, setPressed] = useState<Dir | null>(null);

  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let raf = 0;
    let renderer: Renderer3D | null = null;

    const run = async () => {
      let r: Renderer3D;
      try {
        r = new Renderer3D(canvas);
      } catch (err) {
        console.warn('3D indisponível:', err);
        setStatus('error');
        return;
      }
      renderer = r;
      const base = import.meta.env.BASE_URL ?? '/';
      let evaData: MeshData, asukaData: MeshData;
      let dogImgs: Record<string, WebGLTexture> = {};
      try {
        const names: ImageName[] = ['dog-normal', 'dog-pet'];
        const [e, a, ...imgs] = await Promise.all([
          loadGlb(`${base}models/eva01.glb`),
          loadGlb(`${base}models/asuka.glb`, lowerArms),
          ...names.map((n) => loadImage(n)),
        ]);
        evaData = e;
        asukaData = a;
        if (disposed) return;
        names.forEach((n, i) => {
          dogImgs[n] = r.createTexture(imgs[i].img, true);
        });
      } catch (err) {
        console.warn('Falha ao carregar o 3D:', err);
        if (!disposed) setStatus('error');
        return;
      }
      const evaMesh: GpuMesh = r.createMesh(evaData);
      const asukaMesh: GpuMesh = r.createMesh(asukaData);
      const asukaTex = asukaData.image ? r.createTexture(asukaData.image, false) : null;

      // matrizes fixas dos modelos
      const evaModel = mat4.identity();
      const aMin = asukaData.min, aMax = asukaData.max;
      const aScale = ASUKA_HEIGHT / (aMax[1] - aMin[1]);
      const aCx = (aMin[0] + aMax[0]) / 2;
      const aCz = (aMin[2] + aMax[2]) / 2;

      const dog = { x: -0.75, z: 2.5, face: 1, step: 0, moving: false };
      const start = performance.now();
      let last = start;
      setStatus('ready');

      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        if (!activeRef.current || r.lost) {
          last = now;
          return;
        }
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const t = (now - start) / 1000;

        // movimento do cachorro
        const d = dirs.current;
        let mx = (d.right ? 1 : 0) - (d.left ? 1 : 0);
        let mz = (d.down ? 1 : 0) - (d.up ? 1 : 0);
        dog.moving = mx !== 0 || mz !== 0;
        if (dog.moving) {
          const l = Math.hypot(mx, mz);
          mx /= l; mz /= l;
          dog.x = Math.max(BOUNDS.minX, Math.min(BOUNDS.maxX, dog.x + mx * SPEED * dt));
          dog.z = Math.max(BOUNDS.minZ, Math.min(BOUNDS.maxZ, dog.z + mz * SPEED * dt));
          if (mx !== 0) dog.face = mx > 0 ? 1 : -1;
          dog.step += dt * 11;
        } else {
          dog.step *= 0.85;
        }

        const isNear = Math.hypot(dog.x - ASUKA_POS[0], dog.z - ASUKA_POS[2]) < TALK_RANGE;
        if (isNear !== nearRef.current) {
          nearRef.current = isNear;
          setNear(isNear);
        }

        const isNearEva = Math.abs(dog.x) < 1.1;
        if (isNearEva !== nearEvaRef.current) {
          nearEvaRef.current = isNearEva;
          setNearEva(isNearEva);
        }

        const { w, h } = r.resize();
        const aspect = w / Math.max(1, h);
        const camX = Math.max(-1.8, Math.min(1.8, dog.x));
        const camPos: Vec3 = [camX, 4.6, 8.4];
        const view = mat4.lookAt(camPos, [camX, 1.1, 2.5], [0, 1, 0]);
        const proj = mat4.perspective((aspect < 0.8 ? 62 : 50) * Math.PI / 180, aspect, 0.2, 200);
        const vp = mat4.multiply(proj, view);

        r.begin(vp, camPos, [0.06, 0.07, 0.13], 0);

        // Eva-01
        r.drawModel(evaMesh, evaModel, null);

        // Asuka: olha na direção do cachorro (o modelo olha para ±X)
        const ang = Math.atan2(dog.z - ASUKA_POS[2], dog.x - ASUKA_POS[0]); // direção no plano XZ
        const rotY = -ang;
        const asukaModel = mat4.compose(ASUKA_POS, rotY, [aScale, aScale, aScale], [aCx, aMin[1], aCz]);
        r.drawShadow(ASUKA_POS[0], ASUKA_POS[2], 0.5, BRIDGE_Y + 0.02);
        r.drawModel(asukaMesh, asukaModel, asukaTex, 1.15, true);

        // cachorro (billboard)
        const hop = dog.moving ? Math.abs(Math.sin(dog.step)) * 0.14 : 0;
        const squash = dog.moving ? 1 + Math.sin(dog.step * 2) * 0.03 : 1 + Math.sin(t * 2) * 0.012;
        r.drawShadow(dog.x, dog.z, 0.35, BRIDGE_Y + 0.02);
        const tex = dog.moving ? dogImgs['dog-pet'] : dogImgs['dog-normal'];
        r.drawSprite(tex, [dog.x, BRIDGE_Y + hop, dog.z], DOG_H * DOG_RATIO, DOG_H, 0, dog.face < 0, squash);

        // balão da Asuka: acompanha a cabeça dela na tela
        const bub = bubbleRef.current;
        if (bub) {
          const p = project(vp, [ASUKA_POS[0], BRIDGE_Y + ASUKA_HEIGHT * 1.04, ASUKA_POS[2]], w, h);
          if (p) {
            const bw = bub.offsetWidth || 210;
            const bx = Math.max(bw / 2 + 6, Math.min(w - bw / 2 - 6, p.x));
            bub.style.transform = `translate(${bx}px, ${Math.max(60, p.y) - 8}px) translate(-50%, -100%)`;
            bub.style.opacity = '1';
          } else {
            bub.style.opacity = '0';
          }
        }
      };
      raf = requestAnimationFrame(frame);
    };
    void run();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(hideTimer.current);
      if (renderer) renderer.dispose();
    };
  }, []);

  // teclado (setas / WASD) — só enquanto a tela está ativa
  useEffect(() => {
    if (!active) return;
    const dn = (e: KeyboardEvent) => {
      const d = KEYS[e.key];
      if (d) {
        dirs.current[d] = true;
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      const d = KEYS[e.key];
      if (d) dirs.current[d] = false;
    };
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', dn);
      window.removeEventListener('keyup', up);
      dirs.current = { up: false, down: false, left: false, right: false };
    };
  }, [active]);

  const talk = () => {
    if (!nearRef.current) return;
    soundEngine.play('pop');
    window.clearTimeout(hideTimer.current);
    setShowBubble(false);
    // reinicia a animação do balão a cada clique
    window.setTimeout(() => setShowBubble(true), 30);
    hideTimer.current = window.setTimeout(() => setShowBubble(false), TALK_MS);
  };

  const enterEva = () => {
    if (!nearEvaRef.current || entering) return;
    soundEngine.play('switch');
    setEntering(true);
    dirs.current = { up: false, down: false, left: false, right: false };
    enterTimer.current = window.setTimeout(() => onEnterEva?.(), 1300);
  };

  const press = (d: Dir, on: boolean) => {
    dirs.current[d] = on;
    setPressed(on ? d : null);
  };

  const pad = (d: Dir, icon: JSX.Element, label: string, cls: string) => (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e: RPointerEvent<HTMLButtonElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press(d, true);
      }}
      onPointerUp={() => press(d, false)}
      onPointerCancel={() => press(d, false)}
      onLostPointerCapture={() => press(d, false)}
      onContextMenu={(e: RMouseEvent<HTMLButtonElement>) => e.preventDefault()}
      className={`grid h-16 w-16 select-none place-items-center rounded-2xl text-white shadow-pill transition ${cls} ${
        pressed === d ? 'scale-95 bg-blush' : 'bg-cocoa/85'
      }`}
      style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
    >
      {icon}
    </button>
  );

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0f1221]" style={{ touchAction: 'none', userSelect: 'none' }}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label={`Hangar com o Eva-01, a Asuka e o ${DOG_NAME}`} />

      {/* balão da Asuka */}
      <div ref={bubbleRef} className="pointer-events-none absolute left-0 top-0 z-10 opacity-0" style={{ willChange: 'transform' }}>
        {showBubble && (
          <div className="relative w-[168px] max-w-[52vw] animate-pop rounded-xl border-2 border-cocoa bg-white px-2 py-1.5 text-center text-[13px] font-extrabold leading-tight text-cocoa shadow-pill">
            <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-blush">Asuka</span>
            {ASUKA_LINE}
            <span className="absolute -bottom-[9px] left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-b-2 border-r-2 border-cocoa bg-white" />
          </div>
        )}
      </div>

      {status === 'loading' && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-[#0f1221] text-base font-bold text-white/80">Carregando o hangar...</div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-[#0f1221] px-8 text-center text-base font-bold text-white/80">
          Não deu para abrir o 3D neste aparelho (WebGL indisponível).
        </div>
      )}

      {/* controles */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[max(env(safe-area-inset-bottom),0.75rem)] z-30 flex justify-center">
        <div className="pointer-events-auto grid grid-cols-3 gap-1.5">
          <span />
          {pad('up', <ArrowUp size={30} />, 'Andar para frente', '')}
          <span />
          {pad('left', <ArrowLeft size={30} />, 'Andar para a esquerda', '')}
          {pad('down', <ArrowDown size={30} />, 'Andar para trás', '')}
          {pad('right', <ArrowRight size={30} />, 'Andar para a direita', '')}
        </div>
      </div>

      {/* botão de interagir */}
      <button
        type="button"
        onClick={talk}
        aria-disabled={!near}
        className={`absolute right-3 z-30 min-h-14 w-[104px] select-none rounded-2xl px-2 text-center text-sm font-extrabold leading-tight shadow-pill transition active:scale-95 ${
          near ? 'bg-blush text-white' : 'bg-cocoa/55 text-white/70'
        }`}
        style={{
          bottom: 'calc(max(env(safe-area-inset-bottom), 0.75rem) + 4.5rem)',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        {near ? 'Falar com a Asuka' : 'Chegue perto da Asuka'}
      </button>

      {/* botão de entrar no Eva */}
      <button
        type="button"
        onClick={enterEva}
        aria-disabled={!nearEva}
        className={`absolute left-3 z-30 min-h-14 w-[104px] select-none rounded-2xl px-2 text-center text-sm font-extrabold leading-tight shadow-pill transition active:scale-95 ${
          nearEva ? 'bg-violet-600 text-white' : 'bg-cocoa/55 text-white/70'
        }`}
        style={{
          bottom: 'calc(max(env(safe-area-inset-bottom), 0.75rem) + 4.5rem)',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        {nearEva ? 'Entrar no Eva' : 'Vá até o Eva'}
      </button>

      {entering && (
        <div className="absolute inset-0 z-50 grid animate-pop place-items-center bg-[#1b0f33]">
          <p className="text-center text-xl font-black tracking-wide text-violet-200">
            Entry plug inserido...<br />
            <span className="text-sm font-bold text-violet-300/80">sincronizando {DOG_NAME} com o EVA-01</span>
          </p>
        </div>
      )}

      {/* crédito CC-BY do modelo da Asuka */}
      <p className="pointer-events-auto absolute left-2 top-2 z-30 max-w-[70%] text-[10px] leading-tight text-white/55">
        Modelo Asuka: Alina Ricci (
        <a className="underline" href="https://sketchfab.com/3d-models/asuka-langley-evangelion-t-pose-3d-model-062cd48300004ad4b07174337276daec" target="_blank" rel="noreferrer">
          Sketchfab
        </a>
        ), CC BY 4.0
      </p>
    </div>
  );
}
