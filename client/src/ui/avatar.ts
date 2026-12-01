// Avatares dos agentes para a UI: gerados pelo módulo de arte uma única vez e reaproveitados como data URL. Com o
// pacote de sprites carregado (art/skins.ts), o agente aparece como o sprite dele, como na cena.
import { partsKey } from '../../../shared/appearance';
import type { AgentInfo } from '../../../shared/types';
import { avatarCanvas } from '../art';
import { skinAvatar, skinCharacterFor, skinCoinsOf } from '../art/skins';
import { h } from './dom';

const cache = new Map<string, { url: string; w: number; h: number }>();

type AvatarSource = Pick<AgentInfo, 'seed' | 'look' | 'kind' | 'parts'> & { name?: string; id?: string };

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

/** Lado da moldura em px (o mesmo de ui-avatar--* em styles.css). */
const BOX: Record<AvatarSize, number> = { xs: 20, sm: 30, md: 36, lg: 76 };

/** Escala inteira do módulo de arte para cada tamanho (pixels sempre nítidos). */
const SCALE: Record<AvatarSize, number> = { xs: 1, sm: 2, md: 2, lg: 4 };

/** Assinatura do que muda o desenho: a aparência do boneco e o personagem do pacote, se houver. */
function signature(agent: AvatarSource): string {
  return `${agent.seed}|${agent.look}|${agent.kind}|${partsKey(agent.parts)}|${agent.name ?? ''}|${skinCharacterFor(withCoins(agent))?.id ?? '-'}`;
}

/** O saldo vem da carteira do agente (world/social) e decide a evolução, como na cena. */
function withCoins(agent: AvatarSource): AvatarSource & { coins?: number } {
  return { ...agent, coins: skinCoinsOf(agent) };
}

function avatarData(agent: AvatarSource, size: AvatarSize): { url: string; w: number; h: number } {
  const key = `${signature(agent)}|${size}`;
  let entry = cache.get(key);
  if (!entry) {
    const sprite = skinAvatar(withCoins(agent), BOX[size]);
    const c = sprite ?? avatarCanvas(agent.seed, { look: agent.look, sub: agent.kind === 'sub', scale: SCALE[size], parts: agent.parts });
    entry = { url: c.toDataURL('image/png'), w: c.width, h: c.height };
    cache.set(key, entry);
  }
  return entry;
}

/** Moldura do avatar (caixa com fundo) + imagem em tamanho natural, alinhada pelos ombros. */
export function createAvatar(agent: AvatarSource, size: AvatarSize): HTMLElement {
  const box = createAvatarPlaceholder(size);
  updateAvatar(box, agent, size);
  return box;
}

/** Moldura vazia (agente desconhecido); `updateAvatar` preenche depois. */
export function createAvatarPlaceholder(size: AvatarSize): HTMLElement {
  return h('span', { class: `ui-avatar ui-avatar--${size}`, attrs: { 'aria-hidden': 'true' } });
}

/** Atualiza o avatar só se a aparência (semente, look, peças) ou o sprite do agente mudou. */
export function updateAvatar(box: HTMLElement, agent: AvatarSource, size: AvatarSize): void {
  const sig = signature(agent) + `|${size}`;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  let img = box.querySelector('img');
  if (!img) {
    img = h('img', { attrs: { alt: '', draggable: 'false', decoding: 'async' } });
    box.append(img);
  }
  try {
    const data = avatarData(agent, size);
    img.width = data.w;
    img.height = data.h;
    img.src = data.url;
  } catch (err) {
    // A arte ainda pode estar em construção; a moldura vazia continua legível.
    console.warn('[ui] falha ao gerar avatar', err);
  }
}
