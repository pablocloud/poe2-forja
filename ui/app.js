import { parseRequest, LABELS } from "./parse.js";
import { TreeView } from "./tree.js";
import { ascArt, emotionArt, gemArt, itemArt, loadArt, passiveStyle } from "./art.js";
import { $, confirmBox, el, list, picture, plain } from "./dom.js";
import { itemEditor, propList } from "./edit.js";
import { movedPath, nameOf, saveAs, saveOver, setupLibrary } from "./library.js";
import * as game from "./game.js";
import { LANGUAGES, language, loadGameTexts, other, setLanguage, t, terr, tn, translatePage } from "./i18n.js";
import { setupSelects } from "./select.js";
import { startSupport } from "./support.js";
import { refreshUpdateTexts, startUpdates } from "./updates.js";

const tauri = window.__TAURI__;
const invoke = (cmd, args) => tauri.core.invoke(cmd, args);

const SLOT = { "Weapon 1": "Arma", "Weapon 2": "Mano izquierda", "Body Armour": "Pecho", Helmet: "Casco", Gloves: "Guantes", Boots: "Botas", Amulet: "Amuleto", "Ring 1": "Anillo 1", "Ring 2": "Anillo 2", Belt: "Cinturón" };
const STEPS = {
  start: () => t("Preparando el personaje"), skill: (d) => t("Probando habilidades: {0}", gemName(d)), supports: (d) => t("Eligiendo asistencias para {0}", gemName(d)),
  gear: (d) => t("Diseñando equipo: {0}", t(SLOT[d] ?? d).toLowerCase()), tree: (d) => t("Trazando el árbol: {0} puntos", d), prune: () => t("Moviendo los puntos que menos aportan"),
  jewels: () => t("Colocando joyas"), finish: () => t("Últimos retoques"), done: () => t("Lista"),
};
const gemName = (en) => game.name(["gem", "skill"], en);
const nodeName = (en) => game.name("node", en);
const itemName = (g) => (g.unique ? game.name("unique", g.unique) : game.name("item", g.base));
const className = (en) => game.name("class", en);
const title = (b) => t("{0} con {1}", className(b.ascendancy), gemName(b.skills[0].gems[0].name));

const EXAMPLES = [
  ["Una pathfinder con veneno que se juegue con una sola skill", "Pathfinder"],
  ["Monje de frío con bastón de combate, para empezar la liga con poco presupuesto", "Invoker"],
  ["Un guerrero con maza de dos manos que aguante mucho", "Titan"],
  ["Deadeye con Lightning Arrow, nivel 95, presupuesto alto", "Deadeye"],
];

const fmt = (n) => {
  if (n === undefined || n === null) return "–";
  if (n >= 1e6) return (n / 1e6).toLocaleString(language(), { maximumFractionDigits: 2 }) + " M";
  if (n >= 1e4) return Math.round(n / 1e3).toLocaleString(language()) + " k";
  return Math.round(n).toLocaleString(language());
};

let catalog, request, build, view, busy = false, touched = {};
let live = null;            // la build que el motor tiene cargada; si no es `build`, hay que abrirla antes de editar
let clean = null;           // la build tal como se generó, se abrió o se guardó por última vez
let path = null;            // archivo de la biblioteca en el que está guardada
let undo = [], redo = [];   // builds anteriores y deshechas, enteras
let slotOpen = null;        // hueco del equipo que se está viendo

// ---------------------------------------------------------------- requisitos

function options(list, value, empty) {
  return [empty !== undefined ? el("option", { value: "" }, empty) : null, ...list.map(([v, text, art, alt]) => el("option", { value: v, "data-art": art, "data-alt": alt, selected: String(v) === String(value ?? "") }, text))];
}

function renderReqs() {
  const change = (key, map = (v) => v || null) => (e) => {
    touched[key] = map(e.target.type === "checkbox" ? e.target.checked : e.target.value);
    if (key === "ascendancy") {
      const a = catalog.ascendancies.find((x) => x.name === touched.ascendancy);
      touched.class = a ? a.class : null;
    }
    update();
  };
  const field = (label, key, list, empty, map) => el("label", {}, label, el("select", { onchange: change(key, map), class: request[key] && empty !== undefined ? "set" : "" }, options(list, request[key], empty)));
  const asc = [...catalog.ascendancies].map((a) => [a.name, `${className(a.name)} (${className(a.class)})`, ascArt(a.name), `${game.otherName("class", a.name)} ${game.otherName("class", a.class)}`, className(a.class)]).sort((a, b) => a[4].localeCompare(b[4]) || a[1].localeCompare(b[1]));
  const skills = catalog.skills.map((s) => [s.name, gemName(s.name), gemArt(s.name)?.src, game.otherName(["gem", "skill"], s.name)]).sort((a, b) => a[1].localeCompare(b[1]));
  const labels = (group) => Object.entries(LABELS[group]).map(([k, text]) => [k, t(text), null, other(text)]);
  $("reqs").replaceChildren(
    field(t("Ascendencia"), "ascendancy", asc, request.class ? t("La mejor de {0}", className(request.class)) : t("Elige por mí")),
    field(t("Daño"), "theme", labels("theme"), t("Elige por mí")),
    field(t("Habilidad"), "skill", skills, t("Elige por mí")),
    field(t("Arma"), "weapon", labels("weapon"), t("Elige por mí")),
    field(t("Enfoque"), "focus", labels("focus")),
    field(t("Presupuesto"), "budget", labels("budget"), undefined, Number),
    el("label", {}, t("Nivel"), el("input", { type: "number", min: 10, max: 100, value: request.level, onchange: change("level", (v) => Math.min(100, Math.max(10, Number(v) || 90))) })),
    el("label", { class: "check" }, el("input", { type: "checkbox", checked: request.oneSkill, onchange: change("oneSkill", Boolean) }), t("Un solo botón")),
    el("label", { class: "check" }, el("input", { type: "checkbox", checked: request.uniques, onchange: change("uniques", Boolean) }), t("Usar únicos")),
  );
}

