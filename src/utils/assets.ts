/**
 * assets.ts — carrega as imagens de /public/images e, se algum PNG não existir
 * (ou falhar), troca automaticamente por um SVG estilizado equivalente.
 * Funciona tanto para <img> (SmartImage) quanto para <canvas> (drawImage).
 */

export type ImageName =
  | 'dog-normal'
  | 'dog-pet'
  | 'dog-sleepy'
  | 'dog-sleep'
  | 'dog-lying'
  | 'apple-whole'
  | 'apple-slices'
  | 'lamp-on'
  | 'lamp-off'
  | 'hand'
  | 'drink'
  | 'ball'
  | 'radio';

export const IMAGE_NAMES: ImageName[] = [
  'dog-normal',
  'dog-pet',
  'dog-sleepy',
  'dog-sleep',
  'dog-lying',
  'apple-whole',
  'apple-slices',
  'lamp-on',
  'lamp-off',
  'hand',
  'drink',
  'ball',
  'radio',
];

export interface ResolvedImage {
  /** URL final (PNG real ou data-URI do SVG de fallback). */
  url: string;
  /** Elemento já decodificado — pronto para ctx.drawImage. */
  img: HTMLImageElement;
  isFallback: boolean;
}

const resolved = new Map<ImageName, ResolvedImage>();
const pending = new Map<ImageName, Promise<ResolvedImage>>();

function tryLoad(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => (img.naturalWidth > 0 ? resolve(img) : reject(new Error('empty image')));
    img.onerror = () => reject(new Error('image failed'));
    img.src = url;
  });
}

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function getResolvedImage(name: ImageName): ResolvedImage | undefined {
  return resolved.get(name);
}

export function loadImage(name: ImageName): Promise<ResolvedImage> {
  const done = resolved.get(name);
  if (done) return Promise.resolve(done);
  const running = pending.get(name);
  if (running) return running;

  const base = import.meta.env.BASE_URL ?? '/';
  const real = `${base}images/${name}.png`;
  const p = tryLoad(real)
    .then((img): ResolvedImage => ({ url: real, img, isFallback: false }))
    .catch(async (): Promise<ResolvedImage> => {
      const uri = svgToDataUri(fallbackSvg(name));
      const img = await tryLoad(uri);
      return { url: uri, img, isFallback: true };
    })
    .then((r) => {
      resolved.set(name, r);
      pending.delete(name);
      return r;
    });
  pending.set(name, p);
  return p;
}

export function preloadAllImages(): void {
  IMAGE_NAMES.forEach((n) => {
    loadImage(n).catch(() => undefined);
  });
}

/* ====================================================================== */
/* SVGs de fallback — mesmas proporções dos PNGs esperados                 */
/* ====================================================================== */

const SKIN = '#F2C7A5';
const TAN = '#D9964F';
const DARK = '#3A3640';
const INK = '#2B2630';
const PINK = '#F4A6B8';

type DogEyes = 'normal' | 'pet' | 'sleepy';

