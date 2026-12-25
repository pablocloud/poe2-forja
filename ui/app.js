import { parseRequest, LABELS } from "./parse.js";
import { TreeView } from "./tree.js";

const tauri = window.__TAURI__;
const invoke = (cmd, args) => tauri.core.invoke(cmd, args);
const $ = (id) => document.getElementById(id);

/** Crea un elemento: el("li", {class: "x"}, "texto", otroNodo). Nunca interpreta HTML. */
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return e;
}

const ACCENT = { poison: "#7ed37a", chaos: "#c98ae0", bleed: "#e4736b", ignite: "#f0935a", fire: "#f0935a", cold: "#78bdf0", lightning: "#ecd261", physical: "#d3c3a4", minion: "#8fd0bd" };
const SLOT = { "Weapon 1": "Arma", "Weapon 2": "Mano izquierda", "Body Armour": "Pecho", Helmet: "Casco", Gloves: "Guantes", Boots: "Botas", Amulet: "Amuleto", "Ring 1": "Anillo 1", "Ring 2": "Anillo 2", Belt: "Cinturón" };
const STEPS = {
  start: () => "Preparando el personaje", skill: (d) => `Probando skills: ${d}`, supports: (d) => `Eligiendo supports para ${d}`,
  gear: (d) => `Diseñando equipo: ${(SLOT[d] || d).toLowerCase()}`, tree: (d) => `Trazando el árbol: ${d} puntos`, prune: () => "Moviendo los puntos que menos aportan",
  jewels: () => "Colocando joyas", finish: () => "Últimos retoques", done: () => "Lista",
};
const EXAMPLES = [
  "Una pathfinder con veneno que se juegue con una sola skill",
  "Monje de frío con bastón de combate, para empezar la liga con poco presupuesto",
  "Un guerrero con maza de dos manos que aguante mucho",
  "Deadeye con Lightning Arrow, nivel 95, presupuesto alto",
];

const fmt = (n) => {
  if (n === undefined || n === null) return "–";
  if (n >= 1e6) return (n / 1e6).toLocaleString("es", { maximumFractionDigits: 2 }) + " M";
  if (n >= 1e4) return Math.round(n / 1e3).toLocaleString("es") + " k";
  return Math.round(n).toLocaleString("es");
};

let catalog, request, build, view, busy = false, touched = {};

// ---------------------------------------------------------------- requisitos

function options(list, value, empty) {
  return [empty !== undefined ? el("option", { value: "" }, empty) : null, ...list.map(([v, t]) => el("option", { value: v, selected: String(v) === String(value ?? "") }, t))];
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
  const asc = [...catalog.ascendancies].sort((a, b) => a.class.localeCompare(b.class)).map((a) => [a.name, `${a.name} (${a.class})`]);
  $("reqs").replaceChildren(
    field("Ascendencia", "ascendancy", asc, request.class ? `La mejor de ${request.class}` : "Elige por mí"),
    field("Daño", "theme", Object.entries(LABELS.theme), "Elige por mí"),
    field("Skill", "skill", catalog.skills.map((s) => [s.name, s.name]), "Elige por mí"),
    field("Arma", "weapon", Object.entries(LABELS.weapon), "Elige por mí"),
    field("Enfoque", "focus", Object.entries(LABELS.focus)),
    field("Presupuesto", "budget", Object.entries(LABELS.budget), undefined, Number),
    el("label", {}, "Nivel", el("input", { type: "number", min: 10, max: 100, value: request.level, onchange: change("level", (v) => Math.min(100, Math.max(10, Number(v) || 90))) })),
    el("label", { class: "check" }, el("input", { type: "checkbox", checked: request.oneSkill, onchange: change("oneSkill", Boolean) }), "Una sola skill"),
    el("label", { class: "check" }, el("input", { type: "checkbox", checked: request.uniques, onchange: change("uniques", Boolean) }), "Usar únicos"),
  );
}

function update() {
  request = { ...parseRequest($("prompt").value, catalog), ...touched };
  renderReqs();
  $("go").disabled = busy;
}