function update() {
  request = { ...parseRequest($("prompt").value, catalog, game.spanishNames("gem")), ...touched };
  renderReqs();
  $("go").disabled = busy;
}

// ---------------------------------------------------------------- generar

async function generate(extra = {}) {
  if (busy || !(await canLeave())) return;
  busy = true;
  live = null;
  $("go").disabled = true;
  $("empty").hidden = $("error").hidden = $("result").hidden = true;
  $("progress").hidden = false;
  $("bar").style.width = "0";
  $("step").textContent = t("Arrancando el motor de cálculo");
  try {
    const clean = Object.fromEntries(Object.entries({ ...request, ...extra, text: $("prompt").value.trim() }).filter(([, v]) => v !== null && v !== ""));
    const r = JSON.parse(await invoke("generate", { request: JSON.stringify(clean) }));
    if (r.error) throw new Error(r.error === "NO_SKILL" ? t("No hay ninguna habilidad que cumpla a la vez la clase, el arma y el daño que pides. Quita alguno de esos requisitos.") : r.error);
    live = r;
    start(r, null);
  } catch (e) {
    $("error").textContent = String(e.message ?? e);
    $("error").hidden = false;
    $("empty").hidden = Boolean(build);
    $("result").hidden = !build;
  } finally {
    busy = false;
    $("go").disabled = false;
    $("progress").hidden = true;
  }
}

// ---------------------------------------------------------------- resultado

/** Pone una build recién generada o abierta, sin nada que deshacer. */
function start(b, file) {
  build = clean = b;
  path = file;
  undo = []; redo = [];
  slotOpen = null;
  $("change").textContent = "";
  editTree(false);
  render();
  tab("tree");
  view.resize();
  view.fit();
  keepDraft();
}

/** Daño contra el jefe tal como se enseña: el mayor de las partes de la skill, o el de los esbirros. */
function damage(b) {
  const parts = list(b.parts), s = b.stats;
  if (s.MinionDPS) return { total: s.MinionDPS, dot: 0 };
  const hit = parts.length ? Math.max(...parts.map((p) => p.hit || 0)) : s.TotalDPS || 0;
  const dot = parts.length ? Math.max(...parts.map((p) => p.dot || 0)) : s.TotalDotDPS || 0;
  return { total: hit + dot, dot };
}

function render() {
  $("result").hidden = false;
  document.body.classList.add("built");
  $("portrait").src = ascArt(build.ascendancy);
  const s = build.stats;
  const what = title(build);
  $("name").textContent = path ? nameOf(path) : what;
  const theme = LABELS.theme[build.request.theme];
  $("sub").textContent = [path && what, className(build.class), t("nivel {0}", build.level), theme && t("daño: {0}", t(theme).toLowerCase()), t("presupuesto: {0}", t(LABELS.budget[build.request.budget]).toLowerCase())].filter(Boolean).join(", ");
  const { total, dot } = damage(build);
  const stat = (k, v, title) => el("div", { title }, el("dt", {}, k), el("dd", {}, v));
  const res = (c, v) => el("b", { class: c }, `${Math.round(v ?? 0)}% `);
  $("stats").replaceChildren(
    s.MinionDPS ? stat(t("DPS de esbirros"), fmt(s.MinionDPS)) : stat(t("DPS contra jefe"), fmt(total), t("Calculado con el motor de Path of Building contra un jefe normal que ya sufre los efectos de tu daño, como veneno, conmoción o ignición")),
    ...(dot > 0 && !s.MinionDPS ? [stat(t("de ello, daño en el tiempo"), fmt(dot))] : []),
    stat(t("Vida"), fmt(s.Life)),
    ...(s.EnergyShield > 50 ? [stat(t("Escudo de energía"), fmt(s.EnergyShield))] : []),
    stat(t("Vida efectiva"), fmt(s.TotalEHP), t("Daño medio que aguantas contando evasión, armadura y resistencias")),
    el("div", {}, el("dt", {}, t("Fuego, hielo, rayo, caos")), el("dd", { class: "res" }, res("f", s.FireResist), res("c", s.ColdResist), res("l", s.LightningResist), res("x", s.ChaosResist))),
  );
  view.setBuild(build.tree, build.ascendancy, build.gear.filter((g) => g.node && !g.empty).map((g) => [g.node, { src: itemArt(g.base, g.unique)?.src, name: itemName(g) }]));
  $("lvl").max = build.level;
  $("lvl").value = build.level;
  renderPassives();
  renderGear();
  renderSkills();
  renderExport();
  showLevel();
  renderState();
}

function renderState() {
  $("nodeMenu").hidden = true;
  $("undo").disabled = busy || !undo.length;
  $("redo").disabled = busy || !redo.length;
  $("undo").title = undo.length ? t("Deshacer: {0}", undo.at(-1).label) : "";
  $("redo").title = redo.length ? t("Rehacer: {0}", redo.at(-1).label) : "";
  $("save").disabled = Boolean(path) && build === clean;
  $("save").textContent = path && build === clean ? t("Guardada") : t("Guardar");
  $("saveAs").hidden = !path;
}

// ---------------------------------------------------------------- editar

