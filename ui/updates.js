// Actualizaciones: busca versiones nuevas en GitHub Releases, avisa y las instala.
import { newsFor, newer } from "./changelog.js";
import { language, t, terr } from "./i18n.js";

export const REPO = "pablocloud/poe2-forja";
const FIRST_CHECK = 10 * 1000, EVERY = 6 * 60 * 60 * 1000;
const $ = (id) => document.getElementById(id);
const T = window.__TAURI__;

const saved = (key) => localStorage.getItem(`forja.${key}`);
const save = (key, value) => localStorage.setItem(`forja.${key}`, value);

let pending = null, busy = false, isBuilding = () => false;

const item = (...kids) => { const li = document.createElement("li"); li.append(...kids); return li; };
const text = (tag, content) => Object.assign(document.createElement(tag), { textContent: content });

async function check() {
  pending = await T.updater.check({ timeout: 20000 });
  return pending;
}

function offer() {
  $("updateVersions").textContent = t("Versión {0}, tienes la {1}", pending.version, pending.currentVersion);
  // Las notas de la release traen las novedades en español como «- texto» y en inglés como «en: texto»
  const pick = (rule) => (pending.body ?? "").split("\n").map((l) => l.match(rule)?.[1]).filter(Boolean).slice(0, 12);
  const spanish = pick(/^\s*[-*•]\s+(.+)/), english = pick(/^en: (.+)/);
  const notes = language() === "en" && english.length ? english : spanish;
  $("updateNotes").replaceChildren(...notes.map((n) => item(n)));
  $("updateNotesWrap").hidden = !notes.length;
  if (!$("updateDialog").open) $("updateDialog").showModal();
}

async function autoCheck() {
  if (saved("autoUpdate") === "no" || busy || isBuilding() || document.querySelector("dialog[open]")) return;
  try {
    if ((await check()) && pending.version !== saved("skipVersion")) offer();
  } catch { /* sin red o sin versiones publicadas: se reintenta más tarde */ }
}

async function checkNow() {
  $("checkUpdate").disabled = true;
  $("updateStatus").textContent = t("Buscando");
  try {
    if (await check()) { $("updateStatus").textContent = t("Está disponible la versión {0}", pending.version); offer(); }
    else $("updateStatus").textContent = t("Tienes la última versión");
  } catch {
    $("updateStatus").textContent = t("No se ha podido comprobar si hay versiones nuevas");
  }
  $("checkUpdate").disabled = false;
}

function setBusy(on) {
  busy = on;
  for (const id of ["updateInstall", "updateLater", "updateSkip"]) $(id).disabled = on;
  $("updateProgress").hidden = !on;
}

async function install() {
  if (busy || !pending) return;
  $("updateError").hidden = $("updateManual").hidden = true;
  setBusy(true);
  let total = 0, done = 0;
  const progress = (label, part) => {
    $("updateProgress").classList.toggle("unknown", part === null);
    $("updateBar").style.width = part === null ? "" : `${Math.round(part * 100)}%`;
    $("updateProgressText").textContent = label;
  };
  progress(t("Descargando"), 0);
  try {
    await pending.downloadAndInstall((e) => {
      if (e.event === "Started") total = e.data.contentLength ?? 0;
      else if (e.event === "Progress") {
        done += e.data.chunkLength;
        const part = total ? Math.min(1, done / total) : null;
        progress(part === null ? t("Descargando") : t("Descargando, {0} %", Math.round(part * 100)), part);
      } else if (e.event === "Finished") progress(t("Instalando y reiniciando"), 1);
    });
    // En Windows el instalador cierra la app y la vuelve a abrir; en Mac y Linux se reinicia aquí
    await T.process.relaunch();
  } catch (e) {
    setBusy(false);
    $("updateError").textContent = t("No se ha podido actualizar: {0}", terr(e));
    $("updateError").hidden = $("updateManual").hidden = false;
  }
}

function showNews(version, from) {
  $("newsTitle").textContent = from ? t("La app se ha actualizado") : t("Novedades");
  $("newsVersion").textContent = from ? t("Versión {0}, tenías la {1}", version, from) : t("Versión {0}", version);
  $("newsList").replaceChildren(...newsFor(version, from, language()).map(([title, what]) => item(text("b", title), text("span", what))));
  $("newsDialog").showModal();
}

let current = "";
export function refreshUpdateTexts() { if (current) $("updateStatus").textContent = t("Versión {0}", current); }

export async function startUpdates(building) {
  isBuilding = building;
  const version = current = await T.app.getVersion();
  refreshUpdateTexts();
  $("autoUpdate").checked = saved("autoUpdate") !== "no";
  $("autoUpdate").addEventListener("change", (e) => save("autoUpdate", e.target.checked ? "yes" : "no"));
  $("checkUpdate").addEventListener("click", checkNow);
  $("showNews").addEventListener("click", () => showNews(version));
  $("newsOk").addEventListener("click", () => $("newsDialog").close());
  $("updateInstall").addEventListener("click", install);
  $("updateLater").addEventListener("click", () => $("updateDialog").close());
  $("updateSkip").addEventListener("click", () => { save("skipVersion", pending.version); $("updateDialog").close(); });
  $("updateManual").addEventListener("click", () => T.opener.openUrl(`https://github.com/${REPO}/releases/latest`));
  $("updateDialog").addEventListener("cancel", (e) => { if (busy) e.preventDefault(); }); // no se cierra a mitad

  // Al abrirse por primera vez tras actualizarse, cuenta qué hay de nuevo
  const seen = saved("seenVersion");
  save("seenVersion", version);
  if (seen && newer(version, seen) && newsFor(version, seen).length) showNews(version, seen);
  setTimeout(autoCheck, FIRST_CHECK);
  setInterval(autoCheck, EVERY);
}
