import { useEffect, useRef, useState } from 'react';
import { loadImage } from '../utils/assets';
import { soundEngine } from '../utils/soundEngine';
import { DOG_NAME } from '../config';
import type { FurBackground } from '../config';
import SmartImage from './SmartImage';
import { ParticleLayer, useParticles } from './Particles';

/**
 * TELA 2 — Modo Carinho Deitado.
 *  1. Mão flutuante com inércia (lerp via requestAnimationFrame)
 *  2. Deformação em tempo real: dog-lying.png desenhado em malha 20x10 de triângulos texturizados + mola
 *  3. Áudio procedural de atrito (ruído rosa → bandpass → gain) via soundEngine
 *  4. Haptics (navigator.vibrate(12), throttle 65 ms)
 *  5. Zonas de reação (cabeça / costas e barriga / patinhas) → corações + pet-happy
 */

const COLS = 20;
const ROWS = 10;
const PAD_Y = 100;
const MAX_DISP = 18;
const SPRING = 0.09;
const DAMPING = 0.8;

type Zone = 'head' | 'body' | 'legs';
const ZONE_LABEL: Record<Zone, string> = {
  head: 'Cabecinha 💗',
  body: 'Costinhas e barriguinha 💗',
  legs: 'Patinhas 💗',
};

interface Props {
  background: FurBackground;
  onBackgroundChange: (bg: FurBackground) => void;
}