const CODES = { NO_PATH: "No se puede llegar a esa pasiva desde tu árbol.", NO_DROP: "Esa pasiva no se puede quitar.", BAD_ITEM: "Esa pieza no se puede montar." };
const dirty = () => Boolean(build) && build !== clean;

/** Con cambios sin guardar, pregunta antes de perderlos. */
async function canLeave() {
  return !dirty() || confirmBox(t("Tienes cambios sin guardar"), t("Si sigues, pierdes los cambios de «{0}».", $("name").textContent), t("Seguir sin guardar"));
}

/** Pregunta algo al motor sobre la build que se ve, abriéndola antes si hace falta. */
async function ask(cmd, args) {
  if (live !== build) {
    const wanted = build;
    const r = JSON.parse(await invoke("open_build", { build: JSON.stringify(wanted) }));
    if (r.error) throw new Error(r.error);
    live = wanted;
  }
  const r = JSON.parse(await invoke(cmd, args));
  if (r.error) throw new Error(r.error);
  return r;
}

function notice(text, bad = false) {
  $("change").textContent = $("change").title = text;
  $("change").classList.toggle("bad", bad);
}

const percent = (r) => `${r >= 0 ? "+" : "−"}${Math.abs(r * 100).toLocaleString(language(), { maximumFractionDigits: 1 })}%`;
function compare(a, b) {
  const one = (name, x, y) => (Math.abs(y - x) <= Math.abs(x) * 0.0005 ? null : `${name} ${fmt(x)} → ${fmt(y)}${x > 0 ? ` (${percent(y / x - 1)})` : ""}`);
  const points = b.tree.used + b.tree.ascUsed - a.tree.used - a.tree.ascUsed;
  return [points && `${points > 0 ? "+" : "−"}${tn(Math.abs(points), "{0} punto", "{0} puntos")}`, one("DPS", damage(a).total, damage(b).total), one(t("vida efectiva"), a.stats.TotalEHP ?? 0, b.stats.TotalEHP ?? 0)].filter(Boolean).join(", ");
}

/** Hace un cambio en la build. Devuelve true si ha salido bien. */
async function edit(op, label) {
  if (busy) return false;
  busy = true;
  document.body.classList.add("working");
  let ok = false;
  try {
    const before = build;
    const r = await ask("edit_build", { op: JSON.stringify(op) });
    undo.push({ build: before, label });
    redo = [];
    build = live = r;
    notice(list(r.unknown).length ? t("Path of Building no entiende «{0}»: queda en la pieza, pero no cambia los números.", r.unknown.map(game.line).join("», «")) : `${label}. ${compare(before, r) || t("Sin cambios en los números")}.`);
    delete r.unknown;
    ok = true;
  } catch (e) {
    live = null; // el motor puede haberse quedado a medias
    const code = String(e.message ?? e);
    notice(CODES[code] ? t(CODES[code]) : t("No se ha podido hacer el cambio: {0}", terr(code)), true);
  }
  busy = false;
  document.body.classList.remove("working");
  if (ok) { $("lvl").value = build.level; render(); keepDraft(); } else renderState();
  return ok;
}

/** Va a la build de la pila `from` y deja la actual en `to`. */
function step(from, to, word) {
  if (busy || !from.length) return;
  const { build: other, label } = from.pop();
  to.push({ build, label });
  const before = build;
  build = other;
  notice(`${word}: ${label}. ${compare(before, build)}`);
  render();
  keepDraft();
}

// Los cambios sin guardar sobreviven a cerrar la app
const DRAFT = "forja.draft";
function keepDraft() {
  try {
    if (dirty()) localStorage.setItem(DRAFT, JSON.stringify({ path, build }));
    else localStorage.removeItem(DRAFT);
  } catch { localStorage.removeItem(DRAFT); } // sin sitio: mejor nada que un borrador viejo
}

function restoreDraft() {
  const text = localStorage.getItem(DRAFT);
  if (!text || build) return;
  try {
    const d = JSON.parse(text);
    adopt(d.build);
    start(d.build, d.path);
    clean = null; // sigue sin guardar
    keepDraft();
    renderState();
    notice(t("Recuperada con los cambios que no guardaste."));
  } catch { localStorage.removeItem(DRAFT); }
}

/** Deja la petición de arriba como la de la build que se abre. */
function adopt(b) {
  $("empty").hidden = $("error").hidden = true;
  $("prompt").value = b.request.text ?? "";
  const { ascendancy = null, class: cls = null, theme = null, skill = null, weapon = null, focus, budget, level, oneSkill = false, uniques = false } = b.request;
  touched = { ascendancy, class: cls, theme, skill, weapon, focus, budget, level, oneSkill, uniques };
  update();
}

// ---------------------------------------------------------------- guardar y abrir

/** El contenido del archivo: primero un resumen, que es lo único que se lee para la lista. */
function fileContent() {
  const meta = { ascendancy: build.ascendancy, class: build.class, skill: build.skills[0].gems[0].name, level: build.level, dps: Math.round(damage(build).total) };
  return JSON.stringify({ meta, build });
}

function saved(file, what) {
  path = file;
  clean = what;
  render();
  keepDraft();
  notice(file.includes("/") ? t("Guardada en {0}.", file.split("/").slice(0, -1).join(" / ")) : t("Guardada."));
}

async function save(as) {
  if (!build || busy) return;
  const what = build;
  try {
    if (path && !as) { if (dirty()) saved(await saveOver(path, fileContent()), what); }
    else await saveAs(path ? nameOf(path) : $("name").textContent, fileContent, path, (file) => saved(file, what));
  } catch (e) { notice(t("No se ha podido guardar: {0}", terr(e)), true); }
}

