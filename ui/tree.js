// Dibuja el árbol de pasivas en un canvas con los iconos del juego: zoom, arrastre e información al pasar el ratón.
import * as game from "./game.js";
import { t } from "./i18n.js";
import { ascArt } from "./art.js";

// Diámetro del marco y del icono de cada nodo, en unidades del árbol (los mismos que usa Path of Building)
const SIZE = { Normal: [108, 74], Notable: [160, 108], Keystone: [240, 164], Socket: [152, 110], AscendClassStart: [100, 0], AscSmall: [160, 74], AscLarge: [200, 108] };
const sizeOf = (n) => SIZE[n.type === "AscendClassStart" ? n.type : n.asc ? (n.type === "Normal" ? "AscSmall" : "AscLarge") : n.type] ?? SIZE.Normal;
const KIND = { Normal: "Pasiva", Notable: "Notable", Keystone: "Piedra angular", Socket: "Engarce de joya" };
const GOLD = "#e9c46f";

const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/** Copia oscurecida de una hoja de iconos, para los nodos que la build no coge. */
function darken(image, shade) {
  const c = document.createElement("canvas");
  c.width = image.width; c.height = image.height;
  const x = c.getContext("2d");
  x.drawImage(image, 0, 0);
  x.globalCompositeOperation = "source-atop";
  x.fillStyle = shade;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

export class TreeView {
  constructor(canvas, tip) {
    this.canvas = canvas;
    this.tip = tip;
    this.ctx = canvas.getContext("2d");
    this.view = { x: 0, y: 0, k: 0.05 };
    this.on = new Set();
    this.all = new Set();
    this.info = new Map();
    this.jewels = new Map();
    this.marks = new Set(); // resultados de la búsqueda
    this.editing = false;
    this.preview = null; // { id, ids, drop, lines }: lo que cambiaría al pulsar el nodo
    this.onPick = this.onHover = () => {};
    this.bind();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  async setArt(art) {
    const [nodes, frames, ring] = await Promise.all(["nodes", "frames", "ring"].map((n) => load(`art/${n}.webp`)));
    if (!nodes || !frames) return;
    this.art = { icons: art.icons, frames: art.frames, nodes, frameSheet: frames, ring, dim: darken(nodes, "rgba(12,9,8,.62)") };
    this.draw();
  }

  setGeometry(g) {
    this.geometry = g;
    this.nodes = new Map(g.nodes.map(([id, x, y, type, name, stats, asc, quest, icon, orbit, group]) => [id, { id, x, y, type, name, stats, asc, quest, icon, orbit, group }]));
    // La ascendencia se dibuja en el centro, como en el juego
    for (const n of this.nodes.values()) {
      const d = n.asc && g.discs[n.asc];
      if (d) { n.x -= d[0]; n.y -= d[1]; if (n.group) n.group = [n.group[0] - d[0], n.group[1] - d[1]]; }
    }
    this.edges = g.edges.map(([a, b, bend]) => this.edge(this.nodes.get(a), this.nodes.get(b), bend)).filter(Boolean);
  }

  /** Une dos nodos con una recta o con el arco de su órbita. */
  edge(a, b, bend) {
    if (!a || !b) return null;
    const arc = (cx, cy, r) => {
      const from = Math.atan2(a.y - cy, a.x - cx), to = Math.atan2(b.y - cy, b.x - cx);
      const turn = ((to - from) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      return { a, b, cx, cy, r, from, to, back: turn < 0 };
    };
    if (bend) {
      const r = this.geometry.orbits[Math.abs(bend)], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (r && d < r * 2) {
        const p = Math.sqrt(r * r - (d * d) / 4) * Math.sign(bend);
        return arc(a.x + dx / 2 + (p * dy) / d, a.y + dy / 2 - (p * dx) / d, r);
      }
    } else if (a.orbit && a.orbit === b.orbit && a.group && b.group && a.group[0] === b.group[0] && a.group[1] === b.group[1]) {
      return arc(a.group[0], a.group[1], this.geometry.orbits[a.orbit]);
    }
    return { a, b };
  }

  setBuild(tree, ascendancy, jewels) {
    this.info = new Map(tree.alloc.map((n) => [n.id, n]));
    this.all = new Set(tree.alloc.filter((n) => !n.quest).map((n) => n.id));
    this.preview = this.hovered = null;
    const other = this.ascendancy !== ascendancy;
    this.ascendancy = ascendancy;
    this.visible = [...this.nodes.values()].filter((n) => (!n.asc || n.asc === ascendancy) && !n.quest && n.type !== "ClassStart" && n.type !== "Mastery");
    this.shownEdges = this.edges.filter(({ a, b }) => (!a.asc || a.asc === ascendancy) && !a.quest && !b.quest);
    if (other) {
      this.portrait = null;
      load(ascArt(ascendancy)).then((i) => { if (this.ascendancy === ascendancy) { this.portrait = i; this.draw(); } });
    }
    const before = this.jewels, now = new Map();
    this.jewels = now;
    for (const [id, j] of jewels) {
      const same = before.get(id);
      if (same?.src === j.src) now.set(id, { ...j, image: same.image });
      else load(j.src).then((image) => { if (image) { now.set(id, { ...j, image }); this.draw(); } });
    }
  }

  show(on) {
    this.on = on;
    this.draw();
  }

  fit() {
    const pts = [...this.all].map((id) => this.nodes.get(id)).filter(Boolean);
    const box = this.canvas.parentElement.getBoundingClientRect();
    if (!pts.length || !box.width) return;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(-1500, ...xs), Math.max(1500, ...xs), Math.min(-1500, ...ys), Math.max(1500, ...ys)];
    const k = Math.min(box.width / (x1 - x0 + 700), (box.height - 60) / (y1 - y0 + 1100));
    this.view = { k, x: box.width / 2 - ((x0 + x1) / 2) * k, y: (box.height - 60) / 2 - ((y0 + y1) / 2) * k };
    this.fitted = true;
    this.draw();
  }

  focus(id) {
    const n = this.nodes.get(id), box = this.canvas.getBoundingClientRect();
    if (!n) return;
    const k = Math.max(this.view.k, 0.24);
    this.view = { k, x: box.width / 2 - n.x * k, y: box.height / 2 - n.y * k };
    this.pulse = id;
    this.draw();
  }

  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    if (!box.width) return;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(box.width * dpr);
    this.canvas.height = Math.round(box.height * dpr);
    if (this.nodes && !this.fitted) this.fit();
    else this.draw();
  }

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.paint(); });
  }

  paint() {
    if (!this.visible) return;
    const { ctx, view } = this, dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(view.k * dpr, 0, 0, view.k * dpr, view.x * dpr, view.y * dpr);
    const px = 1 / view.k; // un píxel en pantalla
    const pad = 200, L = -view.x * px - pad, T = -view.y * px - pad;
    const R = L + (this.canvas.width / dpr) * px + pad * 2, B = T + (this.canvas.height / dpr) * px + pad * 2;
    const inside = (n) => n.x > L && n.x < R && n.y > T && n.y < B;

    // Centro: retrato de la ascendencia y anillo
    if (this.portrait) {
      ctx.globalAlpha = 0.55;
      ctx.drawImage(this.portrait, -1500, -1500, 3000, 3000);
      ctx.globalAlpha = 1;
    }
    if (this.art?.ring) ctx.drawImage(this.art.ring, -2000, -2000, 4000, 4000);

    const lines = (test, color, width) => {
      ctx.beginPath();
      for (const e of this.shownEdges) {
        const { a, b } = e;
        if (!test(a, b) || (!inside(a) && !inside(b))) continue;
        ctx.moveTo(a.x, a.y);
        if (e.r) ctx.arc(e.cx, e.cy, e.r, e.from, e.to, e.back);
        else ctx.lineTo(b.x, b.y);
      }
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(width, px * (width / 11)); ctx.stroke();
    };
    const planned = (a, b) => this.all.has(a.id) && this.all.has(b.id);
    const taken = (a, b) => this.on.has(a.id) && this.on.has(b.id);
    lines((a, b) => !planned(a, b), "#3d3428", 7);
    lines((a, b) => planned(a, b) && !taken(a, b), "#8a7650", 13);
    lines(taken, "rgba(233,170,70,.28)", 44);
    lines(taken, GOLD, 16);

    const shown = this.visible.filter(inside);
    if (!this.art || view.k < 0.09) this.dots(shown, px);
    // De lejos se siguen viendo los iconos de los nodos importantes de la build
    if (this.art) for (const n of shown) {
      const mine = this.all.has(n.id);
      if (view.k >= 0.09) this.icon(n, mine, 1);
      else if (mine && n.type !== "Normal" && n.type !== "AscendClassStart") this.icon(n, mine, Math.min(3, 0.17 / view.k));
    }
    this.changes(lines, px);
    for (const id of this.marks) {
      const n = this.nodes.get(id);
      if (inside(n)) this.circle(n, "#8fd4ff", px);
    }
    if (this.pulse) {
      const n = this.nodes.get(this.pulse);
      ctx.beginPath(); ctx.arc(n.x, n.y, sizeOf(n)[0] * 0.62, 0, 7);
      ctx.strokeStyle = "#fff3d6"; ctx.lineWidth = Math.max(5, 2 * px); ctx.stroke();
    }
  }

  circle(n, color, px) {
    const { ctx } = this;
    ctx.beginPath(); ctx.arc(n.x, n.y, Math.max(sizeOf(n)[0] * 0.6, 6 * px), 0, 7);
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(8, 2 * px); ctx.stroke();
  }

  /** Nodos que se cogerían (verde) o se quitarían (rojo) al pulsar. */
  changes(lines, px) {
    if (!this.preview?.ids.length) return;
    const ids = new Set(this.preview.ids), color = this.preview.drop ? "#f0806c" : "#8fd38a";
    const near = (n) => ids.has(n.id) || this.all.has(n.id);
    lines((a, b) => (ids.has(a.id) || ids.has(b.id)) && near(a) && near(b), color, 16);
    for (const id of ids) if (this.nodes.has(id)) this.circle(this.nodes.get(id), color, px);
  }

  dots(nodes, px) {
    const { ctx } = this;
    const pass = (test, fill, grow, least) => {
      ctx.beginPath();
      for (const n of nodes) {
        if (!test(n)) continue;
        const r = Math.max(sizeOf(n)[0] * 0.3 * grow, px * least);
        ctx.moveTo(n.x + r, n.y); ctx.arc(n.x, n.y, r, 0, 7);
      }
      ctx.fillStyle = fill; ctx.fill();
    };
    pass((n) => !this.all.has(n.id), "#51463a", 1, 0.6);
    pass((n) => this.all.has(n.id) && !this.on.has(n.id), "#a08a5e", 1.2, 1.8);
    pass((n) => this.on.has(n.id), GOLD, 1.3, 2.3);
  }

  icon(n, mine, grow) {
    const { ctx, art } = this;
    const taken = this.on.has(n.id);
    const own = this.info.get(n.id);
    const big = n.type !== "Normal" && n.type !== "AscendClassStart";
    const [frame, inner] = sizeOf(n).map((v) => v * grow);
    if (taken) {
      ctx.beginPath(); ctx.arc(n.x, n.y, frame * 0.56, 0, 7);
      ctx.fillStyle = "rgba(240,180,80,.2)"; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(n.x, n.y, frame * 0.36, 0, 7); ctx.fillStyle = "#0e0b09"; ctx.fill();
    const at = art.icons.index[own?.icon ?? n.icon];
    const { cols, cell } = art.icons;
    if (n.type !== "Socket" && inner && at !== undefined) {
      ctx.globalAlpha = mine && !taken ? 0.7 : 1;
      ctx.drawImage(mine ? art.nodes : art.dim, (at % cols) * cell, Math.floor(at / cols) * cell, cell, cell, n.x - inner / 2, n.y - inner / 2, inner, inner);
      ctx.globalAlpha = 1;
    }
    const state = taken ? "alloc" : "unalloc";
    const f = art.frames.index[n.asc ? `${n.asc}:${big ? "Large" : "Small"}:${state}` : `${n.type}:${state}`] ?? art.frames.index[`Normal:${state}`];
    if (f !== undefined) {
      const c = art.frames.cell;
      ctx.drawImage(art.frameSheet, (f % art.frames.cols) * c, Math.floor(f / art.frames.cols) * c, c, c, n.x - frame / 2, n.y - frame / 2, frame, frame);
    }
    const jewel = this.jewels.get(n.id);
    if (jewel && taken) ctx.drawImage(jewel.image, n.x - inner / 2, n.y - inner / 2, inner, inner);
  }

  /** Enseña lo que cambiaría en el nodo que hay bajo el ratón. */
  showPreview(preview) {
    if (preview.id !== this.hovered) return;
    this.preview = preview;
    this.hover(...this.point);
    this.draw();
  }

  zoom(f, cx, cy) {
    const v = this.view, k = Math.min(1.4, Math.max(0.015, v.k * f));
    v.x = cx - ((cx - v.x) * k) / v.k;
    v.y = cy - ((cy - v.y) * k) / v.k;
    v.k = k;
    this.draw();
  }

  zoomCenter(f) {
    const b = this.canvas.getBoundingClientRect();
    this.zoom(f, b.width / 2, b.height / 2);
  }

  bind() {
    const c = this.canvas;
    let drag = null, from = null;
    c.addEventListener("wheel", (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0016), e.offsetX, e.offsetY); }, { passive: false });
    c.addEventListener("pointerdown", (e) => { drag = { x: e.clientX - this.view.x, y: e.clientY - this.view.y }; from = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); });
    c.addEventListener("pointerup", (e) => {
      const click = drag && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 5;
      drag = null;
      if (click && this.editing) this.onPick(this.at(e.offsetX, e.offsetY), e.offsetX, e.offsetY);
    });
    c.addEventListener("pointercancel", () => { drag = null; });
    c.addEventListener("pointerleave", () => { this.tip.hidden = true; this.hovered = null; if (this.preview) { this.preview = null; this.draw(); } });
    c.addEventListener("pointermove", (e) => {
      if (drag && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 5) return;
      if (drag) { this.view.x = e.clientX - drag.x; this.view.y = e.clientY - drag.y; this.tip.hidden = true; return this.draw(); }
      this.hover(e.offsetX, e.offsetY);
    });
  }

  /** Nodo que hay en ese punto del lienzo. */
  at(px, py) {
    if (!this.visible) return null;
    const x = (px - this.view.x) / this.view.k, y = (py - this.view.y) / this.view.k;
    let best = null, bd = Math.max(50, 9 / this.view.k) ** 2;
    for (const n of this.visible) {
      const d = (n.x - x) ** 2 + (n.y - y) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  hover(px, py) {
    const best = this.at(px, py);
    if (best?.id !== this.hovered) {
      this.hovered = best?.id;
      if (this.preview) { this.preview = null; this.draw(); }
      if (this.editing && best) this.onHover(best);
    }
    this.point = [px, py];
    this.tip.hidden = !best;
    if (!best) return;
    const own = this.info.get(best.id), jewel = this.jewels.get(best.id);
    const add = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    this.tip.className = `tip ${best.type === "Normal" ? "" : "big"}`;
    this.tip.replaceChildren(
      add("b", "", game.name("node", own?.name || best.name)),
      add("small", "", [best.asc ? t("Ascendencia") : KIND[best.type] && t(KIND[best.type]), !own && t("fuera de la build")].filter(Boolean).join(", ")),
      ...(jewel ? [add("div", "", t("Joya: {0}", jewel.name))] : []),
      ...game.lines(own?.stats ?? best.stats).map((s) => add("div", "", s)),
      ...(this.preview?.id === best.id ? this.preview.lines.map((l) => add("div", "effect", l)) : []));
    const box = this.canvas.getBoundingClientRect();
    this.tip.style.left = Math.min(px + 16, box.width - this.tip.offsetWidth - 8) + "px";
    this.tip.style.top = Math.min(py + 16, box.height - this.tip.offsetHeight - 8) + "px";
  }
}
