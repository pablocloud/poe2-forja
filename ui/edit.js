// Editor de una pieza de equipo: base, mods con su nivel y su valor, runas y unción.
import { itemArt } from "./art.js";
import * as game from "./game.js";
import { language, t, tn } from "./i18n.js";
import { LABELS } from "./parse.js";
import { el, list, picture, plain } from "./dom.js";

const RANGE = /\((-?[\d.]+)-(-?[\d.]+)\)/g;

/** Pone números a un mod: «+(10-20) to Strength» con roll 0.5 es «+15 to Strength». Igual que rollLine en gen.lua. */
export const rollLine = (line, roll) => line.replace(RANGE, (_, a, b) => {
  const v = Number(a) + (Number(b) - Number(a)) * roll;
  return String(/\./.test(a + b) ? Math.floor(v * 100 + 0.5) / 100 : Math.floor(v + 0.5));
}).replaceAll("+-", "-");

const hasRange = (tier) => tier.ranges.some((r) => r.search(RANGE) >= 0);
// Tipos de arma y de escudo de Path of Building
const TYPES = { ...LABELS.weapon, Sceptre: "Cetro", Quiver: "Carcaj", Focus: "Foco", Buckler: "Broquel", Targe: "Targe", "Tower Shield": "Escudo torre", "Crest Shield": "Escudo heráldico" };
const KIND = { Prefix: "prefijo", Suffix: "sufijo" };

const PROPS = {
  quality: "Calidad: +{0}%", Physical: "Daño físico: {0}-{1}", Fire: "Daño de fuego: {0}-{1}", Cold: "Daño de hielo: {0}-{1}", Lightning: "Daño de rayo: {0}-{1}", Chaos: "Daño de caos: {0}-{1}",
  crit: "Probabilidad de impacto crítico: {0}%", speed: "Ataques por segundo: {0}", reload: "Tiempo de recarga: {0} s", dps: "DPS del arma: {0}",
  block: "Probabilidad de bloqueo: {0}%", Armour: "Armadura: {0}", Evasion: "Evasión: {0}", EnergyShield: "Escudo de energía: {0}", Ward: "Barrera rúnica: {0}", spirit: "Espíritu: {0}",
  life: "Recupera {0} de vida en {1} segundos", mana: "Recupera {0} de maná en {1} segundos", lasts: "Dura {0} segundos", charges: "Consume {0} de {1} cargas al usarse",
};
const MAIN = new Set(["Armour", "Evasion", "EnergyShield", "Ward", "block", "dps", "spirit", "life", "mana", "buff"]);

/** Las propiedades de una pieza (armadura, daño, cargas…), con lo principal destacado. */
export function propList(props) {
  const text = (p) => {
    if (p.id === "buff") return game.line(p.values[0]);
    if (p.id !== "requires") return t(PROPS[p.id], ...list(p.values).map((v) => v.toLocaleString(language())));
    return t("Requiere {0}", [p.level > 1 && t("nivel {0}", p.level), p.str && `${p.str} ${t("Fue")}`, p.dex && `${p.dex} ${t("Des")}`, p.int && `${p.int} ${t("Int")}`].filter(Boolean).join(", "));
  };
  return list(props).length ? el("ul", { class: "props" }, list(props).map((p) => el("li", { class: MAIN.has(p.id) ? "main" : "" }, text(p)))) : null;
}

/** De los mods que lleva la pieza, los que también pueden salir en la base de `families`. */
export function keepMods(mods, families, roll) {
  const out = [];
  for (const m of mods) {
    if (!m.id) { out.push({ text: m.text ?? m.lines.join(" / ") }); continue; }
    for (const family of families) {
      const tier = family.tiers.findIndex((t) => t.id === m.id);
      if (tier >= 0) out.push({ family, tier, roll: m.roll ?? roll });
    }
  }
  return out;
}

/** Botón que abre una lista con buscador. `items`: [{ value, text, note, art, alt }]. */
function picker(label, items, onpick, open = false) {
  const results = el("ul", {});
  const search = el("input", { type: "search", placeholder: t("Buscar"), "aria-label": t("Buscar: {0}", label) });
  const fill = () => {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    const found = items.filter((i) => { const text = plain(`${i.text} ${i.note ?? ""} ${i.alt ?? ""}`); return words.every((w) => text.includes(w)); });
    results.replaceChildren(
      ...found.slice(0, 80).map((i) => el("li", {}, el("button", { type: "button", "aria-pressed": i.on === undefined ? null : String(i.on), onclick: () => onpick(i.value) }, picture(i.art), el("span", {}, i.text, i.note ? el("small", {}, i.note) : null)))),
      found.length > 80 ? el("li", { class: "more" }, t("Hay {0} más: escribe para acotar.", found.length - 80)) : "",
      found.length ? "" : el("li", { class: "more" }, t("Nada con ese texto")));
  };
  search.addEventListener("input", fill);
  const box = el("details", { class: "picker", open }, el("summary", {}, label), search, results);
  box.addEventListener("toggle", () => { if (box.open) { if (!results.children.length) fill(); if (!open) search.focus(); } });
  if (open) fill();
  return box;
}

