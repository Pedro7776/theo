/**
 * soundEngine.ts — gerenciador de áudio centralizado.
 *
 * - Toca os MP3 de /public/sounds quando existem.
 * - Se um MP3 não existir / falhar, sintetiza o som automaticamente via Web Audio API.
 * - Desbloqueia AudioContext + HTMLAudioElement no primeiro pointerdown (iOS Safari / Android Chrome).
 * - Sintetizador contínuo de "atrito no pelo" (ruído rosa → bandpass → gain).
 * - Vibração protegida (nunca gera erro no Safari/iOS).
 */

export type SoundName = 'pop' | 'chop' | 'eat' | 'drink' | 'petHappy' | 'switch' | 'snore' | 'bounce';

/** Sons que só existem sintetizados (não têm MP3). */
type FileSoundName = Exclude<SoundName, 'bounce'>;

type AudioStatus = 'unknown' | 'ok' | 'failed';

interface Sample {
  el: HTMLAudioElement;
  status: AudioStatus;
}

const FILES: Record<FileSoundName, string> = {
  pop: 'pop.mp3',
  chop: 'chop.mp3',
  eat: 'eat.mp3',
  drink: 'drink.mp3',
  petHappy: 'pet-happy.mp3',
  switch: 'switch.mp3',
  snore: 'snore.mp3',
};

/** Tempo mínimo (ms) entre duas execuções do mesmo som — evita áudio "encavalado". */
const COOLDOWN_MS: Record<SoundName, number> = {
  pop: 50,
  chop: 120,
  eat: 800,
  drink: 800,
  bounce: 60,
  petHappy: 2200,
  switch: 120,
  snore: 0,
};

