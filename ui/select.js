// Pone un buscador a todos los desplegables (<select>) con más de 3 opciones, también a los que se creen después.
// El <select> sigue siendo el que guarda el valor y avisa con "change"; aquí solo se cambia la lista que se abre.
import { el, plain } from "./dom.js";
import { t } from "./i18n.js";

const MIN = 3;
let open = null; // { select, box }

/** Opciones cuyo texto (en cualquiera de los dos idiomas, o el de su grupo) contiene todas las palabras escritas, sin mirar tildes ni mayúsculas. */
export function matches(items, query) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return items.filter((i) => { const text = plain(`${i.text} ${i.alt ?? ""} ${i.group ?? ""}`); return words.every((w) => text.includes(w)); });
}

function close(refocus) {
  if (!open) return;
  const { select, box } = open;
  open = null;
  box.remove();
  select.removeAttribute("aria-expanded");
  if (refocus && select.isConnected) select.focus();
}

function place(select, box) {
  const at = select.getBoundingClientRect(), gap = 4, edge = 8;
  const below = innerHeight - at.bottom - gap - edge, above = at.top - gap - edge;
  const up = below < 260 && above > below;
  box.style.maxHeight = `${Math.min(400, up ? above : below)}px`;
  box.style.minWidth = `${Math.max(at.width, 230)}px`;
  box.style.left = `${Math.max(edge, Math.min(at.left, innerWidth - box.offsetWidth - edge))}px`;
  box.style[up ? "bottom" : "top"] = `${up ? innerHeight - at.top + gap : at.bottom + gap}px`;
}

function show(select, typed = "") {
  close();
  const items = [...select.options].filter((o) => !o.disabled).map((o) => ({ option: o, text: o.text.trim(), group: o.parentElement.label, art: o.dataset.art, alt: o.dataset.alt }));
  const label = select.getAttribute("aria-label") ?? select.closest("label")?.firstChild?.textContent ?? "";
  const results = el("ul", { role: "listbox", id: "choices", "aria-label": label });
  const search = el("input", { type: "search", placeholder: t("Buscar"), value: typed, role: "combobox", "aria-label": t("Buscar: {0}", label), "aria-expanded": "true", "aria-controls": "choices", "aria-autocomplete": "list", autocomplete: "off", spellcheck: "false" });
  const box = el("div", { class: "choices-box" }, search, results);
  let rows = [], at = 0;

  const mark = (i) => {
    rows[at]?.node.classList.remove("at");
    at = Math.max(0, Math.min(rows.length - 1, i));
    const node = rows[at]?.node;
    node?.classList.add("at");
    node?.scrollIntoView({ block: "nearest" });
    if (node) search.setAttribute("aria-activedescendant", node.id); else search.removeAttribute("aria-activedescendant");
  };
  const pick = (row) => {
    if (!row) return;
    const changed = !row.option.selected;
    select.value = row.option.value;
    close(true);
    if (changed) select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const fill = () => {
    let group;
    const nodes = [];
    rows = matches(items, search.value).map((item, i) => {
      if (item.group && item.group !== group) nodes.push(el("li", { class: "group-name", role: "presentation" }, item.group));
      group = item.group;
      const node = el("li", { role: "option", id: `choice-${i}`, "aria-selected": String(item.option.selected) }, item.art ? el("img", { src: item.art, alt: "", loading: "lazy" }) : null, el("span", {}, item.text));
      node.addEventListener("click", () => pick(item));
      node.addEventListener("pointermove", () => { if (rows[at]?.node !== node) mark(i); });
      nodes.push(node);
      return { ...item, node };
    });
    results.replaceChildren(...(nodes.length ? nodes : [el("li", { class: "none", role: "presentation" }, t("Nada con ese texto"))]));
    mark(search.value ? 0 : rows.findIndex((r) => r.option.selected));
  };

  search.addEventListener("input", fill);
  search.addEventListener("keydown", (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (move) mark(at + move);
    else if (e.key === "Enter") pick(rows[at]);
    else if (e.key === "Escape") close(true);
    else { if (e.key === "Tab") close(true); return; }
    e.preventDefault();
    e.stopPropagation(); // que Escape no cierre también el diálogo de detrás
  });
  // Dentro de un diálogo modal, lo que quede fuera de él no se puede pulsar
  (select.closest("dialog") ?? document.body).append(box);
  open = { select, box };
  select.setAttribute("aria-expanded", "true");
  fill();
  place(select, box);
  mark(at);
  search.focus();
}

const searchable = (t) => (t instanceof HTMLSelectElement && !t.disabled && !t.multiple && t.options.length > MIN ? t : null);

export function setupSelects() {
  document.addEventListener("mousedown", (e) => {
    if (open?.box.contains(e.target)) return;
    const select = e.button === 0 && searchable(e.target.closest?.("select"));
    const again = open?.select === select;
    close();
    if (!select) return;
    e.preventDefault(); // no abre la lista del sistema
    if (!again) show(select);
  }, true);
  document.addEventListener("keydown", (e) => {
    const select = searchable(e.target);
    if (!select || e.ctrlKey || e.metaKey || (e.altKey && !e.key.startsWith("Arrow"))) return;
    const letter = e.key.length === 1 && e.key !== " ";
    if (!letter && !["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    show(select, letter ? e.key : "");
  }, true);
  addEventListener("resize", () => close());
  addEventListener("blur", () => close());
  document.addEventListener("scroll", (e) => { if (!open?.box.contains(e.target)) close(); }, true);
}
