import { afterEach, describe, expect, it } from 'vitest';
import { parseSkinPack, pickCharacter, resolveFrame, setSkinChoice, skinChoice, type SkinPack } from './skins';

const grid = { file: 'a.png', frameW: 32, frameH: 32, rows: { down: 0, left: 1, up: 3 } };

function pack(raw: unknown): SkinPack {
  const { pack: p, problems } = parseSkinPack(raw);
  expect(problems).toEqual([]);
  return p!;
}

describe('parseSkinPack', () => {
  it('recusa pack sem versão ou sem personagens', () => {
    expect(parseSkinPack({ characters: [] }).pack).toBeNull();
    expect(parseSkinPack({ version: 1, characters: [] }).pack).toBeNull();
    expect(parseSkinPack(null).pack).toBeNull();
  });

  it('herda arquivo, quadro e linhas do personagem e aplica padrões', () => {
    const p = pack({ version: 1, characters: [{ id: 'a', ...grid, anims: { walk: { frames: 4, ms: 140 }, stand: {} } }] });
    const c = p.characters[0];
    expect(c.anchor).toEqual([16, 31]);
    expect(c.scale).toBe(1);
    expect(c.anims.walk).toMatchObject({ file: 'a.png', frames: 4, ms: 140, rows: { down: 0, left: 1, up: 3 } });
    expect(c.anims.stand).toMatchObject({ frames: 1, ms: 0 });
  });

  it('aceita escala fracionária (0.25 a 4) e ignora o resto', () => {
    const p = pack({
      version: 1,
      characters: [
        { id: 'menor', scale: 0.8, ...grid, anims: { walk: {} } },
        { id: 'maior', scale: 1.25, ...grid, anims: { walk: {} } },
        { id: 'zero', scale: 0, ...grid, anims: { walk: {} } },
        { id: 'demais', scale: 9, ...grid, anims: { walk: {} } },
      ],
    });
    expect(p.characters.map((c) => c.scale)).toEqual([0.8, 1.25, 1, 1]);
  });

  it('mostra o label do personagem e cai no id quando ele falta', () => {
    const p = pack({
      version: 1,
      characters: [
        { id: 'pokemon-4', label: 'Charmander', ...grid, anims: { walk: {} } },
        { id: 'sem-label', ...grid, anims: { walk: {} } },
      ],
    });
    expect(p.characters.map((c) => c.label)).toEqual(['Charmander', 'sem-label']);
  });

  it('descarta só o item inválido e explica o motivo', () => {
    const { pack: p, problems } = parseSkinPack({
      version: 1,
      characters: [
        { id: 'ok', ...grid, anims: { walk: {} } },
        { id: 'sem-quadro', anims: { walk: { file: 'b.png' } } },
        { id: 'fuga', anims: { walk: { file: '../segredo.png', frameW: 8, frameH: 8 } } },
        { id: 'ok', ...grid, anims: { walk: {} } },
      ],
      assign: { fulano: 'ok', ciclano: 'nao-existe' },
      poses: { type: 'walk', voar: 'walk' },
    });
    expect(p?.characters.map((c) => c.id)).toEqual(['ok']);
    expect(p?.assign).toEqual({ fulano: 'ok' });
    expect(p?.poses).toEqual({ type: 'walk' });
    expect(problems).toHaveLength(7);
  });
});

describe('pickCharacter', () => {
  const p = pack({
    version: 1,
    characters: ['a', 'b', 'c'].map((id) => ({ id, ...grid, anims: { walk: {} } })),
    assign: { revisor: 'c' },
  });

  it('usa o assign pelo nome do agente', () => {
    expect(pickCharacter(p, { seed: 0, name: 'revisor' }).id).toBe('c');
  });

  it('sem assign, escolhe de forma estável pela semente', () => {
    expect(pickCharacter(p, { seed: 4, name: 'x' }).id).toBe('b');
    expect(pickCharacter(p, { seed: 4, name: 'y' }).id).toBe('b');
    expect(pickCharacter(p, { seed: -1, name: 'x' }).id).toBe(p.characters[0xffffffff % 3].id);
  });

  describe('escolha feita na interface', () => {
    afterEach(() => setSkinChoice('revisor', null));

    it('vence o assign do pack.json e o sorteio', () => {
      setSkinChoice('revisor', 'a');
      expect(skinChoice('revisor')).toBe('a');
      expect(pickCharacter(p, { seed: 0, name: 'revisor' }).id).toBe('a');
      expect(pickCharacter(p, { seed: 1, name: 'outro' }).id).toBe('b');
    });

    it('volta ao assign do pack.json quando a escolha é apagada', () => {
      setSkinChoice('revisor', 'a');
      setSkinChoice('revisor', null);
      expect(skinChoice('revisor')).toBeNull();
      expect(pickCharacter(p, { seed: 0, name: 'revisor' }).id).toBe('c');
    });
  });
});

