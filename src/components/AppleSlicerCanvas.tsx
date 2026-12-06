import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { loadImage } from '../utils/assets';
import { soundEngine } from '../utils/soundEngine';
import { rectPolygon, splitPolygon } from '../utils/polygon';
import type { Vec } from '../utils/polygon';
import SmartImage from './SmartImage';

/** Tamanho lógico do canvas (o CSS escala; o backing store usa devicePixelRatio). */
const L = 300;
export const TARGET_CUTS = 3;
const SEPARATION = 9; // deslocamento (unidades) por corte
const GHOST_SIZE = 120;

interface Piece {
  /** Polígono no espaço da imagem original (imutável). */
  src: Vec[];
  ox: number;
  oy: number;
  tx: number;
  ty: number;
}
interface Juice {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r: number;
  color: string;
}
interface TrailPt extends Vec {
  t: number;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AppleSlicerCanvasProps {
  /** Chamado a cada corte válido (1..3). */
  onCut?: (count: number) => void;
  /** Chamado quando a maçã vira tiras (após o 3º corte). */
  onSliced?: () => void;
  /** Jogador tocou na maçã fatiada ou soltou-a em cima do cachorro. */
  onFeed: () => void;
  /** Retângulo (viewport) do cachorro, para o "arrastar até ele". */
  getDogRect: () => DOMRect | null;
}

const JUICE_COLORS = ['#fff3bf', '#ffe38a', '#f7c873', '#e9473f'];

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function fitBottom(img: HTMLImageElement, max: number): Rect {
  const s = Math.min(max / img.naturalWidth, max / img.naturalHeight);
  const w = img.naturalWidth * s;
  const h = img.naturalHeight * s;
  return { x: (L - w) / 2, y: L - h - 12, w, h };
}

export default function AppleSlicerCanvas(props: AppleSlicerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas ? canvas.getContext('2d') : null;
    if (!canvas || !ctx) return undefined;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(L * dpr);
    canvas.height = Math.round(L * dpr);

    let disposed = false;
    let ready = false;
    let wholeImg: HTMLImageElement | null = null;
    let slicesImg: HTMLImageElement | null = null;
    let wholeRect: Rect = { x: 40, y: 40, w: 220, h: 240 };
    let slicesRect: Rect = { x: 25, y: 25, w: 250, h: 250 };
    let mask: Uint8ClampedArray | null = null;

    let mode: 'whole' | 'pop' | 'sliced' = 'whole';
    let pieces: Piece[] = [];
    let cuts = 0;
    let pendingPop = 0;
    let popT = 0;
    let dragging = false;

    let stroke: { id: number; inside: boolean; first: Vec | null; last: Vec | null; lastJuice: Vec | null } | null = null;
    let drag: { id: number; sx: number; sy: number; moved: boolean } | null = null;
    const trail: TrailPt[] = [];
    const juice: Juice[] = [];

    /* ----------------------------- helpers ----------------------------- */

    const toLocal = (e: PointerEvent): Vec => {
      const r = canvas.getBoundingClientRect();
      const w = r.width || L;
      const h = r.height || L;
      return { x: ((e.clientX - r.left) * L) / w, y: ((e.clientY - r.top) * L) / h };
    };

    const inside = (p: Vec): boolean => {
      const ix = Math.round(p.x);
      const iy = Math.round(p.y);
      if (ix < 0 || iy < 0 || ix >= L || iy >= L) return false;
      if (mask) return mask[(iy * L + ix) * 4 + 3] > 40;
      const cx = wholeRect.x + wholeRect.w / 2;
      const cy = wholeRect.y + wholeRect.h / 2;
      const nx = (p.x - cx) / (wholeRect.w / 2);
      const ny = (p.y - cy) / (wholeRect.h / 2);
      return nx * nx + ny * ny <= 1;
    };

    const pushTrail = (p: Vec) => {
      trail.push({ x: p.x, y: p.y, t: performance.now() });
      if (trail.length > 40) trail.shift();
    };

    const burst = (x: number, y: number, n: number, power: number) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = (0.04 + Math.random() * 0.1) * power;
        juice.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - 0.05,
          life: 420 + Math.random() * 300,
          max: 720,
          r: 1.8 + Math.random() * 2.8,
          color: JUICE_COLORS[Math.floor(Math.random() * JUICE_COLORS.length)],
        });
      }
      if (juice.length > 120) juice.splice(0, juice.length - 120);
    };

    /* ------------------------------- corte ------------------------------ */

    const commitCut = () => {
      if (!stroke || !stroke.first || !stroke.last || cuts >= TARGET_CUTS) return;
      const A = stroke.first;
      const B = stroke.last;
      const len = Math.hypot(B.x - A.x, B.y - A.y);
      if (len < Math.min(wholeRect.w, wholeRect.h) * 0.3) return;
      const d: Vec = { x: (B.x - A.x) / len, y: (B.y - A.y) / len };
      const n: Vec = { x: -d.y, y: d.x };
      const next: Piece[] = [];
      let split = false;
      for (const pc of pieces) {
        // a reta de corte, vista no espaço da imagem original deste pedaço (desfaz o deslocamento atual)
        const res = splitPolygon(pc.src, { x: A.x - pc.ox, y: A.y - pc.oy }, d);
        if (res) {
          split = true;
          next.push(
            { src: res[0], ox: pc.ox, oy: pc.oy, tx: pc.tx + n.x * SEPARATION, ty: pc.ty + n.y * SEPARATION },
            { src: res[1], ox: pc.ox, oy: pc.oy, tx: pc.tx - n.x * SEPARATION, ty: pc.ty - n.y * SEPARATION },
          );
        } else {
          next.push(pc);
        }
      }
      if (!split) return;
      pieces = next;
      cuts += 1;
      soundEngine.play('chop');
      burst((A.x + B.x) / 2, (A.y + B.y) / 2, 14, 1.2);
      propsRef.current.onCut?.(cuts);
      if (cuts >= TARGET_CUTS) pendingPop = performance.now() + 450;
    };

    /** Processa um segmento do traço amostrando pontos intermediários (swipes rápidos não "pulam" a maçã). */
    const processSegment = (from: Vec, to: Vec) => {
      if (!stroke) return;
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const steps = Math.max(1, Math.ceil(dist / 6));
      for (let i = 1; i <= steps; i++) {
        const p: Vec = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
        if (inside(p)) {
          if (!stroke.inside) {
            stroke.inside = true;
            stroke.first = p;
            stroke.lastJuice = p;
          }
          stroke.last = p;
          const lj = stroke.lastJuice;
          if (!lj || Math.hypot(p.x - lj.x, p.y - lj.y) > 26) {
            burst(p.x, p.y, 2, 0.5);
            stroke.lastJuice = p;
          }
        } else if (stroke.inside) {
          commitCut();
          stroke.inside = false;
          stroke.first = null;
          stroke.last = null;
        }
      }
    };

    /* ------------------------------ animação ----------------------------- */

    let raf = 0;
    let lastTs = 0;
    let lastStrokePt: Vec | null = null;

    const kick = () => {
      if (raf || disposed) return;
      lastTs = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const step = (dt: number, now: number): boolean => {
      let busy = false;
      const k = 1 - Math.pow(1 - 0.22, dt / 16.67);
      for (const pc of pieces) {
        const ddx = pc.tx - pc.ox;
        const ddy = pc.ty - pc.oy;
        if (Math.abs(ddx) > 0.05 || Math.abs(ddy) > 0.05) {
          pc.ox += ddx * k;
          pc.oy += ddy * k;
          busy = true;
        } else {
          pc.ox = pc.tx;
          pc.oy = pc.ty;
        }
      }
      if (pendingPop) {
        busy = true;
        if (now >= pendingPop) {
          pendingPop = 0;
          mode = 'pop';
          popT = 0;
        }
      }
      if (mode === 'pop') {
        busy = true;
        popT += dt / 520;
        if (popT >= 1) {
          popT = 1;
          mode = 'sliced';
          pieces = [];
          canvas.classList.add('animate-bob');
          soundEngine.play('pop');
          propsRef.current.onSliced?.();
        }
      }
      for (let i = juice.length - 1; i >= 0; i--) {
        const j = juice[i];
        j.life -= dt;
        if (j.life <= 0) {
          juice.splice(i, 1);
          continue;
        }
        j.vy += 0.00022 * dt;
        j.x += j.vx * dt;
        j.y += j.vy * dt;
      }
      if (juice.length) busy = true;
      while (trail.length && now - trail[0].t > 240) trail.shift();
      if (trail.length) busy = true;
      if (stroke) busy = true;
      return busy;
    };

    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, L, L);
      if (!ready) return;

      // sombrinha na tábua
      const shadowRect = mode === 'sliced' ? slicesRect : wholeRect;
      ctx.fillStyle = 'rgba(80, 50, 25, 0.2)';
      ctx.beginPath();
      ctx.ellipse(L / 2, L - 10, shadowRect.w * 0.4, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      if ((mode === 'whole' || mode === 'pop') && wholeImg) {
        const e = mode === 'pop' ? popT : 0;
        const cx = wholeRect.x + wholeRect.w / 2;
        const cy = wholeRect.y + wholeRect.h / 2;
        const s = 1 - 0.4 * e;
        for (const pc of pieces) {
          if (pc.src.length < 3) continue;
          ctx.save();
          ctx.globalAlpha = 1 - e;
          ctx.translate(cx, cy);
          ctx.scale(s, s);
          ctx.translate(-cx, -cy);
          ctx.translate(pc.ox, pc.oy);
          ctx.beginPath();
          ctx.moveTo(pc.src[0].x, pc.src[0].y);
          for (let i = 1; i < pc.src.length; i++) ctx.lineTo(pc.src[i].x, pc.src[i].y);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(wholeImg, wholeRect.x, wholeRect.y, wholeRect.w, wholeRect.h);
          ctx.restore();
        }
      }
      if (slicesImg && (mode === 'pop' || mode === 'sliced')) {
        const t = mode === 'pop' ? popT : 1;
        const s = mode === 'pop' ? 0.45 + 0.55 * easeOutBack(t) : 1;
        const cx = slicesRect.x + slicesRect.w / 2;
        const cy = slicesRect.y + slicesRect.h / 2;
        ctx.save();
        ctx.globalAlpha = (mode === 'pop' ? Math.min(1, t * 1.8) : 1) * (dragging ? 0.3 : 1);
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.translate(-cx, -cy);
        ctx.drawImage(slicesImg, slicesRect.x, slicesRect.y, slicesRect.w, slicesRect.h);
        ctx.restore();
      }

      // suco / pedacinhos
      for (const j of juice) {
        ctx.globalAlpha = Math.max(0, Math.min(1, j.life / 300));
        ctx.fillStyle = j.color;
        ctx.beginPath();
        ctx.arc(j.x, j.y, j.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // rastro da lâmina
      if (trail.length > 1) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.shadowColor = 'rgba(255,255,255,0.95)';
        ctx.shadowBlur = 10;
        for (let i = 1; i < trail.length; i++) {
          const a = Math.max(0, 1 - (now - trail[i].t) / 240);
          if (a <= 0) continue;
          ctx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`;
          ctx.lineWidth = 1.2 + 4.2 * a;
          ctx.beginPath();
          ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y);
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    function tick(ts: number) {
      raf = 0;
      const now = performance.now();
      const dt = Math.min(Math.max(ts - lastTs, 0), 50);
      lastTs = ts;
      const busy = step(dt, now);
      draw(now);
      if (busy && !disposed) raf = requestAnimationFrame(tick);
    }

    /* ----------------------------- ponteiro ----------------------------- */

    const hideGhost = () => {
      if (ghostRef.current) ghostRef.current.style.display = 'none';
    };

    const onDown = (e: PointerEvent) => {
      if (!ready) return;
      e.preventDefault();
      soundEngine.unlock();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (mode === 'whole') {
        const p = toLocal(e);
        stroke = { id: e.pointerId, inside: false, first: null, last: null, lastJuice: null };
        trail.length = 0;
        pushTrail(p);
        lastStrokePt = p;
        if (inside(p)) {
          stroke.inside = true;
          stroke.first = p;
          stroke.last = p;
        }
        kick();
      } else if (mode === 'sliced') {
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
      }
    };

    const onMove = (e: PointerEvent) => {
      if (mode === 'whole' && stroke && stroke.id === e.pointerId) {
        e.preventDefault();
        const p = toLocal(e);
        const from = lastStrokePt ?? p;
        pushTrail(p);
        processSegment(from, p);
        lastStrokePt = p;
        kick();
      } else if (mode === 'sliced' && drag && drag.id === e.pointerId) {
        e.preventDefault();
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 10) {
          drag.moved = true;
          dragging = true;
          if (ghostRef.current) ghostRef.current.style.display = 'block';
          canvas.classList.remove('animate-bob');
          draw(performance.now());
        }
        if (drag.moved && ghostRef.current) {
          ghostRef.current.style.transform = `translate3d(${e.clientX - GHOST_SIZE / 2}px, ${e.clientY - GHOST_SIZE / 2}px, 0)`;
        }
      }
    };

    const endDrag = (e: PointerEvent, cancelled: boolean) => {
      const dg = drag;
      drag = null;
      hideGhost();
      if (dragging) {
        dragging = false;
        if (mode === 'sliced') canvas.classList.add('animate-bob');
        draw(performance.now());
      }
      if (!dg || cancelled) return;
      if (!dg.moved) {
        propsRef.current.onFeed();
        return;
      }
      const r = propsRef.current.getDogRect();
      const pad = 28;
      if (r && e.clientX >= r.left - pad && e.clientX <= r.right + pad && e.clientY >= r.top - pad && e.clientY <= r.bottom + pad) {
        propsRef.current.onFeed();
      }
    };

    const onUp = (e: PointerEvent) => {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (mode === 'whole' && stroke && stroke.id === e.pointerId) {
        if (stroke.inside) commitCut();
        stroke = null;
        lastStrokePt = null;
        kick();
      } else if (drag && drag.id === e.pointerId) {
        endDrag(e, false);
      }
    };

    const onCancel = (e: PointerEvent) => {
      if (stroke && stroke.id === e.pointerId) {
        stroke = null;
        lastStrokePt = null;
        kick();
      } else if (drag && drag.id === e.pointerId) {
        endDrag(e, true);
      }
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);

    /* ------------------------------ imagens ------------------------------ */

    Promise.all([loadImage('apple-whole'), loadImage('apple-slices')]).then(([w, s]) => {
      if (disposed) return;
      wholeImg = w.img;
      slicesImg = s.img;
      wholeRect = fitBottom(wholeImg, 240);
      slicesRect = fitBottom(slicesImg, 250);
      try {
        const off = document.createElement('canvas');
        off.width = L;
        off.height = L;
        const octx = off.getContext('2d');
        if (octx) {
          octx.drawImage(wholeImg, wholeRect.x, wholeRect.y, wholeRect.w, wholeRect.h);
          mask = octx.getImageData(0, 0, L, L).data;
        }
      } catch {
        mask = null; // canvas "tainted" → usa elipse aproximada
      }
      pieces = [{ src: rectPolygon(wholeRect.x, wholeRect.y, wholeRect.w, wholeRect.h), ox: 0, oy: 0, tx: 0, ty: 0 }];
      ready = true;
      draw(performance.now());
    });

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      hideGhost();
    };
  }, []);

  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        className="block h-full w-full select-none"
        style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
        aria-label="Maçã na tábua — deslize o dedo para cortar"
      />
      {createPortal(
        <div
          ref={ghostRef}
          className="pointer-events-none fixed left-0 top-0 z-[80] select-none"
          style={{ display: 'none', width: GHOST_SIZE, touchAction: 'none' }}
        >
          <SmartImage name="apple-slices" className="h-auto w-full drop-shadow-xl" />
        </div>,
        document.body,
      )}
    </div>
  );
}