/** Cachorrinho sentado, 200x426 (mesma proporção de dog-normal.png). */
function sittingDog(eyes: DogEyes): string {
  const eyeMarkup =
    eyes === 'normal'
      ? `<circle cx="76" cy="96" r="8" fill="${INK}"/><circle cx="124" cy="96" r="8" fill="${INK}"/>
         <circle cx="79" cy="93" r="2.6" fill="#fff"/><circle cx="127" cy="93" r="2.6" fill="#fff"/>`
      : eyes === 'pet'
        ? `<path d="M66 98 q10 -12 20 0" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>
           <path d="M114 98 q10 -12 20 0" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>
           <g stroke="#EE7C9B" stroke-width="3.4" stroke-linecap="round">
             <line x1="56" y1="112" x2="62" y2="104"/><line x1="64" y1="114" x2="70" y2="106"/><line x1="72" y1="116" x2="78" y2="108"/>
             <line x1="122" y1="108" x2="128" y2="116"/><line x1="130" y1="106" x2="136" y2="114"/><line x1="138" y1="104" x2="144" y2="112"/>
           </g>`
        : `<path d="M66 96 q10 9 20 0" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>
           <path d="M114 96 q10 9 20 0" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>
           <path d="M68 90 q8 -6 16 0" stroke="${DARK}" stroke-width="2" fill="none" stroke-linecap="round" opacity=".5"/>
           <path d="M116 90 q8 -6 16 0" stroke="${DARK}" stroke-width="2" fill="none" stroke-linecap="round" opacity=".5"/>`;
  const mouth =
    eyes === 'pet'
      ? `<path d="M88 134 q12 12 24 0" stroke="${INK}" stroke-width="3.4" fill="#F28B9F" stroke-linecap="round"/>`
      : `<path d="M90 132 q10 8 20 0" stroke="${INK}" stroke-width="3.4" fill="none" stroke-linecap="round"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="426" viewBox="0 0 200 426">
  <ellipse cx="100" cy="414" rx="62" ry="9" fill="#000" opacity=".1"/>
  <rect x="58" y="240" width="30" height="165" rx="15" fill="#fff"/>
  <rect x="112" y="240" width="30" height="165" rx="15" fill="#fff"/>
  <ellipse cx="73" cy="405" rx="24" ry="12" fill="#fff"/><ellipse cx="127" cy="405" rx="24" ry="12" fill="#fff"/>
  <ellipse cx="100" cy="235" rx="52" ry="80" fill="#fff"/>
  <path d="M52 200 q-14 50 6 110 q14 -30 6 -110 z" fill="${DARK}"/>
  <path d="M148 200 q14 50 -6 110 q-14 -30 -6 -110 z" fill="${DARK}"/>
  <ellipse cx="42" cy="82" rx="22" ry="42" fill="${DARK}" transform="rotate(18 42 82)"/>
  <ellipse cx="158" cy="82" rx="22" ry="42" fill="${DARK}" transform="rotate(-18 158 82)"/>
  <circle cx="100" cy="100" r="62" fill="${TAN}"/>
  <ellipse cx="100" cy="124" rx="32" ry="26" fill="#fff"/>
  <path d="M100 40 q-8 24 0 44 q8 -20 0 -44z" fill="#fff" opacity=".9"/>
  ${eyeMarkup}
  <ellipse cx="100" cy="112" rx="10" ry="7" fill="${INK}"/>
  ${mouth}
</svg>`;
}

/** Cachorrinho dormindo na coberta rosa, 560x392 (proporção de dog-sleep.png). */
function sleepingDog(): string {
  const spots = [
    [70, 250],
    [150, 300],
    [230, 230],
    [300, 320],
    [380, 250],
    [450, 310],
    [100, 170],
  ]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="14" fill="#EE7C9B" opacity=".55"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="392" viewBox="0 0 560 392">
  <ellipse cx="280" cy="372" rx="240" ry="14" fill="#000" opacity=".1"/>
  <ellipse cx="445" cy="140" rx="24" ry="40" fill="${DARK}" transform="rotate(25 445 140)"/>
  <circle cx="420" cy="160" r="82" fill="${TAN}"/>
  <ellipse cx="420" cy="188" rx="38" ry="28" fill="#fff"/>
  <ellipse cx="420" cy="170" rx="11" ry="8" fill="${INK}"/>
  <path d="M376 140 q12 10 24 0" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M440 140 q12 10 24 0" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>
  <ellipse cx="350" cy="120" rx="22" ry="40" fill="${DARK}" transform="rotate(-20 350 120)"/>
  <path d="M20 360 C0 240 60 150 210 160 C330 168 470 190 540 290 C556 330 540 370 500 374 L60 378 C36 378 24 372 20 360 Z" fill="${PINK}"/>
  <path d="M20 360 C0 240 60 150 210 160 C330 168 470 190 540 290" fill="none" stroke="#F9C9D5" stroke-width="10" stroke-linecap="round" opacity=".8"/>
  ${spots}
  <ellipse cx="150" cy="150" rx="46" ry="34" fill="#E8B77A"/>
</svg>`;
}

/** Cachorrinho deitado esticado, 640x285 (cabeça à esquerda, patas traseiras à direita). */
function lyingDog(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="285" viewBox="0 0 640 285">
  <ellipse cx="320" cy="268" rx="300" ry="10" fill="#000" opacity=".1"/>
  <rect x="420" y="170" width="215" height="38" rx="19" fill="#fff"/>
  <rect x="440" y="210" width="190" height="34" rx="17" fill="#fff"/>
  <ellipse cx="628" cy="190" rx="14" ry="20" fill="#E7B9A6"/>
  <ellipse cx="620" cy="228" rx="14" ry="18" fill="#E7B9A6"/>
  <ellipse cx="300" cy="150" rx="210" ry="72" fill="${DARK}"/>
  <ellipse cx="450" cy="170" rx="70" ry="60" fill="${TAN}"/>
  <ellipse cx="300" cy="195" rx="120" ry="34" fill="#fff" opacity=".95"/>
  <rect x="10" y="150" width="120" height="34" rx="17" fill="#fff"/>
  <ellipse cx="32" cy="166" rx="30" ry="20" fill="#fff"/>
  <circle cx="82" cy="78" r="56" fill="${TAN}"/>
  <ellipse cx="38" cy="66" rx="18" ry="30" fill="${DARK}" transform="rotate(20 38 66)"/>
  <ellipse cx="124" cy="52" rx="18" ry="30" fill="${DARK}" transform="rotate(-22 124 52)"/>
  <ellipse cx="62" cy="98" rx="26" ry="20" fill="#fff"/>
  <ellipse cx="50" cy="90" rx="9" ry="7" fill="${INK}"/>
  <circle cx="72" cy="66" r="7" fill="${INK}"/><circle cx="102" cy="64" r="7" fill="${INK}"/>
  <circle cx="74" cy="63" r="2.2" fill="#fff"/><circle cx="104" cy="61" r="2.2" fill="#fff"/>
</svg>`;
}

