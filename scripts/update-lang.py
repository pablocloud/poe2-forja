#!/usr/bin/env python3
"""Prepara los textos oficiales del juego en español que usa la app (ui/lang/es.json).

Uso: npm run lang:update   (necesita git y Python 3)

Salen de repoe-fork/poe2, que los extrae del cliente del juego. El motor trabaja siempre en inglés, así que aquí
solo se guarda la equivalencia inglés -> español de lo que aparece en los datos de Path of Building:
- names: nombres por tipo (skills, objetos, pasivas...).
- lines: frases con números. La clave lleva «#» en lugar de cada número; en la traducción, {0} es el primero, etc.
- desc: descripciones de gemas, por su nombre en inglés.
"""
import json
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "ui" / "lang" / "es.json"
REPOE = "https://github.com/repoe-fork/poe2.git"
LANG = "Spanish"
FILES = ["ascendancies", "base_items", "characters", "gem_tags", "item_classes", "skill_gems", "skills", "uniques", "augments"]

EXTRA = ROOT / "scripts" / "es-extra.json"

# Igual que splitNumbers en ui/game.js: un número, con signo si va suelto, o un rango «(10-20)»
NUMBER = re.compile(r"\((?:-?[\d.]*\d)-(?:-?[\d.]*\d)\)|(?<![\w.)%])-\d+(?:\.\d+)?|\d+(?:\.\d+)?")
SLOT = re.compile(r"\{(\d*)(?::[^}]*)?\}")


def fetch(dest):
    subprocess.run(["git", "clone", "-q", "--depth", "1", "--filter=blob:none", "--no-checkout", REPOE, str(dest)], check=True)
    subprocess.run(["git", "-C", str(dest), "config", "core.sparseCheckout", "true"], check=True)
    wanted = [f"/data/{d}{p}" for d in ("", f"{LANG}/") for p in [*(f"{f}.json" for f in FILES), "stat_translations/*.json", "passive_skill_trees/Default.json"]]
    (dest / ".git" / "info" / "sparse-checkout").write_text("\n".join(wanted) + "\n")
    subprocess.run(["git", "-C", str(dest), "checkout", "-q"], check=True)


def clean(text):
    """[Clave|texto visible] -> texto visible."""
    text = re.sub(r"\[([^\[\]|]*)\|([^\[\]]*)\]", r"\2", text or "")
    return re.sub(r"\[([^\[\]|]*)\]", r"\1", text).replace("\r", "").replace("•", "").replace("\\", "\n").strip()


def key_of(text):
    return re.sub(r"\s+", " ", NUMBER.sub("#", text)).strip().lower()


def template(en, es, formats):
    """Pareja (clave, traducción) de una frase; None si la traducción usa un valor que no está en la original."""
    marks, out = [], []
    for text in (en, es):
        text = SLOT.sub(lambda m: f"\x01{int(m[1] or 0)}\x02", text)
        out.append(text)
    token = re.compile(r"\x01(\d+)\x02|" + NUMBER.pattern)
    plus = lambda i: i < len(formats) and formats[i].startswith("+")

    def mark(m):
        marks.append(f"\x01{m[1]}" if m[1] is not None else m[0])
        return ("+#" if plus(int(m[1])) else "#") if m[1] is not None else "#"
    key = token.sub(mark, out[0])
    ok = True

    def put(m):
        nonlocal ok
        what = f"\x01{m[1]}" if m[1] is not None else m[0]
        if what in marks:
            return ("+" if m[1] is not None and plus(int(m[1])) else "") + "{%d}" % marks.index(what)
        if m[1] is not None:
            ok = False
        return m[0]
    value = token.sub(put, out[1])
    # Un número fijo del inglés que cambia en español (o al revés) solo vale para ese número exacto
    fixed = [(i, m) for i, m in enumerate(marks) if not m.startswith("\x01") and "{%d}" % i not in value]
    return (re.sub(r"\s+", " ", key).strip().lower(), value, fixed) if ok else None


def engine_texts():
    """Claves de todas las frases que hay en los datos de Path of Building."""
    src, seen = ROOT / "engine" / "pob" / "src", set()
    for f in [*(src / "Data").rglob("*.lua"), *(src / "TreeData").rglob("*.lua"), *(src / "TreeData").rglob("*.json")]:
        if f.parent.name in ("StatDescriptions", "Specific_Skill_Stat_Descriptions", "TimelessJewelData") or "StatDescriptions" in f.parts or f.name in ("ModCache.lua", "QueryMods.lua", "ModMap.lua", "FlavourText.lua", "Minions.lua", "Spectres.lua", "BossSkills.lua") or "Skills" in f.parts:
            continue
        for line in re.split(r'\n|\\n|(?<!\\)"', f.read_text(errors="ignore")):
            line = re.sub(r"^(\{[^}]*\})+", "", line.strip().replace('\\"', '"'))
            if 3 < len(line) < 600:
                seen.add(key_of(line))
                seen.add(key_of(clean(line)))
    return seen