async function openSaved(file) {
  if (busy || !(await canLeave())) return false;
  const b = JSON.parse(await invoke("library_read", { path: file })).build;
  if (!b?.tree || !b.session) throw new Error("El archivo no contiene una build");
  adopt(b);
  start(b, file);
  return true;
}

const QUEST = [[65, 24], [61, 20], [54, 16], [46, 12], [33, 8], [16, 4], [1, 0]];
const pointsAt = (level) => level - 1 + QUEST.find(([l]) => level >= l)[1];

function showLevel() {
  const level = Number($("lvl").value);
  const n = level >= build.level ? build.tree.order.length : Math.min(build.tree.order.length, pointsAt(level));
  const on = new Set(build.tree.order.slice(0, n));
  // Pruebas de ascendencia: 2 puntos cada una, repartidas por la campaña y los mapas
  const ascPoints = level >= 70 ? 8 : level >= 60 ? 6 : level >= 45 ? 4 : level >= 25 ? 2 : 0;
  const asc = build.tree.alloc.filter((a) => a.asc);
  if (ascPoints >= 8 || level >= build.level) asc.forEach((a) => on.add(a.id));
  $("lvlOut").textContent = level;
  const { used, max, ascUsed, ascMax } = build.tree;
  $("pts").textContent = view.editing ? t("{0} de {1} puntos, ascendencia {2} de {3}", used, max, ascUsed, ascMax) : t("{0} de {1} puntos", n, used);
  $("pts").classList.toggle("over", used > max || ascUsed > ascMax);
  $("pts").title = used > max || ascUsed > ascMax ? t("Tienes más puntos puestos de los que da tu nivel") : "";
  view.show(on);
  for (const li of $("passives").querySelectorAll("li[data-id]")) if (!li.dataset.asc) li.classList.toggle("later", !on.has(Number(li.dataset.id)));
}

const optionText = (o) => game.lines(list(o.stats)).join(". ") || nodeName(o.name);

function renderPassives() {
  const byId = new Map(build.tree.alloc.map((n) => [n.id, n]));
  const pic = (n) => { const style = passiveStyle(n.icon, 38); return style ? el("i", { class: "pic", style }) : null; };
  const row = (n) => el("li", { "data-id": n.id, "data-asc": n.asc ? "1" : null }, pic(n), el("button", { type: "button", onclick: () => view.focus(n.id) }, nodeName(n.name)), view.editing ? el("button", { type: "button", class: "x", "aria-label": t("Quitar {0}", nodeName(n.name)), title: t("Quitar"), onclick: () => edit({ op: "drop", id: n.id }, t("Quitar {0}", nodeName(n.name))) }, "×") : null, el("p", {}, game.lines(list(n.stats)).join(". ")));
  const choice = (n) => el("select", { "aria-label": t("Recompensa: {0}", nodeName(n.name)), onchange: (e) => edit({ op: "choose", id: n.id, option: list(n.options)[e.target.value].id }, t("Cambiar la recompensa {0}", nodeName(n.name))) }, n.options.map((o, i) => el("option", { value: i, selected: Boolean(o.on), "data-alt": `${game.otherName("node", o.name)} ${game.otherLines(list(o.stats))}` }, optionText(o))));
  const asc = build.tree.alloc.filter((n) => n.asc && n.type === "Notable");
  const notables = build.tree.order.map((id) => byId.get(id)).filter((n) => n && (n.type === "Notable" || n.type === "Keystone"));
  const quest = build.tree.alloc.filter((n) => n.quest && list(n.stats).length);
  const attrs = {};
  build.tree.alloc.filter((n) => n.attr).forEach((n) => { attrs[n.name] = (attrs[n.name] ?? 0) + 1; });
  const names = { Strength: "fuerza", Dexterity: "destreza", Intelligence: "inteligencia" };
  $("passives").replaceChildren(
    ...(asc.length ? [el("h3", {}, t("Ascendencia: {0}", className(build.ascendancy))), el("ul", {}, asc.map(row))] : []),
    el("h3", {}, t("Notables, en orden de subida")), el("ul", {}, notables.map(row)),
    ...(Object.keys(attrs).length ? [el("h3", {}, t("Nodos de atributo")), el("p", {}, t("Elige {0}.", Object.entries(attrs).map(([k, v]) => t("{0} de {1}", v, names[k] ? t(names[k]) : k)).join(", ")))] : []),
    el("h3", {}, t("Recompensas de campaña")), el("ul", {}, quest.map((n) => el("li", {}, pic(n), el("b", {}, nodeName(n.name)), view.editing && list(n.options).length ? choice(n) : el("p", {}, game.lines(list(n.stats)).join(". "))))),
  );
}

/** Enciende o apaga la edición del árbol. */
function editTree(on) {
  view.editing = on;
  view.preview = null;
  $("treeEdit").setAttribute("aria-pressed", String(on));
  $("treeEdit").textContent = on ? t("Terminar") : t("Editar pasivas");
  $("find").hidden = !on;
  $("nodeMenu").hidden = true;
  if (!on) { $("findText").value = ""; find(); }
}

const searchTexts = new Map(); // por pasiva, su nombre y sus efectos en los dos idiomas
function searchText(n) {
  if (!searchTexts.has(n.id)) searchTexts.set(n.id, plain([nodeName(n.name), game.otherName("node", n.name), ...game.lines(n.stats), game.otherLines(n.stats)].join(" ")));
  return searchTexts.get(n.id);
}

