#!/usr/bin/env python3
"""Baixa sprites de Pokémon (PokeAPI/sprites) e monta as folhas do pacote local de skins.

Uso:
    python3 scripts/pokemon-sprites.py 4
    python3 scripts/pokemon-sprites.py 4 7 25 --source static
    python3 scripts/pokemon-sprites.py 1 4 7 --only --scale 0.9

Para cada número da Pokédex gera client/public/skins/pokemon-<id>.png com duas linhas (0 = de frente, 1 = de costas)
e os quadros do ciclo de caminhada lado a lado, e registra o personagem em client/public/skins/pack.json.

`--source` escolhe a arte: "animated" (Black/White animado, 2 quadros por direção, o padrão), "static" (o mesmo
Black/White parado, um quadro), "emerald" (GBA) e "diamond" (DS). Arte estática é desenhada nativamente menor e vem
com pixel 1:1, sem redução e sem deformação; o preço é o andar parado.

As imagens são da Nintendo/Game Freak: uso local, fora do git (client/public/skins/ está no .gitignore).
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageSequence

SPRITES = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon"
SPRITE_SETS = {
    "animated": (f"{SPRITES}/versions/generation-v/black-white/animated", True),
    "static": (f"{SPRITES}/versions/generation-v/black-white", False),
    "emerald": (f"{SPRITES}/versions/generation-iii/emerald", False),
    "diamond": (f"{SPRITES}/versions/generation-iv/diamond-pearl", False),
    "default": (SPRITES, False),
    "pmd": ("", False),
}
# PMD Collab (arte da comunidade, CC BY-NC 4.0): folha com 8 linhas de direção por animação, quadro próprio por espécie.
PMD = "https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master/sprite"
PMD_FORMS = "https://raw.githubusercontent.com/PMDCollab/SpriteViewer/master/resources/pokemons.json"
# Overworlds do pokeemerald-expansion (base de ROM hack, arte da comunidade): folha de 192x32 com seis quadros de
# 32x32, na ordem do próprio dev_scripts/followers/extract_sprites.py do repositório: frente, frente 2, costas,
# costas 2, ESQUERDA, esquerda 2 (a direita é a esquerda espelhada no jogo). Tem pasta de Mega para cada espécie.
GBA = "https://raw.githubusercontent.com/rh-hideout/pokeemerald-expansion/master/graphics/pokemon"
# Formas que o SpriteViewer não nomeia na configuração mas são Mega, conferidas na arte.
# Ficou vazio: a pasta 0002 do Blaziken é só uma variação de cor do mesmo desenho (mesma silhueta, paleta trocada),
# não uma Mega. Só entra aqui o que muda de verdade o desenho, como Mega Charizard X e Mega Gallade.
MEGA_FORMS: dict[int, str] = {}
# Linhas da folha do Mystery Dungeon: 0 frente, 2 direita, 4 costas, 6 esquerda (as ímpares são as diagonais).
# A 2 e a 6 são fáceis de trocar: conferido no Totodile e no Froakie, o focinho da linha 2 aponta para a direita.
PMD_ROWS = {"down": 0, "left": 6, "up": 4, "right": 2}
# Uma unidade de duração do PMD é um quadro de 60 Hz.
PMD_TICK_MS = 1000 / 60
API = "https://pokeapi.co/api/v2/pokemon"
SPECIES_API = "https://pokeapi.co/api/v2/pokemon-species"
ROOT = Path(__file__).resolve().parent.parent
SKINS = ROOT / "client" / "public" / "skins"
CACHE = ROOT / "scripts" / "assets" / ".cache" / "pokemon"


def species_name(pokemon_id: int) -> str:
    """Nome da espécie para o `label` do pack.json ("Charmander"); sem rede, fica o id."""
    dest = CACHE / f"{pokemon_id}.name"
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        try:
            out = subprocess.run(["curl", "-fsSL", "--max-time", "15", f"{API}/{pokemon_id}"],
                                 check=True, capture_output=True, text=True).stdout
            name = json.loads(out)["name"]
            dest.write_text(name)
        except (subprocess.CalledProcessError, KeyError, json.JSONDecodeError):
            return str(pokemon_id)
    name = dest.read_text().strip()
    return name[:1].upper() + name[1:] if name else str(pokemon_id)


STATIC = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon"


def download(url: str, dest: Path) -> bool:
    if dest.exists() and dest.stat().st_size:
        return True
    dest.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["curl", "-fsSL", "--max-time", "30", "-o", str(dest), url], capture_output=True)
    if r.returncode != 0:
        dest.unlink(missing_ok=True)
        return False
    return True


def frames_of(pokemon_id: int, back: bool, source: str = "animated") -> tuple[list[Image.Image], bool]:
    """Quadros de frente (ou de costas) e se eles são animados, na arte pedida.

    Sem a arte pedida (o animado do Black/White só existe até o 649, e o GBA só até o 386, por exemplo), cai no sprite
    padrão do Pokémon, que é um quadro só.
    """
    for name in (source, "default"):
        base, animated = SPRITE_SETS[name]
        suffix = "-back" if back else ""
        ext = "gif" if animated else "png"
        path = CACHE / f"{pokemon_id}{suffix}.{name}.{ext}"
        if not download(f"{base}/{'back/' if back else ''}{pokemon_id}.{ext}", path):
            continue
        im = Image.open(path)
        frames = [f.convert("RGBA") for f in ImageSequence.Iterator(im)] if animated else [im.convert("RGBA")]
        return trim(frames), animated
    raise SystemExit(f"sem sprite para o {pokemon_id} ({'costas' if back else 'frente'})")


def trim(frames: list[Image.Image]) -> list[Image.Image]:
    """Corta as bordas transparentes comuns a todos os quadros (sem perder o movimento entre eles).

    Alguns sprites animados vêm num quadro maior que o bicho (o Froakie vem em 96x96): sem o corte, ele apareceria
    pequeno e flutuando no meio da folha.
    """
    union = frames[0]
    for f in frames[1:]:
        union = Image.alpha_composite(union, f)
    bbox = union.getbbox()
    return [f.crop(bbox) for f in frames] if bbox else frames


def body_diff(a: Image.Image, b: Image.Image) -> int:
    """Diferença fora da cauda, para escolher dois quadros em que o corpo realmente muda de posição."""
    w, h = a.size
    cut = int(w * 0.6)
    pa = a.crop((0, 0, cut, h)).tobytes()
    pb = b.crop((0, 0, cut, h)).tobytes()
    return sum(1 for x, y in zip(pa, pb) if x != y)


def pick_walk(frames: list[Image.Image], count: int = 2) -> list[Image.Image]:
    base = frames[0]
    ranked = sorted(range(1, len(frames)), key=lambda i: body_diff(base, frames[i]), reverse=True)
    chosen = [0]
    for i in ranked:
        if len(chosen) == count:
            break
        if body_diff(frames[chosen[-1]], frames[i]) > 0:
            chosen.append(i)
    while len(chosen) < count:
        chosen.append(chosen[-1])
    return [frames[i] for i in chosen]


FILTERS = {"box": Image.BOX, "nearest": Image.NEAREST, "lanczos": Image.LANCZOS}


def shrink(frames: list[Image.Image], palette: set[tuple[int, int, int]], factor: float, filter_name: str) -> list[Image.Image]:
    """Reduz os quadros já no arquivo, sem depender de escala fracionária no navegador.

    Pixel art só fecha certo em múltiplo inteiro; fora dele, o filtro "box" (média da área) seguido de um encaixe na
    paleta original dá bordas regulares e cores puras, sem o serrilhado do vizinho-mais-próximo nem o borrão do
    Lanczos.
    """
    out = []
    for im in frames:
        w = max(1, round(im.width * factor))
        h = max(1, round(im.height * factor))
        small = im.resize((w, h), FILTERS[filter_name])
        if filter_name != "nearest":
            small = snap_to_palette(small, palette)
        out.append(small)
    return out


def snap_to_palette(im: Image.Image, palette: set[tuple[int, int, int]], alpha_thr: int = 128) -> Image.Image:
    """Cada pixel do quadro reduzido volta a ser uma cor da arte original (e o alfa fica 0 ou 255)."""
    px = im.load()
    cores = list(palette)
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a < alpha_thr:
                px[x, y] = (0, 0, 0, 0)
                continue
            melhor, dist = None, None
            for (pr, pg, pb) in cores:
                d = (r - pr) ** 2 * 0.3 + (g - pg) ** 2 * 0.59 + (b - pb) ** 2 * 0.11
                if dist is None or d < dist:
                    dist, melhor = d, (pr, pg, pb, 255)
            px[x, y] = melhor
    return im


def form_names(pokemon_id: int) -> dict[str, str]:
    """Nome de cada forma da espécie no SpriteCollab ("0001" -> "Alola", "0001" -> "Mega_X"). Vazio sem rede."""
    destino = CACHE / "pmd-pokemons.json"
    if not download(PMD_FORMS, destino):
        return {}
    try:
        dados = json.loads(destino.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {}
    especie = dados.get(f"{pokemon_id:04d}") or {}
    formas = especie.get("forms") or {}
    return {f: (forma or {}).get("name", "Normal") for f, forma in formas.items() if not f.endswith(("s", "f"))}


def pmd_folder(pokemon_id: int, form: str) -> str | None:
    """Pasta da animação: a forma normal fica na raiz da espécie; as outras, numa subpasta com o nome da forma.

    Sempre tenta a raiz antes da subpasta da própria forma — nunca a raiz para uma forma que não é a normal, senão
    a Ninetales de Alola sairia igual à de Kanto.
    """
    dex = f"{pokemon_id:04d}"
    candidatos = [f"{PMD}/{dex}", f"{PMD}/{dex}/{form}"] if form == "0000" else [f"{PMD}/{dex}/{form}"]
    for caminho in candidatos:
        sonda = CACHE / f"pmd-{dex}-{form}.probe"
        if download(f"{caminho}/Walk-Anim.png", sonda):
            sonda.unlink(missing_ok=True)
            return caminho
    return None


def pmd_anim(pokemon_id: int, anim: str = "Walk", form: str = "0000") -> tuple[list[Image.Image], int, int, int]:
    """Quadros (4 linhas de direção) da animação do PMD Collab, o tamanho do quadro e a duração de um quadro."""
    dex = f"{pokemon_id:04d}"
    pasta = pmd_folder(pokemon_id, form)
    if not pasta:
        raise LookupError(f"PMD {dex}/{form}: sem animação de caminhada")
    xml = CACHE / f"pmd-{dex}-{form}-AnimData.xml"
    download(f"{pasta}/AnimData.xml", xml)
    raw = xml.read_text(encoding="utf-8", errors="replace")
    m = re.search(
        rf"<Name>{anim}</Name>.*?<FrameWidth>(\d+)</FrameWidth>\s*<FrameHeight>(\d+)</FrameHeight>(.*?)</Anim>",
        raw,
        re.S,
    )
    if not m:
        raise LookupError(f"PMD {dex}: animação {anim} fora do AnimData.xml")
    fw, fh = int(m.group(1)), int(m.group(2))
    duracoes = [int(d) for d in re.findall(r"<Duration>(\d+)</Duration>", m.group(3))]
    passo = round(sum(duracoes) / len(duracoes) * PMD_TICK_MS) if duracoes else 150
    return fw, fh, passo, dex


def build_gba(pokemon_id: int, forma: str, ms: int | None, scale: float, filter_name: str) -> dict:
    """Monta a folha a partir da arte do pokeemerald-expansion (32x32, seis quadros numa linha).

    A ordem é: dois quadros de frente, dois de costas e dois de lado (para a direita). A esquerda sai espelhada no
    próprio Habblaud, então a folha do pacote fica com três linhas (frente, costas, direita).
    """
    import io
    import urllib.request

    slug = species_name(pokemon_id).lower().replace(" ", "")
    url = f"{GBA}/{slug}/{forma}/overworld.png"
    destino = CACHE / f"gba-{slug}-{forma}.png"
    if not download(url, destino):
        raise LookupError(f"sem overworld GBA para {slug}/{forma}")
    folha = Image.open(io.BytesIO(destino.read_bytes())).convert("RGBA")
    # O PNG vem com cor de fundo sólida: vira transparente.
    chave = folha.getpixel((0, 0))
    pixels = folha.load()
    for y in range(folha.height):
        for x in range(folha.width):
            if pixels[x, y] == chave:
                pixels[x, y] = (0, 0, 0, 0)
    lado = 32
    colunas = folha.width // lado
    if colunas < 6:
        raise LookupError(f"folha GBA inesperada para {slug}/{forma}: {folha.size}")
    celulas = [folha.crop((i * lado, 0, (i + 1) * lado, lado)) for i in range(6)]
    linhas = {"down": celulas[0:2], "up": celulas[2:4], "left": celulas[4:6]}
    uniao = celulas[0]
    for cel in celulas[1:]:
        uniao = Image.alpha_composite(uniao, cel)
    caixa = uniao.getbbox()
    if not caixa:
        raise LookupError(f"folha GBA vazia para {slug}/{forma}")
    w, h = caixa[2] - caixa[0], caixa[3] - caixa[1]
    linhas = {k: [c.crop(caixa) for c in v] for k, v in linhas.items()}
    if scale != 1:
        paleta = {c[:3] for v in linhas.values() for im in v for c in im.getdata() if c[3] > 128}
        linhas = {k: shrink(v, paleta, scale, filter_name) for k, v in linhas.items()}
        w = max(im.width for v in linhas.values() for im in v)
        h = max(im.height for v in linhas.values() for im in v)
    quadros = max(len(v) for v in linhas.values())
    chave_linha = {"down": 0, "up": 1, "left": 2}
    sheet = Image.new("RGBA", (w * quadros, h * 3), (0, 0, 0, 0))
    for nome, v in linhas.items():
        for col, im in enumerate(v):
            sheet.alpha_composite(im, (col * w, chave_linha[nome] * h))
    name = f"pokemon-{pokemon_id}-{forma}"
    SKINS.mkdir(parents=True, exist_ok=True)
    sheet.save(SKINS / f"{name}.png")
    return {
        "id": name,
        "label": pmd_label(pokemon_id, "0000"),
        "file": f"{name}.png",
        "frameW": w,
        "frameH": h,
        "anchor": [w // 2, h - 1],
        "scale": 1,
        "anims": {
            # Sem "right": o Habblaud espelha a esquerda para andar à direita.
            "walk": {"frames": quadros, "ms": ms or 180, "rows": {"down": 0, "up": 1, "left": 2}},
            "stand": {"frames": 1, "ms": 600, "rows": {"down": 0, "up": 1, "left": 2}},
        },
    }


def pmd_label(pokemon_id: int, form: str) -> str:
    base = species_name(pokemon_id)
    nome = form_names(pokemon_id).get(form, "Normal")
    if form == "0000" or nome == "Normal":
        return base
    return f"{base} {nome.replace('_', ' ')}"


def build_pmd(pokemon_id: int, ms: int | None, scale: float, filter_name: str, form: str = "0000") -> dict:
    """Monta a folha do pacote a partir das quatro direções do PMD Collab (arte de fã, licença CC BY-NC)."""
    dex = f"{pokemon_id:04d}"
    for anim in ("Walk", "Idle"):
        try:
            fw, fh, passo, _ = pmd_anim(pokemon_id, anim, form)
        except (LookupError, subprocess.CalledProcessError):
            continue
        pasta = pmd_folder(pokemon_id, form)
        png = CACHE / f"pmd-{dex}-{form}-{anim}.png"
        if not pasta or not download(f"{pasta}/{anim}-Anim.png", png):
            continue
        folha = Image.open(png).convert("RGBA")
        cols = max(1, folha.width // fw)
        linhas: list[list[Image.Image]] = []
        for linha in PMD_ROWS.values():
            linha_frames = []
            for col in range(cols):
                cel = folha.crop((col * fw, linha * fh, (col + 1) * fw, (linha + 1) * fh))
                if cel.getbbox():
                    linha_frames.append(cel)
            if not linha_frames:
                break
            linhas.append(linha_frames)
        if len(linhas) != 4:
            continue

        uniao = linhas[0][0]
        for linha_frames in linhas:
            for im in linha_frames:
                uniao = Image.alpha_composite(uniao, im)
        caixa = uniao.getbbox()
        if caixa:
            linhas = [[im.crop(caixa) for im in linha_frames] for linha_frames in linhas]

        frame_w = max(im.width for linha_frames in linhas for im in linha_frames)
        frame_h = max(im.height for linha_frames in linhas for im in linha_frames)
        if scale != 1:
            paleta = {c[:3] for linha_frames in linhas for im in linha_frames for c in im.getdata() if c[3] > 128}
            linhas = [shrink(linha_frames, paleta, scale, filter_name) for linha_frames in linhas]
            frame_w = max(im.width for linha_frames in linhas for im in linha_frames)
            frame_h = max(im.height for linha_frames in linhas for im in linha_frames)

        sheet = Image.new("RGBA", (frame_w * cols, frame_h * 4), (0, 0, 0, 0))
        for indice, linha_frames in enumerate(linhas):
            for col, im in enumerate(linha_frames):
                sheet.alpha_composite(
                    im,
                    (col * frame_w + (frame_w - im.width) // 2, indice * frame_h + (frame_h - im.height)),
                )

        name = f"pokemon-{pokemon_id}" if form == "0000" else f"pokemon-{pokemon_id}-{int(form)}"
        SKINS.mkdir(parents=True, exist_ok=True)
        sheet.save(SKINS / f"{name}.png")
        return {
            "id": name,
            "label": pmd_label(pokemon_id, form),
            "file": f"{name}.png",
            "frameW": frame_w,
            "frameH": frame_h,
            "anchor": [frame_w // 2, frame_h - 1],
            "scale": 1,
            "anims": {
                "walk": {"frames": cols, "ms": ms or passo, "rows": {"down": 0, "left": 1, "up": 2, "right": 3}},
                "stand": {"frames": 1, "ms": 600, "rows": {"down": 0, "left": 1, "up": 2, "right": 3}},
            },
        }
    raise SystemExit(f"PMD sem Walk nem Idle para o {pokemon_id}/{form}")


def build(pokemon_id: int, ms: int, scale: float = 1, filter_name: str = "box", source: str = "animated",
          form: str = "0000") -> dict:
    if source == "pmd":
        return build_pmd(pokemon_id, ms, scale, filter_name, form)
    front_raw, front_anim = frames_of(pokemon_id, back=False, source=source)
    back_raw, back_anim = frames_of(pokemon_id, back=True, source=source)
    # Sprite estático (sem animação no jogo) vira um quadro só: melhor um andar parado do que dois iguais se mexendo.
    front = pick_walk(front_raw) if front_anim else front_raw
    back = pick_walk(back_raw) if back_anim else back_raw

    if scale != 1:
        palette = {c[:3] for im in front + back for c in im.getdata() if c[3] > 128}
        front = shrink(front, palette, scale, filter_name)
        back = shrink(back, palette, scale, filter_name)

    frame_w = max(im.width for im in front + back)
    frame_h = max(im.height for im in front + back)
    cols = len(front)
    sheet = Image.new("RGBA", (frame_w * cols, frame_h * 2), (0, 0, 0, 0))
    for col, im in enumerate(front):
        sheet.alpha_composite(im, (col * frame_w + (frame_w - im.width) // 2, frame_h - im.height))
    for col, im in enumerate(back):
        sheet.alpha_composite(im, (col * frame_w + (frame_w - im.width) // 2, 2 * frame_h - im.height))

    name = f"pokemon-{pokemon_id}"
    SKINS.mkdir(parents=True, exist_ok=True)
    sheet.save(SKINS / f"{name}.png")

    rows = {"down": 0, "left": 0, "up": 1}
    return {
        "id": name,
        "label": species_name(pokemon_id),
        "file": f"{name}.png",
        "frameW": frame_w,
        "frameH": frame_h,
        "anchor": [frame_w // 2, frame_h - 1],
        "scale": 1,
        "anims": {
            "walk": {"frames": cols, "ms": ms, "rows": rows},
            "stand": {"frames": 1, "ms": 600, "rows": rows},
        },
    }


def evolution_edges(pokemon_id: int) -> dict[int, list[int]]:
    """De quem evolui para quem, a partir da cadeia da espécie (parent -> filhos), na PokéAPI."""
    destino = CACHE / f"{pokemon_id}.chain.json"
    if not destino.exists():
        try:
            especie = json.loads(subprocess.run(
                ["curl", "-fsSL", "--max-time", "20", f"{SPECIES_API}/{pokemon_id}"],
                check=True, capture_output=True, text=True).stdout)
            url = especie["evolution_chain"]["url"]
            destino.write_text(subprocess.run(["curl", "-fsSL", "--max-time", "20", url],
                                              check=True, capture_output=True, text=True).stdout)
        except (subprocess.CalledProcessError, KeyError, json.JSONDecodeError):
            return {}
    try:
        raiz = json.loads(destino.read_text())["chain"]
    except (json.JSONDecodeError, KeyError):
        return {}
    bordas: dict[int, list[int]] = {}

    def caminhar(no):
        pai = int(no["species"]["url"].rstrip("/").split("/")[-1])
        filhos = [int(f["species"]["url"].rstrip("/").split("/")[-1]) for f in no["evolves_to"]]
        if filhos:
            bordas[pai] = filhos
        for f in no["evolves_to"]:
            caminhar(f)

    caminhar(raiz)
    return bordas


def evolution_steps(pokemon_id: int, limites: list[int], escolhas: dict[int, list[int]] | None = None) -> dict[int, list[int]]:
    """Degraus a partir da espécie pedida: passo 1 = limite[0] moedinhas, passo 2 = limite[1], e assim por diante.

    `escolhas` corta as ramificações: {"281": [475]} faz a Kirlia ir só para o Gallade, sem o Gardevoir.
    """
    bordas = evolution_edges(pokemon_id)
    passos: dict[int, list[int]] = {}
    fronteira = [pokemon_id]
    for limite in limites:
        proximos: list[int] = []
        for pai in fronteira:
            filhos = bordas.get(pai, [])
            if escolhas and pai in escolhas:
                filhos = [f for f in filhos if f in escolhas[pai]]
            if filhos:
                passos[pai] = filhos
                proximos.extend(filhos)
        if not proximos:
            break
        fronteira = proximos
    return passos


def merge_pack(characters: list[dict], only: bool, evolve: dict[str, dict] | None = None,
               street: list[str] | None = None) -> None:
    pack_path = SKINS / "pack.json"
    pack = {"version": 1, "characters": [], "assign": {}, "poses": {}}
    if pack_path.exists():
        pack = json.loads(pack_path.read_text())
    ids = {c["id"] for c in characters}
    keep = [] if only else [c for c in pack["characters"] if c["id"] not in ids]
    # Fora quem ficou sem imagem (uma geração anterior pode ter deixado personagem órfão no pack.json).
    pack["characters"] = [c for c in keep + characters if (SKINS / c["file"]).exists()]
    mapa = dict(pack.get("evolve") or {})
    for origem, destino in (evolve or {}).items():
        mapa[origem] = destino
    if mapa:
        # Poda degraus que apontam para personagem que não está mais no pacote (evita sobra de uma geração anterior).
        ids_final = {c["id"] for c in pack["characters"]}
        mapa = {
            origem: {**regra, "to": [t for t in (regra["to"] if isinstance(regra["to"], list) else [regra["to"]]) if t in ids_final]}
            for origem, regra in mapa.items()
            if origem in ids_final
        }
        mapa = {o: (r if (r["to"] if isinstance(r["to"], list) else [r["to"]]) else None) for o, r in mapa.items()}
        pack["evolve"] = {o: r for o, r in mapa.items() if r}
    if street is not None:
        pack["street"] = street
    pack_path.write_text(json.dumps(pack, indent=2, ensure_ascii=False) + "\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="+",
                    help="números da Pokédex (ex.: 4 para Charmander), com forma opcional: 38.1 = Ninetales de Alola")
    ap.add_argument("--ms", type=int, default=0,
                    help="duração de cada quadro da caminhada (padrão: a da arte de origem)")
    ap.add_argument("--scale", type=float, default=1,
                    help="reduz a arte já no arquivo (0.5 a 1; padrão 1, sem mexer)")
    ap.add_argument("--filter", default="box", choices=sorted(FILTERS),
                    help="filtro da redução (padrão: box, que encaixa na paleta original)")
    ap.add_argument("--source", default="animated", choices=sorted(SPRITE_SETS),
                    help="arte de origem (padrão: animated; static vem 1:1, sem redução)")
    ap.add_argument("--evolve", default="",
                    help="moedinhas de cada degrau de evolução, separadas por vírgula (ex.: 125,150); "
                         "gera as formas evoluídas e grava o mapa \"evolve\" no pack.json")
    ap.add_argument("--mega", type=int, default=0, metavar="MOEDAS",
                    help="degrau final das formas que têm Mega com sprite (ex.: 250)")
    ap.add_argument("--street", default="",
                    help="lista de ids que também aparecem andando na rua (ex.: 78,998,59,38.1,128,18,405)")
    ap.add_argument("--evolve-pick", action="append", default=[], metavar="PAI=FILHO",
                    help="corta uma ramificação de evolução: 281=475 deixa a Kirlia indo só para o Gallade (repetível)")
    ap.add_argument("--assign", action="append", default=[], metavar="AGENTE=ID",
                    help="liga o personagem a um agente do escritório (repetível)")
    ap.add_argument("--only", action="store_true",
                    help="descarta os outros personagens do pacote (todo agente do escritório vira Pokémon)")
    args = ap.parse_args()

    def parse_spec(spec: str) -> tuple[int, str]:
        numero, _, forma = spec.partition(".")
        return int(numero), f"{int(forma):04d}" if forma else "0000"

    pedidos = [parse_spec(spec) for spec in args.ids]
    characters = [build(pid, args.ms, args.scale, args.filter, args.source, forma) for pid, forma in pedidos]

    evolve: dict[str, dict] = {}
    if args.evolve.strip():
        limites = [int(x) for x in args.evolve.split(",") if x.strip()]
        escolhas: dict[int, list[int]] = {}
        for par in args.evolve_pick:
            pai, _, filho = par.partition("=")
            if pai.strip().isdigit() and filho.strip().isdigit():
                escolhas.setdefault(int(pai), []).append(int(filho))
        ja_tem = {c["id"] for c in characters}
        for pid, _forma in pedidos:
            for passo, (pai, filhos) in enumerate(evolution_steps(pid, limites, escolhas).items()):
                evolve[f"pokemon-{pai}"] = {"coins": limites[passo] if passo < len(limites) else limites[-1],
                                            "to": [f"pokemon-{f}" for f in filhos]}
                for filho in filhos:
                    nome = f"pokemon-{filho}"
                    if nome in ja_tem:
                        continue
                    try:
                        evoluido = build(filho, args.ms, args.scale, args.filter, args.source)
                    except (SystemExit, subprocess.CalledProcessError, FileNotFoundError) as erro:
                        print(f"aviso: sem sprite para a evolução {filho} ({erro})", file=sys.stderr)
                        continue
                    evoluido["hidden"] = True
                    characters.append(evoluido)
                    ja_tem.add(nome)
    if args.mega > 0:
        finais = [c for c in characters if c["id"] not in evolve]
        for personagem in finais:
            pid, forma = parse_spec(str(personagem["id"]).replace("pokemon-", "").replace("-", "."))
            megas: list[str] = []
            # A arte do pokeemerald-expansion tem pasta de Mega para cada espécie que tem Mega, e o tamanho bate com o
            # do PMD Collab. É a fonte principal; o PMD só entra se o GBA não tiver aquela Mega.
            for pasta, nome in (("mega", "Mega"), ("mega_x", "Mega_X"), ("mega_y", "Mega_Y")):
                try:
                    sprite = build_gba(pid, pasta, args.ms, args.scale, args.filter)
                except (LookupError, FileNotFoundError, OSError):
                    continue
                if sprite["id"] in ja_tem:
                    continue
                sprite["label"] = f"{sprite['label']} {nome.replace('_', ' ')}"
                sprite["hidden"] = True
                characters.append(sprite)
                ja_tem.add(sprite["id"])
                megas.append(sprite["id"])
            if not megas:
                for code, nome in form_names(pid).items():
                    if not nome.lower().startswith("mega"):
                        continue
                    try:
                        sprite = build_pmd(pid, args.ms, args.scale, args.filter, code)
                    except (SystemExit, subprocess.CalledProcessError, FileNotFoundError):
                        print(f"aviso: {nome} do {pid} sem sprite de overworld", file=sys.stderr)
                        continue
                    if sprite["id"] in ja_tem:
                        continue
                    if "mega" not in sprite["label"].lower():
                        sprite["label"] = f"{sprite['label']} {nome.replace('_', ' ')}"
                    sprite["hidden"] = True
                    characters.append(sprite)
                    ja_tem.add(sprite["id"])
                    megas.append(sprite["id"])
            if megas:
                evolve[personagem["id"]] = {"coins": args.mega, "to": megas}

    rua: list[str] | None = None
    if args.street.strip():
        rua = []
        ids_rua = [parse_spec(spec) for spec in args.street.split(",") if spec.strip()]
        for pid, forma in ids_rua:
            nome = f"pokemon-{pid}" if forma == "0000" else f"pokemon-{pid}-{int(forma)}"
            alvo = next((c for c in characters if c["id"] == nome), None)
            if alvo:
                # Pokémon de rua são bicho selvagem: não entram no seletor do agente.
                alvo["hidden"] = True
                rua.append(nome)
            else:
                print(f"aviso: {nome} fora do pacote, não entra na rua", file=sys.stderr)

    merge_pack(characters, args.only, evolve, rua)
    for c in characters:
        print(f"{c['id']} ({c['label']}): {c['file']} ({c['frameW']}x{c['frameH']}, {c['anims']['walk']['frames']} quadros)")

    for pair in args.assign:
        agent, _, cid = pair.partition("=")
        pack_path = SKINS / "pack.json"
        pack = json.loads(pack_path.read_text())
        pack["assign"][agent] = cid
        pack_path.write_text(json.dumps(pack, indent=2, ensure_ascii=False) + "\n")
        print(f"assign: {agent} -> {cid}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
