// Pacote de sprites: troca o boneco procedural dos agentes do próprio escritório por imagens de um pacote local.
//
// O pacote mora em client/public/skins/ (fora do git: as imagens são de quem instala) e é descrito por
// skins/pack.json. Sem pacote, nada muda. Formato em client/public/skins/README.md.
//
// A parte pura (validação, escolha do personagem e da animação, quadro) não toca no DOM e é testada em Node;
// só loadSkinPack e skinSprite usam o navegador.
import type { Appearance, Dir, Pose, Sprite } from './api';

export type SkinDir = Dir | 'all';

export interface SkinAnim {
  file: string;
  frameW: number;
  frameH: number;
  frames: number;
  ms: number;
  /** Linha da folha de cada direção ('all' = a mesma linha para todas). */
  rows: Partial<Record<SkinDir, number>>;
  /** Deslocamento da primeira coluna e linha da animação dentro da folha (px). */
  x: number;
  y: number;
}

export interface SkinCharacter {
  id: string;
  /** Nome mostrado na interface (o "label" do pack.json; sem ele, o próprio id). */
  label: string;
  /** Fora do seletor: é uma evolução (quem escolhe é a base, que evolui pelas moedinhas). */
  hidden: boolean;
  /** Centro dos pés dentro do quadro (px, antes da escala). */
  anchor: [number, number];
  scale: number;
  anims: Record<string, SkinAnim>;
}

/** Cenário do pacote: um prop do mundo (capim, árvore...) desenhado por imagem em vez de por código. */
export interface SkinProp {
  file: string;
  frameW: number;
  frameH: number;
  /** Centro dos pés dentro do quadro (px, antes da escala). */
  anchor: [number, number];
  scale: number;
}

/** Evolução: um degrau da cadeia, pago com moedinhas da carteira do agente. */
export interface SkinEvolve {
  coins: number;
  /** Um destino, ou vários (Eevee, Ralts): a semente do agente escolhe qual. */
  to: string | string[];
}

export interface SkinPack {
  characters: SkinCharacter[];
  /** Nome do agente → id do personagem. Quem não está aqui recebe um personagem pela semente. */
  assign: Record<string, string>;
  /** Pose → nome da animação, antes da tentativa pelo próprio nome da pose e das alternativas. */
  poses: Partial<Record<Pose, string>>;
  /** Personagem → degrau de evolução, por moedinhas da carteira do agente. */
  evolve: Record<string, SkinEvolve>;
  /** Personagens que aparecem andando na rua do lado de fora (bicho selvagem, sem agente). */
  street: string[];
  /** Cenário: nome do prop ("grass", "tree"...) → imagem, no lugar do desenho por código. */
  props: Record<string, SkinProp>;
  /** Móveis: "kind:variant" ("plant_small:oddish") → imagem, no lugar do móvel desenhado por código. */
  furniture: Record<string, SkinProp>;
}

export interface ResolvedFrame {
  anim: SkinAnim;
  row: number;
  mirror: boolean;
  /** Quantos quadros a pose usa (1 quando a animação é emprestada de 'walk' para ficar parado). */
  frames: number;
  ms: number;
}

const SEATED_FALLBACK: Pose[] = ['sit', 'stand'];
const FALLBACK: Readonly<Record<Pose, readonly Pose[]>> = {
  stand: ['stand'],
  walk: ['walk', 'stand'],
  run: ['run', 'walk', 'stand'],
  sit: SEATED_FALLBACK,
  type: ['type', ...SEATED_FALLBACK],
  sleep: ['sleep', ...SEATED_FALLBACK],
  wait: ['wait', ...SEATED_FALLBACK],
  drink: ['drink', 'stand'],
  use: ['use', 'stand'],
  raise_hand: ['raise_hand', 'cheer', 'stand'],
  talk: ['talk', 'stand'],
  stretch: ['stretch', 'stand'],
  read: ['read', 'stand'],
  play: ['play', 'stand'],
  cheer: ['cheer', 'laugh', 'stand'],
  laugh: ['laugh', 'cheer', 'stand'],
  game: ['game', 'stand'],
  rps: ['rps', 'stand'],
  groom: ['groom', 'stand'],
  sulk: ['sulk', 'stand'],
};
const MOVING: ReadonlySet<Pose> = new Set<Pose>(['walk', 'run']);
const DIRS: readonly SkinDir[] = ['down', 'up', 'left', 'right', 'all'];
const LABEL_MAX = 40;
const CHOICE_KEY = 'habblaud:skins:assign';