/** Maçã inteira, 425x523. */
function appleWhole(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="425" height="523" viewBox="0 0 425 523">
  <defs>
    <radialGradient id="g" cx="35%" cy="30%" r="80%">
      <stop offset="0" stop-color="#F26B6B"/><stop offset=".55" stop-color="#D8323A"/><stop offset="1" stop-color="#A81E2A"/>
    </radialGradient>
  </defs>
  <path d="M212 150 C150 90 20 130 20 290 C20 420 110 515 212 495 C314 515 405 420 405 290 C405 130 274 90 212 150 Z" fill="url(#g)"/>
  <ellipse cx="120" cy="230" rx="30" ry="62" fill="#fff" opacity=".28" transform="rotate(18 120 230)"/>
  <path d="M212 150 C214 110 220 70 244 40" stroke="#6B4A2E" stroke-width="14" stroke-linecap="round" fill="none"/>
  <path d="M244 62 C290 10 360 14 388 40 C350 90 288 96 244 62 Z" fill="#5FAE4B"/>
  <path d="M252 62 C296 48 330 44 372 42" stroke="#3F8A35" stroke-width="4" fill="none" stroke-linecap="round"/>
</svg>`;
}

/** Maçã cortada em tiras dispostas em círculo, 560x601. */
function appleSlices(): string {
  const slice = `<path d="M0 0 L-52 -250 Q0 -290 52 -250 Z" fill="#FFF1C6" stroke="#F3DB9C" stroke-width="3"/>
    <path d="M-52 -250 Q0 -290 52 -250" fill="none" stroke="#D8323A" stroke-width="15" stroke-linecap="round"/>
    <path d="M0 -30 L0 -200" stroke="#F3DB9C" stroke-width="3" stroke-linecap="round" opacity=".7"/>`;
  const parts = Array.from({ length: 12 }, (_, i) => `<g transform="rotate(${i * 30})">${slice}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="601" viewBox="0 0 560 601">
  <g transform="translate(280 300) scale(1)">${parts}</g>
</svg>`;
}

/** Abajur 237x572 (aceso ou apagado — mesmas dimensões). */
function lamp(on: boolean): string {
  const shade = on ? '#FFE9A8' : '#F6F2EA';
  const shade2 = on ? '#FFD36B' : '#E7E0D2';
  const pleats = Array.from({ length: 11 }, (_, i) => {
    const x1 = 36 + i * 16.5;
    const x2 = 6 + i * 22.5;
    return `<line x1="${x1}" y1="14" x2="${x2}" y2="236" stroke="${shade2}" stroke-width="2" opacity=".7"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="237" height="572" viewBox="0 0 237 572">
  <defs><linearGradient id="s" x1="0" x2="1"><stop offset="0" stop-color="${shade2}"/><stop offset=".5" stop-color="${shade}"/><stop offset="1" stop-color="${shade2}"/></linearGradient>
  <linearGradient id="m" x1="0" x2="1"><stop offset="0" stop-color="#9C7A3C"/><stop offset=".5" stop-color="#E4C57A"/><stop offset="1" stop-color="#8A6A30"/></linearGradient></defs>
  <path d="M34 8 L203 8 L237 238 L0 238 Z" fill="url(#s)"/>
  ${pleats}
  <rect x="113" y="238" width="11" height="270" rx="5" fill="url(#m)"/>
  <path d="M146 238 L150 360" stroke="#B89A55" stroke-width="2.4" fill="none"/>
  <circle cx="150" cy="366" r="6" fill="#C9AA62"/>
  <ellipse cx="118" cy="548" rx="84" ry="22" fill="url(#m)"/>
  <ellipse cx="118" cy="538" rx="56" ry="12" fill="#E4C57A"/>
</svg>`;
}

/** Mão/antebraço de perfil, 583x153 (dedos apontando para a direita). */
function hand(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="583" height="153" viewBox="0 0 583 153">
  <path d="M0 44 L250 36 C320 18 410 8 480 34 C540 52 580 72 568 90 C552 102 490 92 450 88 C410 128 340 142 270 124 L0 120 Z" fill="${SKIN}"/>
  <path d="M290 40 C360 22 430 22 480 40" stroke="#E2AE8A" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
  <path d="M450 88 C500 98 540 104 556 94" stroke="#E2AE8A" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>
  <ellipse cx="482" cy="118" rx="26" ry="14" fill="${SKIN}"/>
</svg>`;
}