const SNORE_VOLUME = 0.35;

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private samples: Partial<Record<SoundName, Sample>> = {};
  private initialized = false;
  private unlocked = false;
  private muted = false;
  private lastPlayed: Partial<Record<SoundName, number>> = {};

  // ronco
  private snoring = false;
  private snoreSynth: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private snoreBuffer: AudioBuffer | null = null;

  // pelo
  private noiseBuffer: AudioBuffer | null = null;
  private fur: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private furStopTimer: number | null = null;

  private lastVibrate = 0;

  /* ------------------------------------------------------------------ */
  /* Inicialização / desbloqueio                                         */
  /* ------------------------------------------------------------------ */

  /** Cria os HTMLAudioElement (sem tocar nada). Seguro chamar várias vezes. */
  init(): void {
    if (this.initialized || typeof Audio === 'undefined') return;
    this.initialized = true;
    const base = import.meta.env.BASE_URL ?? '/';
    (Object.keys(FILES) as FileSoundName[]).forEach((name) => {
      try {
        const el = new Audio();
        el.preload = 'auto';
        if (name === 'snore') {
          el.loop = true;
          el.volume = SNORE_VOLUME;
        }
        const sample: Sample = { el, status: 'unknown' };
        el.addEventListener('canplaythrough', () => {
          if (sample.status !== 'failed') sample.status = 'ok';
        });
        el.addEventListener('error', () => {
          sample.status = 'failed';
          // se o ronco real falhar enquanto ele deveria estar tocando, entra o sintetizado
          if (name === 'snore' && this.snoring && !this.muted) this.startSynthSnore();
        });
        el.src = `${base}sounds/${FILES[name]}`;
        this.samples[name] = sample;
      } catch {
        /* ignora — o fallback sintetizado cobre */
      }
    });
  }

  /**
   * Chamar em TODO pointerdown (é barato e idempotente):
   * cria/retoma o AudioContext e "destrava" os elementos <audio> no primeiro toque.
   */
  unlock(): void {
    this.init();
    const Ctor = getAudioContextCtor();
    if (Ctor && !this.ctx) {
      try {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => undefined);
    }
    if (this.ctx && !this.unlocked) {
      // buffer silencioso — necessário no iOS para liberar o contexto
      try {
        const buf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        /* ignore */
      }
    }
    if (!this.unlocked) {
      this.unlocked = true;
      (Object.keys(this.samples) as SoundName[]).forEach((name) => {
        const s = this.samples[name];
        if (!s || s.status === 'failed') return;
        const el = s.el;
        const wasMuted = el.muted;
        el.muted = true;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (!(name === 'snore' && this.snoring)) {
              el.pause();
              el.currentTime = 0;
              el.muted = wasMuted;
            } else {
              el.muted = wasMuted;
            }
          }).catch(() => {
            el.muted = wasMuted;
          });
        }
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Mute / vibração                                                     */
  /* ------------------------------------------------------------------ */

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.01);
    }
    if (muted) {
      this.stopSnore();
      this.stopFur(true);
      (Object.keys(this.samples) as SoundName[]).forEach((n) => {
        const s = this.samples[n];
        if (s) {
          try {
            s.el.pause();
            s.el.currentTime = 0;
          } catch {
            /* ignore */
          }
        }
      });
    }
  }

  /** Vibração segura (Safari/iOS não tem navigator.vibrate). Respeita o mudo. */
  vibrate(ms: number, minIntervalMs = 0): void {
    if (this.muted) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const now = performance.now();
    if (now - this.lastVibrate < minIntervalMs) return;
    this.lastVibrate = now;
    try {
      navigator.vibrate(ms);
    } catch {
      /* ignore */
    }
  }

  /* ------------------------------------------------------------------ */
  /* Sons pontuais                                                       */
  /* ------------------------------------------------------------------ */

  play(name: SoundName): void {
    if (this.muted) return;
    const now = performance.now();
    const last = this.lastPlayed[name] ?? -Infinity;
    if (now - last < COOLDOWN_MS[name]) return;
    this.lastPlayed[name] = now;

    const s = this.samples[name];
    if (s && s.status !== 'failed') {
      try {
        s.el.currentTime = 0;
        const p = s.el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            s.status = 'failed';
            this.synth(name);
          });
        }
        return;
      } catch {
        /* cai para o sintetizado */
      }
    }
    this.synth(name);
  }

  /* ------------------------------------------------------------------ */
  /* Ronco em loop                                                       */
  /* ------------------------------------------------------------------ */

  startSnore(): void {
    if (this.muted || this.snoring) return;
    this.snoring = true;
    const s = this.samples.snore;
    if (s && s.status !== 'failed') {
      try {
        s.el.loop = true;
        s.el.volume = SNORE_VOLUME;
        s.el.muted = false;
        s.el.currentTime = 0;
        const p = s.el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            s.status = 'failed';
            if (this.snoring && !this.muted) this.startSynthSnore();
          });
        }
        return;
      } catch {
        /* cai para o sintetizado */
      }
    }
    this.startSynthSnore();
  }

  stopSnore(): void {
    this.snoring = false;
    const s = this.samples.snore;
    if (s) {
      try {
        s.el.pause();
        s.el.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
    this.stopSynthSnore();
  }

  private startSynthSnore(): void {
    if (this.snoreSynth || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    if (!this.snoreBuffer) this.snoreBuffer = this.makeSnoreBuffer(ctx);
    const src = ctx.createBufferSource();
    src.buffer = this.snoreBuffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = SNORE_VOLUME;
    src.connect(gain);
    gain.connect(this.master);
    src.start();
    this.snoreSynth = { src, gain };
  }

  private stopSynthSnore(): void {
    if (!this.snoreSynth) return;
    try {
      this.snoreSynth.src.stop();
    } catch {
      /* ignore */
    }
    try {
      this.snoreSynth.src.disconnect();
      this.snoreSynth.gain.disconnect();
    } catch {
      /* ignore */
    }
    this.snoreSynth = null;
  }

  /** Um ciclo de respiração de ~3.4 s: inspira (suave) → ronquinho (chiado com "trepidação"). */
  private makeSnoreBuffer(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const dur = 3.4;
    const buf = ctx.createBuffer(1, Math.floor(sr * dur), sr);
    const d = buf.getChannelData(0);
    let lp = 0;
    let lp2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const white = Math.random() * 2 - 1;
      lp += (white - lp) * 0.06;
      lp2 += (lp - lp2) * 0.12;
      let env = 0;
      let rattle = 1;
      if (t < 1.1) {
        // inspirando
        env = Math.sin((t / 1.1) * Math.PI) * 0.55;
      } else if (t > 1.45 && t < 2.9) {
        // roncando
        const u = (t - 1.45) / 1.45;
        env = Math.sin(u * Math.PI) * 0.95;
        rattle = 0.55 + 0.45 * Math.sin(2 * Math.PI * 27 * t);
      }
      d[i] = lp2 * 5 * env * rattle;
    }
    return buf;
  }

  /* ------------------------------------------------------------------ */
  /* Atrito no pelo (Web Audio contínuo)                                 */
  /* ------------------------------------------------------------------ */

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    // ruído rosa (Paul Kellet)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.3;
      b6 = w * 0.115926;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  /** Liga o sintetizador de pelo (ganho começa em 0). */
  startFur(): void {
    if (this.muted || !this.ctx || !this.master) return;
    if (this.furStopTimer !== null) {
      window.clearTimeout(this.furStopTimer);
      this.furStopTimer = null;
    }
    if (this.fur) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 1.8;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    this.fur = { src, filter, gain };
  }

  /**
   * speedNorm: 0..1 (velocidade do dedo normalizada).
   * Mapeia para gain 0..0.25 e frequência 700..2400 Hz, com suavização.
   */
  updateFur(speedNorm: number): void {
    if (!this.fur || !this.ctx || this.muted) return;
    const s = Math.max(0, Math.min(1, speedNorm));
    const t = this.ctx.currentTime;
    this.fur.gain.gain.setTargetAtTime(s * 0.25, t, 0.05);
    this.fur.filter.frequency.setTargetAtTime(700 + s * 1700, t, 0.05);
  }

  /** Reduz o ganho rapidamente a 0 e desliga a fonte pouco depois. */
  stopFur(immediate = false): void {
    const fur = this.fur;
    if (!fur || !this.ctx) {
      this.fur = null;
      return;
    }
    fur.gain.gain.setTargetAtTime(0, this.ctx.currentTime, immediate ? 0.005 : 0.03);
    if (this.furStopTimer !== null) window.clearTimeout(this.furStopTimer);
    const kill = () => {
      try {
        fur.src.stop();
        fur.src.disconnect();
        fur.filter.disconnect();
        fur.gain.disconnect();
      } catch {
        /* ignore */
      }
      if (this.fur === fur) this.fur = null;
      this.furStopTimer = null;
    };
    if (immediate) kill();
    else this.furStopTimer = window.setTimeout(kill, 250);
  }

  /* ------------------------------------------------------------------ */
  /* Sons sintetizados (fallback)                                        */
  /* ------------------------------------------------------------------ */

  private noiseBurst(
    when: number,
    dur: number,
    opts: { type: BiquadFilterType; freq: number; q?: number; gain: number; attack?: number },
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.value = opts.freq;
    filter.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    const attack = opts.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(opts.gain, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(when, Math.random() * 1.5, dur + 0.05);
  }

  private tone(
    when: number,
    dur: number,
    opts: { type: OscillatorType; f0: number; f1?: number; gain: number; vibrato?: number },
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.f0, when);
    if (opts.f1) osc.frequency.exponentialRampToValueAtTime(opts.f1, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(opts.gain, when + Math.min(0.02, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g);
    g.connect(this.master);
    if (opts.vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 20;
      const lg = ctx.createGain();
      lg.gain.value = opts.vibrato;
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lfo.start(when);
      lfo.stop(when + dur + 0.05);
    }
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  /** "Boing" sintetizado de bolinha batendo na parede. intensity: 0..1 */
  bounce(intensity: number): void {
    if (this.muted || !this.ctx || !this.master) return;
    const now = performance.now();
    if (now - (this.lastPlayed.bounce ?? -Infinity) < COOLDOWN_MS.bounce) return;
    this.lastPlayed.bounce = now;
    const k = Math.max(0.15, Math.min(1, intensity));
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => undefined);
    const t = this.ctx.currentTime + 0.003;
    this.tone(t, 0.14, { type: 'sine', f0: 260 + 160 * k, f1: 120, gain: 0.08 + 0.22 * k });
    this.noiseBurst(t, 0.04, { type: 'bandpass', freq: 900, q: 1, gain: 0.05 + 0.12 * k, attack: 0.001 });
  }

  private synth(name: SoundName): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    if (ctx.state !== 'running') ctx.resume().catch(() => undefined);
    const t = ctx.currentTime + 0.005;
    switch (name) {
      case 'pop':
        this.tone(t, 0.12, { type: 'sine', f0: 520, f1: 900, gain: 0.3 });
        break;
      case 'switch':
        this.noiseBurst(t, 0.03, { type: 'highpass', freq: 1800, gain: 0.45, attack: 0.001 });
        this.tone(t, 0.04, { type: 'square', f0: 220, f1: 120, gain: 0.12 });
        this.noiseBurst(t + 0.075, 0.025, { type: 'highpass', freq: 2400, gain: 0.35, attack: 0.001 });
        break;
      case 'chop':
        this.noiseBurst(t, 0.09, { type: 'bandpass', freq: 1300, q: 0.8, gain: 0.55 });
        this.tone(t, 0.1, { type: 'sine', f0: 160, f1: 60, gain: 0.35 });
        break;
      case 'eat':
        for (let i = 0; i < 8; i++) {
          const at = t + i * 0.27 + Math.random() * 0.03;
          this.noiseBurst(at, 0.11, { type: 'bandpass', freq: 1800 + Math.random() * 1200, q: 1.1, gain: 0.3 + Math.random() * 0.15 });
          this.tone(at, 0.07, { type: 'sine', f0: 200, f1: 90, gain: 0.12 });
        }
        break;
      case 'drink':
        for (let i = 0; i < 3; i++) {
          const at = t + i * 0.5;
          this.tone(at, 0.2, { type: 'sine', f0: 300, f1: 120, gain: 0.25 });
          this.noiseBurst(at, 0.18, { type: 'bandpass', freq: 600, q: 1.2, gain: 0.12 });
        }
        break;
      case 'bounce':
        this.bounce(0.6);
        break;
      case 'petHappy':
        this.tone(t, 0.3, { type: 'triangle', f0: 520, f1: 900, gain: 0.22, vibrato: 14 });
        this.tone(t + 0.32, 0.36, { type: 'triangle', f0: 880, f1: 600, gain: 0.2, vibrato: 18 });
        break;
      case 'snore':
        this.startSynthSnore();
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
