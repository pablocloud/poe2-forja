// Editor de una pieza de equipo: base, mods con su nivel y su valor, runas y unción.
import { itemArt } from "./art.js";
import { el, list, picture, plain } from "./dom.js";

const RANGE = /\((-?[\d.]+)-(-?[\d.]+)\)/g;

/** Pone números a un mod: «+(10-20) to Strength» con roll 0.5 es «+15 to Strength». Igual que rollLine en gen.lua. */
export const rollLine = (line, roll) => line.replace(RANGE, (_, a, b) => {
  const v = Number(a) + (Number(b) - Number(a)) * roll;
  return String(/\./.test(a + b) ? Math.floor(v * 100 + 0.5) / 100 : Math.floor(v + 0.5));
}).replaceAll("+-", "-");

const hasRange = (tier) => tier.ranges.some((r) => r.search(RANGE) >= 0);
const KIND = { Prefix: "prefijo", Suffix: "sufijo" };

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

/** Botón que abre una lista con buscador. `items`: [{ value, text, note, art }]. */
function picker(label, items, onpick, open = false) {
  const results = el("ul", {});
  const search = el("input", { type: "search", placeholder: "Buscar", "aria-label": `Buscar: ${label}` });
  const fill = () => {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    const found = items.filter((i) => { const t = plain(`${i.text} ${i.note ?? ""}`); return words.every((w) => t.includes(w)); });
    results.replaceChildren(
      ...found.slice(0, 80).map((i) => el("li", {}, el("button", { type: "button", "aria-pressed": i.on === undefined ? null : String(i.on), onclick: () => onpick(i.value) }, picture(i.art), el("span", {}, i.text, i.note ? el("small", {}, i.note) : null)))),
      found.length > 80 ? el("li", { class: "more" }, `Hay ${found.length - 80} más: escribe para acotar.`) : "",
      found.length ? "" : el("li", { class: "more" }, "Nada con ese texto."));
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
    return el("div", { class: "editor" }, el("h2", {}, label), el("p", { class: "note" }, slot === "Weapon 2" ? "Con el arma que llevas no puedes poner nada en la otra mano." : "No hay nada que puedas poner aquí."));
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

  const drop = (from, x) => el("button", { type: "button", class: "x", "aria-label": "Quitar", title: "Quitar", onclick: () => { from.splice(from.indexOf(x), 1); draw(); } }, "×");

  function modRow(m) {
    if (!m.family) return el("li", {}, el("p", {}, m.text), drop(mods, m));
    const text = el("p", {});
    const show = () => { text.textContent = m.family.tiers[m.tier].ranges.map((r) => rollLine(r, m.roll)).join(" / "); };
    show();
    const { tiers } = m.family;
    return el("li", {}, text, drop(mods, m),
      el("div", { class: "tune" },
        tiers.length > 1 ? el("select", { "aria-label": "Nivel del mod", onchange: (e) => { m.tier = Number(e.target.value); draw(); } },
          tiers.map((t, i) => el("option", { value: i, selected: i === m.tier }, `T${i + 1}: ${t.ranges.join(" / ")}`))) : null,
        hasRange(tiers[m.tier]) ? el("input", { type: "range", min: 0, max: 100, value: Math.round(m.roll * 100), "aria-label": "Valor", oninput: (e) => { m.roll = Number(e.target.value) / 100; show(); } }) : null));
  }

  function rare() {
    const byType = options.bases.reduce((m, b) => m.set(b.type, [...(m.get(b.type) ?? []), b]), new Map());
    const option = (b) => el("option", { value: b.id, "data-art": itemArt(b.name)?.src, selected: b.id === options.base }, `${b.name}${b.level ? `, nivel ${b.level}` : ""}`);
    const base = options.bases.find((b) => b.id === options.base);
    const groups = new Set(mods.map((m) => m.family?.group));
    const custom = el("input", { type: "text", placeholder: "+50 to maximum Life", "aria-label": "Mod en inglés, como sale en el juego" });
    const addCustom = () => { if (custom.value.trim()) { mods.push({ text: custom.value.trim() }); draw(); } };
    custom.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } });
    const emptySockets = options.sockets - runes.length;
    return [
      el("label", {}, "Base", el("select", { onchange: (e) => changeBase(e.target.value) }, byType.size > 1 ? [...byType].map(([t, l]) => el("optgroup", { label: t }, l.map(option))) : options.bases.map(option))),
      base?.implicit ? el("p", { class: "note" }, base.implicit) : null,
      el("h3", {}, "Mods"),
      el("ul", { class: "mods" }, mods.map(modRow)),
      Object.entries(KIND).map(([type, name]) => {
        const free = options.limit - mods.filter((m) => m.family?.type === type).length;
        const items = list(options.mods).filter((f) => f.type === type && !groups.has(f.group)).map((f) => ({ value: f, text: f.tiers[0].ranges.join(" / ") }));
        return free > 0 && items.length ? picker(`Añadir ${name}, ${free === 1 ? "queda 1" : `quedan ${free}`}`, items, (family) => { mods.push({ family, tier: 0, roll: options.roll }); draw(); }) : null;
      }),
      el("details", { class: "picker" }, el("summary", {}, "Escribir un mod a mano"), el("p", { class: "note" }, "Para esencias, corrupciones o lo que no esté en la lista. En inglés, como sale en el juego."), el("div", { class: "own" }, custom, el("button", { type: "button", onclick: addCustom }, "Añadir"))),
      options.sockets && list(options.runes).length ? [el("h3", {}, "Runas"),
        el("ul", { class: "mods" }, runes.map((name, i) => { const r = options.runes.find((x) => x.name === name); return el("li", {}, el("p", {}, r?.text ?? name, el("small", {}, name)), el("button", { type: "button", class: "x", "aria-label": "Quitar", title: "Quitar", onclick: () => { runes.splice(i, 1); draw(); } }, "×")); })),
        emptySockets > 0 ? picker("Añadir runa", options.runes.map((r) => ({ value: r.name, text: r.name, note: r.text, art: itemArt(r.name) })), (name) => { runes.push(name); draw(); }) : null] : null,
      list(options.anoints).length ? [el("h3", {}, "Unción"),
        anoint ? el("ul", { class: "mods" }, el("li", {}, el("p", {}, anoint, el("small", {}, list(options.anoints.find((a) => a.name === anoint)?.stats).join(". "))), el("button", { type: "button", class: "x", "aria-label": "Quitar", title: "Quitar", onclick: () => { anoint = null; draw(); } }, "×"))) : null,
        picker(anoint ? "Cambiar unción" : "Añadir unción", options.anoints.map((a) => ({ value: a.name, text: a.name, note: list(a.stats).join(". ") })), (name) => { anoint = name; draw(); })] : null,
    ];
  }

  const uniques = () => [picker("Únicos", options.uniques.map((u) => ({ value: u.id, on: u.id === unique, text: u.name, note: `${u.base}. ${list(u.mods).join(". ")}`, art: itemArt(u.base, u.name) })), (id) => { unique = id; draw(); }, true)];

  async function send(op, button) {
    for (const b of root.querySelectorAll("button, input, select")) b.disabled = true;
    button.textContent = "Calculando";
    if (!(await apply(op))) draw();
  }

  function draw() {
    const kinds = [list(options.bases).length && [false, magic ? "Mágico" : slot.startsWith("Jewel") ? "Joya rara" : "Raro"], list(options.uniques).length && [true, "Único"]].filter(Boolean);
    const scroll = root.parentElement?.scrollTop;
    const auto = el("button", { type: "button", onclick: () => send({ op: "craft", slot, base: options.base }, auto) }, "Elegir mods por mí");
    const ok = el("button", { type: "submit", class: "primary", disabled: asUnique && !unique }, "Equipar");
    root.replaceChildren(...[
      el("h2", {}, label),
      kinds.length > 1 ? el("div", { class: "seg" }, kinds.map(([v, t]) => el("button", { type: "button", "aria-pressed": String(v === asUnique), onclick: () => { asUnique = v; draw(); } }, t))) : null,
      asUnique ? uniques() : rare(),
      el("div", { class: "actions" }, ok, asUnique || magic ? null : auto, el("button", { type: "button", class: "link", onclick: close }, "Cancelar")),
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
