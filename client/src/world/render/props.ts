// Sprites procedurais da área externa (árvores, arbustos, postes, carros...) e utilitários
// visuais do mundo (sombra, brilhos). Mesma direção de arte do módulo de arte: contorno
// cinza-azulado escuro, 3–4 tons por material, luz vinda de cima/esquerda.
import { mulberry32 } from '../../../../shared/hash';
import type { ExteriorProp } from '../layout/types';

export interface PropSprite {
  canvas: HTMLCanvasElement;
  ax: number;
  ay: number;
}

const cache = new Map<string, PropSprite>();

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Pintor por pixel (ImageData) para formas orgânicas. */
class Painter {
  readonly data: ImageData;
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly w: number,
    readonly h: number,
  ) {
    // parte do conteúdo já desenhado (ex.: sombra) para não apagá-lo no putImageData
    this.data = ctx.getImageData(0, 0, w, h);
  }
  set(x: number, y: number, color: string, a = 255): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const [r, g, b] = hex(color);
    const i = (y * this.w + x) * 4;
    this.data.data[i] = r;
    this.data.data[i + 1] = g;
    this.data.data[i + 2] = b;
    this.data.data[i + 3] = a;
  }
  alpha(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data.data[(y * this.w + x) * 4 + 3];
  }
  flush(): void {
    this.ctx.putImageData(this.data, 0, 0);
  }
}

function shadowEllipse(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, a = 0.22): void {
  ctx.fillStyle = `rgba(28,36,52,${a})`;
  for (let y = -ry; y <= ry; y++) {
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))));
    ctx.fillRect(cx - half, cy + y, half * 2, 1);
  }
}

/** Copa arredondada: união de círculos com sombreamento por luz superior-esquerda. */
function canopy(p: Painter, rng: () => number, cx: number, cy: number, r: number, tones: string[], outline: string): void {
  const blobs: [number, number, number][] = [[cx, cy, r]];
  for (let i = 0; i < 4; i++) {
    const a = rng() * Math.PI * 2;
    const d = r * (0.35 + rng() * 0.35);
    blobs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, r * (0.55 + rng() * 0.25)]);
  }
  const inside = (x: number, y: number) => blobs.some(([bx, by, br]) => (x - bx) ** 2 + (y - by) ** 2 <= br * br);
  const x0 = Math.floor(cx - r * 1.8);
  const x1 = Math.ceil(cx + r * 1.8);
  const y0 = Math.floor(cy - r * 1.6);
  const y1 = Math.ceil(cy + r * 1.6);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inside(x + 0.5, y + 0.5)) continue;
      const edge = !inside(x - 0.5, y + 0.5) || !inside(x + 1.5, y + 0.5) || !inside(x + 0.5, y - 0.5) || !inside(x + 0.5, y + 1.5);
      if (edge) {
        p.set(x, y, outline);
        continue;
      }
      // luz: topo-esquerda mais claro; ruído para "folhas"
      const nx = (x - cx) / r;
      const ny = (y - cy) / r;
      const light = -nx * 0.45 - ny * 0.75 + (rng() - 0.5) * 0.55;
      const k = light > 0.55 ? 3 : light > 0.05 ? 2 : light > -0.5 ? 1 : 0;
      p.set(x, y, tones[k]);
    }
  }
}

function treeSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(36, 48);
  shadowEllipse(ctx, 18, 45, 12, 3, 0.25);
  const p = new Painter(ctx, 36, 48);
  // tronco
  for (let y = 30; y < 46; y++) {
    for (let x = 16; x < 21; x++) {
      const col = x === 16 ? '#8a6243' : x === 20 ? '#4a3222' : '#6b4a32';
      p.set(x, y, col);
    }
  }
  p.set(15, 45, '#4a3222');
  p.set(21, 45, '#4a3222');
  const variants = [
    ['#2f6a43', '#3f8550', '#5aa45d', '#86c873'],
    ['#356b3c', '#4b8a45', '#6aa956', '#9fcf74'],
    ['#2c6250', '#3a7e5f', '#53a071', '#82c489'],
  ];
  canopy(p, rng, 18, 18, 11 + Math.floor(rng() * 3), variants[Math.floor(rng() * variants.length)], '#25463a');
  // Uma em cada três árvores é de frutas (berry tree): pontinhos coloridos na copa.
  if (seed % 3 === 0) {
    const fruta = [
      ['#d94f5c', '#ff8a92'],
      ['#4a76d9', '#7fa6ff'],
      ['#e0a13c', '#ffd07a'],
    ][Math.floor(rng() * 3)];
    const quantas = 8 + Math.floor(rng() * 5);
    for (let i = 0; i < quantas; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 10;
      const x = Math.round(18 + Math.cos(a) * r);
      const y = Math.round(17 + Math.sin(a) * r * 0.8);
      p.set(x, y, fruta[0]);
      p.set(x, y - 1, fruta[1]);
    }
  }
  p.flush();
  return { canvas: c, ax: 18, ay: 45 };
}

function pineSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(28, 48);
  shadowEllipse(ctx, 14, 45, 9, 3, 0.25);
  const p = new Painter(ctx, 28, 48);
  for (let y = 38; y < 46; y++) for (let x = 12; x < 16; x++) p.set(x, y, x === 12 ? '#8a6243' : x === 15 ? '#4a3222' : '#6b4a32');
  const tones = ['#24533f', '#2f6b4f', '#3f8a5f', '#62ab79'];
  const layers = 4;
  for (let l = 0; l < layers; l++) {
    const top = 4 + l * 8;
    const bottom = top + 14;
    for (let y = top; y < bottom; y++) {
      const half = Math.round(((y - top) / (bottom - top)) * (5 + l * 2.2));
      for (let x = 14 - half; x <= 14 + half; x++) {
        const edge = x === 14 - half || x === 14 + half || y === bottom - 1;
        const light = (14 - x) / (half + 1) - (y - top) / (bottom - top) + (rng() - 0.5) * 0.5;
        p.set(x, y, edge ? '#1d3f33' : tones[light > 0.5 ? 3 : light > -0.1 ? 2 : light > -0.6 ? 1 : 0]);
      }
    }
  }
  p.flush();
  return { canvas: c, ax: 14, ay: 45 };
}

/**
 * Capim alto (a "tall grass" dos jogos): moita de folhas compridas e pontudas em três camadas (as de trás mais
 * escuras e altas), sem copa redonda. O balanço, quando alguém passa, é desenhado por cima pelo renderer
 * (drawProp, em grassTouched).
 */
function bushSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const L = 26;
  const A = 22;
  const [c, ctx] = makeCanvas(L, A);
  shadowEllipse(ctx, L / 2, A - 2, 10, 2, 0.2);
  const p = new Painter(ctx, L, A);
  const tons = ['#26512f', '#336b3b', '#428547', '#57a355', '#78c069'];
  const base = A - 2;
  // montinho de folhas curtas na base, para a moita ter peso
  for (let x = 4; x < L - 4; x++) {
    const altura = 3 + Math.round(Math.abs(L / 2 - x) / 5);
    for (let y = base - altura; y < base; y++) p.set(x, y, tons[y > base - 2 ? 0 : 1]);
  }
  // camada de trás: folhas escuras e altas; depois as da frente, mais claras e curtas
  const camadas: [number, number, number][] = [
    [9, 14, 0],
    [12, 17, 1],
    [13, 18, 2],
  ];
  for (const [quantas, altura, tom] of camadas) {
    for (let i = 0; i < quantas; i++) {
      const x = 3 + Math.floor(rng() * (L - 6));
      const h = Math.max(5, altura - 4 + Math.floor(rng() * 6));
      const curva = rng() < 0.5 ? -1 : 1;
      for (let y = 0; y < h; y++) {
        const px = x + Math.round((curva * y * 2) / Math.max(4, h));
        const yy = base - y;
        p.set(px, yy, tons[Math.min(4, tom + (y > h - 3 ? 2 : 0))]);
        if (y < h - 4) p.set(px - 1, yy, tons[Math.max(0, tom)]);
      }
    }
  }
  p.flush();
  return { canvas: c, ax: L / 2, ay: base };
}

function flowersSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(30, 14);
  const p = new Painter(ctx, 30, 14);
  // canteiro: borda de pedra + terra
  for (let y = 4; y < 13; y++) {
    for (let x = 1; x < 29; x++) {
      const border = y === 4 || y === 12 || x === 1 || x === 28;
      p.set(x, y, border ? (y === 12 ? '#8d8a82' : '#b9b5aa') : '#6a4b35');
    }
  }
  const cols = ['#e8574a', '#f2c94c', '#f08bb0', '#ffffff', '#9b7be0'];
  for (let i = 0; i < 26; i++) {
    const x = 3 + Math.floor(rng() * 24);
    const y = 2 + Math.floor(rng() * 9);
    p.set(x, y + 1, '#3f8550');
    p.set(x, y, rng() < 0.75 ? cols[Math.floor(rng() * cols.length)] : '#5aa45d');
  }
  p.flush();
  return { canvas: c, ax: 15, ay: 13 };
}

function hedgeSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(34, 16);
  shadowEllipse(ctx, 17, 14, 15, 2, 0.2);
  const p = new Painter(ctx, 34, 16);
  for (let y = 3; y < 14; y++) {
    for (let x = 1; x < 33; x++) {
      const r = y === 3 ? 2 : y === 4 ? 1 : 0;
      if (x < 1 + r || x > 32 - r) continue;
      const edge = y === 3 || y === 13 || x === 1 + r || x === 32 - r;
      const light = -(y - 3) / 10 + (rng() - 0.5) * 0.6;
      p.set(x, y, edge ? '#264a36' : light > 0 ? '#6aa956' : light > -0.4 ? '#4b8a45' : '#356b3c');
    }
  }
  p.flush();
  return { canvas: c, ax: 17, ay: 14 };
}

/** Poste da rua: haste metálica com uma Poké Ball no topo (a luz sai do miolo dela). */
function lampSprite(): PropSprite {
  const [c, ctx] = makeCanvas(10, 36);
  shadowEllipse(ctx, 5, 34, 4, 1, 0.25);
  ctx.fillStyle = '#2e3648';
  ctx.fillRect(4, 8, 2, 26);
  ctx.fillStyle = '#4a5468';
  ctx.fillRect(4, 8, 1, 26);
  // base
  ctx.fillStyle = '#3a4152';
  ctx.fillRect(3, 32, 4, 2);
  // Poké Ball: metade vermelha, metade clara, faixa e miolo escuros
  ctx.fillStyle = '#141b30';
  ctx.fillRect(2, 1, 6, 7);
  ctx.fillStyle = '#e05250';
  ctx.fillRect(3, 2, 4, 3);
  ctx.fillStyle = '#f5f1e6';
  ctx.fillRect(3, 5, 4, 2);
  ctx.fillStyle = '#141b30';
  ctx.fillRect(3, 4, 4, 1);
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(4, 4, 2, 1);
  ctx.fillStyle = '#fff6d6';
  ctx.fillRect(3, 2, 1, 1);
  return { canvas: c, ax: 5, ay: 34 };
}

function benchSprite(): PropSprite {
  const [c, ctx] = makeCanvas(26, 14);
  shadowEllipse(ctx, 13, 12, 11, 2, 0.22);
  ctx.fillStyle = '#2e3648';
  ctx.fillRect(3, 8, 2, 4);
  ctx.fillRect(21, 8, 2, 4);
  // encosto e assento em ripas
  ctx.fillStyle = '#7a5232';
  ctx.fillRect(1, 1, 24, 3);
  ctx.fillRect(1, 6, 24, 3);
  ctx.fillStyle = '#a0703f';
  ctx.fillRect(1, 1, 24, 1);
  ctx.fillRect(1, 6, 24, 1);
  ctx.fillStyle = '#5b3c25';
  ctx.fillRect(1, 8, 24, 1);
  ctx.fillRect(1, 3, 24, 1);
  return { canvas: c, ax: 13, ay: 12 };
}

function rockSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [c, ctx] = makeCanvas(16, 12);
  const p = new Painter(ctx, 16, 12);
  canopy(p, rng, 8, 7, 4, ['#7d8590', '#959da8', '#b3bac4', '#d3d8de'], '#4d5562');
  p.flush();
  return { canvas: c, ax: 8, ay: 11 };
}

