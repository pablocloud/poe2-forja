import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import EN from "../ui/lang/en.js";
import { CHANGES } from "../ui/changelog.js";
import * as game from "../ui/game.js";
import { LABELS, parseRequest } from "../ui/parse.js";
import { matches } from "../ui/select.js";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const table = JSON.parse(read("../ui/lang/es.json"));
const spanish = () => game.setGameTexts(table, true);
const english = () => game.setGameTexts(table, false);

test("todos los textos de la app están en inglés", () => {
  const keys = new Set(Object.values(LABELS).flatMap(Object.values)), text = '"((?:[^"\\\\]|\\\\.)*)"';
  for (const f of fs.readdirSync(new URL("../ui", import.meta.url)).filter((x) => x.endsWith(".js") && x !== "i18n.js")) {
    const code = read(`../ui/${f}`);
    for (const m of code.matchAll(new RegExp(`\\bt\\(${text}`, "g"))) keys.add(m[1]);
    for (const m of code.matchAll(new RegExp(`\\btn\\([^"]*?${text}, ${text}`, "g"))) { keys.add(m[1]); keys.add(m[2]); }
    // Tablas de textos que se traducen al enseñarlos
    for (const m of code.matchAll(/^const (?:SLOT|EXTRA|CODES|KIND|TYPES) = \{(.*)\};$/gm)) for (const v of m[1].matchAll(/: "([^"]+)"/g)) if (!/^(prefijo|sufijo)$/.test(v[1])) keys.add(v[1]);
    for (const m of code.matchAll(/^const PROPS = \{\n([\s\S]*?)\n\};/gm)) for (const v of m[1].matchAll(/: "([^"]+)"/g)) keys.add(v[1]);
    for (const m of code.matchAll(/^const EXAMPLES = \[\n([\s\S]*?)\n\];/gm)) for (const v of m[1].matchAll(/\["([^"]+)"/g)) keys.add(v[1]);
  }
  for (const f of ["library.rs", "engine.rs"]) for (const m of read(`../src-tauri/src/${f}`).matchAll(/(?:Err\(|\|_\| )"([^"]+)"/g)) if (m[1] !== "EXISTS") keys.add(m[1]);
  const html = read("../ui/index.html").replace(/<title>.*<\/title>/, "");
  for (const m of html.matchAll(/>([^<>]*\p{L}[^<>]*)</gu)) keys.add(m[1].trim());
  for (const m of html.matchAll(/(?:placeholder|aria-label|title)="([^"]+)"/g)) keys.add(m[1]);
  assert.ok(keys.size > 200);
  assert.deepEqual([...keys].filter((k) => !(k in EN)), []);
});

test("cada traducción conserva los huecos {0}, {1}…", () => {
  const slots = (s) => [...s.matchAll(/\{\d\}/g)].map((m) => m[0]).sort().join();
  assert.deepEqual(Object.entries(EN).filter(([es, en]) => slots(es) !== slots(en)), []);
});

test("las novedades están en los dos idiomas", () => {
  for (const c of CHANGES) assert.equal(c.en?.length, c.news.length, c.version);
});

test("los textos del juego salen en español, con sus números", () => {
  spanish();
  assert.equal(game.name("gem", "Poisonburst Arrow"), "Flecha de estallido venenoso");
  assert.equal(game.line("145% increased Physical Damage"), "Daño físico aumentado un 145%");
  assert.equal(game.line("(65-74)% increased Physical Damage / +(150-174) to Accuracy Rating"), "Daño físico aumentado un (65-74)% / +(150-174) a la precisión");
  assert.equal(game.line("{unscalable}+50 to maximum Life"), "+50 a la vida máxima");
  // una frase partida en dos líneas por Path of Building
  assert.deepEqual(game.lines(["10% chance that if you would gain Power Charges, you instead gain up to", "your maximum number of Power Charges", "+5 to Strength"]).length, 2);
  english();
  assert.equal(game.line("145% increased Physical Damage"), "145% increased Physical Damage");
});

test("un mod escrito en español llega al motor en inglés", () => {
  spanish();
  assert.equal(game.toEnglish("+50 a la vida maxima"), "+50 to maximum life");
  assert.equal(game.toEnglish("+50 to maximum Life"), "+50 to maximum Life");
  assert.equal(game.toEnglish("algo que no existe"), "algo que no existe");
});

test("los buscadores encuentran en el idioma que no se ve", () => {
  const skill = () => ({ text: game.name("gem", "Poisonburst Arrow"), alt: game.otherName("gem", "Poisonburst Arrow") });
  spanish();
  assert.equal(matches([skill()], "poisonburst").length, 1);
  assert.equal(matches([skill()], "estallido").length, 1);
  english();
  assert.equal(matches([skill()], "poisonburst").length, 1);
  assert.equal(matches([skill()], "estallido").length, 1);
});

test("la nota del planificador del juego se traduce sin tocar su formato", () => {
  spanish();
  const node = { inventory_slots: [{ inventory_id: "Weapon1", additional_text: "<rgb(255, 255, 119)>{<b>{PoE2 Forja\nFanatic Bow}}\n\n<rgb(136, 136, 255)>{145% increased Physical Damage}" }] };
  assert.equal(game.plannerTexts(node).inventory_slots[0].additional_text, "<rgb(255, 255, 119)>{<b>{PoE2 Forja\nArco de fanático}}\n\n<rgb(136, 136, 255)>{Daño físico aumentado un 145%}");
});

test("la petición se entiende con los nombres en español del juego y en inglés", () => {
  const catalog = { ascendancies: [{ class: "Ranger", name: "Pathfinder" }], skills: [{ name: "Poisonburst Arrow" }] };
  const es = parseRequest("rastreadora con flecha de estallido venenoso", catalog, table.names.gem);
  assert.deepEqual([es.ascendancy, es.skill], ["Pathfinder", "Poisonburst Arrow"]);
  const en = parseRequest("A tanky poison pathfinder that only uses one skill, high budget, no uniques", catalog, table.names.gem);
  assert.deepEqual([en.ascendancy, en.theme, en.oneSkill, en.budget, en.focus, en.uniques], ["Pathfinder", "poison", true, 3, "tanky", false]);
});