// ---------------------------------------------------------------- generar

async function generate(extra = {}) {
  if (busy) return;
  busy = true;
  $("go").disabled = true;
  $("empty").hidden = $("error").hidden = $("result").hidden = true;
  $("progress").hidden = false;
  $("bar").style.width = "0";
  $("step").textContent = "Arrancando el motor de cálculo";
  document.documentElement.style.setProperty("--accent", ACCENT[request.theme] ?? "#7ed37a");
  try {
    const clean = Object.fromEntries(Object.entries({ ...request, ...extra, text: $("prompt").value.trim() }).filter(([, v]) => v !== null && v !== ""));
    const r = JSON.parse(await invoke("generate", { request: JSON.stringify(clean) }));
    if (r.error) throw new Error(r.error === "NO_SKILL" ? "No hay ninguna skill que cumpla a la vez la clase, el arma y el daño que pides. Quita alguno de esos requisitos." : r.error);
    build = r;
    render();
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

const list = (x) => (Array.isArray(x) ? x : []);

function render() {
  $("result").hidden = false;
  const s = build.stats, main = build.skills[0].gems[0];
  $("name").textContent = `${build.ascendancy} con ${main.name}`;
  const t = LABELS.theme[build.request.theme];
  $("sub").textContent = [build.class, `nivel ${build.level}`, t && `daño: ${t.toLowerCase()}`, `presupuesto: ${LABELS.budget[build.request.budget].toLowerCase()}`].filter(Boolean).join(", ");
  const parts = list(build.parts);
  const hit = parts.length ? Math.max(...parts.map((p) => p.hit || 0)) : s.TotalDPS;
  const dot = parts.length ? Math.max(...parts.map((p) => p.dot || 0)) : s.TotalDotDPS;
  const stat = (k, v, title) => el("div", { title }, el("dt", {}, k), el("dd", {}, v));
  const res = (c, v) => el("b", { class: c }, `${Math.round(v ?? 0)}% `);
  $("stats").replaceChildren(
    s.MinionDPS ? stat("DPS de esbirros", fmt(s.MinionDPS)) : stat("DPS contra jefe", fmt((hit || 0) + (dot || 0)), "Calculado con el motor de Path of Building contra un jefe normal"),
    ...(dot > 0 && !s.MinionDPS ? [stat("de ello, daño en el tiempo", fmt(dot))] : []),
    stat("Vida", fmt(s.Life)),
    ...(s.EnergyShield > 50 ? [stat("Escudo de energía", fmt(s.EnergyShield))] : []),
    stat("Vida efectiva", fmt(s.TotalEHP), "Daño medio que aguantas contando evasión, armadura y resistencias"),
    el("div", {}, el("dt", {}, "Fuego, frío, rayo, caos"), el("dd", { class: "res" }, res("f", s.FireResist), res("c", s.ColdResist), res("l", s.LightningResist), res("x", s.ChaosResist))),
  );
  view.setBuild(build.tree, build.ascendancy, getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  $("lvl").max = build.level;
  $("lvl").value = build.level;
  renderPassives();
  renderGear();
  renderSkills();
  renderExport();
  tab("tree");
  showLevel();
  view.resize();
  view.fit();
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
  $("pts").textContent = `${n} de ${build.tree.used} puntos`;
  view.show(on);
  for (const li of $("passives").querySelectorAll("li[data-id]")) if (!li.dataset.asc) li.classList.toggle("later", !on.has(Number(li.dataset.id)));
}

function renderPassives() {
  const byId = new Map(build.tree.alloc.map((n) => [n.id, n]));
  const row = (n) => el("li", { "data-id": n.id, "data-asc": n.asc ? "1" : null }, el("button", { type: "button", onclick: () => view.focus(n.id) }, n.name), el("p", {}, list(n.stats).join(". ")));
  const asc = build.tree.alloc.filter((n) => n.asc && n.type === "Notable");
  const notables = build.tree.order.map((id) => byId.get(id)).filter((n) => n && (n.type === "Notable" || n.type === "Keystone"));
  const quest = build.tree.alloc.filter((n) => n.quest && list(n.stats).length);
  const attrs = {};
  build.tree.alloc.filter((n) => n.attr).forEach((n) => { attrs[n.name] = (attrs[n.name] ?? 0) + 1; });
  const names = { Strength: "fuerza", Dexterity: "destreza", Intelligence: "inteligencia" };
  $("passives").replaceChildren(
    ...(asc.length ? [el("h3", {}, `Ascendencia: ${build.ascendancy}`), el("ul", {}, asc.map(row))] : []),
    el("h3", {}, "Notables, en orden de subida"), el("ul", {}, notables.map(row)),
    ...(Object.keys(attrs).length ? [el("h3", {}, "Nodos de atributo"), el("p", {}, "Elige " + Object.entries(attrs).map(([k, v]) => `${v} de ${names[k] ?? k}`).join(", ") + ".")] : []),
    el("h3", {}, "Recompensas de campaña"), el("ul", {}, quest.map((n) => el("li", {}, el("b", {}, n.name), el("p", {}, list(n.stats).join(". "))))),
  );
}

function renderGear() {
  const card = (g) => {
    const unique = Boolean(g.unique);
    const alt = list(g.uniqueAlternatives);
    return el("article", { class: `item${unique ? " unique" : ""}` },
      el("header", {}, el("span", {}, SLOT[g.slot] ?? "Joya del árbol"), g.level ? el("span", {}, `Nivel ${g.level}`) : null),
      el("h3", {}, g.unique ?? g.base), unique ? el("p", { class: "base" }, g.base) : null,
      el("ul", {},
        list(g.implicit).map((t) => el("li", { class: "implicit" }, t)),
        g.anoint ? el("li", {}, `Unción: ${g.anoint.name}`, el("small", {}, list(g.anoint.stats).join(". ")), el("small", {}, "Emociones: " + list(g.anoint.recipe).join(", "))) : null,
        list(g.mods).map((m) => el("li", { class: !unique && m.priority <= 2 ? "key" : "" }, m.text, m.range && m.range !== m.text ? el("small", {}, `Rango: ${m.range}`) : null)),
        list(g.runes).map((r) => el("li", { class: "rune" }, `${r.name}: ${r.text}`))),
      alt.length ? el("p", { class: "alt" }, "Únicos que también encajan: " + alt.map((a) => a.name).join(", ")) : null);
  };
  const flasks = list(build.flasks);
  $("gear").replaceChildren(...build.gear.map(card),
    flasks.length ? el("article", { class: "item" }, el("header", {}, el("span", {}, "Frascos y charms")), el("ul", {}, flasks.map((f) => el("li", {}, f.name, f.effect ? el("small", {}, f.effect) : null)))) : "");
  if (!$("gear").previousElementSibling) $("gear").before(el("p", { class: "hint" }, "Son las estadísticas que tienes que buscar en cada pieza, no un objeto exacto. La estrella marca las dos que más aportan: empieza por esas."));
}

function renderSkills() {
  const [main, ...buffs] = build.skills;
  const gem = (g, first) => el("div", { class: `gem${first ? " main" : ""}` },
    el("b", {}, g.name, el("small", {}, [first && `Nivel ${g.level}`, first && g.quality ? `calidad ${g.quality}%` : null, g.lineage && "Linaje", g.count && `${g.count} esbirros`].filter(Boolean).join(", "))),
    el("p", {}, g.desc ?? ""));
  const alts = list(build.alternatives);
  $("skills").replaceChildren(
    el("section", { class: "group" }, el("h2", {}, "Skill principal"),
      el("p", { class: "hint" }, build.request.oneSkill ? "Es la única que tienes que pulsar. Las gemas de abajo son permanentes: se activan una vez y reservan Espíritu." : "La skill con la que haces el daño."),
      main.gems.map((g, i) => gem(g, i === 0))),
    buffs.length ? el("section", { class: "group" }, el("h2", {}, "Efectos permanentes"),
      buffs.some((b) => b.label === "BuffExtra") ? el("p", { class: "hint" }, "Dependen del combate, así que su efecto no está sumado en los números de arriba.") : null,
      buffs.map((b) => gem(b.gems[0], false))) : "",
    alts.length ? el("section", { class: "group" }, el("h2", {}, "Otras skills que probó"),
      el("p", { class: "hint" }, "Monta la misma idea con otra skill. El porcentaje es su daño frente a la elegida, antes de adaptar árbol y equipo."),
      el("div", { class: "choices" }, alts.map((a) => el("button", { type: "button", onclick: () => { touched.skill = a.name; update(); generate(); } }, `${a.name} (${Math.round(a.ratio * 100)}%${a.setup ? ", no es de un solo botón" : ""})`)))) : "",
  );
}

function renderExport() {
  const status = (id) => el("p", { id, role: "status" });
  const save = (id, ext, content) => async () => {
    try {
      const path = await invoke("save_file", { name: build.name, extension: ext, content });
      if (path) { $(id).className = "ok"; $(id).textContent = `Guardado en ${path}`; }
    } catch (e) { $(id).className = "error"; $(id).textContent = `No se ha podido guardar: ${e}`; }
  };
  $("export").replaceChildren(el("div", { class: "ways" },
    el("section", {}, el("h2", {}, "Planificador del juego"), el("p", {}, "Guarda el archivo .build en Documentos / My Games / Path of Exile 2 / BuildPlanner. Dentro del juego verás el árbol, las gemas y el equipo como guía."),
      el("button", { type: "button", onclick: save("s1", "build", build.planner) }, "Guardar archivo .build"), status("s1")),
    el("section", {}, el("h2", {}, "Path of Building"), el("p", {}, "Copia el código y pégalo en Path of Building (PoE2), en «Import/Export Build»."),
      el("button", { type: "button", onclick: async () => {
        try { await navigator.clipboard.writeText(await invoke("pob_code", { xml: build.xml })); $("s2").className = "ok"; $("s2").textContent = "Código copiado"; }
        catch (e) { $("s2").className = "error"; $("s2").textContent = `No se ha podido copiar: ${e}`; }
      } }, "Copiar código"), status("s2")),
  ));
}

function tab(name) {
  for (const b of $("tabs").children) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const p of document.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== name;
  if (name === "tree") view.resize();
}

// ---------------------------------------------------------------- arranque

async function init() {
  view = new TreeView($("tree"), $("tip"));
  $("examples").append(...EXAMPLES.map((t) => el("li", {}, el("button", { type: "button", onclick: () => { $("prompt").value = t; touched = {}; update(); $("go").focus(); } }, t))));
  $("form").addEventListener("submit", (e) => { e.preventDefault(); generate(); });
  $("prompt").addEventListener("input", () => { touched = {}; if (catalog) update(); });
  $("prompt").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("form").requestSubmit(); } });
  $("tabs").addEventListener("click", (e) => { if (e.target.dataset.tab) tab(e.target.dataset.tab); });
  $("lvl").addEventListener("input", showLevel);
  document.querySelector(".zoom").addEventListener("click", (e) => {
    const z = e.target.dataset.zoom;
    if (z === "fit") view.fit(); else if (z) view.zoomCenter(Number(z));
  });
  await tauri.event.listen("progress", ({ payload: [pct, key, detail] }) => {
    $("bar").style.width = `${Math.max(parseFloat($("bar").style.width) || 0, pct)}%`;
    $("step").textContent = (STEPS[key] ?? (() => ""))(detail);
  });
  $("foot").textContent = "Cargando los datos del juego";
  try {
    catalog = JSON.parse(await invoke("catalog"));
    const g = JSON.parse(await invoke("tree"));
    view.setGeometry(g);
    $("foot").textContent = `Datos del árbol ${g.version.replace("_", ".")} y cálculos de Path of Building Community. Los nombres van en inglés, como en Path of Building. Proyecto de fans, sin relación con Grinding Gear Games.`;
    update();
  } catch (e) {
    $("foot").textContent = "";
    $("error").textContent = `No se ha podido cargar el motor.\n${e}`;
    $("error").hidden = false;
  }
}
init();
