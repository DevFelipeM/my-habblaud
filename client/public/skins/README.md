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

## pack.json

```json
{
  "version": 1,
  "characters": [
    {
      "id": "criatura",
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
  "poses": { "type": "stand" }
}
```

Personagem:

- `id`: nome único do personagem.
- `file`, `frameW`, `frameH`, `rows`, `x`, `y`: valem para todas as animações do personagem, e cada animação pode
  trocar qualquer um deles (por exemplo, outra folha para dormir).
- `anchor`: ponto dos pés dentro do quadro, em px. Padrão: centro, na última linha do quadro.
- `scale`: ampliação inteira de 1 a 4. Padrão 1. O boneco original tem 24x34 px.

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

`assign` escolhe o personagem pelo nome do agente. Quem não está lá recebe um personagem fixo, sorteado pela semente
do agente.