// ------------------------------------------------------------------ validação

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const posInt = (v: unknown, min = 1): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min;
/** `scale` do personagem: 0.25 a 4, em passos de 0.05; fora disso (ou ausente), fica 1. */
const parseScale = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0.25 && v <= 4 ? Math.round(v * 20) / 20 : 1;

/** Valida o pack.json. Erros por personagem/animação descartam só o item, com o motivo em `problems`. */
export function parseSkinPack(raw: unknown): { pack: SkinPack | null; problems: string[] } {
  const problems: string[] = [];
  if (!isObj(raw) || raw.version !== 1 || !Array.isArray(raw.characters)) {
    return { pack: null, problems: ['pack.json precisa de "version": 1 e da lista "characters"'] };
  }
  const characters: SkinCharacter[] = [];
  const ids = new Set<string>();
  raw.characters.forEach((c, i) => {
    const where = `characters[${i}]`;
    if (!isObj(c) || typeof c.id !== 'string' || !c.id || !isObj(c.anims)) {
      problems.push(`${where}: precisa de "id" e "anims"`);
      return;
    }
    if (ids.has(c.id)) {
      problems.push(`${where}: id "${c.id}" repetido`);
      return;
    }
    const base: Record<string, unknown> = { ...c };
    const anims: Record<string, SkinAnim> = {};
    for (const [name, a] of Object.entries(c.anims)) {
      const anim = parseAnim(isObj(a) ? { ...base, ...a } : null, `${where}.anims.${name}`, problems);
      if (anim) anims[name] = anim;
    }
    if (!Object.keys(anims).length) {
      problems.push(`${where}: nenhuma animação válida`);
      return;
    }
    const first = Object.values(anims)[0];
    const anchor: [number, number] =
      Array.isArray(c.anchor) && c.anchor.length === 2 && c.anchor.every((n) => typeof n === 'number')
        ? [c.anchor[0] as number, c.anchor[1] as number]
        : [first.frameW / 2, first.frameH - 1];
    const scale = parseScale(c.scale);
    const label = typeof c.label === 'string' && c.label.trim() ? c.label.trim().slice(0, LABEL_MAX) : c.id;
    ids.add(c.id);
    characters.push({ id: c.id, label, hidden: c.hidden === true, anchor, scale, anims });
  });
  if (!characters.length) return { pack: null, problems: [...problems, 'nenhum personagem válido'] };

  const assign: Record<string, string> = {};
  if (isObj(raw.assign)) {
    for (const [agent, id] of Object.entries(raw.assign)) {
      if (typeof id === 'string' && ids.has(id)) assign[agent] = id;
      else problems.push(`assign.${agent}: personagem "${String(id)}" não existe`);
    }
  }
  const poses: Partial<Record<Pose, string>> = {};
  if (isObj(raw.poses)) {
    for (const [pose, anim] of Object.entries(raw.poses)) {
      if (pose in FALLBACK && typeof anim === 'string') poses[pose as Pose] = anim;
      else problems.push(`poses.${pose}: pose desconhecida ou valor inválido`);
    }
  }
  const evolve: Record<string, SkinEvolve> = {};
  if (isObj(raw.evolve)) {
    for (const [from, v] of Object.entries(raw.evolve)) {
      if (!ids.has(from) || !isObj(v)) {
        problems.push(`evolve.${from}: personagem desconhecido ou valor inválido`);
        continue;
      }
      const coins = typeof v.coins === 'number' && v.coins > 0 ? Math.round(v.coins) : null;
      const lista = (Array.isArray(v.to) ? v.to : [v.to]).filter((t): t is string => typeof t === 'string' && ids.has(t));
      if (!coins || !lista.length) {
        problems.push(`evolve.${from}: precisa de "coins" acima de zero e de "to" apontando para personagens do pacote`);
        continue;
      }
      evolve[from] = { coins, to: Array.isArray(v.to) ? lista : lista[0] };
    }
  }
  const street: string[] = [];
  if (Array.isArray(raw.street)) {
    for (const id of raw.street) {
      if (typeof id === 'string' && ids.has(id)) street.push(id);
      else problems.push(`street: personagem "${String(id)}" não existe`);
    }
  }
  const props: Record<string, SkinProp> = {};
  if (isObj(raw.props)) {
    for (const [kind, v] of Object.entries(raw.props)) {
      if (!isObj(v) || typeof v.file !== 'string' || !v.file || !posInt(v.frameW) || !posInt(v.frameH)) {
        problems.push(`props.${kind}: precisa de "file", "frameW" e "frameH"`);
        continue;
      }
      if (v.file.includes('..') || v.file.startsWith('/') || v.file.includes(':')) {
        problems.push(`props.${kind}: "file" deve ser um caminho relativo dentro de skins/`);
        continue;
      }
      const escala = parseScale(v.scale);
      const ancora: [number, number] =
        Array.isArray(v.anchor) && v.anchor.length === 2 && v.anchor.every((n) => typeof n === 'number')
          ? [v.anchor[0] as number, v.anchor[1] as number]
          : [v.frameW / 2, v.frameH - 1];
      props[kind] = { file: v.file, frameW: v.frameW, frameH: v.frameH, anchor: ancora, scale: escala };
    }
  }
  const furniture: Record<string, SkinProp> = {};
  if (isObj(raw.furniture)) {
    for (const [chave, v] of Object.entries(raw.furniture)) {
      if (!chave.includes(':')) {
        problems.push(`furniture.${chave}: use "kind:variant" (ex.: plant_small:oddish)`);
        continue;
      }
      if (!isObj(v) || typeof v.file !== 'string' || !v.file || !posInt(v.frameW) || !posInt(v.frameH)) {
        problems.push(`furniture.${chave}: precisa de "file", "frameW" e "frameH"`);
        continue;
      }
      if (v.file.includes('..') || v.file.startsWith('/') || v.file.includes(':')) {
        problems.push(`furniture.${chave}: "file" deve ser um caminho relativo dentro de skins/`);
        continue;
      }
      const escala = parseScale(v.scale);
      const ancora: [number, number] =
        Array.isArray(v.anchor) && v.anchor.length === 2 && v.anchor.every((n) => typeof n === 'number')
          ? [v.anchor[0] as number, v.anchor[1] as number]
          : [v.frameW / 2, v.frameH - 1];
      furniture[chave] = { file: v.file, frameW: v.frameW, frameH: v.frameH, anchor: ancora, scale: escala };
    }
  }
  return { pack: { characters, assign, poses, evolve, street, props, furniture }, problems };
}

