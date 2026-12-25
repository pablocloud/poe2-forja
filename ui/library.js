// Builds guardadas: archivos en carpetas dentro de los datos de la app (src-tauri/src/library.rs).
import { ascArt } from "./art.js";
import { $, confirmBox, el } from "./dom.js";
import * as game from "./game.js";
import { language, t, terr, tn } from "./i18n.js";

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const ALL = null; // sin carpeta elegida: se ven todas las builds

export const parentOf = (path) => path.split("/").slice(0, -1).join("/");
export const nameOf = (path) => path.split("/").pop().replace(/\.json$/, "");
/** Ruta de `path` después de mover o renombrar `from` a `to` (una build o una carpeta que la contiene). */
export const movedPath = (path, from, to) => (path === from ? to : path?.startsWith(`${from}/`) ? to + path.slice(from.length) : path);

let folder = ALL, data = { folders: [], builds: [] }, hooks;

const depth = (path) => path.split("/").length - 1;
const folderOptions = (folders, value) => [el("option", { value: "" }, t("Sin carpeta")), ...folders.map((f) => el("option", { value: f, selected: f === value }, `${"\u00a0\u00a0\u00a0".repeat(depth(f))}${nameOf(f)}`))];

/** Pregunta nombre y carpeta. `done(nombre, carpeta, reemplazar)` hace el trabajo; si lanza "EXISTS", se avisa o se ofrece reemplazar. */
function askPlace({ title, accept, name, where = "", folders, canReplace, done }) {
  const d = $("place"), NEW = "\n";
  let replace = false;
  $("placeTitle").textContent = title;
  $("placeName").value = name;
  $("placeFolder").replaceChildren(...folderOptions(folders, where), ...(canReplace === undefined ? [] : [el("option", { value: NEW }, t("Carpeta nueva…"))]));
  $("placeNew").value = "";
  $("placeCancel").onclick = () => d.close();
  const reset = () => { replace = false; $("placeOk").textContent = accept; $("placeError").hidden = true; $("placeNewRow").hidden = $("placeFolder").value !== NEW; };
  reset();
  $("placeName").oninput = $("placeNew").oninput = reset;
  $("placeFolder").onchange = () => { reset(); if (!$("placeNewRow").hidden) $("placeNew").focus(); };
  const fail = (text) => { $("placeError").textContent = text; $("placeError").hidden = false; };
  $("placeForm").onsubmit = async (e) => {
    e.preventDefault();
    try {
      let to = $("placeFolder").value;
      if (to === NEW) {
        to = $("placeNew").value.trim();
        if (!to) return fail(t("Escribe el nombre de la carpeta"));
        to = await invoke("library_folder", { parent: "", name: to }).catch((x) => { if (x !== "EXISTS") throw x; return to.replace(/[\\/:*?"<>|]/g, "-"); });
      }
      await done($("placeName").value, to, replace);
      d.close();
    } catch (x) {
      if (x !== "EXISTS") return fail(terr(x));
      fail(t("Ya hay algo con ese nombre en esa carpeta."));
      if (canReplace) { replace = true; $("placeOk").textContent = t("Reemplazar"); }
    }
  };
  d.showModal();
  $("placeName").select();
}

const refresh = async () => { data = await invoke("library_list"); if (folder && !data.folders.includes(folder)) folder = ALL; draw(); };

/** Pide dónde guardar y guarda. `saved(ruta)` se llama al terminar. */
export async function saveAs(name, content, path, saved) {
  data = await invoke("library_list");
  askPlace({
    title: t("Guardar build"), accept: t("Guardar"), name, where: path ? parentOf(path) : folder ?? "", folders: data.folders, canReplace: true,
    done: async (n, to, replace) => saved(await invoke("library_save", { folder: to, name: n, content: content(), replace })),
  });
}

export const saveOver = (path, content) => invoke("library_save", { folder: parentOf(path), name: nameOf(path), content, replace: true });

function place(path, isFolder) {
  askPlace({
    title: isFolder ? t("Cambiar carpeta") : t("Cambiar build"), accept: t("Aceptar"), name: nameOf(path), where: parentOf(path), canReplace: isFolder ? undefined : false,
    folders: isFolder ? data.folders.filter((f) => f !== path && !f.startsWith(`${path}/`)) : data.folders,
    done: async (name, to) => {
      const now = await invoke("library_move", { from: path, folder: to, name });
      hooks.moved(path, now);
      folder = movedPath(folder, path, now);
      await refresh();
    },
  });
}

async function remove(path, isFolder) {
  const inside = data.builds.filter((b) => b.path.startsWith(`${path}/`)).length;
  const text = isFolder ? (inside ? tn(inside, "También se borrará la build que tiene dentro. No se puede deshacer.", "También se borrarán las {0} builds que tiene dentro. No se puede deshacer.") : t("La carpeta está vacía.")) : t("No se puede deshacer.");
  if (!(await confirmBox(t("¿Borrar «{0}»?", nameOf(path)), text, t(t("Borrar"))))) return;
  try { await invoke("library_delete", { path }); hooks.removed(path); } catch (e) { return problem(e); }
  await refresh();
}

function problem(e) { $("libraryError").textContent = terr(e); $("libraryError").hidden = false; }

function draw() {
  $("libraryError").hidden = true;
  const count = (f) => data.builds.filter((b) => parentOf(b.path) === f).length;
  const item = (value, text, n, level = 0) => el("li", {}, el("button", { type: "button", "aria-pressed": String(folder === value), style: `padding-left:${12 + level * 16}px`, onclick: () => { folder = value; draw(); } }, el("span", {}, text), el("small", {}, n)));
  $("folders").replaceChildren(item(ALL, t("Todas"), data.builds.length), ...data.folders.map((f) => item(f, nameOf(f), count(f), depth(f))));
  const shown = data.builds.filter((b) => folder === ALL || parentOf(b.path) === folder).sort((a, b) => b.modified - a.modified);
  $("folderHead").replaceChildren(el("h3", {}, folder ? folder.split("/").join(" / ") : t("Todas las builds")),
    ...(folder ? [el("button", { type: "button", class: "link", onclick: () => place(folder, true) }, t("Renombrar o mover")), el("button", { type: "button", class: "link", onclick: () => remove(folder, true) }, t("Borrar carpeta"))] : []));
  $("saved").replaceChildren(...shown.map((b) => {
    const m = b.meta ?? {}, where = parentOf(b.path);
    return el("li", {},
      el("button", { type: "button", class: "open", onclick: async () => { try { if (await hooks.open(b.path)) $("library").close(); } catch (e) { problem(t("No se ha podido abrir: {0}", terr(e))); } } },
        m.ascendancy ? el("img", { src: ascArt(m.ascendancy), alt: "" }) : null,
        el("span", {}, el("b", {}, b.name), el("small", {}, [m.ascendancy && m.skill && t("{0} con {1}", game.name("class", m.ascendancy), game.name(["gem", "skill"], m.skill)), m.level && t("nivel {0}", m.level), m.dps && `${hooks.fmt(m.dps)} DPS`].filter(Boolean).join(", ")),
          el("small", {}, [folder === ALL && where && t("En {0}", where.split("/").join(" / ")), new Date(b.modified).toLocaleDateString(language(), { day: "numeric", month: "short", year: "numeric" })].filter(Boolean).join(", ")))),
      el("button", { type: "button", class: "link", onclick: () => place(b.path, false) }, t("Renombrar o mover")),
      el("button", { type: "button", class: "link", onclick: () => remove(b.path, false) }, t("Borrar")));
  }), shown.length ? "" : el("li", { class: "none" }, data.builds.length ? t("Esta carpeta está vacía.") : t("Aún no has guardado ninguna build. Monta una y pulsa «Guardar».")));
}

/** `h`: open(ruta), moved(de, a), removed(ruta) y fmt(número). */
export function setupLibrary(h) {
  hooks = h;
  $("openLibrary").addEventListener("click", async () => { $("library").showModal(); try { await refresh(); } catch (e) { problem(e); } });
  $("libraryClose").addEventListener("click", () => $("library").close());
  $("newFolder").addEventListener("click", () => askPlace({
    title: t("Carpeta nueva"), accept: t("Crear"), name: "", where: folder ?? "", folders: data.folders,
    done: async (name, to) => { folder = await invoke("library_folder", { parent: to, name }); await refresh(); },
  }));
}