describe('resolveFrame', () => {
  const p = pack({
    version: 1,
    characters: [{ id: 'a', ...grid, anims: { walk: { frames: 4, ms: 140 }, sleep: { rows: { all: 5 }, frames: 2 } } }],
    poses: { cheer: 'sleep' },
  });
  const ch = p.characters[0];

  it('anda com a animação inteira e fica parado no 1º quadro do walk', () => {
    expect(resolveFrame(p, ch, 'walk', 'down', 500)).toMatchObject({ row: 0, frames: 4, ms: 140, mirror: false });
    expect(resolveFrame(p, ch, 'stand', 'down', 650)).toMatchObject({ row: 0, frames: 1 });
    expect(resolveFrame(p, ch, 'type', 'up', 120)).toMatchObject({ row: 3, frames: 1 });
  });

  it('espelha a esquerda quando falta a direita', () => {
    expect(resolveFrame(p, ch, 'walk', 'right', 500)).toMatchObject({ row: 1, mirror: true });
  });

  it('usa a animação própria da pose, com linha única, e o mapa de poses', () => {
    expect(resolveFrame(p, ch, 'sleep', 'left', 1000)).toMatchObject({ row: 5, frames: 2, ms: 1000 });
    expect(resolveFrame(p, ch, 'cheer', 'down', 260)?.anim).toBe(ch.anims.sleep);
  });
});

describe('evolução por moedinhas', () => {
  const p = pack({
    version: 1,
    characters: [
      { id: 'base', ...grid, anims: { walk: {} } },
      { id: 'meio', hidden: true, ...grid, anims: { walk: {} } },
      { id: 'final', hidden: true, ...grid, anims: { walk: {} } },
      { id: 'outro', ...grid, anims: { walk: {} } },
    ],
    evolve: { base: { coins: 125, to: 'meio' }, meio: { coins: 150, to: ['final'] } },
    assign: { ana: 'base' },
  });

  it('lê o mapa e o degrau com vários destinos', () => {
    expect(p.evolve.base).toEqual({ coins: 125, to: 'meio' });
    expect(p.evolve.meio).toEqual({ coins: 150, to: ['final'] });
    expect(p.characters.filter((c) => c.hidden).map((c) => c.id)).toEqual(['meio', 'final']);
  });

  it('sobe um degrau por limiar e para quando a carteira não paga', () => {
    expect(pickCharacter(p, { seed: 0, name: 'ana' }).id).toBe('base');
    expect(pickCharacter(p, { seed: 0, name: 'ana', coins: 124 }).id).toBe('base');
    expect(pickCharacter(p, { seed: 0, name: 'ana', coins: 125 }).id).toBe('meio');
    expect(pickCharacter(p, { seed: 0, name: 'ana', coins: 149 }).id).toBe('meio');
    expect(pickCharacter(p, { seed: 0, name: 'ana', coins: 150 }).id).toBe('final');
    expect(pickCharacter(p, { seed: 0, name: 'ana', coins: 9999 }).id).toBe('final');
  });

  it('sem saldo conhecido, todo mundo fica na base', () => {
    expect(pickCharacter(p, { seed: 0, name: 'ana' }).id).toBe('base');
    expect(pickCharacter(p, { seed: 0, name: 'ana', coins: 500 }).id).toBe('final');
    // Sem assign e sem saldo, é o sorteio pela semente (3 de 4 cai no 'outro'), e não há evolução.
    expect(pickCharacter(p, { seed: 3, name: 'quem-nao-tem' }).id).toBe('outro');
  });
});

describe('rua do pacote', () => {
  it('lê a lista de quem anda na rua e ignora id desconhecido', () => {
    const { pack: p, problems } = parseSkinPack({
      version: 1,
      characters: [
        { id: 'a', ...grid, anims: { walk: {} } },
        { id: 'b', ...grid, anims: { walk: {} } },
      ],
      street: ['a', 'nao-existe'],
    });
    expect(p?.street).toEqual(['a']);
    expect(problems).toHaveLength(1);
  });
});

describe('sorteio entre as bases', () => {
  it('não sorteia evolução, mega nem bicho de rua como base do agente', () => {
    const p = pack({
      version: 1,
      characters: [
        { id: 'base-a', ...grid, anims: { walk: {} } },
        { id: 'base-b', ...grid, anims: { walk: {} } },
        { id: 'evoluido', hidden: true, ...grid, anims: { walk: {} } },
        { id: 'de-rua', hidden: true, ...grid, anims: { walk: {} } },
      ],
      street: ['de-rua'],
    });
    for (let seed = 0; seed < 20; seed++) {
      expect(['base-a', 'base-b']).toContain(pickCharacter(p, { seed, name: `n${seed}` }).id);
    }
  });
});