function parseAnim(a: Record<string, unknown> | null, where: string, problems: string[]): SkinAnim | null {
  if (!a || typeof a.file !== 'string' || !a.file || !posInt(a.frameW) || !posInt(a.frameH)) {
    problems.push(`${where}: precisa de "file", "frameW" e "frameH" (no personagem ou na animação)`);
    return null;
  }
  if (a.file.includes('..') || a.file.startsWith('/') || a.file.includes(':')) {
    problems.push(`${where}: "file" deve ser um caminho relativo dentro de skins/`);
    return null;
  }
  const rows: Partial<Record<SkinDir, number>> = {};
  if (isObj(a.rows)) {
    for (const d of DIRS) if (posInt(a.rows[d], 0)) rows[d] = a.rows[d] as number;
  } else {
    rows.all = 0;
  }
  if (!Object.keys(rows).length) {
    problems.push(`${where}: "rows" sem nenhuma direção válida (down, up, left, right ou all)`);
    return null;
  }
  return {
    file: a.file,
    frameW: a.frameW,
    frameH: a.frameH,
    frames: posInt(a.frames) ? a.frames : 1,
    ms: posInt(a.ms, 30) ? a.ms : 0,
    rows,
    x: posInt(a.x, 0) ? a.x : 0,
    y: posInt(a.y, 0) ? a.y : 0,
  };
}

// ------------------------------------------------------------------ escolha

/**
 * Escolha feita na interface (o seletor do editor de personagem): nome do agente → id do personagem, guardada no
 * localStorage. Vence o `assign` do pack.json, que é só o padrão de quem instala.
 */
let choices: Record<string, string> | null = null;

function readChoices(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? '{}');
    if (!isObj(raw)) return {};
    const out: Record<string, string> = {};
    for (const [agent, id] of Object.entries(raw)) if (typeof id === 'string' && id) out[agent] = id;
    return out;
  } catch {
    return {};
  }
}

/** O que o seletor escolheu para este agente (sem cair no padrão do pack.json). */
export function skinChoice(agent: string): string | null {
  return (choices ??= readChoices())[agent] ?? null;
}

