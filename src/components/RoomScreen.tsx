import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { GlassWater, Utensils } from 'lucide-react';
import { DOG_NAME } from '../config';
import type { DogState } from '../config';
import type { ImageName } from '../utils/assets';
import { soundEngine } from '../utils/soundEngine';
import AppleSlicerCanvas, { TARGET_CUTS } from './AppleSlicerCanvas';
import SmartImage from './SmartImage';
import Radio from './Radio';
import { ParticleLayer, useParticles } from './Particles';
import BouncyBall from './BouncyBall';
import DrinkBottle from './DrinkBottle';

/** TELA 1 — Quarto: carinho, corte da maçã, bebida, bolinha, fome/sede e abajur (ciclo de sono). */

type AppleStage = 'none' | 'whole' | 'sliced';

const DOG_IMAGE: Record<DogState, ImageName> = {
  normal: 'dog-normal',
  petting: 'dog-pet',
  eating: 'dog-pet',
  drinking: 'dog-pet',
  sleepy: 'dog-sleepy',
  sleeping: 'dog-sleep',
};

const DOG_ANIMATION: Record<DogState, string> = {
  normal: '',
  petting: 'animate-wiggle',
  eating: 'animate-chew',
  drinking: 'animate-sip',
  sleepy: '',
  sleeping: 'animate-breathe',
};

const PET_IDLE_MS = 1500;
const EAT_MS = 2500;
const DRINK_MS = 2000;
const FULL_AT = 97;
const LOW_AT = 25;
const APPLE_FOOD = 35;
const DRINK_WATER = 40;

function statColor(v: number): string {
  return v > 50 ? '#7FB086' : v > 25 ? '#F2B84B' : '#E5645F';
}

function StatBar({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/85 text-cocoa shadow-soft">{icon}</span>
      <div
        className="stat-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
      >
        <div className={`stat-fill ${value <= LOW_AT ? 'stat-low' : ''}`} style={{ width: `${value}%`, background: statColor(value) }} />
      </div>
    </div>
  );
}
const SLEEPY_MS = 1800;
const BUBBLE_MS = 2600;

type TimerKey = 'pet' | 'eat' | 'sleepy' | 'bubble';

interface RoomScreenProps {
  /** false quando a outra tela está visível (o ronco é pausado). */
  active: boolean;
  muted: boolean;
}

