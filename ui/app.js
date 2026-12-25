import { parseRequest, LABELS } from "./parse.js";
import { TreeView } from "./tree.js";
import { ascArt, emotionArt, gemArt, itemArt, loadArt, passiveStyle } from "./art.js";
import { startUpdates } from "./updates.js";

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

const SLOT = { "Weapon 1": "Arma", "Weapon 2": "Mano izquierda", "Body Armour": "Pecho", Helmet: "Casco", Gloves: "Guantes", Boots: "Botas", Amulet: "Amuleto", "Ring 1": "Anillo 1", "Ring 2": "Anillo 2", Belt: "Cinturón" };
const STEPS = {
  start: () => "Preparando el personaje", skill: (d) => `Probando skills: ${d}`, supports: (d) => `Eligiendo supports para ${d}`,
  gear: (d) => `Diseñando equipo: ${(SLOT[d] || d).toLowerCase()}`, tree: (d) => `Trazando el árbol: ${d} puntos`, prune: () => "Moviendo los puntos que menos aportan",
  jewels: () => "Colocando joyas", finish: () => "Últimos retoques", done: () => "Lista",
};
const EXAMPLES = [
  ["Una pathfinder con veneno que se juegue con una sola skill", "Pathfinder"],
  ["Monje de frío con bastón de combate, para empezar la liga con poco presupuesto", "Invoker"],
  ["Un guerrero con maza de dos manos que aguante mucho", "Titan"],
  ["Deadeye con Lightning Arrow, nivel 95, presupuesto alto", "Deadeye"],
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
  document.body.classList.add("built");
  $("portrait").src = ascArt(build.ascendancy);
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
  view.setBuild(build.tree, build.ascendancy, build.gear.filter((g) => g.node).map((g) => [g.node, { src: itemArt(g.base, g.unique)?.src, name: g.unique ?? g.base }]));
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
  const pic = (n) => { const style = passiveStyle(n.icon, 38); return style ? el("i", { class: "pic", style }) : null; };
  const row = (n) => el("li", { "data-id": n.id, "data-asc": n.asc ? "1" : null }, pic(n), el("button", { type: "button", onclick: () => view.focus(n.id) }, n.name), el("p", {}, list(n.stats).join(". ")));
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
    el("h3", {}, "Recompensas de campaña"), el("ul", {}, quest.map((n) => el("li", {}, pic(n), el("b", {}, n.name), el("p", {}, list(n.stats).join(". "))))),
  );
}

const picture = (art, cls) => (art ? el("img", { src: art.src, alt: "", class: cls }) : null);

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
const EXTRA = { "Flask 1": "Frasco de vida", "Flask 2": "Frasco de maná", "Charm 1": "Amuleto de cinturón 1", "Charm 2": "Amuleto de cinturón 2", "Charm 3": "Amuleto de cinturón 3" };
const rarity = (g) => (g.unique ? "unique" : g.flask ? "magic" : "rare");

function renderGear() {
  const root = $("gear");
  const pieces = new Map([...build.gear.map((g) => [g.slot, g]), ...list(build.flasks).map((f) => [f.slot, { slot: f.slot, base: f.name, flask: true, implicit: f.effect ? [f.effect] : [] }])]);
  const slot = (name, at, g) => {
    const place = at && Object.entries({ left: at[0], top: at[1], width: at[2], height: at[3] }).map(([k, v]) => `${k}:calc(var(--u) * ${v})`).join(";");
    const label = SLOT[name] ?? EXTRA[name] ?? "Joya del árbol";
    if (!g) return el("div", { class: "slot", style: place }, el("span", { class: "empty-slot" }, at[2] > 1 ? "Vacío" : ""));
    const runes = list(g.runes).map((r) => picture(itemArt(r.name)));
    const b = el("button", { type: "button", class: `slot ${rarity(g)}`, style: place, "aria-pressed": "false", "aria-label": `${label}: ${g.unique ?? g.base}`, title: `${label}: ${g.unique ?? g.base}` },
      picture(itemArt(g.base, g.unique), "art") ?? el("span", { class: "empty-slot" }, g.unique ?? g.base),
      runes.length ? el("span", { class: "sockets" }, runes) : null);
    b.addEventListener("click", () => { press(root, b); $("itemInfo").replaceChildren(itemCard(g, label)); $("itemInfo").scrollTop = 0; });
    return b;
  };
  const jewels = build.gear.filter((g) => g.node);
  root.replaceChildren(
    el("div", { class: "doll" }, Object.entries(DOLL).map(([name, at]) => slot(name, at, pieces.get(name)))),
    jewels.length ? el("div", { class: "jewel-row" }, el("span", {}, "Joyas del árbol"), jewels.map((g) => slot(g.slot, null, g))) : "");
  root.querySelector("button.slot")?.click();
}