/** Grava (ou apaga, com null) a escolha do agente e devolve se algo mudou. */
export function setSkinChoice(agent: string, id: string | null): boolean {
  const all = { ...(choices ??= readChoices()) };
  if (id) all[agent] = id;
  else delete all[agent];
  choices = all;
  if (typeof localStorage !== 'undefined') {
    try {
      if (Object.keys(all).length) localStorage.setItem(CHOICE_KEY, JSON.stringify(all));
      else localStorage.removeItem(CHOICE_KEY);
    } catch {
      // Sem localStorage (modo privado, cota cheia): a escolha vale só para esta aba.
    }
  }
  return true;
}

/** Personagens do pacote para o seletor da interface (só as bases: as evoluções ficam de fora). Sem pacote, vazio. */
export function packCharacters(): SkinCharacter[] {
  return loaded ? loaded.pack.characters.filter((c) => !c.hidden) : [];
}

/** Personagem do pacote que cabe a este agente (nome + semente); null sem pacote. */
/**
 * Imagem de um prop do pacote ("grass", "tree"...), pronta para desenhar no mundo. Devolve null quando o pacote não
 * tem esse prop — aí o renderer cai no desenho por código de sempre.
 */
export function propSprite(kind: string): Sprite | null {
  const def = loaded?.pack.props[kind];
  const img = def ? loaded?.images.get(def.file) : undefined;
  if (!def || !img) return null;
  const chave = `prop:${kind}:${def.scale}`;
  let sprite = spriteCache.get(chave);
  if (!sprite) {
    const k = def.scale;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(def.frameW * k));
    canvas.height = Math.max(1, Math.round(def.frameH * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    sprite = { canvas, ax: Math.round(def.anchor[0] * k), ay: Math.round(def.anchor[1] * k) };
    spriteCache.set(chave, sprite);
  }
  return sprite;
}

/**
 * Móvel do pacote: "kind:variant" (ex.: `plant_small:oddish`). Quando existe, o renderer desenha esta imagem no lugar
 * do móvel desenhado por código. Sem entrada, devolve null e o móvel segue procedural.
 */
export function furnitureSprite(kind: string, variant: string | undefined): Sprite | null {
  if (!loaded) return null;
  const chave = `${kind}:${variant ?? ''}`;
  const def = loaded.pack.furniture[chave];
  const img = def ? loaded.images.get(def.file) : undefined;
  if (!def || !img) return null;
  const ck = `furn:${chave}:${def.scale}`;
  let sprite = spriteCache.get(ck);
  if (!sprite) {
    const k = def.scale;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(def.frameW * k));
    canvas.height = Math.max(1, Math.round(def.frameH * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    sprite = { canvas, ax: Math.round(def.anchor[0] * k), ay: Math.round(def.anchor[1] * k) };
    spriteCache.set(ck, sprite);
  }
  return sprite;
}

/** Quantos quadros e quanto dura cada um na caminhada do personagem (para quem anima por conta própria). */
export function skinWalkInfo(id: string): { frames: number; ms: number } | null {
  if (!loaded) return null;
  const ch = loaded.pack.characters.find((c) => c.id === id);
  const f = ch ? resolveFrame(loaded.pack, ch, 'walk', 'right', 200) : null;
  return f ? { frames: f.frames, ms: f.ms || 200 } : null;
}

/** Quem anda na rua (ids do pacote), na ordem em que o pack.json listou. Sem pacote, vazio. */
export function streetCharacters(): readonly string[] {
  return loaded ? loaded.pack.street : [];
}

/** Quadro da caminhada de um personagem do pacote, para os bichos que andam na rua. */
export function skinWalkSprite(id: string, dir: 'left' | 'right', frame: number): Sprite | null {
  return skinPreview(id, 'walk', dir, frame, 200);
}

export function skinCharacterFor(who: { seed: number; name?: string; coins?: number }): SkinCharacter | null {
  return loaded ? pickCharacter(loaded.pack, { seed: who.seed, name: who.name ?? '', coins: who.coins }) : null;
}

/**
 * Avatar do agente no pacote: o sprite inteiro num quadrado de `size` px, alinhado pelos pés. Amplia em escala
 * inteira (pixels nítidos) e só reduz quando o sprite não cabe.
 */
export function skinAvatar(who: { seed: number; name?: string; coins?: number }, size: number): HTMLCanvasElement | null {
  const ch = skinCharacterFor(who);
  const sprite = ch ? skinPreview(ch.id, 'stand', 'down') : null;
  if (!sprite) return null;
  const { canvas } = sprite;
  const maior = Math.max(canvas.width, canvas.height);
  const k = maior > size ? size / maior : Math.max(1, Math.floor(size / maior));
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  const w = Math.max(1, Math.round(canvas.width * k));
  const h = Math.max(1, Math.round(canvas.height * k));
  ctx.drawImage(canvas, Math.round((size - w) / 2), size - h, w, h);
  return out;
}

export function pickCharacter(pack: SkinPack, who: { seed: number; name: string; coins?: number }): SkinCharacter {
  const id = skinChoice(who.name) ?? pack.assign[who.name];
  const named = id ? pack.characters.find((c) => c.id === id) : undefined;
  if (named) return evolveFrom(pack, named, who);
  // Sorteio só entre as bases: evoluções, megas e bichos de rua não são ponto de partida de agente.
  const bases = pack.characters.filter((c) => !c.hidden);
  const pool = bases.length ? bases : pack.characters;
  return evolveFrom(pack, pool[(who.seed >>> 0) % pool.length], who);
}

/** Quantos degraus de evolução seguir no máximo (proteção contra ciclo no pack.json). */
const MAX_EVOLUCOES = 4;

/**
 * Sobe a cadeia enquanto a carteira pagar. `coins` ausente (avatar de quem não tem carteira, por exemplo) fica na
 * base: evoluir é coisa de agente com saldo conhecido.
 */
export function evolveFrom(pack: SkinPack, start: SkinCharacter, who: { seed: number; coins?: number }): SkinCharacter {
  let atual = start;
  for (let passo = 0; passo < MAX_EVOLUCOES; passo++) {
    const regra = pack.evolve[atual.id];
    if (!regra || who.coins === undefined || who.coins < regra.coins) break;
    const alvo = Array.isArray(regra.to) ? regra.to[(who.seed >>> 0) % regra.to.length] : regra.to;
    const proximo = pack.characters.find((c) => c.id === alvo);
    if (!proximo || proximo.id === atual.id) break;
    atual = proximo;
  }
  return atual;
}

/**
 * De onde vem o saldo de cada agente para a evolução. O mundo (`world/index.ts`) aponta para as carteiras da vida
 * social; sem isso, ninguém evolui e tudo fica na base.
 */
let coinsSource: ((agent: { id: string }) => number | undefined) | null = null;

export function setSkinCoinsSource(fn: ((agent: { id: string }) => number | undefined) | null): void {
  coinsSource = fn;
}

export function skinCoinsOf(agent: { id?: string }): number | undefined {
  return agent.id && coinsSource ? coinsSource(agent as { id: string }) : undefined;
}

function rowFor(anim: SkinAnim, dir: Dir): { row: number; mirror: boolean } | null {
  const direct = anim.rows[dir];
  if (direct !== undefined) return { row: direct, mirror: false };
  const opposite = dir === 'left' ? 'right' : dir === 'right' ? 'left' : null;
  const flipped = opposite ? anim.rows[opposite] : undefined;
  if (flipped !== undefined) return { row: flipped, mirror: true };
  if (anim.rows.all !== undefined) return { row: anim.rows.all, mirror: false };
  const any = anim.rows.down ?? anim.rows.left ?? anim.rows.right ?? anim.rows.up;
  return any === undefined ? null : { row: any, mirror: false };
}

/** Animação, linha e espelhamento para a pose/direção, seguindo poses → nome da pose → alternativas. */
export function resolveFrame(pack: SkinPack, ch: SkinCharacter, pose: Pose, dir: Dir, defaultMs: number): ResolvedFrame | null {
  const names = [pack.poses[pose], ...FALLBACK[pose]].filter((n): n is string => !!n);
  for (const name of names) {
    const anim = ch.anims[name];
    if (!anim) continue;
    const r = rowFor(anim, dir);
    if (!r) continue;
    const borrowedWalk = name === 'walk' && !MOVING.has(pose);
    return { anim, ...r, frames: borrowedWalk ? 1 : anim.frames, ms: anim.ms || defaultMs };
  }
  // Último recurso: a primeira animação do personagem, parada.
  const first = Object.values(ch.anims)[0];
  const r = rowFor(first, dir);
  return r ? { anim: first, ...r, frames: 1, ms: defaultMs } : null;
}

// ------------------------------------------------------------------ navegador

interface Loaded {
  pack: SkinPack;
  images: Map<string, CanvasImageSource>;
  generation: number;
}

let loaded: Loaded | null = null;
let generation = 0;
const spriteCache = new Map<string, Sprite>();

export function skinPackActive(): boolean {
  return loaded !== null;
}

/** Só aparências marcadas (agentes do próprio escritório) e com pacote carregado usam sprites. */
export function skinFor(a: Appearance, pose: Pose, dir: Dir, defaultMs: number): { ch: SkinCharacter; f: ResolvedFrame } | null {
  if (!loaded || !a.pack) return null;
  const ch = pickCharacter(loaded.pack, a.pack);
  const f = resolveFrame(loaded.pack, ch, pose, dir, defaultMs);
  return f && loaded.images.has(f.anim.file) ? { ch, f } : null;
}

export function skinSprite(a: Appearance, pose: Pose, dir: Dir, frame: number, defaultMs: number): Sprite | null {
  const s = skinFor(a, pose, dir, defaultMs);
  return s ? drawSkin(s.ch, s.f, frame) : null;
}

/** Prévia de um personagem do pacote pelo id, para o seletor da interface (ignora a escolha do agente). */
export function skinPreview(id: string, pose: Pose, dir: Dir, frame = 0, defaultMs = 500): Sprite | null {
  const ch = loaded?.pack.characters.find((c) => c.id === id);
  const f = ch ? resolveFrame(loaded!.pack, ch, pose, dir, defaultMs) : null;
  return ch && f ? drawSkin(ch, f, frame) : null;
}

function drawSkin(ch: SkinCharacter, f: ResolvedFrame, frame: number): Sprite | null {
  if (!loaded) return null;
  const i = ((Math.floor(frame) % f.frames) + f.frames) % f.frames;
  const key = `${loaded.generation}|${ch.id}|${f.anim.file}|${f.anim.x}|${f.anim.y}|${f.row}|${i}|${f.mirror ? 1 : 0}`;
  let sprite = spriteCache.get(key);
  if (!sprite) {
    const img = loaded.images.get(f.anim.file)!;
    const { frameW: w, frameH: h } = f.anim;
    const k = ch.scale;
    const cw = Math.max(1, Math.round(w * k));
    const ch2 = Math.max(1, Math.round(h * k));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch2;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      if (f.mirror) {
        ctx.translate(cw, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(img, f.anim.x + i * w, f.anim.y + f.row * h, w, h, 0, 0, cw, ch2);
    }
    const ax = (f.mirror ? w - ch.anchor[0] : ch.anchor[0]) * k;
    sprite = { canvas, ax: Math.round(ax), ay: Math.round(ch.anchor[1] * k) };
    if (spriteCache.size > 4000) spriteCache.clear();
    spriteCache.set(key, sprite);
  }
  return sprite;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`não carregou ${url}`));
    img.src = url;
  });
}

