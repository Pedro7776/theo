import { useCallback, useEffect, useRef, useState } from 'react';
import { SkipForward } from 'lucide-react';
import SmartImage from './SmartImage';

const TRACKS = 6;
const src = (n: number) => `${import.meta.env.BASE_URL ?? '/'}music/faixa-${n + 1}.mp3`;

interface Props {
  muted: boolean;
}

/** Rádio do quarto: toque para ligar/desligar; o botão pequeno pula para a próxima faixa. */
export default function Radio({ muted }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [track, setTrack] = useState(0);
  const trackRef = useRef(0);

  const load = useCallback((n: number) => {
    const a = audioRef.current;
    if (!a) return;
    trackRef.current = n;
    setTrack(n);
    a.src = src(n);
    a.load();
  }, []);

  useEffect(() => {
    const a = new Audio();
    a.preload = 'none';
    a.src = src(0);
    a.addEventListener('ended', () => {
      const next = (trackRef.current + 1) % TRACKS;
      trackRef.current = next;
      setTrack(next);
      a.src = src(next);
      a.play().catch(() => setPlaying(false));
    });
    a.addEventListener('error', () => setPlaying(false));
    audioRef.current = a;
    return () => {
      a.pause();
      a.removeAttribute('src');
      a.load();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted;
  }, [muted]);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
      setPlaying(false);
    } else {
      a.muted = muted;
      a.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const next = () => {
    const a = audioRef.current;
    if (!a) return;
    load((trackRef.current + 1) % TRACKS);
    a.muted = muted;
    a.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  };

  return (
    <div className="absolute left-1/2 top-2 z-20 flex w-[112px] -translate-x-[8%] flex-col items-center" style={{ touchAction: 'manipulation' }}>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Desligar o rádio' : 'Ligar o rádio'}
        aria-pressed={playing}
        className={`block w-full select-none ${playing ? 'radio-playing' : ''}`}
      >
        <SmartImage name="radio" alt="" className="h-auto w-full drop-shadow-[0_4px_5px_rgba(60,40,25,0.35)]" draggable={false} />
      </button>
      <div className="-mt-1 flex items-center gap-1 rounded-full bg-cocoa/80 px-2 py-[2px] text-[10px] font-bold text-white">
        <span>{playing ? `Faixa ${track + 1}` : 'Rádio'}</span>
        <button type="button" onClick={next} aria-label="Próxima música" className="grid h-4 w-4 place-items-center rounded-full bg-white/20">
          <SkipForward size={10} />
        </button>
      </div>
    </div>
  );
}