function itemCard(g, label) {
  const alt = list(g.uniqueAlternatives);
  return el("article", { class: `card ${rarity(g)}` },
    el("div", { class: "frame" },
      el("header", {}, el("h2", {}, g.unique ?? g.base), el("p", {}, [g.unique && g.base, label, g.level && `nivel ${g.level}`].filter(Boolean).join(", "))),
      picture(itemArt(g.base, g.unique), "art"),
      list(g.implicit).length ? el("ul", {}, list(g.implicit).map((t) => el("li", {}, t))) : null,
      list(g.mods).length ? el("ul", {}, list(g.mods).map((m) => el("li", { class: !g.unique && m.priority <= 2 ? "key" : "" }, m.text, m.range && m.range !== m.text ? el("small", {}, `Rango: ${m.range}`) : null))) : null,
      g.anoint ? el("ul", {}, el("li", { class: "anoint" }, `Unción: ${g.anoint.name}`, el("small", {}, list(g.anoint.stats).join(". ")),
        el("div", {}, list(g.anoint.recipe).map((r) => picture(emotionArt(r)))), el("small", {}, "Emociones: " + list(g.anoint.recipe).join(", ")))) : null,
      list(g.runes).length ? el("ul", {}, list(g.runes).map((r) => el("li", { class: "rune" }, picture(itemArt(r.name)), el("span", {}, r.text, el("small", {}, r.name))))) : null),
    g.flask || g.unique ? null : el("p", { class: "note" }, "Busca una pieza con estos mods, no hace falta que sea idéntica. La estrella marca los dos que más aportan."),
    alt.length ? el("div", { class: "note" }, "Únicos que también encajan", el("ul", { class: "alts" }, alt.map((a) => el("li", {}, picture(itemArt(a.base, a.name)), a.name)))) : null);
}

function renderSkills() {
  const [main, ...buffs] = build.skills;
  const root = $("skills");
  const sub = (g, first) => [first && `Nivel ${g.level}`, first && g.quality ? `calidad ${g.quality}%` : null, g.lineage && "Linaje", g.count && `${g.count} esbirros`].filter(Boolean).join(", ");
  const gem = (g, lead, first) => {
    const art = gemArt(g.name);
    const b = el("button", { type: "button", class: `gem-btn${lead ? " lead" : ""} c-${art?.color ?? "w"}`, "aria-pressed": "false" }, el("i", {}, picture(art)),
      lead ? el("span", {}, el("b", {}, g.name), el("small", {}, sub(g, first))) : g.name);
    b.addEventListener("click", () => { press(root, b); $("gemInfo").replaceChildren(gemCard(g, sub(g, first), art)); });
    return b;
  };
  const skill = (s, first) => el("div", { class: "skill" }, gem(s.gems[0], true, first), s.gems.length > 1 ? el("div", { class: "links" }, s.gems.slice(1).map((g) => gem(g))) : null);
  const alts = list(build.alternatives);
  root.replaceChildren(
    el("section", { class: "group" }, el("h2", {}, "Skill principal"),
      el("p", { class: "hint" }, build.request.oneSkill ? "Es la única que tienes que pulsar. Las de abajo son permanentes: se activan una vez y reservan Espíritu." : "La skill con la que haces el daño."),
      skill(main, true)),
    buffs.length ? el("section", { class: "group" }, el("h2", {}, "Efectos permanentes"),
      buffs.some((b) => b.label === "BuffExtra") ? el("p", { class: "hint" }, "Dependen del combate, así que su efecto no está sumado en los números de arriba.") : null,
      el("div", { class: "buffs" }, buffs.map((b) => skill(b)))) : "",
    alts.length ? el("section", { class: "group" }, el("h2", {}, "Otras skills que probó"),
      el("p", { class: "hint" }, "Monta la misma idea con otra skill. El porcentaje es su daño frente a la elegida, antes de adaptar árbol y equipo."),
      el("div", { class: "choices" }, alts.map((a) => el("button", { type: "button", onclick: () => { touched.skill = a.name; update(); generate(); } }, picture(gemArt(a.name)),
        el("span", {}, a.name, el("small", {}, `${Math.round(a.ratio * 100)}%${a.setup ? ", no es de un solo botón" : ""}`)))))) : "",
  );
  root.querySelector(".gem-btn").click();
}

function gemCard(g, sub, art) {
  return el("article", { class: "card gem" }, el("div", { class: "frame" },
    el("header", {}, el("h2", {}, g.name), el("p", {}, sub || g.tags || "Support")),
    picture(art, "art"), sub && g.tags ? el("p", { class: "note" }, g.tags) : null, el("p", { class: "desc" }, g.desc ?? "")));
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
  $("examples").append(...EXAMPLES.map(([t, asc]) => el("li", {}, el("button", { type: "button", onclick: () => { $("prompt").value = t; touched = {}; update(); $("go").focus(); } }, el("img", { src: ascArt(asc), alt: "" }), el("span", {}, t)))));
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
    loadArt().then((art) => view.setArt(art)).catch(() => {}); // sin imágenes la app sigue funcionando
    catalog = JSON.parse(await invoke("catalog"));
    const g = JSON.parse(await invoke("tree"));
    view.setGeometry(g);
    $("foot").textContent = `Datos y cálculos de Path of Building (árbol ${g.version.replace("_", ".")}). Proyecto de fans, sin relación con Grinding Gear Games.`;
    update();
  } catch (e) {
    $("foot").textContent = "";
    $("error").textContent = `No se ha podido cargar el motor.\n${e}`;
    $("error").hidden = false;
  }
}
init();
startUpdates(() => busy).catch(() => {});