/**
 * Carrega skins/pack.json e as imagens. Sem pacote (o servidor devolve o index.html do SPA para caminho
 * inexistente) ou com pack.json inválido, fica tudo como antes. Imagem que falha derruba só as animações dela.
 */
export function loadSkinPack(base = 'skins/'): Promise<boolean> {
  pending ??= loadPack(base);
  return pending;
}

let pending: Promise<boolean> | null = null;

async function loadPack(base: string): Promise<boolean> {
  let raw: unknown;
  try {
    const res = await fetch(new URL(`${base}pack.json`, document.baseURI), { cache: 'no-cache' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return false;
    raw = await res.json();
  } catch {
    return false;
  }
  const { pack, problems } = parseSkinPack(raw);
  for (const p of problems) console.warn(`[skins] ${p}`);
  if (!pack) return false;
  const files = new Set([
    ...pack.characters.flatMap((c) => Object.values(c.anims).map((a) => a.file)),
    ...Object.values(pack.props).map((p) => p.file),
    ...Object.values(pack.furniture).map((f) => f.file),
  ]);
  const images = new Map<string, CanvasImageSource>();
  await Promise.all(
    [...files].map(async (file) => {
      try {
        images.set(file, await loadImage(new URL(`${base}${file}`, document.baseURI).href));
      } catch (e) {
        console.warn(`[skins] ${(e as Error).message}`);
      }
    }),
  );
  if (!images.size) return false;
  loaded = { pack, images, generation: ++generation };
  console.info(`[skins] pacote carregado: ${pack.characters.length} personagem(ns), ${images.size} imagem(ns)`);
  return true;
}