function find() {
  const words = plain($("findText").value.trim()).split(/\s+/).filter(Boolean);
  const hits = words.join("").length < 3 ? [] : view.visible.filter((n) => n.name && n.type !== "AscendClassStart" && words.every((w) => searchText(n).includes(w)));
  const rank = (n) => (n.type === "Normal" ? 1 : 0);
  hits.sort((a, b) => rank(a) - rank(b) || nodeName(a.name).localeCompare(nodeName(b.name)));
  view.marks = new Set(hits.map((n) => n.id));
  view.draw();
  $("findHint").textContent = words.length ? (hits.length ? tn(hits.length, "{0} pasiva", "{0} pasivas") : words.join("").length < 3 ? t("Escribe al menos 3 letras.") : t("Ninguna pasiva con ese texto.")) : t("Pulsa una pasiva para cogerla o quitarla.");
  $("found").replaceChildren(...hits.filter((n) => n.type !== "Normal").slice(0, 40).map((n) => el("li", {}, el("button", { type: "button", onclick: () => view.focus(n.id) }, el("b", {}, nodeName(n.name), view.all.has(n.id) ? ` (${t("cogida")})` : ""), el("small", {}, game.lines(n.stats).join(". "))))));
}

const ATTRIBUTES = [["Fuerza", 1, "Strength"], ["Destreza", 2, "Dexterity"], ["Inteligencia", 3, "Intelligence"]];

