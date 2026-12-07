import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import SmartImage from './SmartImage';

interface Props {
  /** Toque, ou soltar em cima do cachorro. */
  onUse: () => void;
  getDogRect: () => DOMRect | null;
  disabled?: boolean;
}

const GHOST_W = 54;

/** Garrafa de gengibirra: toque nela ou arraste até o cachorro para ele beber. */
export default function DrinkBottle({ onUse, getDogRect, disabled = false }: Props) {
  const ghostRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; sx: number; sy: number; moved: boolean } | null>(null);

  const showGhost = (x: number, y: number) => {
    const g = ghostRef.current;
    if (!g) return;
    g.style.display = 'block';
    g.style.transform = `translate3d(${x - GHOST_W / 2}px, ${y - 90}px, 0) rotate(-12deg)`;
  };
  const hideGhost = () => {
    if (ghostRef.current) ghostRef.current.style.display = 'none';
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (disabled) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
  };

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 10) d.moved = true;
    if (d.moved) showGhost(e.clientX, e.clientY);
  };

  const up = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    hideGhost();
    if (cancelled) return;
    if (!d.moved) {
      onUse();
      return;
    }
    const r = getDogRect();
    const pad = 28;
    if (r && e.clientX >= r.left - pad && e.clientX <= r.right + pad && e.clientY >= r.top - pad && e.clientY <= r.bottom + pad) {
      onUse();
    }
  };

  return (
    <>
      <div
        className="absolute bottom-1 left-1 z-20 select-none rounded-2xl p-1.5"
        style={{ touchAction: 'none', opacity: disabled ? 0.45 : 1, transition: 'opacity 200ms ease' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e: ReactPointerEvent<HTMLDivElement>) => up(e, false)}
        onPointerCancel={(e: ReactPointerEvent<HTMLDivElement>) => up(e, true)}
        role="button"
        aria-label="Gengibirra: toque ou arraste até o cachorro para ele beber"
      >
        <SmartImage
          name="drink"
          className="pointer-events-none h-[clamp(84px,14dvh,120px)] w-auto drop-shadow-[0_6px_6px_rgba(0,0,0,0.25)]"
        />
      </div>
      {createPortal(
        <div
          ref={ghostRef}
          className="pointer-events-none fixed left-0 top-0 z-[80] select-none"
          style={{ display: 'none', width: GHOST_W }}
        >
          <SmartImage name="drink" className="h-auto w-full drop-shadow-xl" />
        </div>,
        document.body,
      )}
    </>
  );
}
