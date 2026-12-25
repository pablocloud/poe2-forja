// Textos del juego en el idioma de la app. El motor siempre habla inglés: aquí se cambia lo que se enseña, y lo que
// se escribe en español vuelve a inglés antes de mandárselo. La tabla sale de scripts/update-lang.py.
import { plain } from "./dom.js";

let table = null, back = null, spanish = false;

const SKILLS = ["gem", "skill"];
const NUMBER = /\((-?[\d.]*\d)-(-?[\d.]*\d)\)|-?\d+(?:\.\d+)?/g;
const tidy = (text) => text.replace(/^(\{[^}]*\})+/, "").replace(/•\s*/g, "").replace(/\s+/g, " ").trim();

/** Cambia cada número por «#» y los devuelve aparte. Igual que split_numbers en scripts/update-lang.py. */
export function splitNumbers(text) {
  const values = [];
  const key = text.replace(NUMBER, (m, a, b, at) => {
    const glued = m[0] === "-" && /[\w.)%]/.test(text[at - 1] ?? "");
    values.push(glued ? m.slice(1) : m);
    return glued ? "-#" : "#";
  });
  return { key, values };
}

const fill = (template, values) => template.replace(/\{(\d+)\}/g, (_, i) => values[i] ?? "").replaceAll("+-", "-");

