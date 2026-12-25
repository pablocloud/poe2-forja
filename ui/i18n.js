// Idioma de la app. Los textos se escriben en español en el código, y ui/lang/en.js tiene su equivalente en inglés.
// Los nombres y las frases del juego van aparte, en ui/game.js.
import EN from "./lang/en.js";
import { setGameTexts } from "./game.js";

export const LANGUAGES = { es: "Español", en: "English" };
const KEY = "forja.language";
const store = globalThis.localStorage;

/** El elegido; si no hay, español para quien ya usaba la app y, en una instalación nueva, el del sistema. */
function firstLanguage() {
  const chosen = store?.getItem(KEY);
  if (LANGUAGES[chosen]) return chosen;
  if (!store || store.getItem("forja.seenVersion") || !globalThis.navigator) return "es";
  return navigator.language.toLowerCase().startsWith("es") ? "es" : "en";
}

let lang = firstLanguage();
export const language = () => lang;

/** El texto en el idioma de la app, con {0}, {1}… cambiados por `values`. */
export function t(text, ...values) {
  const out = lang === "es" ? text : EN[text] ?? text;
  return values.length ? out.replace(/\{(\d)\}/g, (_, i) => values[i] ?? "") : out;
}

/** El mismo texto en el idioma que no se está viendo, para que los buscadores encuentren en los dos. */
export const other = (text) => (lang === "es" ? EN[text] ?? "" : text);

/** Singular o plural según `n`, que es {0}. */
export const tn = (n, one, many, ...values) => t(n === 1 ? one : many, n, ...values);

/** Errores que llegan de Rust o del motor: «Texto» o «Texto: detalle». */
export function terr(e) {
  const text = String(e?.message ?? e).split("\n")[0], at = text.indexOf(": ");
  return at > 0 && !EN[text] ? t(text.slice(0, at)) + text.slice(at) : t(text);
}

const originals = new Map(); // textos fijos de index.html, tal como vienen
/** Pone los textos fijos de la página en el idioma actual. */
export function translatePage(root = document.body) {
  if (!originals.size) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) if (/\p{L}/u.test(n.data) && !n.parentElement.closest("script")) originals.set(n, [n.data]);
    for (const e of root.querySelectorAll("[placeholder], [aria-label], [title]")) {
      for (const a of ["placeholder", "aria-label", "title"]) if (e.getAttribute(a)) originals.set(e.getAttributeNode(a), [e.getAttribute(a)]);
    }
  }
  for (const [node, [text]] of originals) {
    const word = text.trim(), now = text.replace(word, () => t(word));
    if (node.nodeType === Node.TEXT_NODE) node.data = now; else node.value = now;
  }
  document.documentElement.lang = lang;
}

export async function setLanguage(next) {
  lang = next;
  store?.setItem(KEY, next);
  await loadGameTexts();
}

let loading;
/** La tabla del juego se carga siempre: en inglés hace falta para poder buscar también en español. */
export async function loadGameTexts() {
  loading ??= fetch("lang/es.json").then((r) => r.json());
  setGameTexts(await loading, lang === "es");
}