/** Mesa de jardim com guarda-sol listrado (vista de cima, 3/4) e duas cadeirinhas. */
function parasolSprite(seed: number): PropSprite {
  const [c, ctx] = makeCanvas(32, 34);
  const palettes: [string, string, string][] = [
    ['#e8574a', '#f6efe2', '#a83a33'],
    ['#2fb3a3', '#f6efe2', '#1f8579'],
    ['#f2b33d', '#fbf4e4', '#c88a1f'],
  ];
  const [a, b, dk] = palettes[seed % palettes.length];
  // sombra do guarda-sol no chão
  shadowEllipse(ctx, 16, 29, 12, 3, 0.24);
  // cadeirinhas (laterais) e mesa
  ctx.fillStyle = '#5b3c25';
  ctx.fillRect(2, 24, 6, 5);
  ctx.fillRect(24, 24, 6, 5);
  ctx.fillStyle = '#a0703f';
  ctx.fillRect(2, 24, 6, 2);
  ctx.fillRect(24, 24, 6, 2);
  ctx.fillStyle = '#d8dde3';
  ctx.fillRect(10, 24, 12, 5);
  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(10, 24, 12, 2);
  ctx.fillStyle = '#8d96a3';
  ctx.fillRect(10, 28, 12, 1);
  // haste
  ctx.fillStyle = '#4a5468';
  ctx.fillRect(15, 11, 2, 14);
  // lona: octógono achatado com gomos alternados e borda escura
  const p = new Painter(ctx, 32, 34);
  const cx = 15.5;
  const cy = 8;
  for (let y = 0; y <= 15; y++) {
    for (let x = 0; x < 32; x++) {
      const dx = (x - cx) / 14.5;
      const dy = (y - cy) / 7.5;
      const d = Math.abs(dx) + Math.abs(dy) * 0.55 + Math.hypot(dx, dy) * 0.45;
      if (d > 1) continue;
      const ang = Math.atan2(y - cy, x - cx);
      const gomo = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 8) % 2;
      const edge = d > 0.86;
      const lit = y < cy - 1;
      p.set(x, y, edge ? dk : gomo ? (lit ? '#ffffff' : b) : lit ? a : dk);
    }
  }
  p.set(15, 8, '#2e3648');
  p.set(16, 8, '#2e3648');
  p.flush();
  return { canvas: c, ax: 16, ay: 29 };
}

/** Totem da entrada com a marca (azul-marinho e laranja, como a placa da recepção). */
function totemSprite(): PropSprite {
  const [c, ctx] = makeCanvas(14, 34);
  shadowEllipse(ctx, 7, 32, 6, 1.5, 0.25);
  // Poste da placa: mesma base metálica de sempre.
  ctx.fillStyle = '#141b30';
  ctx.fillRect(2, 2, 10, 30);
  ctx.fillStyle = '#1c2541';
  ctx.fillRect(3, 3, 8, 28);
  ctx.fillStyle = '#2a355a';
  ctx.fillRect(3, 3, 1, 28);
  // Placa do Centro Pokémon: Poké Ball em relevo, vermelho por cima e branco embaixo.
  const ball = (cx: number, cy: number, r: number) => {
    ctx.fillStyle = '#141b30';
    ctx.fillRect(cx - r, cy - r, r * 2 + 1, r * 2 + 1);
    ctx.fillStyle = '#e05250';
    ctx.fillRect(cx - r + 1, cy - r + 1, r * 2 - 1, r);
    ctx.fillStyle = '#f5f1e6';
    ctx.fillRect(cx - r + 1, cy + 1, r * 2 - 1, r - 1);
    ctx.fillStyle = '#141b30';
    ctx.fillRect(cx - r + 1, cy, r * 2 - 1, 1);
    ctx.fillStyle = '#f5f1e6';
    ctx.fillRect(cx - 1, cy - 1, 2, 2);
    ctx.fillStyle = '#141b30';
    ctx.fillRect(cx, cy, 1, 1);
  };
  ball(7, 11, 3);
  // Letreiro: "PC" em branco, o resto do poste como moldura.
  ctx.fillStyle = '#f5f1e6';
  ctx.fillRect(4, 18, 1, 4);
  ctx.fillRect(4, 18, 3, 1);
  ctx.fillRect(4, 21, 3, 1);
  ctx.fillRect(9, 18, 1, 4);
  ctx.fillRect(8, 18, 2, 1);
  ctx.fillRect(8, 22, 2, 1);
  // faixa de identificação na base
  ctx.fillStyle = '#e05250';
  ctx.fillRect(4, 25, 6, 2);
  ctx.fillStyle = '#8d96a3';
  ctx.fillRect(1, 31, 12, 2);
  return { canvas: c, ax: 7, ay: 32 };
}


/**
 * Prédio vizinho no estilo dos jogos: telhado de quatro águas colorido (vermelho do Centro Pokémon, azul da loja),
 * fachada clara, porta e a placa com a Poké Ball. Desenhado por código, como o resto do cenário externo.
 */
