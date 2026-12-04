# Pacote de sprites dos agentes

Troca o boneco desenhado por código dos agentes **do seu escritório** por imagens suas. Visitantes, a cidade do
Habblaud World e os escritórios que você visita continuam com o boneco de sempre, e nada disso é enviado ao World.

As imagens ficam só na sua máquina: tudo nesta pasta, menos este README e o `exemplo/`, está no `.gitignore`.

## Ativar

1. Coloque aqui o `pack.json` e as imagens (PNG com fundo transparente). Para testar com o exemplo:
   `cp exemplo/* .`
2. Recompile: `npm run docker:up` (Docker) ou `npm run build` (sem Docker). No `npm run dev:client`, basta recarregar.
3. Abra o console do navegador: aparece `[skins] pacote carregado` ou o motivo de cada item recusado.

Para desligar, apague o `pack.json` desta pasta e recompile.

## Escolher o sprite pela interface

Com o pacote carregado, o editor do personagem (o lápis ao lado do nome do agente na gaveta) ganha a seção "Sprite
do personagem": um botão por personagem do pacote, com prévia, e o "Sorteio" para voltar ao escolhido pela semente.

A escolha vale na hora, sem recarregar, e fica no navegador (`localStorage`, por nome de agente): ela vence o `assign`
do `pack.json`, que continua sendo o padrão. Nada disso vai para o servidor nem para o World.

## pack.json

```json
{
  "version": 1,
  "characters": [
    {
      "id": "criatura",
      "label": "Criatura",
      "file": "criatura.png",
      "frameW": 32,
      "frameH": 32,
      "anchor": [16, 30],
      "scale": 1,
      "anims": {
        "walk":  { "frames": 4, "ms": 140, "rows": { "down": 0, "left": 1, "right": 2, "up": 3 } },
        "stand": { "frames": 2, "ms": 600, "rows": { "down": 4, "left": 5, "up": 6 } },
        "sleep": { "file": "criatura-dormindo.png", "frames": 2, "ms": 900, "rows": { "all": 0 } }
      }
    }
  ],
  "assign": { "nome-do-agente": "criatura" },
  "poses": { "type": "stand" },
  "evolve": {
    "criatura": { "coins": 125, "to": "criatura-2" },
    "criatura-2": { "coins": 150, "to": ["criatura-3", "criatura-4"] }
  }
}
```

Personagem:

- `id`: nome único do personagem.
- `label`: nome mostrado na interface (opcional; sem ele, aparece o `id`).
- `hidden`: `true` tira o personagem do seletor da interface. É o que as evoluções usam: quem escolhe é a base.
- `file`, `frameW`, `frameH`, `rows`, `x`, `y`: valem para todas as animações do personagem, e cada animação pode
  trocar qualquer um deles (por exemplo, outra folha para dormir).
- `anchor`: ponto dos pés dentro do quadro, em px. Padrão: centro, na última linha do quadro.
- `scale`: tamanho do personagem em relação ao quadro da imagem, de 0.25 a 4 (aceita passo de 0.05: 0.8, 1.25...).
  Padrão 1. O boneco original tem 24x34 px, então abaixo de 1 o sprite fica menor que ele.
  Fora de múltiplo inteiro a arte sempre deforma um pouco (a cada 10 pixels um cai fora). Para reduzir sem
  serrilhado, gere a folha já menor com `scripts/pokemon-sprites.py --scale 0.9`, que reduz o arquivo e encaixa
  cada pixel na paleta original, e deixe o `scale` em 1.

Animação:

- Os quadros ficam lado a lado na horizontal, a partir de (`x`, `y`) da folha.
- `rows`: linha da folha de cada direção (`down`, `up`, `left`, `right`), ou `all` para usar a mesma linha em todas.
  Sem `right`, usa `left` espelhado (e vice-versa).
- `frames`: quantos quadros (padrão 1). `ms`: duração de cada quadro (padrão: a da pose original).

Poses:

O Habblaud usa 20 poses: `stand`, `walk`, `run`, `sit`, `type`, `sleep`, `wait`, `drink`, `use`, `raise_hand`,
`talk`, `stretch`, `read`, `play`, `cheer`, `laugh`, `game`, `rps`, `groom` e `sulk`. Para cada uma, procura nesta
ordem: o nome dado em `poses`, a animação com o nome da pose e as alternativas (as sentadas caem em `sit` e depois
`stand`, as outras em `stand`). Sem `stand`, o personagem fica parado no primeiro quadro do `walk`. Itens na mão,
fantasias e crachá de subagente não aparecem nos sprites.

Cenário:

- `props` troca um prop do mundo desenhado por código por uma imagem: `bush` lê `props.grass`, `tree` lê `props.tree`,
  `pine` lê `props.pine`, `berrytree` lê `props.berry` e o piso de grama do quintal lê `props.ground` (repetido alinhado
  à grade). O mesmo mecanismo serve para qualquer prop novo.
- O capim alto é desenhado tile a tile (16x16, escala 1) e o mapa o coloca em blocos contíguos de 2 a 5 tiles, que é
  como ele aparece nos jogos — assim as bordas emendam. Cada item é `{ "file", "frameW", "frameH", "anchor", "scale" }`,
  com caminho relativo dentro de `skins/`. Sem a entrada, o prop continua sendo desenhado por código.

Móveis:

- `furniture` troca um móvel desenhado por código por uma imagem, na chave `kind:variant` (ex.: `plant_small:oddish`).
  Hoje o pacote traz `plant_small:oddish` e `plant_tall:sudowoodo`, com o sprite do PMD Collab dentro de um vaso de
  terracota. Sem a entrada, o móvel segue procedural.

Rua:

- `street` lista os personagens que aparecem andando na rua em frente ao prédio, no lugar dos carros. São bicho
  selvagem: não entram no seletor do agente e não evoluem. Sem pacote (ou com a lista vazia), os carros voltam.

Evolução:

- `evolve` liga um personagem ao próximo degrau: `coins` é o saldo de moedinhas que faz evoluir e `to` é o destino (um
  id, ou uma lista quando a espécie tem mais de uma evolução, como o Eevee). Com um destino só, é aquele: a Kirlia vai
  para o Gallade, não para o Gardevoir.
- O saldo vem da carteira da vida social, por agente: começa em 100, ganha 10 por tarefa concluída, 15 por entrega de
  subagente e 5 por pedido atendido, e oscila nas apostas. A troca acontece na hora, no meio da sala.
- Sem saldo conhecido (avatar de agente desconhecido, por exemplo), o personagem fica na base.

`assign` escolhe o personagem pelo nome do agente. Quem não está lá recebe um personagem fixo, sorteado pela semente
do agente.