/** Garrafa de refrigerante (gengibirra), 157x520. */
function radioSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="328" viewBox="0 0 480 328">
  <rect x="40" y="20" width="400" height="60" rx="14" fill="none" stroke="#333" stroke-width="10"/>
  <rect x="20" y="70" width="440" height="230" rx="22" fill="#b9bcc4" stroke="#6b6e78" stroke-width="6"/>
  <circle cx="130" cy="200" r="70" fill="#8d9099" stroke="#44464e" stroke-width="8"/>
  <circle cx="350" cy="200" r="70" fill="#8d9099" stroke="#44464e" stroke-width="8"/>
  <rect x="200" y="90" width="80" height="40" rx="6" fill="#dfe1e6"/>
</svg>`;
}

function drinkBottle(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="157" height="520" viewBox="0 0 157 520">
  <defs><linearGradient id="b" x1="0" x2="1"><stop offset="0" stop-color="#8CC4EE"/><stop offset=".5" stop-color="#BFE2F8"/><stop offset="1" stop-color="#7DB8E6"/></linearGradient></defs>
  <rect x="52" y="4" width="54" height="34" rx="8" fill="#2231B8"/>
  <path d="M56 38 h46 v26 C102 96 150 120 150 170 L150 470 C150 500 130 516 78 516 C28 516 8 500 8 470 L8 170 C8 120 56 96 56 64 Z" fill="url(#b)" stroke="#6AA7D8" stroke-width="2"/>
  <rect x="8" y="190" width="142" height="110" fill="#1F2E9E"/>
  <text x="79" y="236" font-family="Arial Black, Arial, sans-serif" font-size="20" font-weight="900" fill="#fff" text-anchor="middle">Cini</text>
  <text x="79" y="264" font-family="Arial Black, Arial, sans-serif" font-size="19" font-weight="900" fill="#BFE9FF" text-anchor="middle">Gengibirra</text>
  <ellipse cx="40" cy="120" rx="9" ry="40" fill="#fff" opacity=".3"/>
</svg>`;
}

/** Bolinha azul com espinhos, 295x300. */
function spikyBall(): string {
  const spikes = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const cx = 148 + Math.cos(a) * 112;
    const cy = 150 + Math.sin(a) * 112;
    return `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="15" ry="22" fill="#2F8FD0" transform="rotate(${((a * 180) / Math.PI + 90).toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="295" height="300" viewBox="0 0 295 300">
  ${spikes}
  <circle cx="148" cy="150" r="108" fill="#3B9EE0"/>
  <ellipse cx="108" cy="110" rx="34" ry="22" fill="#fff" opacity=".22" transform="rotate(-30 108 110)"/>
  <circle cx="148" cy="150" r="9" fill="#2F8FD0"/><circle cx="104" cy="170" r="9" fill="#2F8FD0"/><circle cx="190" cy="120" r="9" fill="#2F8FD0"/><circle cx="170" cy="196" r="9" fill="#2F8FD0"/><circle cx="116" cy="124" r="9" fill="#2F8FD0"/>
</svg>`;
}

export function fallbackSvg(name: ImageName): string {
  switch (name) {
    case 'dog-normal':
      return sittingDog('normal');
    case 'dog-pet':
      return sittingDog('pet');
    case 'dog-sleepy':
      return sittingDog('sleepy');
    case 'dog-sleep':
      return sleepingDog();
    case 'dog-lying':
      return lyingDog();
    case 'apple-whole':
      return appleWhole();
    case 'apple-slices':
      return appleSlices();
    case 'lamp-on':
      return lamp(true);
    case 'lamp-off':
      return lamp(false);
    case 'hand':
      return hand();
    case 'drink':
      return drinkBottle();
    case 'ball':
      return spikyBall();
    case 'radio':
      return radioSvg();
  }
}