export default function FurPettingCanvas({ background, onBackgroundChange }: Props) {
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const { particles, spawn } = useParticles();
  const [zoneLabel, setZoneLabel] = useState<Zone | null>(null);

  useEffect(() => {
    const area = areaRef.current;
    const canvas = canvasRef.current;
    const hand = handRef.current;
    const ctx = canvas ? canvas.getContext('2d') : null;
    if (!area || !canvas || !hand || !ctx) return undefined;

    const handEl: HTMLDivElement = hand;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    let disposed = false;
    let img: HTMLImageElement | null = null;
    let iw = 1;
    let ih = 1;

    // geometria atual
    let cssW = 0;
    let cssH = 0;
    let dogX = 0;
    let dogY = 0;
    let dogW = 0;
    let dogH = 0;
    let mask: Uint8ClampedArray | null = null;
    let maskW = 0;
    let maskH = 0;
    let cellOpaque = new Uint8Array(COLS * ROWS).fill(1);

    // malha
    const N = (COLS + 1) * (ROWS + 1);
    const rx = new Float32Array(N);
    const ry = new Float32Array(N);
    const dx = new Float32Array(N);
    const dy = new Float32Array(N);
    const vx = new Float32Array(N);
    const vy = new Float32Array(N);

    // ponteiro / mão
    const ptr = {
      active: false,
      id: -1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      over: false,
      lastT: 0,
      lastMoveT: 0,
      upAt: -1e9,
      hx: 0,
      hy: 0,
      tx: 0,
      ty: 0,
      angle: 0,
      targetAngle: 0,
    };
    let furOn = false;
    let handVisible = false;
    let petMs = 0;
    let lastHeart = 0;
    let lastHappy = 0;
    let currentZone: Zone | null = null;
    let zoneTimer = 0;

    /* ------------------------------ layout ------------------------------ */

    const layout = (): boolean => {
      if (!img) return false;
      const aw = area.clientWidth;
      const ah = area.clientHeight;
      if (aw < 40 || ah < 40) return false;
      const W = Math.min(aw, 640);
      let dW = W * 0.9;
      let dH = (dW * ih) / iw;
      if (dH + PAD_Y > ah) {
        const k = Math.max(0.2, (ah - PAD_Y) / dH);
        dW *= k;
        dH *= k;
      }
      cssW = Math.round(Math.max(W, dW + 20));
      cssH = Math.round(dH + PAD_Y);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      dogW = dW;
      dogH = dH;
      dogX = (cssW - dW) / 2;
      dogY = (cssH - dH) / 2 - 6;
      for (let j = 0; j <= ROWS; j++) {
        for (let i = 0; i <= COLS; i++) {
          const k = j * (COLS + 1) + i;
          rx[k] = dogX + (dogW * i) / COLS;
          ry[k] = dogY + (dogH * j) / ROWS;
          dx[k] = dy[k] = vx[k] = vy[k] = 0;
        }
      }
      // máscara de alpha (para saber se o dedo está sobre o cachorro)
      mask = null;
      maskW = Math.max(1, Math.ceil(dogW));
      maskH = Math.max(1, Math.ceil(dogH));
      cellOpaque = new Uint8Array(COLS * ROWS).fill(1);
      try {
        const off = document.createElement('canvas');
        off.width = maskW;
        off.height = maskH;
        const octx = off.getContext('2d');
        if (octx) {
          octx.drawImage(img, 0, 0, maskW, maskH);
          mask = octx.getImageData(0, 0, maskW, maskH).data;
          for (let j = 0; j < ROWS; j++) {
            for (let i = 0; i < COLS; i++) {
              const x0 = Math.floor((i / COLS) * maskW);
              const x1 = Math.min(maskW - 1, Math.ceil(((i + 1) / COLS) * maskW));
              const y0 = Math.floor((j / ROWS) * maskH);
              const y1 = Math.min(maskH - 1, Math.ceil(((j + 1) / ROWS) * maskH));
              let hit = 0;
              for (let yy = y0; yy <= y1 && !hit; yy += 2) {
                for (let xx = x0; xx <= x1; xx += 2) {
                  if (mask[(yy * maskW + xx) * 4 + 3] > 8) {
                    hit = 1;
                    break;
                  }
                }
              }
              cellOpaque[j * COLS + i] = hit;
            }
          }
        }
      } catch {
        mask = null;
      }
      return true;
    };

    const alphaAt = (lx: number, ly: number): number => {
      const ix = Math.floor(lx);
      const iy = Math.floor(ly);
      if (ix < 0 || iy < 0 || ix >= maskW || iy >= maskH) return 0;
      return mask ? mask[(iy * maskW + ix) * 4 + 3] : 255;
    };

    const overDog = (x: number, y: number): boolean => {
      const lx = x - dogX;
      const ly = y - dogY;
      const r = 6;
      return (
        alphaAt(lx, ly) > 25 ||
        alphaAt(lx - r, ly) > 25 ||
        alphaAt(lx + r, ly) > 25 ||
        alphaAt(lx, ly - r) > 25 ||
        alphaAt(lx, ly + r) > 25
      );
    };

    const zoneAt = (x: number): Zone => {
      const nx = (x - dogX) / dogW;
      return nx < 0.24 ? 'head' : nx > 0.66 ? 'legs' : 'body';
    };

    /* ------------------------------ desenho ------------------------------ */

    /** Desenha um triângulo texturizado (mapeamento afim origem → destino). */
    const drawTri = (
      s0x: number, s0y: number, s1x: number, s1y: number, s2x: number, s2y: number,
      d0x: number, d0y: number, d1x: number, d1y: number, d2x: number, d2y: number,
    ) => {
      if (!img) return;
      const det = s0x * (s1y - s2y) - s0y * (s1x - s2x) + (s1x * s2y - s2x * s1y);
      if (Math.abs(det) < 1e-6) return;
      const a = (d0x * (s1y - s2y) + d1x * (s2y - s0y) + d2x * (s0y - s1y)) / det;
      const c = (d0x * (s2x - s1x) + d1x * (s0x - s2x) + d2x * (s1x - s0x)) / det;
      const e = (d0x * (s1x * s2y - s2x * s1y) + d1x * (s2x * s0y - s0x * s2y) + d2x * (s0x * s1y - s1x * s0y)) / det;
      const b = (d0y * (s1y - s2y) + d1y * (s2y - s0y) + d2y * (s0y - s1y)) / det;
      const d = (d0y * (s2x - s1x) + d1y * (s0x - s2x) + d2y * (s1x - s0x)) / det;
      const f = (d0y * (s1x * s2y - s2x * s1y) + d1y * (s2x * s0y - s0x * s2y) + d2y * (s0x * s1y - s1x * s0y)) / det;

      // expande levemente o triângulo (evita frestas entre triângulos vizinhos)
      const cx = (d0x + d1x + d2x) / 3;
      const cy = (d0y + d1y + d2y) / 3;
      const grow = (px: number, py: number): [number, number] => {
        const ux = px - cx;
        const uy = py - cy;
        const l = Math.hypot(ux, uy) || 1;
        return [px + (ux / l) * 0.9, py + (uy / l) * 0.9];
      };
      const [e0x, e0y] = grow(d0x, d0y);
      const [e1x, e1y] = grow(d1x, d1y);
      const [e2x, e2y] = grow(d2x, d2y);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(e0x, e0y);
      ctx.lineTo(e1x, e1y);
      ctx.lineTo(e2x, e2y);
      ctx.closePath();
      ctx.clip();
      ctx.transform(a, b, c, d, e, f);
      const bx0 = Math.max(0, Math.floor(Math.min(s0x, s1x, s2x)) - 1);
      const by0 = Math.max(0, Math.floor(Math.min(s0y, s1y, s2y)) - 1);
      const bx1 = Math.min(iw, Math.ceil(Math.max(s0x, s1x, s2x)) + 1);
      const by1 = Math.min(ih, Math.ceil(Math.max(s0y, s1y, s2y)) + 1);
      ctx.drawImage(img, bx0, by0, bx1 - bx0, by1 - by0, bx0, by0, bx1 - bx0, by1 - by0);
      ctx.restore();
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      if (!img) return;
      // sombra
      ctx.fillStyle = 'rgba(60, 40, 20, 0.16)';
      ctx.beginPath();
      ctx.ellipse(dogX + dogW * 0.5, dogY + dogH * 0.97, dogW * 0.46, Math.max(6, dogH * 0.09), 0, 0, Math.PI * 2);
      ctx.fill();

      const stride = COLS + 1;
      for (let j = 0; j < ROWS; j++) {
        for (let i = 0; i < COLS; i++) {
          if (!cellOpaque[j * COLS + i]) continue;
          const k00 = j * stride + i;
          const k10 = k00 + 1;
          const k01 = k00 + stride;
          const k11 = k01 + 1;
          const sx0 = (i / COLS) * iw;
          const sx1 = ((i + 1) / COLS) * iw;
          const sy0 = (j / ROWS) * ih;
          const sy1 = ((j + 1) / ROWS) * ih;
          const p00x = rx[k00] + dx[k00], p00y = ry[k00] + dy[k00];
          const p10x = rx[k10] + dx[k10], p10y = ry[k10] + dy[k10];
          const p01x = rx[k01] + dx[k01], p01y = ry[k01] + dy[k01];
          const p11x = rx[k11] + dx[k11], p11y = ry[k11] + dy[k11];
          drawTri(sx0, sy0, sx1, sy0, sx0, sy1, p00x, p00y, p10x, p10y, p01x, p01y);
          drawTri(sx1, sy0, sx1, sy1, sx0, sy1, p10x, p10y, p11x, p11y, p01x, p01y);
        }
      }
    };

    /* ------------------------------- física ------------------------------ */

    /** Retorna true enquanto a malha ainda está se movendo. */
    const stepMesh = (dt: number): boolean => {
      const f = Math.min(dt / 16.67, 2.5);
      const radius = Math.max(50, dogW * 0.2);
      const r2 = radius * radius;

      if (ptr.active && ptr.over) {
        for (let k = 0; k < N; k++) {
          const cx = rx[k] + dx[k];
          const cy = ry[k] + dy[k];
          const ex = cx - ptr.x;
          const ey = cy - ptr.y;
          const d2 = ex * ex + ey * ey;
          if (d2 >= r2) continue;
          const w0 = 1 - Math.sqrt(d2) / radius;
          const w = w0 * w0;
          // arrasta o pelo/corpo na direção do dedo + leve "afundar" sob a mão
          dx[k] += (ptr.vx * 0.55 - ex * 0.018) * w * f;
          dy[k] += (ptr.vy * 0.55 - ey * 0.018) * w * f;
          if (dx[k] > MAX_DISP) dx[k] = MAX_DISP;
          else if (dx[k] < -MAX_DISP) dx[k] = -MAX_DISP;
          if (dy[k] > MAX_DISP) dy[k] = MAX_DISP;
          else if (dy[k] < -MAX_DISP) dy[k] = -MAX_DISP;
        }
      }
      ptr.vx *= Math.pow(0.8, f);
      ptr.vy *= Math.pow(0.8, f);

      const damp = Math.pow(DAMPING, f);
      let busy = false;
      for (let k = 0; k < N; k++) {
        vx[k] = (vx[k] - dx[k] * SPRING * f) * damp;
        vy[k] = (vy[k] - dy[k] * SPRING * f) * damp;
        dx[k] += vx[k] * f;
        dy[k] += vy[k] * f;
        if (Math.abs(dx[k]) < 0.03 && Math.abs(vx[k]) < 0.03 && Math.abs(dy[k]) < 0.03 && Math.abs(vy[k]) < 0.03) {
          dx[k] = dy[k] = vx[k] = vy[k] = 0;
        } else {
          busy = true;
        }
      }
      return busy;
    };

    /* ------------------------------- loop -------------------------------- */

    let raf = 0;
    let lastTs = 0;

    const kick = () => {
      if (raf || disposed) return;
      lastTs = performance.now();
      raf = requestAnimationFrame(tick);
    };

    function tick(ts: number) {
      raf = 0;
      const now = performance.now();
      const dt = Math.min(Math.max(ts - lastTs, 0), 50);
      lastTs = ts;

      // mão com inércia (lerp)
      const lf = 1 - Math.pow(1 - 0.22, dt / 16.67);
      ptr.hx += (ptr.tx - ptr.hx) * lf;
      ptr.hy += (ptr.ty - ptr.hy) * lf;
      if (!ptr.active) ptr.targetAngle *= 0.9;
      ptr.angle += (ptr.targetAngle - ptr.angle) * lf * 0.8;
      handEl.style.transform = `translate3d(${ptr.hx.toFixed(1)}px, ${ptr.hy.toFixed(1)}px, 0) rotate(${(ptr.angle + 6).toFixed(2)}deg)`;

      // dedo parou? o som de pelo some rápido
      if (ptr.active && furOn && now - ptr.lastMoveT > 90) soundEngine.updateFur(0);

      const meshBusy = stepMesh(dt);
      draw();

      const handBusy = ptr.active || now - ptr.upAt < 380;
      if ((ptr.active || meshBusy || handBusy) && !disposed) raf = requestAnimationFrame(tick);
    }

    /* ------------------------------ ponteiro ----------------------------- */

    const canvasPoint = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const areaPoint = (e: PointerEvent) => {
      const r = area.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const setZone = (z: Zone | null) => {
      if (z !== currentZone) {
        currentZone = z;
        setZoneLabel(z);
      }
    };

    const onDown = (e: PointerEvent) => {
      if (!img) return;
      e.preventDefault();
      soundEngine.unlock();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const now = performance.now();
      const c = canvasPoint(e);
      const a = areaPoint(e);
      ptr.active = true;
      ptr.id = e.pointerId;
      ptr.x = c.x;
      ptr.y = c.y;
      ptr.vx = 0;
      ptr.vy = 0;
      ptr.lastT = now;
      ptr.lastMoveT = now;
      ptr.over = overDog(c.x, c.y);
      ptr.tx = a.x;
      ptr.ty = a.y;
      if (!handVisible) {
        ptr.hx = a.x;
        ptr.hy = a.y;
      }
      handVisible = true;
      handEl.style.opacity = '1';
      petMs = 0;
      window.clearTimeout(zoneTimer);
      if (ptr.over) {
        soundEngine.startFur();
        furOn = true;
        setZone(zoneAt(c.x));
      }
      kick();
    };

    const onMove = (e: PointerEvent) => {
      if (!ptr.active || e.pointerId !== ptr.id) return;
      e.preventDefault();
      const now = performance.now();
      const dt = Math.max(1, now - ptr.lastT);
      const c = canvasPoint(e);
      const a = areaPoint(e);
      const ddx = c.x - ptr.x;
      const ddy = c.y - ptr.y;
      const dist = Math.hypot(ddx, ddy);
      const speed = dist / dt; // px/ms

      ptr.vx = ptr.vx * 0.5 + ((ddx / dt) * 16.67) * 0.5;
      ptr.vy = ptr.vy * 0.5 + ((ddy / dt) * 16.67) * 0.5;
      ptr.x = c.x;
      ptr.y = c.y;
      ptr.lastT = now;
      ptr.lastMoveT = now;
      ptr.over = overDog(c.x, c.y);
      ptr.tx = a.x;
      ptr.ty = a.y;
      ptr.targetAngle = Math.max(-18, Math.min(18, (ddx / dt) * 14));

      if (ptr.over) {
        if (!furOn) {
          soundEngine.startFur();
          furOn = true;
        }
        soundEngine.updateFur(speed / 1.4);
        if (dist > 0.5) soundEngine.vibrate(12, 65);

        const zone = zoneAt(c.x);
        setZone(zone);
        if (speed > 0.04) {
          petMs += dt;
          const interval = zone === 'head' ? 260 : 420;
          if (now - lastHeart > interval) {
            lastHeart = now;
            spawn('heart', a.x, a.y - 24);
          }
          if (petMs > 500 && now - lastHappy > 3500) {
            lastHappy = now;
            soundEngine.play('petHappy');
          }
        }
      } else {
        soundEngine.updateFur(0);
      }
      kick();
    };

    const release = (e: PointerEvent) => {
      if (!ptr.active || e.pointerId !== ptr.id) return;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      ptr.active = false;
      ptr.over = false;
      ptr.upAt = performance.now();
      handVisible = false;
      handEl.style.opacity = '0';
      soundEngine.stopFur();
      furOn = false;
      window.clearTimeout(zoneTimer);
      zoneTimer = window.setTimeout(() => setZone(null), 900);
      kick();
    };

    const blockMenu = (e: Event) => e.preventDefault();

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    area.addEventListener('contextmenu', blockMenu);

    /* ------------------------ imagem + redimensionamento ------------------ */

    const ro = new ResizeObserver(() => {
      if (layout()) draw();
    });
    ro.observe(area);

    loadImage('dog-lying').then((r) => {
      if (disposed) return;
      img = r.img;
      iw = img.naturalWidth;
      ih = img.naturalHeight;
      if (layout()) draw();
    });

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.clearTimeout(zoneTimer);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointercancel', release);
      area.removeEventListener('contextmenu', blockMenu);
      soundEngine.stopFur(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (bg: FurBackground) => {
    if (bg !== background) {
      soundEngine.play('pop');
      onBackgroundChange(bg);
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col">
      <div
        ref={areaRef}
        className={`relative min-h-0 flex-1 touch-none select-none overflow-hidden ${background === 'grass' ? 'bg-grass' : 'bg-rug'}`}
        style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
      >
        <div className="absolute inset-0 grid place-items-center">
          <canvas
            ref={canvasRef}
            className="block select-none"
            style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
            aria-label={`${DOG_NAME} deitado — deslize o dedo para fazer carinho`}
          />
        </div>

        {/* mão flutuante — pointer-events: none */}
        <div
          ref={handRef}
          className="pointer-events-none absolute left-0 top-0 z-20"
          style={{ opacity: 0, transition: 'opacity 250ms ease', willChange: 'transform, opacity' }}
        >
          <SmartImage
            name="hand"
            className="pointer-events-none absolute left-0 top-0 h-auto select-none drop-shadow-[0_6px_8px_rgba(0,0,0,0.25)]"
            style={{ width: 190, maxWidth: 'none', transform: 'translate(-84%, -52%)', pointerEvents: 'none' }}
          />
        </div>

        <ParticleLayer particles={particles} className="z-10" />

        {/* seletor de fundo */}
        <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 gap-1 rounded-full bg-white/80 p-1 shadow-soft backdrop-blur">
          <button
            type="button"
            onClick={() => choose('grass')}
            aria-pressed={background === 'grass'}
            className={`min-h-11 whitespace-nowrap rounded-full px-3 text-sm font-extrabold transition ${
              background === 'grass' ? 'bg-sage text-white shadow-pill' : 'text-cocoa'
            }`}
          >
            🌿 Grama Verde
          </button>
          <button
            type="button"
            onClick={() => choose('rug')}
            aria-pressed={background === 'rug'}
            className={`min-h-11 whitespace-nowrap rounded-full px-3 text-sm font-extrabold transition ${
              background === 'rug' ? 'bg-blush text-white shadow-pill' : 'text-cocoa'
            }`}
          >
            ☁️ Tapete Fofo
          </button>
        </div>

        {zoneLabel && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center">
            <div className="animate-pop rounded-full bg-white/85 px-4 py-1.5 text-sm font-extrabold text-cocoa shadow-soft">
              {ZONE_LABEL[zoneLabel]}
            </div>
          </div>
        )}
      </div>
      <p className="bg-cream2 px-4 py-2 text-center text-sm font-bold text-cocoa/80">
        Deslize o dedo sobre {DOG_NAME} para fazer carinho 🐾
      </p>
    </div>
  );
}
