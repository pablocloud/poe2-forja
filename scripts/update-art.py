"""Prepara las imágenes del juego que usa la interfaz y las deja en ui/art.

Uso: npm run art:update   (necesita git, Python 3, y `pip install pillow zstandard`)

- Árbol (iconos, marcos y fondos): Path of Building, src/TreeData/<última versión>, y alguna gema.
- Objetos, gemas, runas y emociones: repoe-fork/poe2, que extrae las imágenes del cliente del juego.
Las imágenes son de Grinding Gear Games.
"""
import json, math, re, shutil, struct, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import zstandard
from PIL import Image, ImageChops, ImageDraw
from io import BytesIO

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "ui" / "art"
POB = "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git"
REPOE = "https://github.com/repoe-fork/poe2.git"
TREE = json.loads((ROOT / "engine" / "VERSION.json").read_text())["tree"].replace(".", "_")


def clone(url, dest, patterns):
    if dest.exists():
        return dest
    subprocess.run(["git", "clone", "-q", "--depth", "1", "--filter=blob:none", "--no-checkout", url, str(dest)], check=True)
    subprocess.run(["git", "-C", str(dest), "config", "core.sparseCheckout", "true"], check=True)
    (dest / ".git" / "info" / "sparse-checkout").write_text("\n".join(patterns) + "\n")
    subprocess.run(["git", "-C", str(dest), "checkout", "-q"], check=True)
    return dest


# ---------------------------------------------------------------- texturas DDS en capas

