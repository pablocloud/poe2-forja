// Dibuja el árbol de pasivas en un canvas, con zoom, arrastre e información al pasar el ratón.

const R = { Normal: 26, Notable: 44, Keystone: 62, Socket: 42, AscendClassStart: 40, ClassStart: 60 };

export class TreeView {
  constructor(canvas, tip) {
    this.canvas = canvas;
    this.tip = tip;
    this.ctx = canvas.getContext("2d");
    this.view = { x: 0, y: 0, k: 0.05 };
    this.on = new Set();
    this.all = new Set();
    this.info = new Map();
    this.bind();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  setGeometry(g) {
    this.nodes = new Map(g.nodes.map(([id, x, y, type, name, stats, asc, quest]) => [id, { id, x, y, type, name, stats, asc, quest }]));
    this.edges = g.edges.map(([a, b]) => [this.nodes.get(a), this.nodes.get(b)]).filter(([a, b]) => a && b);
  }

  setBuild(tree, ascendancy, accent) {
    this.info = new Map(tree.alloc.map((n) => [n.id, n]));
    this.all = new Set(tree.alloc.filter((n) => !n.quest).map((n) => n.id));
    this.ascendancy = ascendancy;
    this.accent = accent;
    this.visible = [...this.nodes.values()].filter((n) => (!n.asc || n.asc === ascendancy) && !n.quest);
    this.shownEdges = this.edges.filter(([a, b]) => (!a.asc || a.asc === ascendancy) && !a.quest && !b.quest);
    this.fitted = false;
  }

  show(on) {
    this.on = on;
    this.draw();
  }

  fit() {
    const pts = [...this.all].map((id) => this.nodes.get(id)).filter((n) => n && !n.asc);
    const box = this.canvas.parentElement.getBoundingClientRect();
    if (!pts.length || !box.width) return;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min(box.width / (x1 - x0 + 1400), (box.height - 60) / (y1 - y0 + 1400));
    this.view = { k, x: box.width / 2 - ((x0 + x1) / 2) * k, y: (box.height - 60) / 2 - ((y0 + y1) / 2) * k };
    this.fitted = true;
    this.draw();
  }

  focus(id) {
    const n = this.nodes.get(id), box = this.canvas.getBoundingClientRect();
    if (!n) return;
    const k = Math.max(this.view.k, 0.14);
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
    const { ctx, view, accent } = this, dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(view.k * dpr, 0, 0, view.k * dpr, view.x * dpr, view.y * dpr);
    const min = 1 / view.k; // un píxel en pantalla
    const lines = (test, color, width) => {
      ctx.beginPath();
      for (const [a, b] of this.shownEdges) if (test(a, b)) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(width, min * (width / 12)); ctx.stroke();
    };
    const planned = (a, b) => this.all.has(a.id) && this.all.has(b.id);
    const taken = (a, b) => this.on.has(a.id) && this.on.has(b.id);
    lines((a, b) => !planned(a, b), "#2b3538", 8);
    lines((a, b) => planned(a, b) && !taken(a, b), "#5f7069", 14);
    lines(taken, accent, 22);
    const dots = (test, fill, grow = 1, stroke) => {
      ctx.beginPath();
      for (const n of this.visible) {
        if (n.type === "ClassStart" || !test(n)) continue;
        const r = Math.max((R[n.type] || 26) * grow, min * (grow > 1 ? 2.2 : 0.7));
        ctx.moveTo(n.x + r, n.y); ctx.arc(n.x, n.y, r, 0, 7);
      }
      ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(10, min); ctx.stroke(); }
    };
    dots((n) => !this.all.has(n.id), "#3b484b");
    dots((n) => this.all.has(n.id) && !this.on.has(n.id), "#14181b", 1.2, "#8fa39b");
    dots((n) => this.on.has(n.id) && (n.type === "Normal" || n.type === "AscendClassStart"), accent, 1.25);
    dots((n) => this.on.has(n.id) && n.type !== "Normal" && n.type !== "AscendClassStart", "#e2b45c", 1.45, "#14181b");
    if (this.pulse) {
      const n = this.nodes.get(this.pulse);
      ctx.beginPath(); ctx.arc(n.x, n.y, 110, 0, 7); ctx.strokeStyle = "#e6ebe8"; ctx.lineWidth = Math.max(10, 2 * min); ctx.stroke();
    }
  }

  zoom(f, cx, cy) {
    const v = this.view, k = Math.min(0.6, Math.max(0.015, v.k * f));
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
    let drag = null;
    c.addEventListener("wheel", (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0016), e.offsetX, e.offsetY); }, { passive: false });
    c.addEventListener("pointerdown", (e) => { drag = { x: e.clientX - this.view.x, y: e.clientY - this.view.y }; c.setPointerCapture(e.pointerId); });
    c.addEventListener("pointerup", () => { drag = null; });
    c.addEventListener("pointerleave", () => { this.tip.hidden = true; });
    c.addEventListener("pointermove", (e) => {
      if (drag) { this.view.x = e.clientX - drag.x; this.view.y = e.clientY - drag.y; this.tip.hidden = true; return this.draw(); }
      this.hover(e.offsetX, e.offsetY);
    });
  }

  hover(px, py) {
    if (!this.visible) return;
    const x = (px - this.view.x) / this.view.k, y = (py - this.view.y) / this.view.k;
    let best = null, bd = Math.max(70, 9 / this.view.k) ** 2;
    for (const n of this.visible) {
      const d = (n.x - x) ** 2 + (n.y - y) ** 2;
      if (d < bd && n.type !== "ClassStart") { bd = d; best = n; }
    }
    this.tip.hidden = !best;
    if (!best) return;
    const own = this.info.get(best.id);
    const b = document.createElement("b");
    b.textContent = own?.name || best.name;
    this.tip.replaceChildren(b, ...(own?.stats ?? best.stats).map((s) => Object.assign(document.createElement("div"), { textContent: s })));
    const box = this.canvas.getBoundingClientRect();
    this.tip.style.left = Math.min(px + 16, box.width - this.tip.offsetWidth - 8) + "px";
    this.tip.style.top = Math.min(py + 16, box.height - this.tip.offsetHeight - 8) + "px";
  }
}