function buildingSprite(tipo: 'pokecenter' | 'mart'): PropSprite {
  const L = 88;
  const A = 76;
  const [c, ctx] = makeCanvas(L, A);
  shadowEllipse(ctx, L / 2, A - 3, 34, 4, 0.24);
  const centro = tipo === 'pokecenter';
  const telha = centro ? ['#d8453f', '#a82b27', '#f28b84'] : ['#3f6fd8', '#27509e', '#7fa5f0'];
  const parede = '#f2efe6';
  const paredeDk = '#d9d4c6';
  const porta = '#4a3222';

  // fachada
  ctx.fillStyle = parede;
  ctx.fillRect(10, 34, L - 20, A - 40);
  ctx.fillStyle = paredeDk;
  ctx.fillRect(10, A - 8, L - 20, 2);
  ctx.fillStyle = '#c9c3b4';
  ctx.fillRect(10, 34, 2, A - 40);
  ctx.fillRect(L - 12, 34, 2, A - 40);

  // telhado de quatro águas
  const alturaTelhado = 30;
  for (let y = 0; y < alturaTelhado; y++) {
    const meia = 10 + Math.round((L / 2 - 10) * (y / alturaTelhado));
    const cor = y === 0 ? telha[2] : y < 4 ? telha[0] : telha[0];
    ctx.fillStyle = cor;
    ctx.fillRect(L / 2 - meia, 6 + y, meia * 2, 1);
    ctx.fillStyle = telha[1];
    ctx.fillRect(L / 2 - meia, 6 + y, 2, 1);
    ctx.fillRect(L / 2 + meia - 2, 6 + y, 2, 1);
    if (y > 0 && y % 5 === 0) {
      ctx.fillStyle = telha[1];
      ctx.fillRect(L / 2 - meia + 2, 6 + y, meia * 2 - 4, 1);
    }
  }
  // beiral
  ctx.fillStyle = '#3a4152';
  ctx.fillRect(6, 6 + alturaTelhado, L - 12, 2);

  // placa com a Poké Ball
  ctx.fillStyle = '#f7f3e8';
  ctx.fillRect(30, 24, 28, 9);
  ctx.fillStyle = '#141b30';
  ctx.fillRect(31, 25, 4, 7);
  ctx.fillStyle = centro ? '#e05250' : '#3f6fd8';
  ctx.fillRect(32, 26, 2, 2);
  ctx.fillStyle = '#f5f1e6';
  ctx.fillRect(32, 29, 2, 2);
  ctx.fillStyle = '#141b30';
  ctx.fillRect(31, 28, 4, 1);
  ctx.fillStyle = '#6b7280';
  ctx.fillRect(37, 26, 19, 1);
  ctx.fillRect(37, 29, 13, 1);

  // porta central
  ctx.fillStyle = '#8d8578';
  ctx.fillRect(36, A - 26, 16, 22);
  ctx.fillStyle = porta;
  ctx.fillRect(38, A - 24, 12, 20);
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(47, A - 16, 2, 2);

  // janelas
  for (const wx of [18, L - 30]) {
    ctx.fillStyle = '#8d8578';
    ctx.fillRect(wx, A - 24, 12, 10);
    ctx.fillStyle = '#bfe0f2';
    ctx.fillRect(wx + 1, A - 23, 10, 8);
    ctx.fillStyle = '#eef6fb';
    ctx.fillRect(wx + 2, A - 22, 3, 2);
  }

  // calçadinha na frente
  ctx.fillStyle = '#cfcac0';
  ctx.fillRect(8, A - 5, L - 16, 4);
  return { canvas: c, ax: L / 2, ay: A - 4 };
}

