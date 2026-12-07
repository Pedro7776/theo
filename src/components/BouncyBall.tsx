import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { soundEngine } from '../utils/soundEngine';
import SmartImage from './SmartImage';

/**
 * Bolinha de brinquedo: arraste e solte (jogue) — ela quica nas bordas da tela do quarto
 * com inércia, perde velocidade aos poucos e para. Toque nela de novo para pegar.
 */

const SIZE = 64;
const R = SIZE / 2;
const MAX_SPEED = 2.4; // px/ms
const RESTITUTION = 0.88;
const FRICTION_PER_FRAME = 0.994;
const STOP_SPEED = 0.02;

interface Props {
  /** Elemento cujas bordas a bolinha usa como "paredes". */
  boundsRef: RefObject<HTMLElement>;
}

interface Sample {
  t: number;
  x: number;
  y: number;
}

export default function BouncyBall({ boundsRef }: Props) {
  const ballRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ballRef.current;
    const boundsMaybe = boundsRef.current;
    if (!el || !boundsMaybe) return undefined;
    const bounds: HTMLElement = boundsMaybe;

    const s = { x: 0, y: 0, vx: 0, vy: 0, rot: 0, placed: false, dragging: false, id: -1 };
    let samples: Sample[] = [];
    let raf = 0;
    let lastTs = 0;
    let disposed = false;

    const apply = () => {
      el.style.transform = `translate3d(${(s.x - R).toFixed(1)}px, ${(s.y - R).toFixed(1)}px, 0) rotate(${s.rot.toFixed(1)}deg)`;
    };

    /** Posiciona/ajusta dentro dos limites atuais. Retorna false se a cena está oculta. */
    const place = (): boolean => {
      const w = bounds.clientWidth;
      const h = bounds.clientHeight;
      if (!w || !h) return false;
      if (!s.placed) {
        s.x = w - 48;
        s.y = h * 0.52;
        s.placed = true;
      }
      s.x = Math.min(w - R, Math.max(R, s.x));
      s.y = Math.min(h - R, Math.max(R, s.y));
      apply();
      return true;
    };

    const kick = () => {
      if (raf || disposed) return;
      lastTs = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const hit = (speed: number) => {
      const k = Math.min(1, speed / MAX_SPEED);
      if (k > 0.06) {
        soundEngine.bounce(k);
        if (k > 0.35) soundEngine.vibrate(8, 90);
      }
    };

    function tick(ts: number) {
      raf = 0;
      const w = bounds.clientWidth;
      const h = bounds.clientHeight;
      if (!w || !h) return; // cena escondida: o ResizeObserver reinicia quando voltar
      const dt = Math.min(Math.max(ts - lastTs, 0), 40);
      lastTs = ts;

      if (!s.dragging) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.x < R) {
          s.x = R;
          if (s.vx < 0) {
            hit(-s.vx);
            s.vx = -s.vx * RESTITUTION;
          }
        } else if (s.x > w - R) {
          s.x = w - R;
          if (s.vx > 0) {
            hit(s.vx);
            s.vx = -s.vx * RESTITUTION;
          }
        }
        if (s.y < R) {
          s.y = R;
          if (s.vy < 0) {
            hit(-s.vy);
            s.vy = -s.vy * RESTITUTION;
          }
        } else if (s.y > h - R) {
          s.y = h - R;
          if (s.vy > 0) {
            hit(s.vy);
            s.vy = -s.vy * RESTITUTION;
          }
        }
        const f = Math.pow(FRICTION_PER_FRAME, dt / 16.67);
        s.vx *= f;
        s.vy *= f;
        s.rot += s.vx * dt * 0.35;
        if (Math.hypot(s.vx, s.vy) < STOP_SPEED) {
          s.vx = 0;
          s.vy = 0;
        }
      }
      apply();
      if (s.dragging || s.vx !== 0 || s.vy !== 0) raf = requestAnimationFrame(tick);
    }

    const local = (e: PointerEvent) => {
      const r = bounds.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      soundEngine.unlock();
      s.dragging = true;
      s.id = e.pointerId;
      s.vx = 0;
      s.vy = 0;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const p = local(e);
      samples = [{ t: performance.now(), x: p.x, y: p.y }];
      kick();
    };

    const onMove = (e: PointerEvent) => {
      if (!s.dragging || e.pointerId !== s.id) return;
      e.preventDefault();
      const p = local(e);
      const w = bounds.clientWidth;
      const h = bounds.clientHeight;
      s.x = Math.min(w - R, Math.max(R, p.x));
      s.y = Math.min(h - R, Math.max(R, p.y));
      const now = performance.now();
      samples.push({ t: now, x: p.x, y: p.y });
      samples = samples.filter((q) => now - q.t < 120);
      apply();
    };

    const onUp = (e: PointerEvent) => {
      if (!s.dragging || e.pointerId !== s.id) return;
      s.dragging = false;
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const now = performance.now();
      const recent = samples.filter((q) => now - q.t < 100);
      if (recent.length >= 2) {
        const a = recent[0];
        const b = recent[recent.length - 1];
        const dt = Math.max(1, b.t - a.t);
        let vx = (b.x - a.x) / dt;
        let vy = (b.y - a.y) / dt;
        const sp = Math.hypot(vx, vy);
        if (sp > MAX_SPEED) {
          vx = (vx / sp) * MAX_SPEED;
          vy = (vy / sp) * MAX_SPEED;
        }
        s.vx = sp < 0.08 ? 0 : vx;
        s.vy = sp < 0.08 ? 0 : vy;
      }
      samples = [];
      kick();
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);

    const ro = new ResizeObserver(() => {
      if (place()) kick();
    });
    ro.observe(bounds);
    place();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
  }, [boundsRef]);

  return (
    <div
      ref={ballRef}
      className="absolute left-0 top-0 z-[25] select-none"
      style={{ width: SIZE, height: SIZE, touchAction: 'none', willChange: 'transform', cursor: 'grab' }}
      role="button"
      aria-label="Bolinha: arraste e solte para jogar"
    >
      <SmartImage name="ball" className="pointer-events-none h-full w-full object-contain drop-shadow-[0_5px_5px_rgba(0,0,0,0.3)]" />
    </div>
  );
}