/**
 * Editor de la pieza de `slot`. `load(base)` pide las opciones al motor (sin base, las de la pieza puesta),
 * `apply(op)` hace el cambio y `close()` vuelve a la ficha.
 */
export async function itemEditor({ slot, label, load, apply, close }) {
  let options = await load();
  if (!list(options.bases).length && !list(options.uniques).length) {
    return el("div", { class: "editor" }, el("h2", {}, label), el("p", { class: "note" }, slot === "Weapon 2" ? t("Con el arma que llevas no puedes poner nada en la otra mano.") : t("No hay nada que puedas poner aquí.")));
  }
  const pick = options.pick ?? {};
  const magic = /^(Flask|Charm)/.test(slot);
  if (!options.base) options = { ...options, ...(await load(options.bases[0]?.id)), pick: options.pick };
  let unique = pick.unique ?? null, asUnique = Boolean(pick.unique), anoint = pick.anoint?.name ?? null;
  let mods = keepMods(list(pick.mods), list(options.mods), options.roll), runes = list(pick.runes).map((r) => r.name);
  const root = el("form", { class: "editor" });

  async function changeBase(id) {
    const chosen = mods.map((m) => (m.family ? { id: m.family.tiers[m.tier].id, roll: m.roll } : m));
    options = { ...options, ...(await load(id)) };
    mods = keepMods(chosen, list(options.mods), options.roll);
    runes = runes.filter((name) => list(options.runes).some((r) => r.name === name)).slice(0, options.sockets);
    draw();
  }

  const drop = (from, x) => el("button", { type: "button", class: "x", "aria-label": t("Quitar"), title: t("Quitar"), onclick: () => { from.splice(from.indexOf(x), 1); draw(); } }, "×");

  function modRow(m) {
    if (!m.family) return el("li", {}, el("p", {}, game.line(m.text)), drop(mods, m));
    const text = el("p", {});
    const show = () => { text.textContent = game.lines(m.family.tiers[m.tier].ranges.map((r) => rollLine(r, m.roll))).join(" / "); };
    show();
    const { tiers } = m.family;
    return el("li", {}, text, drop(mods, m),
      el("div", { class: "tune" },
        tiers.length > 1 ? el("select", { "aria-label": t("Nivel del mod"), onchange: (e) => { m.tier = Number(e.target.value); draw(); } },
          tiers.map((tier, i) => el("option", { value: i, selected: i === m.tier, "data-alt": game.otherLines(tier.ranges) }, `T${i + 1}: ${game.lines(tier.ranges).join(" / ")}`))) : null,
        hasRange(tiers[m.tier]) ? el("input", { type: "range", min: 0, max: 100, value: Math.round(m.roll * 100), "aria-label": t("Valor"), oninput: (e) => { m.roll = Number(e.target.value) / 100; show(); } }) : null));
  }

  function rare() {
    const byType = options.bases.reduce((m, b) => m.set(b.type, [...(m.get(b.type) ?? []), b]), new Map());
    const twins = (b) => options.bases.filter((x) => x.name === b.name).length > 1; // mismo nombre, otro implícito
    const option = (b) => el("option", { value: b.id, "data-art": itemArt(b.name)?.src, "data-alt": game.otherName("item", b.name), selected: b.id === options.base }, `${game.name("item", b.name)}${b.level ? `, ${t("nivel {0}", b.level)}` : ""}${b.implicit && twins(b) ? `, ${game.lines(b.implicit.split("\n")).join(". ")}` : ""}`);
    const base = options.bases.find((b) => b.id === options.base);
    const groups = new Set(mods.map((m) => m.family?.group));
    const custom = el("input", { type: "text", placeholder: game.line("+50 to maximum Life"), "aria-label": t("Mod, como sale en el juego") });
    const addCustom = () => { if (custom.value.trim()) { mods.push({ text: game.toEnglish(custom.value.trim()) }); draw(); } };
    custom.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } });
    const emptySockets = options.sockets - runes.length;
    return [
      el("label", {}, t("Base"), el("select", { onchange: (e) => changeBase(e.target.value) }, byType.size > 1 ? [...byType].map(([type, l]) => el("optgroup", { label: t(TYPES[type] ?? type) }, l.map(option))) : options.bases.map(option))),
      base?.implicit ? el("p", { class: "note" }, game.lines(base.implicit.split("\n")).join(". ")) : null,
      propList(options.props),
      el("h3", {}, t("Mods")),
      el("ul", { class: "mods" }, mods.map(modRow)),
      Object.entries(KIND).map(([type, name]) => {
        const free = options.limit - mods.filter((m) => m.family?.type === type).length;
        const items = list(options.mods).filter((f) => f.type === type && !groups.has(f.group)).map((f) => ({ value: f, text: game.lines(f.tiers[0].ranges).join(" / "), alt: game.otherLines(f.tiers[0].ranges) }));
        return free > 0 && items.length ? picker(tn(free, `Añadir ${name}, queda {0}`, `Añadir ${name}, quedan {0}`), items, (family) => { mods.push({ family, tier: 0, roll: options.roll }); draw(); }) : null;
      }),
      el("details", { class: "picker" }, el("summary", {}, t("Escribir un mod a mano")), el("p", { class: "note" }, t("Para esencias, corrupciones o lo que no esté en la lista. En español o en inglés, como sale en el juego.")), el("div", { class: "own" }, custom, el("button", { type: "button", onclick: addCustom }, t("Añadir")))),
      options.sockets && list(options.runes).length ? [el("h3", {}, t("Runas")),
        el("ul", { class: "mods" }, runes.map((name, i) => { const r = options.runes.find((x) => x.name === name); return el("li", {}, el("p", {}, r ? game.line(r.text) : game.name("item", name), el("small", {}, game.name("item", name))), el("button", { type: "button", class: "x", "aria-label": t("Quitar"), title: t("Quitar"), onclick: () => { runes.splice(i, 1); draw(); } }, "×")); })),
        emptySockets > 0 ? picker(t("Añadir runa"), options.runes.map((r) => ({ value: r.name, text: game.name("item", r.name), note: game.line(r.text), alt: `${game.otherName("item", r.name)} ${game.otherLines([r.text])}`, art: itemArt(r.name) })), (name) => { runes.push(name); draw(); }) : null] : null,
      list(options.anoints).length ? [el("h3", {}, t("Unción")),
        anoint ? el("ul", { class: "mods" }, el("li", {}, el("p", {}, game.name("node", anoint), el("small", {}, game.lines(list(options.anoints.find((a) => a.name === anoint)?.stats)).join(". "))), el("button", { type: "button", class: "x", "aria-label": t("Quitar"), title: t("Quitar"), onclick: () => { anoint = null; draw(); } }, "×"))) : null,
        picker(anoint ? t("Cambiar unción") : t("Añadir unción"), options.anoints.map((a) => ({ value: a.name, text: game.name("node", a.name), note: game.lines(list(a.stats)).join(". "), alt: `${game.otherName("node", a.name)} ${game.otherLines(list(a.stats))}` })), (name) => { anoint = name; draw(); })] : null,
    ];
  }

  const uniques = () => [picker(t("Únicos"), options.uniques.map((u) => ({ value: u.id, on: u.id === unique, text: game.name("unique", u.name), note: `${game.name("item", u.base)}. ${game.lines(list(u.mods)).join(". ")}`, alt: `${game.otherName("unique", u.name)} ${game.otherName("item", u.base)} ${game.otherLines(list(u.mods))}`, art: itemArt(u.base, u.name) })), (id) => { unique = id; draw(); }, true)];

  async function send(op, button) {
    for (const b of root.querySelectorAll("button, input, select")) b.disabled = true;
    button.textContent = t("Calculando");
    if (!(await apply(op))) draw();
  }

  function draw() {
    const kinds = [list(options.bases).length && [false, magic ? t("Mágico") : slot.startsWith("Jewel") ? t("Joya rara") : t("Raro")], list(options.uniques).length && [true, t("Único")]].filter(Boolean);
    const scroll = root.parentElement?.scrollTop;
    const auto = el("button", { type: "button", onclick: () => send({ op: "craft", slot, base: options.base }, auto) }, t("Elegir mods por mí"));
    const ok = el("button", { type: "submit", class: "primary", disabled: asUnique && !unique }, t("Equipar"));
    root.replaceChildren(...[
      el("h2", {}, label),
      kinds.length > 1 ? el("div", { class: "seg" }, kinds.map(([v, text]) => el("button", { type: "button", "aria-pressed": String(v === asUnique), onclick: () => { asUnique = v; draw(); } }, text))) : null,
      asUnique ? uniques() : rare(),
      el("div", { class: "actions" }, ok, asUnique ? null : auto, el("button", { type: "button", class: "link", onclick: close }, t("Cancelar"))),
    ].flat(3).filter(Boolean));
    if (scroll) root.parentElement.scrollTop = scroll;
  }

  root.addEventListener("submit", (e) => {
    e.preventDefault();
    const op = asUnique ? { op: "equip", slot, unique }
      : { op: "equip", slot, base: options.base, runes, anoint: anoint ?? undefined, mods: mods.map((m) => (m.family ? { id: m.family.tiers[m.tier].id, roll: m.roll } : { text: m.text })) };
    send(op, root.querySelector("[type=submit]"));
  });
  draw();
  return root;
}