function setBack() {
  back = { lines: new Map() };
  for (const [en, es] of Object.entries(table.lines)) {
    const order = [];
    const key = plain(es.replace(/\{(\d+)\}/g, (_, i) => { order.push(Number(i)); return "#"; }).replace(/(?<=^|[^#\d])\d+(\.\d+)?/g, "#"));
    if ((!back.lines.has(key) || en.includes("+#")) && !/\d/.test(es.replace(/\{\d+\}/g, ""))) back.lines.set(key, { en, order });
  }
}

/** `data`: la tabla (ui/lang/es.json). Con `on` los textos se enseñan en español; sin él, solo sirve para buscar. */
export function setGameTexts(data, on) { table = data ?? table; spanish = on && Boolean(table); if (data) back = null; }

/** Nombre traducido. `kinds`: "gem", "item", "unique", "node", "class", "tag"… */
export const name = (kinds, en) => (spanish ? spanishName(kinds, en) : en);

function spanishName(kinds, en) {
  if (!table || !en) return en;
  for (const k of [kinds].flat()) { const found = table.names[k]?.[en]; if (found) return found; }
  return en;
}

/** Reglas para lo que Path of Building escribe a su manera o lleva otro texto dentro. */
const RULES = [
  [/^(Small|Notable) Passive Skills in Radius also grant (.+)$/i, (m, tr) => tr(m[2]) && `Las habilidades pasivas ${/^s/i.test(m[1]) ? "pequeñas" : "notables"} dentro del radio también otorgan: ${tr(m[2])}`],
  [/^Grants Skill: Level (\(.+?\)|\d+) (.+)$/i, (m) => `Otorga la habilidad: ${spanishName(SKILLS, m[2])} de nivel ${m[1]}`],
  [/^Grants Skill: (.+)$/i, (m) => `Otorga la habilidad: ${spanishName(SKILLS, m[1])}`],
  [/^\+(\(.+?\)|\d+) to Level of all (.+) Skills$/i, (m) => `+${m[1]} al nivel de todas las habilidades de ${spanishName(SKILLS, m[2])}`],
  [/^Passives in Radius of (.+) can be Allocated without being connected to your tree$/i, (m) => `Las pasivas en un radio de ${spanishName("node", m[1])} se pueden asignar sin que estén conectadas a tu árbol`],
  [/^Allocates (.+)$/i, (m) => `Asigna ${spanishName("node", m[1])}`],
  [/^Grants (.+)$/i, (m) => { const n = spanishName([...SKILLS, "node"], m[1]); return n !== m[1] && `Otorga ${n}`; }],
];

/** «-1 segundo»: hay frases que ya llevan el signo escrito delante del número. */
const minus = (key, values) => { let i = 0; return key.replace(/#/g, () => (values[i++].startsWith("-") ? "-#" : "#")); };

const UNSUPPORTED = / ?\(Not supported in PoB yet\)$/i;

/** Traducción de una frase, o null. Con `whole` es una frase que venía partida: ahí no valen las reglas. */
function find(text, whole = false) {
  if (UNSUPPORTED.test(text)) {
    const rest = text.replace(UNSUPPORTED, "");
    return `${rest && `${find(rest) ?? tidy(rest)} `}(Path of Building aún no lo calcula)`;
  }
  const clean = tidy(text), low = clean.toLowerCase();
  if (table.exact[low]) return table.exact[low];
  const { key, values } = splitNumbers(low);
  for (const [k, v] of [[key, values], [key.replaceAll("-#", "#"), values.map((x) => `-${x}`)], [key.replace(/(^|[^+])#/g, "$1+#"), values], [minus(key, values), values.map((x) => x.replace(/^-/, ""))]]) {
    if (table.lines[k] !== undefined) return fill(table.lines[k], v);
  }
  if (whole) return null;
  for (const [rule, make] of RULES) {
    const m = clean.match(rule), out = m && make(m, find);
    if (out) return out;
  }
  for (const kind of ["node", ...SKILLS]) if (table.names[kind]?.[clean]) return table.names[kind][clean];
  return null;
}

/** ¿Tiene traducción esta frase? (para las pruebas) */
export const known = (text) => !table || find(text) !== null;

/** Una frase del juego: un mod, un efecto de pasiva… */
export function line(text) {
  if (!text) return text;
  return spanish ? spanishLine(text) : tidy(text);
}

/** Junta en una sola las frases que el juego enseña en varias líneas, y empieza en mayúscula. */
const oneLine = (text) => (text[0] ?? "").toUpperCase() + text.slice(1).replace(/([^.:,])\n(?=\p{Lu})/gu, "$1. ").replaceAll("\n", " ");

function spanishLine(text) {
  const whole = find(text);
  if (whole !== null) return oneLine(whole);
  return text.includes(" / ") ? spanishLines(text.split(" / ")).join(" / ") : tidy(text);
}

/** Varias frases seguidas. Path of Building parte algunas en varias líneas, y así no se reconocerían. */
export const lines = (all) => (spanish ? spanishLines(all) : all.map(tidy));

function spanishLines(parts) {
  const all = parts.flatMap((x) => x.split("\n"));
  const out = [];
  for (let i = 0; i < all.length;) {
    let n = Math.min(8, all.length - i), found = null;
    for (; n > 0 && found === null; n--) {
      const part = all.slice(i, i + n), off = n > 1 && part.some((x) => UNSUPPORTED.test(x));
      found = n > 1 ? find(part.map((x) => x.replace(UNSUPPORTED, "")).join(" "), true) : find(part[0]);
      if (off && found !== null) found += " (Path of Building aún no lo calcula)";
    }
    if (found === null) out.push(tidy(all[i++])); else { out.push(oneLine(found)); i += n + 1; }
  }
  return out;
}

/** Descripción de la gema `en`; `text` es la del motor. */
export const desc = (en, text) => (spanish && table.desc[en]) || (text ?? "");

/** Lo mismo en el idioma que no se está viendo, para que los buscadores encuentren en los dos. */
export const otherName = (kinds, en) => (spanish || !table ? en : spanishName(kinds, en)) ?? "";
export const otherLines = (all) => (spanish || !table ? all : spanishLines(all)).join(" ");

/** Nombres en español de un tipo: { "Poisonburst Arrow": "Flecha de estallido venenoso" }. */
export const spanishNames = (kind) => table?.names[kind] ?? {};

/** Las notas del archivo para el planificador del juego. Su formato es «<rgb(1,2,3)>{texto}», y se traduce lo de dentro. */
export function plannerTexts(node) {
  if (!spanish || !node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(plannerTexts);
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, k === "additional_text" ? note(v) : plannerTexts(v)]));
}
const note = (text) => text.replace(/[^{}<>\n]+(?![^<]*>)/g, (part) => (/\p{L}/u.test(part) ? part.replace(part.trim(), (x) => {
  const found = spanishName(["unique", "item", "gem", "skill", "node"], x);
  return found !== x ? found : spanishLine(x);
}) : part));

/** Un mod escrito a mano en español, en el inglés que entiende el motor. Si no se reconoce, se queda como está. */
export function toEnglish(text) {
  if (!table) return text;
  if (text.includes(" / ")) return text.split(" / ").map(toEnglish).join(" / ");
  if (!back) setBack();
  const { key, values } = splitNumbers(tidy(text));
  if (find(tidy(text)) !== null) return text; // ya está en inglés
  const found = back.lines.get(plain(key));
  if (!found) return text;
  const put = [];
  found.order.forEach((i, at) => { put[i] = values[at]; });
  let i = 0;
  const en = found.en.replace(/#/g, () => put[i++] ?? "").replaceAll("+-", "-");
  return en[0].toUpperCase() + en.slice(1);
}