export default function RoomScreen({ active, muted }: RoomScreenProps) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const dogBoxRef = useRef<HTMLDivElement>(null);
  const { particles, spawn } = useParticles();

  const [dogState, setDogState] = useState<DogState>('normal');
  const [isLightOn, setIsLightOn] = useState(true);
  const [apple, setApple] = useState<AppleStage>('none');
  const [appleKey, setAppleKey] = useState(0);
  const [cuts, setCuts] = useState(0);
  const [bubble, setBubble] = useState<string | null>(null);
  const [hunger, setHunger] = useState(80);
  const [thirst, setThirst] = useState(75);

  // espelhos em ref para os handlers (evita closures velhas)
  const dogRef = useRef<DogState>('normal');
  const lightRef = useRef(true);
  const hungerRef = useRef(80);
  const thirstRef = useRef(75);
  const lastHeartRef = useRef(0);
  const timers = useRef<Record<TimerKey, number | null>>({ pet: null, eat: null, sleepy: null, bubble: null });
  const burstTimers = useRef<number[]>([]);

  const setDog = useCallback((s: DogState) => {
    dogRef.current = s;
    setDogState(s);
  }, []);

  const clearT = useCallback((k: TimerKey) => {
    const t = timers.current[k];
    if (t !== null) {
      window.clearTimeout(t);
      timers.current[k] = null;
    }
  }, []);

  const showBubble = useCallback(
    (msg: string) => {
      setBubble(msg);
      clearT('bubble');
      timers.current.bubble = window.setTimeout(() => {
        setBubble(null);
        timers.current.bubble = null;
      }, BUBBLE_MS);
    },
    [clearT],
  );

  const addStat = useCallback((kind: 'hunger' | 'thirst', amount: number) => {
    if (kind === 'hunger') {
      hungerRef.current = Math.min(100, hungerRef.current + amount);
      setHunger(hungerRef.current);
    } else {
      thirstRef.current = Math.min(100, thirstRef.current + amount);
      setThirst(thirstRef.current);
    }
  }, []);

  /** Posição (relativa à cena) de um ponto do cachorro, em fração da caixa dele. */
  const dogPoint = useCallback((fx: number, fy: number) => {
    const s = sceneRef.current?.getBoundingClientRect();
    const d = dogBoxRef.current?.getBoundingClientRect();
    if (!s || !d) return null;
    return { x: d.left - s.left + d.width * fx, y: d.top - s.top + d.height * fy };
  }, []);

  /* ----------------------------- carinho rápido ----------------------------- */

  const pet = useCallback(
    (clientX: number, clientY: number) => {
      if (!lightRef.current) return;
      const s = dogRef.current;
      if (s !== 'normal' && s !== 'petting') return;
      if (s !== 'petting') setDog('petting');

      const now = performance.now();
      if (now - lastHeartRef.current > 240) {
        lastHeartRef.current = now;
        const r = sceneRef.current?.getBoundingClientRect();
        if (r) spawn('heart', clientX - r.left, clientY - r.top - 24);
      }
      soundEngine.play('petHappy'); // o cooldown fica dentro do soundEngine
      clearT('pet');
      timers.current.pet = window.setTimeout(() => {
        timers.current.pet = null;
        if (dogRef.current === 'petting') setDog('normal');
      }, PET_IDLE_MS);
    },
    [clearT, setDog, spawn],
  );

  const fallAsleep = useCallback(() => {
    clearT('sleepy');
    if (!lightRef.current && dogRef.current === 'sleepy') setDog('sleeping');
  }, [clearT, setDog]);

  const onDogDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (dogRef.current === 'sleepy') {
      fallAsleep();
      return;
    }
    if (lightRef.current && timers.current.bubble === null) {
      if (hungerRef.current <= LOW_AT) showBubble('Estou com fome!');
      else if (thirstRef.current <= LOW_AT) showBubble('Estou com sede!');
    }
    pet(e.clientX, e.clientY);
  };

  const onDogMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0) return; // só conta quando o dedo/mouse está pressionado
    pet(e.clientX, e.clientY);
  };

  /* --------------------------------- abajur --------------------------------- */

  const toggleLamp = () => {
    soundEngine.play('switch');
    clearT('pet');
    clearT('eat');
    clearT('sleepy');
    if (lightRef.current) {
      // apagando
      lightRef.current = false;
      setIsLightOn(false);
      setBubble(null);
      setDog('sleepy');
      timers.current.sleepy = window.setTimeout(fallAsleep, SLEEPY_MS);
    } else {
      // acendendo
      lightRef.current = true;
      setIsLightOn(true);
      soundEngine.stopSnore();
      setDog('normal');
    }
  };

  /* ---------------------------------- maçã ---------------------------------- */

  const takeApple = () => {
    soundEngine.play('pop');
    setCuts(0);
    setAppleKey((k) => k + 1);
    setApple('whole');
  };

  const feed = useCallback(() => {
    if (!lightRef.current) {
      showBubble('Está escuro para comer! Acenda o abajur');
      return;
    }
    if (dogRef.current === 'eating' || dogRef.current === 'drinking') return;
    if (hungerRef.current >= FULL_AT) {
      showBubble('Já estou de barriga cheia!');
      return;
    }
    addStat('hunger', APPLE_FOOD);
    setApple('none');
    clearT('pet');
    clearT('eat');
    clearT('sleepy');
    setDog('eating');
    soundEngine.play('eat');
    // chuva de corações
    for (let i = 0; i < 8; i++) {
      const t = window.setTimeout(() => {
        const p = dogPoint(0.3 + Math.random() * 0.4, 0.1 + Math.random() * 0.25);
        if (p) spawn('heart', p.x, p.y);
      }, i * 230);
      burstTimers.current.push(t);
    }
    timers.current.eat = window.setTimeout(() => {
      timers.current.eat = null;
      if (dogRef.current === 'eating') setDog('normal');
    }, EAT_MS);
  }, [addStat, clearT, dogPoint, setDog, showBubble, spawn]);

  const drink = useCallback(() => {
    if (!lightRef.current) {
      showBubble('Está escuro para beber! Acenda o abajur');
      return;
    }
    if (dogRef.current === 'eating' || dogRef.current === 'drinking') return;
    if (thirstRef.current >= FULL_AT) {
      showBubble('Já bebi bastante!');
      return;
    }
    addStat('thirst', DRINK_WATER);
    clearT('pet');
    clearT('eat');
    clearT('sleepy');
    setDog('drinking');
    soundEngine.play('drink');
    for (let i = 0; i < 5; i++) {
      const t = window.setTimeout(() => {
        const p = dogPoint(0.3 + Math.random() * 0.4, 0.1 + Math.random() * 0.25);
        if (p) spawn('heart', p.x, p.y);
      }, i * 350);
      burstTimers.current.push(t);
    }
    timers.current.eat = window.setTimeout(() => {
      timers.current.eat = null;
      if (dogRef.current === 'drinking') setDog('normal');
    }, DRINK_MS);
  }, [addStat, clearT, dogPoint, setDog, showBubble, spawn]);

  const getDogRect = useCallback(() => dogBoxRef.current?.getBoundingClientRect() ?? null, []);
  const onCut = useCallback((n: number) => setCuts(n), []);
  const onSliced = useCallback(() => setApple('sliced'), []);

  /* --------------------------------- efeitos -------------------------------- */

  // fome e sede diminuem com o tempo (mais devagar enquanto ele dorme)
  useEffect(() => {
    if (!active) return undefined;
    const iv = window.setInterval(() => {
      const k = dogRef.current === 'sleeping' ? 0.4 : 1;
      hungerRef.current = Math.max(0, hungerRef.current - 0.35 * k);
      thirstRef.current = Math.max(0, thirstRef.current - 0.5 * k);
      setHunger(hungerRef.current);
      setThirst(thirstRef.current);
    }, 1000);
    return () => window.clearInterval(iv);
  }, [active]);

  // ronco em loop enquanto dorme (e a tela está visível e o som ligado)
  useEffect(() => {
    if (active && dogState === 'sleeping' && !muted) {
      soundEngine.startSnore();
      return () => soundEngine.stopSnore();
    }
    return undefined;
  }, [active, dogState, muted]);

  // "Zzz" subindo enquanto dorme
  useEffect(() => {
    if (!(active && dogState === 'sleeping')) return undefined;
    const emit = () => {
      const p = dogPoint(0.72, 0.28);
      if (p) spawn('zzz', p.x, p.y);
    };
    emit();
    const iv = window.setInterval(emit, 1100);
    return () => window.clearInterval(iv);
  }, [active, dogState, dogPoint, spawn]);

  // limpa tudo ao desmontar
  useEffect(
    () => () => {
      (Object.keys(timers.current) as TimerKey[]).forEach((k) => {
        const t = timers.current[k];
        if (t !== null) window.clearTimeout(t);
      });
      burstTimers.current.forEach((t) => window.clearTimeout(t));
      soundEngine.stopSnore();
    },
    [],
  );

  const boardText =
    apple === 'whole'
      ? `Deslize o dedo sobre a maçã (${cuts}/${TARGET_CUTS})`
      : apple === 'sliced'
        ? 'Arraste ou toque para dar ao cachorro!'
        : 'Tábua de cortar';

  return (
    <div
      ref={sceneRef}
      className="bg-room relative flex h-full w-full touch-none select-none flex-col overflow-hidden"
      style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
    >
      <div className="bg-floor pointer-events-none absolute inset-x-0 bottom-0 h-[36%]" />

      {/* barras de fome e sede */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 flex w-[150px] flex-col gap-1.5">
        <StatBar label="Fome" value={hunger} icon={<Utensils size={15} />} />
        <StatBar label="Sede" value={thirst} icon={<GlassWater size={15} />} />
      </div>

      <Radio muted={muted} />

      {/* cachorro */}
      <div className="relative z-10 flex min-h-0 flex-1 items-end justify-center px-4 pb-1 pt-16">
        <div
          ref={dogBoxRef}
          className="relative flex h-full max-w-full touch-none items-end justify-center"
          style={{ touchAction: 'none' }}
          onPointerDown={onDogDown}
          onPointerMove={onDogMove}
        >
          <SmartImage
            name={DOG_IMAGE[dogState]}
            alt={`${DOG_NAME}`}
            className={`dog-img h-full w-auto max-w-full select-none object-contain object-bottom drop-shadow-[0_8px_10px_rgba(80,50,25,0.25)] ${DOG_ANIMATION[dogState]}`}
          />
        </div>
        <DrinkBottle onUse={drink} getDogRect={getDogRect} disabled={dogState === 'eating' || dogState === 'drinking'} />
      </div>

      {/* tábua + maçã */}
      <div className="relative z-10 flex shrink-0 flex-col items-center pb-[max(env(safe-area-inset-bottom),14px)]">
        <div className="relative" style={{ width: 'clamp(170px, 31dvh, 270px)', height: 'clamp(170px, 31dvh, 270px)' }}>
          {apple === 'none' ? (
            <div className="absolute inset-0 flex items-end justify-center pb-5">
              <button type="button" className="btn-pill" onClick={takeApple}>
                Pegar Maçã
              </button>
            </div>
          ) : (
            <div className="animate-pop absolute inset-0">
              <AppleSlicerCanvas key={appleKey} onCut={onCut} onSliced={onSliced} onFeed={feed} getDogRect={getDogRect} />
            </div>
          )}
        </div>
        <div className="board -mt-3 flex items-center justify-center px-4">
          <span className="board-text">{boardText}</span>
        </div>
      </div>

      {bubble && (
        <div className="speech-bubble animate-pop absolute left-3 top-[4.6rem] z-40 max-w-[calc(100%-6.5rem)]" role="status">
          {bubble}
        </div>
      )}

      <BouncyBall boundsRef={sceneRef} />

      {/* partículas (corações / Zzz) — acima do escurecimento */}
      <ParticleLayer particles={particles} className="z-[35]" />

      {/* camada escura aconchegante */}
      <div
        className="pointer-events-none absolute inset-0 z-30"
        style={{ background: 'rgba(8, 12, 28, 0.78)', opacity: isLightOn ? 0 : 1, transition: 'opacity 400ms ease' }}
        aria-hidden="true"
      />

      {/* abajur — acima do escurecimento para poder acender de novo */}
      <button
        type="button"
        onClick={toggleLamp}
        aria-label={isLightOn ? 'Apagar o abajur' : 'Acender o abajur'}
        aria-pressed={isLightOn}
        className="absolute right-2 top-2 z-40 grid place-items-center rounded-3xl p-2"
        style={{ touchAction: 'manipulation' }}
      >
        <span
          className="pointer-events-none absolute -inset-6 rounded-full"
          style={{
            background: 'radial-gradient(circle at 50% 28%, rgba(255,214,120,0.75), rgba(255,214,120,0) 68%)',
            opacity: isLightOn ? 1 : 0,
            transition: 'opacity 400ms ease',
          }}
        />
        {!isLightOn && <span className="lamp-hint pointer-events-none absolute inset-0 rounded-3xl" />}
        <span className="relative block h-[128px] w-[53px]">
          <SmartImage
            name="lamp-off"
            className="absolute inset-0 h-full w-full object-contain"
            style={{ opacity: isLightOn ? 0 : 1, transition: 'opacity 300ms ease' }}
          />
          <SmartImage
            name="lamp-on"
            className="absolute inset-0 h-full w-full object-contain"
            style={{ opacity: isLightOn ? 1 : 0, transition: 'opacity 300ms ease' }}
          />
        </span>
      </button>
    </div>
  );
}