class Layers:
    """Textura DDS DX10 con varias capas: da cada una como imagen."""

    def __init__(self, path):
        self.data = zstandard.ZstdDecompressor().stream_reader(path.open("rb")).read()
        self.h, self.w = struct.unpack_from("<II", self.data, 12)
        self.mips = max(1, struct.unpack_from("<I", self.data, 28)[0])
        self.format = struct.unpack_from("<I", self.data, 128)[0]
        self.layer = sum(self.size(max(1, self.w >> m), max(1, self.h >> m)) for m in range(self.mips))

    def size(self, w, h):
        if self.format in (28, 29, 87, 91):  # RGBA/BGRA de 8 bits
            return w * h * 4
        return max(1, (w + 3) // 4) * max(1, (h + 3) // 4) * (8 if self.format in (71, 72) else 16)

    def get(self, index):
        start = 148 + self.layer * (index - 1)
        body = self.data[start:start + self.size(self.w, self.h)]
        if self.format in (28, 29, 87, 91):
            return Image.frombytes("RGBA", (self.w, self.h), body, "raw", "RGBA" if self.format in (28, 29) else "BGRA")
        head = bytearray(self.data[:148])
        struct.pack_into("<I", head, 28, 1)   # un solo nivel
        struct.pack_into("<I", head, 140, 1)  # una sola capa
        return Image.open(BytesIO(bytes(head) + body)).convert("RGBA")


class Textures:
    def __init__(self, folder, coords):
        self.folder, self.open = folder, {}
        self.where = {}
        for file, names in sorted(coords.items(), key=lambda c: c[0].startswith("legion")):
            if "disabled" in file:
                continue
            for name, at in names.items():
                self.where.setdefault(name, (file, at))

    def get(self, name):
        file, at = self.where[name]
        if file not in self.open:
            self.open[file] = Layers(self.folder / file)
        if isinstance(at, int):
            return self.open[file].get(at)
        x, y, w, h, layer = at
        return self.open[file].get(layer).crop((x, y, x + w, y + h))


def disc(image):
    """Recorta la imagen en círculo, como se ven los nodos en el juego."""
    mask = Image.new("L", (image.width * 4, image.height * 4))
    ImageDraw.Draw(mask).ellipse((0, 0, mask.width - 1, mask.height - 1), fill=255)
    out = Image.new("RGBA", image.size)
    out.paste(image, mask=ImageChops.multiply(image.getchannel("A"), mask.resize(image.size, Image.LANCZOS)))
    return out


def atlas(images, cell, name, quality):
    """Junta las imágenes en una hoja cuadrada. Devuelve {nombre: posición}."""
    cols = math.ceil(math.sqrt(len(images)))
    sheet = Image.new("RGBA", (cols * cell, math.ceil(len(images) / cols) * cell))
    index = {}
    for i, (key, image) in enumerate(sorted(images.items())):
        k = cell / max(image.size)
        image = image.resize((round(image.width * k), round(image.height * k)), Image.LANCZOS)
        sheet.paste(image, (i % cols * cell + (cell - image.width) // 2, i // cols * cell + (cell - image.height) // 2))
        index[key] = i
    sheet.save(OUT / f"{name}.webp", quality=quality, method=4)
    return {"cell": cell, "cols": cols, "index": index}


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


# ---------------------------------------------------------------- árbol

def tree_art(pob):
    folder = pob / "src" / "TreeData" / TREE
    tree = json.loads((folder / "tree.json").read_text())
    tex = Textures(folder, tree["ddsCoords"])
    icons = {}
    for n in tree["nodes"].values():
        for item in [n, *[o for o in (n.get("options") or {}).values() if isinstance(o, dict)]] if isinstance(n.get("options"), dict) else [n, *(n.get("options") or [])]:
            icon = item.get("icon")
            if icon and icon in tex.where and not n.get("isOnlyImage"):
                icons[icon] = disc(tex.get(icon))
    frames = {}
    for kind, o in tree["nodeOverlay"].items():
        for state in ("alloc", "unalloc"):
            frames[f"{kind}:{state}"] = tex.get(o[state])
    (OUT / "asc").mkdir()
    for c in tree["classes"]:
        for a in c["ascendancies"]:
            image = a["background"]["image"]
            if image in tex.where:
                tex.get(image).resize((1000, 1000), Image.LANCZOS).save(OUT / "asc" / f"{slug(a['name'])}.webp", quality=80, method=4)
            for size in ("Small", "Large"):
                for state, key in (("Allocated", "alloc"), ("Normal", "unalloc")):
                    name = f"{a['id']}Frame{size}{state}"
                    if name in tex.where:
                        frames[f"{a['name']}:{size}:{key}"] = tex.get(name)
    tex.get("BGTree").resize((1600, 1600), Image.LANCZOS).save(OUT / "ring.webp", quality=80, method=4)
    return {"icons": atlas(icons, 96, "nodes", 82), "frames": atlas(frames, 160, "frames", 85)}


# ---------------------------------------------------------------- objetos y gemas

KEEP = re.compile(r"/(Weapons|Armours|Offhand|Quivers|Rings|Amulets|Belts|Flasks|Charms|Jewels|Traps)/|DistilledEmotions|/Runes/|SoulCores|/Expedition2/|TormentedSpirit")


def shrink(job):
    source, target, size = job
    image = Image.open(source).convert("RGBA")
    image.thumbnail(size, Image.LANCZOS)
    image.save(target, quality=80, method=4)


def item_art(repoe, pob):
    data = repoe / "data"
    files, jobs = {}, []

    def add(dds, size):
        """Copia la imagen (si está) y devuelve su ruta dentro de ui/art."""
        if not dds:
            return None
        source = data / re.sub(r"\.dds$", ".webp", dds)
        if not source.is_file():
            return None
        if dds not in files:
            short = slug(re.sub(r"^Art/2D(Items|Art)/|\.dds$", "", dds))
            files[dds] = short
            jobs.append((source, OUT / "items" / f"{short}.webp", size))
        return files[dds]

    # Las gemas que aún no están allí salen de Path of Building, a menor tamaño
    skills = pob / "src" / "Data" / "Skills"
    layers = {}
    file = None
    for line in (skills / "SkillAssets.lua").read_text().splitlines():
        if m := re.match(r'\s*\["(gem-icons_[^"]+)"\]=\{', line):
            file = m[1]
        elif file and (m := re.match(r'\s*\["([^"]+)"\]=(\d+)', line)):
            layers[m[1].lower()] = (file, int(m[2]))
    small = Textures(skills, {})

    def old(dds):
        name = (dds or "").replace("/4k/", "/").lower()
        if name not in layers:
            return None
        small.where[name] = layers[name]
        short = slug(name.rsplit("/", 1)[-1].removesuffix(".dds")) + "-s"
        small.get(name).save(OUT / "items" / f"{short}.webp", quality=88, method=4)
        return short

    (OUT / "items").mkdir()
    bases, uniques, gems = {}, {}, {}
    for b in json.loads((data / "base_items.json").read_text()).values():
        if not b["name"] or b["name"] in bases:
            continue
        art = b["visual_identity"]["dds_file"] if b["visual_identity"] else None
        if art and KEEP.search(art):
            f = add(art, (160, 320))
            if f:
                bases[b["name"]] = [f, b["inventory_width"], b["inventory_height"]]
    for u in json.loads((data / "uniques.json").read_text()).values():
        f = add(u["visual_identity"]["dds_file"] if u["visual_identity"] else None, (160, 320))
        if f and (u["name"] not in uniques or not u["is_alternate_art"]):
            uniques[u["name"]] = [f, u["inventory_width"], u["inventory_height"]]
    for g in json.loads((data / "skill_gems.json").read_text()).values():
        f = add(g["icon_dds_file"], (112, 112)) or old(g["icon_dds_file"])
        name = g["base_item"]["display_name"]
        if f and name not in gems:
            gems[name] = [f, g["color"]]
    with ProcessPoolExecutor() as pool:
        list(pool.map(shrink, jobs, chunksize=16))
    return {"bases": bases, "uniques": uniques, "gems": gems}


def main():
    cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp(prefix="forja-art-"))
    pob = clone(POB, cache / "pob", [f"/src/TreeData/{TREE}/*", "/src/Data/Skills/SkillAssets.lua", "/src/Data/Skills/gem-icons_*"])
    repoe = clone(REPOE, cache / "repoe", ["/data/base_items.json", "/data/uniques.json", "/data/skill_gems.json", "/data/Art/2DItems/**/*.webp", "/data/Art/2DArt/SkillIcons/**/*.webp"])
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    art = {**tree_art(pob), **item_art(repoe, pob)}
    (OUT / "art.json").write_text(json.dumps(art, separators=(",", ":"), ensure_ascii=False))
    if len(sys.argv) < 2:
        shutil.rmtree(cache, ignore_errors=True)
    print(f"{len(art['icons']['index'])} iconos de pasivas, {len(art['bases'])} bases, {len(art['uniques'])} únicos, {len(art['gems'])} gemas")


if __name__ == "__main__":
    main()