def build(data):
    load = lambda name: (json.loads((data / name).read_text()), json.loads((data / LANG / name).read_text()))
    names = {}

    def name(kind, en, es):
        en, es = clean(en), clean(es)
        if en and es and en != es:
            names.setdefault(kind, {}).setdefault(en, Counter())[es] += 1

    a, b = load("base_items.json")
    for k in a:
        if a[k]["item_class"] not in ("HiddenItem", "Microtransaction", "DivinationCard") and k in b:
            name("item", a[k]["name"], b[k]["name"])
    a, b = load("skill_gems.json")
    for k in a:
        name("gem", a[k]["base_item"]["display_name"], b[k]["base_item"]["display_name"])
    desc = {}
    skills, skills_es = load("skills.json")
    for k in a:
        en = a[k]["base_item"]["display_name"]
        text = b[k].get("support_text") or next((d for g in b[k].get("grants_skills") or [] if (d := (skills_es.get(g, {}).get("active_skill") or {}).get("description"))), None)
        if text and clean(en):
            desc.setdefault(clean(en), clean(text))
    for k, x in skills.items():
        if x.get("active_skill") and skills_es.get(k, {}).get("active_skill"):
            name("skill", x["active_skill"]["display_name"], skills_es[k]["active_skill"]["display_name"])
    a, b = load("uniques.json")
    es = {u["id"]: u["name"] for u in b.values()}
    for u in a.values():
        name("unique", u["name"], es.get(u["id"], ""))
    for f in ("ascendancies.json",):
        a, b = load(f)
        for k in a:
            name("class", a[k].get("name"), b[k].get("name"))
    a, b = load("characters.json")
    for x, y in zip(a, b):
        name("class", x["name"], y["name"])
    a, b = load("item_classes.json")
    for k in a:
        name("type", a[k]["name"], b[k]["name"])
    a, b = load("gem_tags.json")
    for k in a:
        name("tag", a[k], b[k])
    a, b = load("passive_skill_trees/Default.json")
    for k, p in a["passives"].items():
        name("node", p["name"], b["passives"][k]["name"])

    a, b = load("base_items.json")
    for k, x in a.items():  # emociones: Path of Building las llama «Ire», y el objeto es «Diluted Liquid Ire»
        m = re.fullmatch(r"(?:Potent |Diluted |Concentrated )?Liquid (\w+)", x["name"])
        if m:
            name("emotion", m[1], b[k]["name"].split(" ")[0])
    known, lines, exact, clash = engine_texts(), {}, {}, 0

    def add(en, es, formats=()):
        nonlocal clash
        en, es = clean(en), clean(es)
        pairs = [(en, es)]
        x, y = [[p.strip() for p in t.split("\n")] for t in (en, es)]
        if len(x) == len(y) > 1:
            pairs += zip(x, y)
        pairs[0] = (en.replace("\n", " "), es)
        for e, s in pairs:
            if e == s or e.startswith("DNT"):
                continue
            t = template(e, s, formats)
            if not t:
                continue
            key, value, fixed = t
            for k in {key, key.replace("+#", "#")}:
                if k not in known and key_of(e) not in known and not (len(x) > 1 and e == pairs[0][0] and key_of(x[0]) in known):
                    continue
                if fixed:
                    exact.setdefault(re.sub(r"\s+", " ", e).lower(), s)
                elif lines.setdefault(k, value) != value:
                    clash += 1
    order = ["passive_skill_stat_descriptions.json", "stat_descriptions.json"]
    files = sorted((data / "stat_translations").glob("*.json"), key=lambda f: (order.index(f.name) if f.name in order else 9, f.name))
    for f in files:
        a, b = load(f"stat_translations/{f.name}")
        es = {tuple(x["ids"]): x[LANG] for x in b}
        for x in a:
            en, tr = x["English"] or [], es.get(tuple(x["ids"])) or []
            by_condition = {json.dumps([v["condition"], v["format"]]): v for v in tr}
            for i, v in enumerate(en):
                w = by_condition.get(json.dumps([v["condition"], v["format"]])) or by_condition.get(next((c for c in by_condition if json.loads(c)[0] == v["condition"]), "")) or (tr[i] if i < len(tr) else tr[-1] if tr else None)
                if w and v["string"]:
                    add(v["string"], w["string"], v["format"])
    a, b = load("augments.json")
    for k in a:
        for c, x in a[k]["categories"].items():
            for e, s in zip(x.get("stat_text") or [], b[k]["categories"].get(c, {}).get("stat_text") or []):
                add(e, s)
    print(f"{len(lines)} frases, {len(exact)} con número fijo, {clash} repetidas con otra traducción, {len(desc)} descripciones")
    extra = json.loads(EXTRA.read_text())
    best = {kind: {en: c.most_common(1)[0][0] for en, c in sorted(d.items())} for kind, d in names.items()}
    for kind, d in extra["names"].items():
        official = lambda en: next((best[k][en] for k in ("gem", "skill", "item") if en in best[k]), None)
        best[kind] = {**{en: official(en) or es for en, es in d.items()}, **best.get(kind, {})}
    lines = {**{k.lower(): v for k, v in extra["lines"].items()}, **lines}
    return {"names": best, "lines": dict(sorted(lines.items())), "exact": dict(sorted(exact.items())), "desc": dict(sorted(desc.items()))}


def main():
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp) / "repoe"
        if not repo.exists():
            fetch(repo)
        out = build(repo / "data")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