/** Pulsar un nodo lo coge o lo quita; si además tiene opciones, salen en un menú. */
function pickNode(n, x, y) {
  $("nodeMenu").hidden = true;
  if (!n || busy || n.type === "AscendClassStart") return;
  const own = build.tree.alloc.find((a) => a.id === n.id);
  if (!own) return edit({ op: "take", id: n.id }, t("Coger {0}", nodeName(n.name)));
  const drop = () => edit({ op: "drop", id: n.id }, t("Quitar {0}", nodeName(own.name)));
  const items = own.attr ? ATTRIBUTES.filter((a) => a[2] !== own.name).map(([name, i]) => [t("Cambiar a {0}", t(name).toLowerCase()), () => edit({ op: "choose", id: n.id, attribute: i }, t("Cambiar nodo a {0}", t(name).toLowerCase()))])
    : list(own.options).filter((o) => !o.on).map((o) => [optionText(o), () => edit({ op: "choose", id: n.id, option: o.id }, t("Cambiar {0}", nodeName(own.name)))]);
  if (n.type === "Socket" && build.gear.some((g) => g.node === n.id)) items.push([build.gear.find((g) => g.node === n.id).empty ? t("Poner una joya") : t("Cambiar la joya"), () => { tab("gear"); openEditor(`Jewel ${n.id}`); }]);
  if (!items.length) return drop();
  const menu = $("nodeMenu");
  menu.replaceChildren(el("b", {}, nodeName(own.name)), ...[...items, [t("Quitar"), drop]].map(([text, f]) => el("button", { type: "button", onclick: () => { menu.hidden = true; f(); } }, text)));
  menu.hidden = false;
  const box = menu.parentElement.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, box.width - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, box.height - menu.offsetHeight - 8))}px`;
  view.tip.hidden = true;
}

let peekTimer;
/** Al pasar por un nodo, calcula qué cambiaría al cogerlo o quitarlo. */
function peek(n) {
  clearTimeout(peekTimer);
  peekTimer = setTimeout(async () => {
    if (busy || view.hovered !== n.id) return;
    const about = build;
    try {
      const r = await ask("peek_node", { query: JSON.stringify({ id: n.id }) });
      const ids = list(r.ids);
      if (about !== build || !ids.length) return;
      const effect = [[t("DPS aprox."), r.dps], [t("vida efectiva"), r.ehp]].filter(([, v]) => Math.abs(v ?? 0) >= 0.0005).map(([k, v]) => `${k} ${percent(v)}`).join(", ");
      view.showPreview({ id: n.id, ids, drop: Boolean(r.drop), lines: [r.drop ? tn(ids.length, "Quitar: {0} punto", "Quitar: {0} puntos") : tn(ids.length, "Coger: {0} punto", "Coger: {0} puntos"), effect || t("Sin cambios en los números")] });
    } catch { live = null; }
  }, 90);
}

/** Deja marcado el botón `b` dentro de `root`. */
function press(root, b) {
  for (const o of root.querySelectorAll("[aria-pressed]")) o.setAttribute("aria-pressed", String(o === b));
}

// Hueco del inventario: columna, fila, ancho y alto en casillas
const DOLL = {
  "Weapon 1": [0, 0.6, 2, 4], "Weapon 2": [8, 0.6, 2, 4], Helmet: [4, 0, 2, 2], "Body Armour": [4, 2.2, 2, 3], Amulet: [6.5, 2.2, 1, 1],
  "Ring 1": [2.5, 3.5, 1, 1], "Ring 2": [6.5, 3.5, 1, 1], Gloves: [1.6, 4.9, 2, 2], Boots: [6.4, 4.9, 2, 2], Belt: [4, 5.5, 2, 1],
  "Flask 1": [2.1, 7.2, 1, 2], "Charm 1": [3.45, 7.7, 1, 1], "Charm 2": [4.5, 7.7, 1, 1], "Charm 3": [5.55, 7.7, 1, 1], "Flask 2": [6.9, 7.2, 1, 2],
};
const slotName = (slot) => t(SLOT[slot] ?? EXTRA[slot] ?? "Joya del árbol");
const EXTRA = { "Flask 1": "Frasco de vida", "Flask 2": "Frasco de maná", "Charm 1": "Vial 1", "Charm 2": "Vial 2", "Charm 3": "Vial 3" };
const isMagic = (g) => g.type === "Flask" || g.type === "Charm";
const rarity = (g) => (g.unique ? "unique" : isMagic(g) ? "magic" : "rare");

function renderGear() {
  const root = $("gear");
  const pieces = new Map([...build.gear, ...list(build.flasks)].map((g) => [g.slot, g]));
  const slot = (name, at, g) => {
    const place = at && Object.entries({ left: at[0], top: at[1], width: at[2], height: at[3] }).map(([k, v]) => `${k}:calc(var(--u) * ${v})`).join(";");
    const label = slotName(name);
    if (!g || g.empty) {
      const b = el("button", { type: "button", class: "slot", style: place, "data-slot": name, "aria-pressed": "false", "aria-label": t("{0}: vacío", label), title: t("{0}: vacío, pulsa para poner algo", label) }, el("span", { class: "empty-slot" }, "+"));
      b.addEventListener("click", () => openEditor(name));
      return b;
    }
    const runes = list(g.runes).map((r) => picture(itemArt(r.name)));
    const b = el("button", { type: "button", class: `slot ${rarity(g)}`, style: place, "data-slot": name, "aria-pressed": "false", "aria-label": `${label}: ${itemName(g)}`, title: `${label}: ${itemName(g)}` },
      picture(itemArt(g.base, g.unique), "art") ?? el("span", { class: "empty-slot" }, itemName(g)),
      runes.length ? el("span", { class: "sockets" }, runes) : null);
    b.addEventListener("click", () => { slotOpen = name; press(root, b); $("itemInfo").replaceChildren(itemCard(g, label)); $("itemInfo").scrollTop = 0; });
    return b;
  };
  const jewels = build.gear.filter((g) => g.node);
  root.replaceChildren(
    el("div", { class: "doll" }, Object.entries(DOLL).map(([name, at]) => slot(name, at, pieces.get(name)))),
    jewels.length ? el("div", { class: "jewel-row" }, el("span", {}, t("Joyas del árbol")), jewels.map((g) => slot(g.slot, null, g))) : "");
  const open = slotOpen && pieces.has(slotOpen) && !pieces.get(slotOpen).empty ? root.querySelector(`[data-slot="${slotOpen}"]`) : root.querySelector("button.rare, button.unique, button.magic");
  if (!root.hidden) completeProps();
  if (open) open.click(); else $("itemInfo").replaceChildren(el("p", { class: "note" }, t("Pulsa un hueco para poner una pieza.")));
}

let completing = null;
/** Las builds guardadas con versiones antiguas no traen las propiedades de cada pieza: se piden al motor. */
async function completeProps() {
  const about = build, pieces = [...build.gear, ...list(build.flasks)].filter((g) => !g.empty);
  if (completing === about || busy || pieces.every((g) => g.props)) return;
  completing = about;
  try {
    const r = JSON.parse(await invoke("open_build", { build: JSON.stringify(about) }));
    if (r.error) return;
    const now = new Map([...r.gear, ...list(r.flasks)].map((g) => [g.slot, g]));
    for (const g of pieces) g.props = now.get(g.slot)?.props ?? [];
    if (about === build && !document.querySelector("#itemInfo .editor")) renderGear();
  } catch { /* la ficha se queda como estaba */ }
}

let editorTurn = 0;
/** Cambia la ficha de la derecha por el editor de ese hueco. */
async function openEditor(slot) {
  if (busy) return;
  const turn = ++editorTurn, about = build, root = $("gear"), aside = $("itemInfo");
  slotOpen = slot;
  press(root, root.querySelector(`[data-slot="${slot}"]`));
  aside.replaceChildren(el("p", { class: "note" }, t("Cargando")));
  try {
    const node = await itemEditor({
      slot, label: slotName(slot), load: (base) => ask("slot_options", { query: JSON.stringify({ slot, base }) }),
      apply: (op) => edit(op, t("Cambiar {0}", slotName(slot).toLowerCase())), close: renderGear,
    });
    if (turn !== editorTurn || about !== build || slotOpen !== slot) return;
    aside.replaceChildren(node);
    aside.scrollTop = 0;
  } catch (e) {
    live = null;
    aside.replaceChildren(el("p", { class: "note" }, t("No se ha podido abrir el editor: {0}", terr(e))));
  }
}

function itemCard(g, label) {
  const alt = list(g.uniqueAlternatives);
  return el("article", { class: `card ${rarity(g)}` },
    el("div", { class: "frame" },
      el("header", {}, el("h2", {}, itemName(g)), el("p", {}, [g.unique && game.name("item", g.base), label, !g.props && g.level && t("nivel {0}", g.level)].filter(Boolean).join(", "))),
      picture(itemArt(g.base, g.unique), "art"),
      propList(g.props),
      list(g.implicit).length ? el("ul", {}, game.lines(list(g.implicit)).map((text) => el("li", {}, text))) : null,
      list(g.mods).length ? el("ul", {}, (g.unique ? game.lines(list(g.mods).map((m) => m.text)).map((text) => ({ text })) : list(g.mods).map((m) => ({ ...m, text: game.line(m.text), range: m.range && game.line(m.range) })))
        .map((m) => el("li", { class: m.priority <= 2 ? "key" : "" }, m.text, !g.edited && m.range && m.range !== m.text ? el("small", {}, t("Rango: {0}", m.range)) : null))) : null,
      g.anoint ? el("ul", {}, el("li", { class: "anoint" }, t("Unción: {0}", nodeName(g.anoint.name)), el("small", {}, game.lines(list(g.anoint.stats)).join(". ")),
        el("div", {}, list(g.anoint.recipe).map((r) => picture(emotionArt(r)))), el("small", {}, t("Emociones: {0}", list(g.anoint.recipe).map((r) => game.name("emotion", r)).join(", "))))) : null,
      list(g.runes).length ? el("ul", {}, list(g.runes).map((r) => el("li", { class: "rune" }, picture(itemArt(r.name)), el("span", {}, game.line(r.text), el("small", {}, game.name("item", r.name)))))) : null),
    el("div", { class: "actions" }, el("button", { type: "button", onclick: () => openEditor(g.slot) }, t("Editar")), el("button", { type: "button", onclick: () => edit({ op: "remove", slot: g.slot }, t("Quitar {0}", label.toLowerCase())) }, t("Quitar"))),
    isMagic(g) || g.unique || g.edited ? null : el("p", { class: "note" }, t("Busca una pieza con estos mods, no hace falta que sea idéntica. La estrella marca los dos que más aportan.")),
    alt.length ? el("div", { class: "note" }, t("Únicos que también encajan"), el("ul", { class: "alts" }, alt.map((a) => el("li", {}, picture(itemArt(a.base, a.name)), game.name("unique", a.name))))) : null);
}

function renderSkills() {
  const main = build.skills[0];
  const curses = build.skills.slice(1).filter((s) => s.label === "Curse");
  const buffs = build.skills.slice(1).filter((s) => s.label !== "Curse");
  const root = $("skills");
  const sub = (g, first) => [first && t("Nivel {0}", g.level), first && g.quality ? t("calidad {0}%", g.quality) : null, g.lineage && t("Linaje"), g.count && t("{0} esbirros", g.count)].filter(Boolean).join(", ");
  const gem = (g, lead, first) => {
    const art = gemArt(g.name);
    const b = el("button", { type: "button", class: `gem-btn${lead ? " lead" : ""} c-${art?.color ?? "w"}`, "aria-pressed": "false" }, el("i", {}, picture(art)),
      lead ? el("span", {}, el("b", {}, gemName(g.name)), el("small", {}, sub(g, first))) : gemName(g.name));
    b.addEventListener("click", () => { press(root, b); $("gemInfo").replaceChildren(gemCard(g, sub(g, first), art)); });
    return b;
  };
  const skill = (s, first) => el("div", { class: "skill" }, gem(s.gems[0], true, first), s.gems.length > 1 ? el("div", { class: "links" }, s.gems.slice(1).map((g) => gem(g))) : null);
  const alts = list(build.alternatives);
  root.replaceChildren(
    el("section", { class: "group" }, el("h2", {}, t("Habilidad principal")),
      el("p", { class: "hint" }, build.request.oneSkill ? t("Es la única que tienes que pulsar. Las de abajo son permanentes: se activan una vez y reservan Espíritu.") : t("La habilidad con la que haces el daño.")),
      skill(main, true)),
    curses.length ? el("section", { class: "group" }, el("h2", {}, t("Contra jefes")),
      el("p", { class: "hint" }, t("Lánzala una vez al empezar y renuévala cuando se acabe. Su efecto ya está sumado en el DPS. Si no quieres otro botón, marca «Un solo botón».")),
      el("div", { class: "buffs" }, curses.map((b) => skill(b)))) : "",
    buffs.length ? el("section", { class: "group" }, el("h2", {}, t("Efectos permanentes")),
      buffs.some((b) => b.label === "BuffExtra") ? el("p", { class: "hint" }, t("Dependen del combate, así que su efecto no está sumado en los números de arriba.")) : null,
      el("div", { class: "buffs" }, buffs.map((b) => skill(b)))) : "",
    alts.length ? el("section", { class: "group" }, el("h2", {}, t("Otras habilidades que probó")),
      el("p", { class: "hint" }, t("Monta la misma idea con otra habilidad. El porcentaje es su daño frente a la elegida, antes de adaptar árbol y equipo.")),
      el("div", { class: "choices" }, alts.map((a) => el("button", { type: "button", onclick: () => { touched.skill = a.name; update(); generate(); } }, picture(gemArt(a.name)),
        el("span", {}, gemName(a.name), el("small", {}, `${Math.round(a.ratio * 100)}%${a.setup ? `, ${t("no es de un solo botón")}` : ""}`)))))) : "",
  );
  root.querySelector(".gem-btn").click();
}

const tagNames = (tags) => (tags ?? "").split(",").map((x) => game.name("tag", x.trim())).filter(Boolean).join(", ");

function gemCard(g, sub, art) {
  const tags = tagNames(g.tags);
  return el("article", { class: "card gem" }, el("div", { class: "frame" },
    el("header", {}, el("h2", {}, gemName(g.name)), el("p", {}, sub || tags || t("Asistencia"))),
    picture(art, "art"), sub && tags ? el("p", { class: "note" }, tags) : null, el("p", { class: "desc" }, game.desc(g.name, g.desc))));
}

function renderExport() {
  const status = (id) => el("p", { id, role: "status" });
  const name = path ? nameOf(path) : title(build);
  const planner = JSON.stringify(game.plannerTexts({ ...JSON.parse(build.planner), name }), null, 2);
  const exportFile = (id, ext, content) => async () => {
    try {
      const path = await invoke("save_file", { name, extension: ext, content });
      if (path) { $(id).className = "ok"; $(id).textContent = t("Guardado en {0}", path); }
    } catch (e) { $(id).className = "error"; $(id).textContent = t("No se ha podido guardar: {0}", terr(e)); }
  };
  $("export").replaceChildren(el("div", { class: "ways" },
    el("section", {}, el("h2", {}, t("Planificador del juego")), el("p", {}, t("Guarda el archivo .build en Documentos / My Games / Path of Exile 2 / BuildPlanner. Dentro del juego verás el árbol, las gemas y el equipo como guía.")),
      el("button", { type: "button", onclick: exportFile("s1", "build", planner) }, t("Guardar archivo .build")), status("s1")),
    el("section", {}, el("h2", {}, "Path of Building"), el("p", {}, t("Copia el código y pégalo en Path of Building (PoE2), en «Import/Export Build».")),
      el("button", { type: "button", onclick: async () => {
        try { await navigator.clipboard.writeText(await invoke("pob_code", { xml: build.xml })); $("s2").className = "ok"; $("s2").textContent = t("Código copiado"); }
        catch (e) { $("s2").className = "error"; $("s2").textContent = t("No se ha podido copiar: {0}", terr(e)); }
      } }, t("Copiar código")), status("s2")),
  ));
}

function tab(name) {
  for (const b of $("tabs").children) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const p of document.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== name;
  if (name === "tree") view.resize();
  if (name === "gear") completeProps();
}

// ---------------------------------------------------------------- arranque

const renderExamples = () => $("examples").replaceChildren(...EXAMPLES.map(([text, asc]) => el("li", {}, el("button", { type: "button", onclick: () => { $("prompt").value = t(text); touched = {}; update(); $("go").focus(); } }, el("img", { src: ascArt(asc), alt: "" }), el("span", {}, t(text))))));

let treeVersion = "";
const showFoot = () => { $("foot").textContent = t("Datos y cálculos de Path of Building (árbol {0}). Proyecto de fans, sin relación con Grinding Gear Games.", treeVersion); };

/** Cambia el idioma sin perder la build ni lo que haya escrito. */
async function changeLanguage(next) {
  await setLanguage(next);
  invoke("set_language", { language: next }).catch(() => {});
  searchTexts.clear();
  translatePage();
  renderExamples();
  refreshUpdateTexts();
  if (!catalog) return;
  showFoot();
  renderReqs();
  if (build) {
    const on = view.editing;
    notice("");
    render();
    editTree(on);
    renderPassives();
  }
}

async function init() {
  setupSelects();
  view = new TreeView($("tree"), $("tip"));
  translatePage();
  renderExamples();
  $("language").append(...Object.entries(LANGUAGES).map(([id, label]) => el("option", { value: id, selected: id === language(), lang: id }, label)));
  $("language").addEventListener("change", (e) => changeLanguage(e.target.value));
  $("form").addEventListener("submit", (e) => { e.preventDefault(); generate(); });
  $("prompt").addEventListener("input", () => { touched = {}; if (catalog) update(); });
  $("prompt").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("form").requestSubmit(); } });
  $("tabs").addEventListener("click", (e) => { if (e.target.dataset.tab) tab(e.target.dataset.tab); });
  $("lvl").addEventListener("input", showLevel);
  view.onPick = pickNode;
  view.onHover = peek;
  $("tree").addEventListener("pointerdown", () => { $("nodeMenu").hidden = true; });
  $("treeEdit").addEventListener("click", () => { editTree(!view.editing); if (view.editing) $("lvl").value = build.level; renderPassives(); showLevel(); });
  $("findText").addEventListener("input", find);
  $("undo").addEventListener("click", () => step(undo, redo, t("Deshecho")));
  $("redo").addEventListener("click", () => step(redo, undo, t("Rehecho")));
  $("save").addEventListener("click", () => save());
  $("saveAs").addEventListener("click", () => save(true));
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || !build || document.querySelector("dialog[open]")) return;
    const key = e.key.toLowerCase();
    if (key === "s") { e.preventDefault(); save(); }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range") return; // ahí deshace el texto
    if (key === "z") { e.preventDefault(); if (e.shiftKey) step(redo, undo, t("Rehecho")); else step(undo, redo, t("Deshecho")); }
    if (key === "y") { e.preventDefault(); step(redo, undo, t("Rehecho")); }
  });
  setupLibrary({
    open: openSaved, fmt,
    moved: (from, to) => { const now = movedPath(path, from, to); if (now !== path) { path = now; render(); keepDraft(); } },
    removed: (gone) => { if (path && movedPath(path, gone, "") !== path) { path = null; clean = null; render(); keepDraft(); } },
  });
  document.querySelector(".zoom").addEventListener("click", (e) => {
    const z = e.target.dataset.zoom;
    if (z === "fit") view.fit(); else if (z) view.zoomCenter(Number(z));
  });
  await tauri.event.listen("progress", ({ payload: [pct, key, detail] }) => {
    $("bar").style.width = `${Math.max(parseFloat($("bar").style.width) || 0, pct)}%`;
    $("step").textContent = (STEPS[key] ?? (() => ""))(detail);
  });
  invoke("set_language", { language: language() }).catch(() => {});
  $("foot").textContent = t("Cargando los datos del juego");
  try {
    loadArt().then((art) => { view.setArt(art); if (catalog) renderReqs(); }).catch(() => {}); // sin imágenes la app sigue funcionando
    await loadGameTexts();
    catalog = JSON.parse(await invoke("catalog"));
    const g = JSON.parse(await invoke("tree"));
    view.setGeometry(g);
    treeVersion = g.version.replace("_", ".");
    showFoot();
    update();
    restoreDraft();
  } catch (e) {
    $("foot").textContent = "";
    $("error").textContent = `${t("No se ha podido cargar el motor.")}\n${terr(e)}`;
    $("error").hidden = false;
  }
}
init();
startSupport();
startUpdates(() => busy).catch(() => {});
