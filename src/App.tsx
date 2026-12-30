import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { DOG_NAME } from './config';
import type { FurBackground, ScreenId } from './config';
import { soundEngine } from './utils/soundEngine';
import { preloadAllImages } from './utils/assets';
import RoomScreen from './components/RoomScreen';
import FurPettingCanvas from './components/FurPettingCanvas';
import RobotScreen from './components/RobotScreen';
import BattleScreen from './components/BattleScreen';

export default function App() {
  const [screen, setScreen] = useState<ScreenId>('room');
  const [muted, setMuted] = useState(false);
  const [furBg, setFurBg] = useState<FurBackground>('grass');

  useEffect(() => {
    document.title = `Carinho no ${DOG_NAME}`;
    soundEngine.init();
    preloadAllImages();
    // desbloqueia AudioContext + <audio> no primeiro toque (iOS Safari / Android Chrome)
    const unlock = () => soundEngine.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  const toggleMute = () => {
    const next = !muted;
    soundEngine.unlock();
    soundEngine.setMuted(next);
    setMuted(next);
    if (!next) soundEngine.play('pop');
  };

  const go = (id: ScreenId) => {
    if (id === screen) return;
    if (id === 'robot' && screen === 'battle') { setScreen('robot'); return; }
    soundEngine.play('pop');
    setScreen(id);
  };

  const tab = (id: ScreenId, label: string, activeColor: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={screen === id || (id === 'robot' && screen === 'battle')}
      onClick={() => go(id)}
      className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl text-base font-extrabold transition active:scale-[0.97] ${
        screen === id || (id === 'robot' && screen === 'battle') ? `${activeColor} text-white shadow-pill` : 'bg-cream2 text-cocoa/80'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="mx-auto flex h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-cream font-round text-cocoa shadow-soft">
      <header className="z-50 shrink-0 bg-cream px-3 pb-2 pt-[max(env(safe-area-inset-top),0.5rem)] shadow-[0_2px_12px_rgba(107,79,58,0.12)]">
        <div className="flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate text-xl font-extrabold tracking-tight">Carinho no {DOG_NAME}</h1>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Ligar o som' : 'Desligar o som (mudo)'}
            aria-pressed={muted}
            className={`grid h-12 w-12 shrink-0 place-items-center rounded-full shadow-pill transition active:scale-95 ${
              muted ? 'bg-cream2 text-cocoa/70' : 'bg-sage text-white'
            }`}
          >
            {muted ? <VolumeX size={24} /> : <Volume2 size={24} />}
          </button>
        </div>
        <nav className="mt-2 grid grid-cols-[1fr_1fr_1.45fr] gap-2" role="tablist" aria-label="Telas do jogo">
          {tab('room', 'Quarto', 'bg-sage')}
          {tab('fur', 'Carinho', 'bg-blush')}
          {tab('robot', 'Entrar no Robô', 'bg-cocoa')}
        </nav>
      </header>

      <main className="relative min-h-0 flex-1">
        {/* o quarto continua montado (mantém luz/maçã/sono) e só fica escondido */}
        <div className={screen === 'room' ? 'h-full' : 'hidden'}>
          <RoomScreen active={screen === 'room'} muted={muted} />
        </div>
        {screen === 'fur' && <FurPettingCanvas background={furBg} onBackgroundChange={setFurBg} />}
        {screen === 'robot' && <RobotScreen active onEnterEva={() => setScreen('battle')} />}
        {screen === 'battle' && <BattleScreen onExit={() => setScreen('robot')} />}
      </main>
    </div>
  );
}
