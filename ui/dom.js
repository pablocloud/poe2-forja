export const $ = (id) => document.getElementById(id);

/** Crea un elemento: el("li", {class: "x"}, "texto", otroNodo). Nunca interpreta HTML. */
export function el(tag, props = {}, ...kids) {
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

/** El motor devuelve {} o nada cuando una lista está vacía. */
export const list = (x) => (Array.isArray(x) ? x : []);

export const picture = (art, cls) => (art ? el("img", { src: art.src, alt: "", class: cls }) : null);

/** Texto sin tildes ni mayúsculas, para buscar. */
export const plain = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Pregunta con dos botones. Resuelve a true si se acepta. */
export function confirmBox(title, text, accept) {
  const d = $("ask");
  $("askTitle").textContent = title;
  $("askText").textContent = text;
  $("askOk").textContent = accept;
  d.returnValue = "";
  d.showModal();
  return new Promise((ok) => d.addEventListener("close", () => ok(d.returnValue === "ok"), { once: true }));
}
