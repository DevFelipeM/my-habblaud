// Moeda do Game Corner: a moedinha que aparece na carteira da vida social e nos "+10" que sobem pela tela, no lugar
// do emoji 🪙 (o emoji muda de desenho em cada sistema e não combina com o pixel art do escritório).
const cache = new Map<number, HTMLCanvasElement>();

/** Lado do desenho base, em pixels de arte (ampliado por `scale` inteira, sem borrar). */
export const COIN_SIZE = 12;

/**
 * Moeda em pixel art: aro escuro, corpo dourado com brilho em cima à esquerda e uma Poké Ball pequena no centro.
 * A mesma função serve para o `img` da interface e para o canvas do overlay.
 */
export function coinSprite(scale = 1): HTMLCanvasElement {
  const k = Math.max(1, Math.round(scale));
  const hit = cache.get(k);
  if (hit) return hit;

  const base = document.createElement('canvas');
  base.width = COIN_SIZE;
  base.height = COIN_SIZE;
  const b = base.getContext('2d')!;
  const px = (x: number, y: number, cor: string) => {
    b.fillStyle = cor;
    b.fillRect(x, y, 1, 1);
  };

  const aro = '#6b4a12';
  const ouro = '#f2b632';
  const ouroDk = '#c98a1b';
  const ouroLt = '#ffdc7a';
  const dentro = '#8a5a10';

  // aro (círculo de 10 px com cantos chanfrados)
  for (let y = 1; y <= 10; y++) {
    const meia = y === 1 || y === 10 ? 3 : y === 2 || y === 9 ? 4 : 5;
    for (let x = 6 - meia; x < 6 + meia; x++) px(x, y, aro);
  }
  // corpo dourado, um pixel por dentro
  for (let y = 2; y <= 9; y++) {
    const meia = y === 2 || y === 9 ? 3 : 4;
    for (let x = 6 - meia; x < 6 + meia; x++) px(x, y, y >= 7 ? ouroDk : ouro);
  }
  // brilho em cima à esquerda
  px(3, 3, ouroLt);
  px(4, 3, ouroLt);
  px(3, 4, ouroLt);
  px(2, 5, ouroLt);

  // Poké Ball no centro: metade de cima vermelha, metade de baixo clara, faixa e miolo escuros
  for (let x = 4; x <= 7; x++) {
    px(x, 4, dentro);
    px(x, 5, '#e05250');
    px(x, 6, dentro);
    px(x, 7, '#f5f1e6');
  }
  px(5, 5, '#ff8a7e');

  const out = document.createElement('canvas');
  out.width = COIN_SIZE * k;
  out.height = COIN_SIZE * k;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(base, 0, 0, out.width, out.height);
  cache.set(k, out);
  return out;
}

let dataUrl: string | null = null;

/** `img` com a moeda, pronta para a interface (tamanho já ampliado em escala inteira). */
export function coinImage(scale = 1, cls = 'ui-coin'): HTMLImageElement {
  const img = document.createElement('img');
  dataUrl ??= coinSprite(1).toDataURL('image/png');
  img.src = dataUrl;
  img.className = cls;
  img.alt = '';
  img.draggable = false;
  const k = Math.max(1, Math.round(scale));
  img.width = COIN_SIZE * k;
  img.height = COIN_SIZE * k;
  return img;
}
