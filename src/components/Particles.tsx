import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

export type ParticleKind = 'heart' | 'zzz';

export interface Particle {
  id: number;
  kind: ParticleKind;
  x: number;
  y: number;
  dx: number;
  size: number;
  char: string;
}

const MAX_PARTICLES = 40;
const LIFETIME_MS = 1700;

/** Partículas flutuantes (corações / Zzz) renderizadas em HTML + CSS. */
export function useParticles() {
  const [particles, setParticles] = useState<Particle[]>([]);
  const idRef = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current = [];
    },
    [],
  );

  const spawn = useCallback((kind: ParticleKind, x: number, y: number) => {
    idRef.current += 1;
    const id = idRef.current;
    const p: Particle =
      kind === 'heart'
        ? { id, kind, x: x + (Math.random() * 30 - 15), y, dx: Math.random() * 50 - 25, size: 18 + Math.random() * 14, char: '' }
        : { id, kind, x, y, dx: 14 + Math.random() * 18, size: 18 + Math.random() * 12, char: Math.random() > 0.5 ? 'Z' : 'z' };
    setParticles((prev) => [...prev.slice(-(MAX_PARTICLES - 1)), p]);
    const t = window.setTimeout(() => {
      setParticles((prev) => prev.filter((q) => q.id !== id));
      timers.current = timers.current.filter((v) => v !== t);
    }, LIFETIME_MS);
    timers.current.push(t);
  }, []);

  return { particles, spawn };
}

function Heart({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2 0 3.7 1.1 5.4 3.1 1.7-2 3.4-3.1 5.4-3.1 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z"
        fill="#F4799B"
        stroke="#fff"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function ParticleLayer({ particles, className = '' }: { particles: Particle[]; className?: string }) {
  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
      {particles.map((p) => {
        const style = { left: p.x, top: p.y, '--dx': `${p.dx}px` } as CSSProperties;
        return p.kind === 'heart' ? (
          <span key={p.id} className="particle animate-float-up" style={style}>
            <Heart size={p.size} />
          </span>
        ) : (
          <span
            key={p.id}
            className="particle animate-float-up font-round font-extrabold text-indigo-100"
            style={{ ...style, fontSize: p.size, textShadow: '0 1px 6px rgba(80,90,200,.9)' }}
          >
            {p.char}
          </span>
        );
      })}
    </div>
  );
}