export function propSprite(prop: ExteriorProp): PropSprite {
  const key =
    prop.kind === 'lamp' || prop.kind === 'bench' || prop.kind === 'totem' || prop.kind === 'pokecenter' || prop.kind === 'mart'
      ? prop.kind
      : `${prop.kind}:${prop.seed % 7}`;
  let s = cache.get(key);
  if (s) return s;
  switch (prop.kind) {
    case 'tree':
      s = treeSprite(prop.seed % 7);
      break;
    case 'pine':
      s = pineSprite(prop.seed % 7);
      break;
    case 'berrytree':
      s = treeSprite(prop.seed % 7);
      break;
    case 'pokecenter':
      s = buildingSprite('pokecenter');
      break;
    case 'mart':
      s = buildingSprite('mart');
      break;
    case 'bush':
      s = bushSprite(prop.seed % 7);
      break;
    case 'flowers':
      s = flowersSprite(prop.seed % 7);
      break;
    case 'hedge':
      s = hedgeSprite(prop.seed % 7);
      break;
    case 'lamp':
      s = lampSprite();
      break;
    case 'bench':
      s = benchSprite();
      break;
    case 'rock':
      s = rockSprite(prop.seed % 7);
      break;
    case 'parasol':
      s = parasolSprite(prop.seed % 7);
      break;
    case 'totem':
      s = totemSprite();
      break;
    default:
      // 'paving' e outros tipos desenhados pelo próprio renderer
      s = { canvas: makeCanvas(1, 1)[0], ax: 0, ay: 0 };
  }
  cache.set(key, s);
  return s;
}

const CAR_COLORS: [string, string, string][] = [
  ['#d9534a', '#a83a33', '#f08a80'],
  ['#3f7fd8', '#2c5ea6', '#7fb0f0'],
  ['#f2f2ee', '#c4c6c8', '#ffffff'],
  ['#f2b33d', '#c88a1f', '#ffd889'],
  ['#2fb3a3', '#1f8579', '#79dccf'],
  ['#4a5468', '#323a4a', '#76819a'],
];

/** Carro visto de lado (3/4), virado para a direita; `flip` desenha para a esquerda. */
export function carSprite(variant: number, flip: boolean): PropSprite {
  const key = `car:${variant % CAR_COLORS.length}:${flip ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [body, dark, light] = CAR_COLORS[variant % CAR_COLORS.length];
  const [c, ctx] = makeCanvas(36, 20);
  if (flip) {
    ctx.translate(36, 0);
    ctx.scale(-1, 1);
  }
  shadowEllipse(ctx, 18, 17, 16, 2, 0.3);
  const o = '#2e3648';
  // carroceria
  ctx.fillStyle = o;
  ctx.fillRect(2, 8, 32, 8);
  ctx.fillRect(8, 3, 18, 6);
  ctx.fillStyle = body;
  ctx.fillRect(3, 9, 30, 6);
  ctx.fillRect(9, 4, 16, 5);
  ctx.fillStyle = light;
  ctx.fillRect(3, 9, 30, 1);
  ctx.fillRect(9, 4, 16, 1);
  ctx.fillStyle = dark;
  ctx.fillRect(3, 13, 30, 2);
  // vidros
  ctx.fillStyle = '#3a5f86';
  ctx.fillRect(10, 5, 6, 3);
  ctx.fillRect(18, 5, 6, 3);
  ctx.fillStyle = '#9cc7ec';
  ctx.fillRect(10, 5, 2, 1);
  ctx.fillRect(18, 5, 2, 1);
  // farol e lanterna
  ctx.fillStyle = '#fff3c4';
  ctx.fillRect(32, 10, 2, 2);
  ctx.fillStyle = '#e04a3a';
  ctx.fillRect(2, 10, 1, 2);
  // rodas
  for (const wx of [7, 25]) {
    ctx.fillStyle = o;
    ctx.fillRect(wx, 13, 5, 5);
    ctx.fillStyle = '#6b7385';
    ctx.fillRect(wx + 1, 14, 3, 3);
    ctx.fillStyle = '#9aa3b5';
    ctx.fillRect(wx + 2, 15, 1, 1);
  }
  const s = { canvas: c, ax: 18, ay: 17 };
  cache.set(key, s);
  return s;
}

/** Sombra de contato sob os personagens. */
export function shadowSprite(): PropSprite {
  const hit = cache.get('shadow');
  if (hit) return hit;
  const [c, ctx] = makeCanvas(14, 6);
  shadowEllipse(ctx, 7, 3, 6, 2, 0.28);
  const s = { canvas: c, ax: 7, ay: 3 };
  cache.set('shadow', s);
  return s;
}

/** Brilho radial (desenhado com composição aditiva). */
export function glowSprite(color: string, size = 64): HTMLCanvasElement {
  const key = `glow:${color}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit.canvas;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  const [r, gg, b] = hex(color);
  g.addColorStop(0, `rgba(${r},${gg},${b},0.9)`);
  g.addColorStop(0.4, `rgba(${r},${gg},${b},0.35)`);
  g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  cache.set(key, { canvas: c, ax: size / 2, ay: size / 2 });
  return c;
}
