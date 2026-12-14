// Bedienfeld und 2D-Darstellung des Bauteilkatalogs.

import { partFamily } from "./material-colors";
import { h } from "./dom";
import {
  CATEGORY_NAMES, EMPTY_CATALOG_FILTERS, catalogSections, type CatalogFilters, type CatalogItem,
  type CatalogSort, type Category,
} from "./catalog";

/** Eine 2D-Zeichnung eines Bauteils in Metern (siehe Viewer.elementDrawing). */
export interface Drawing {
  edges: number[];
  outline: [number, number][];
  min: [number, number];
  max: [number, number];
}
export type DrawingSource = (item: CatalogItem, view: "front" | "top") => Drawing | null;

/**
 * Dreht eine Zeichnung in der Bildebene so, dass ihr kleinstes umschliessendes Rechteck achsparallel liegt
 * (ein Bauteil, das im Gebaeude schraeg steht, liegt so gerade im Regal). Nur eine Drehung, keine Verzerrung.
 */
function straighten(d: Drawing): Drawing {
  const hull = d.outline;
  if (hull.length < 3) return d;
  let bestAngle = 0;
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, ay] = hull[i];
    const [bx, by] = hull[(i + 1) % hull.length];
    const angle = Math.atan2(by - ay, bx - ax);
    const c = Math.cos(-angle), s = Math.sin(-angle);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of hull) {
      const rx = x * c - y * s, ry = x * s + y * c;
      x0 = Math.min(x0, rx); x1 = Math.max(x1, rx); y0 = Math.min(y0, ry); y1 = Math.max(y1, ry);
    }
    const area = (x1 - x0) * (y1 - y0);
    if (area < bestArea - 1e-9) { bestArea = area; bestAngle = angle; }
  }
  // Auf die naechste Vierteldrehung beziehen: nur die kleine Schraegstellung wird ausgeglichen.
  const quarter = Math.PI / 2;
  const tilt = bestAngle - Math.round(bestAngle / quarter) * quarter;
  if (Math.abs(tilt) < 1e-4) return d;
  const c = Math.cos(-tilt), s = Math.sin(-tilt);
  const rot = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
  const outline = hull.map(([x, y]) => rot(x, y));
  const edges: number[] = [];
  for (let i = 0; i + 1 < d.edges.length; i += 2) edges.push(...rot(d.edges[i], d.edges[i + 1]));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of outline) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  return { edges, outline, min: [minX, minY], max: [maxX, maxY] };
}

/** Massstab der 2D-Zeichnung: SVG-Einheiten je Meter. Alle Bauteile im selben Massstab. */
const PX = 40;
const SVG_NS = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
import type { Label } from "./viewer";

export type CatalogMode = "building" | "catalog";
export type CatalogView = "2d" | "3d";

export class CatalogPanel {
  private readonly root: HTMLElement;
  private readonly summary: HTMLElement;
  private readonly labelRoot: HTMLElement;
  private readonly twoDRoot: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly svgGroup: SVGGElement;
  private mode: CatalogMode = "building";
  private view: CatalogView = "3d";
  private sort: CatalogSort = "standard";
  private filters: CatalogFilters = { ...EMPTY_CATALOG_FILTERS };
  private items: CatalogItem[] = [];
  private itemSignature = "";
  private selected = new Set<string>();
  private drawing: DrawingSource = () => null;
  /** Die gezeichneten Bauteile nach Id (die Ids enthalten ein NUL-Zeichen, das in CSS-Selektoren nicht geht). */
  private readonly drawn = new Map<string, SVGGElement>();
  private baseViewBox = { x: 0, y: 0, width: 1200, height: 800 };
  private viewBox = { x: 0, y: 0, width: 1200, height: 800 };

  onChange: (mode: CatalogMode) => void = () => {};
  onViewChange: (view: CatalogView) => void = () => {};
  onSortChange: (sort: CatalogSort) => void = () => {};
  onFilterChange: (filters: CatalogFilters) => void = () => {};
  onPick: (id: string, additive: boolean) => void = () => {};
  onFocus: () => void = () => {};

  constructor(container: HTMLElement) {
    this.summary = h("div", { class: "catalog-summary muted" });
    this.labelRoot = h("div", { class: "catalog-labels" });
    this.twoDRoot = h("div", { class: "catalog-2d", hidden: true });
    this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svg.setAttribute("aria-label", "2D-Bauteilkatalog");
    this.svgGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    this.svg.append(this.svgGroup);
    this.twoDRoot.append(this.svg);

    const modeSeg = h("div", { class: "catalog-seg", role: "group", "aria-label": "Gebaeude oder Katalog" });
    const building = h("button", { type: "button", "data-mode": "building", title: "Das Gebäude in seinen IFC-Koordinaten" }, "Gebäude");
    const catalog = h("button", { type: "button", "data-mode": "catalog", title: "Bauteilkatalog" }, "Bauteilkatalog");
    building.onclick = () => this.set("building");
    catalog.onclick = () => this.set("catalog");
    modeSeg.append(building, catalog);

    const viewSeg = h("div", { class: "catalog-view-seg", role: "group", "aria-label": "Katalogansicht" });
    const view2d = h("button", { type: "button", "data-view": "2d" }, "2D");
    const view3d = h("button", { type: "button", "data-view": "3d" }, "3D");
    view2d.onclick = () => this.setView("2d");
    view3d.onclick = () => this.setView("3d");
    const reset = h("button", { type: "button", "data-view-action": "reset", title: "Den ganzen Katalog zeigen" }, "Gesamt");
    const focus = h("button", { type: "button", "data-view-action": "focus", title: "Auf das ausgewählte Bauteil zoomen" }, "Fokus");
    reset.onclick = () => this.resetView();
    focus.onclick = () => this.onFocus();
    viewSeg.append(view2d, view3d, reset, focus);

    const sort = h("select", { class: "catalog-sort", "aria-label": "Sortierung" }) as HTMLSelectElement;
    for (const [value, label] of [
      ["standard", "Kategorie → Material → Geometrie → Größe"],
      ["material", "Material → Kategorie → Geometrie → Größe"],
      ["storey", "Geschoss → Kategorie → Material"],
      ["size", "Größe → Kategorie → Material"],
    ] as [CatalogSort, string][]) sort.append(h("option", { value }, label));
    sort.onchange = () => {
      this.sort = sort.value as CatalogSort;
      this.onSortChange(this.sort);
      this.paint();
    };

    const controls = h("div", { class: "catalog-controls" },
      h("label", {}, h("span", {}, "Sortierung"), sort));
    controls.append(this.buildFilters());

    this.root = h("div", { class: "catalog-panel", "aria-label": "Bauteilkatalog" },
      modeSeg, viewSeg, controls, this.summary);
    container.append(this.root, this.labelRoot, this.twoDRoot);
    this.bindSvg();
    this.paint();
  }

  set(mode: CatalogMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.paint();
    this.onChange(mode);
  }

  getMode(): CatalogMode { return this.mode; }
  getView(): CatalogView { return this.view; }
  getSort(): CatalogSort { return this.sort; }
  getFilters(): CatalogFilters { return { ...this.filters }; }

  setView(view: CatalogView): void {
    if (this.view === view) return;
    this.view = view;
    this.twoDRoot.hidden = view !== "2d" || this.mode !== "catalog";
    this.paint();
    this.onViewChange(view);
  }

  setDrawing(drawing: DrawingSource): void {
    this.drawing = drawing;
  }

  setItems(items: CatalogItem[]): void {
    this.items = items;
    const controls = this.root.querySelector(".catalog-controls");
    const old = controls?.querySelector<HTMLDetailsElement>(".catalog-filter-box");
    // Gleiche Bauteile wie vorher: das Filterfeld bleibt, wie es ist (offen, mit den gewaehlten Werten).
    const signature = items.map((i) => i.id).join("|");
    if (old && signature === this.itemSignature) return;
    this.itemSignature = signature;
    const fresh = this.buildFilters() as HTMLDetailsElement;
    if (old) {
      fresh.open = old.open;
      old.replaceWith(fresh);
    } else controls?.append(fresh);
  }

  setSelected(ids: string[]): void {
    this.selected = new Set(ids);
    for (const [id, g] of this.drawn) g.classList.toggle("selected", this.selected.has(id));
  }

  setSummary(items: CatalogItem[]): void {
    if (!items.length) {
      this.summary.textContent = "";
      return;
    }
    const types = new Set(items.map((i) => i.part.type));
    const materials = new Set(items.map((i) => i.materialKey));
    let volume = 0;
    let withVolume = 0;
    for (const i of items) {
      if (typeof i.part.volume.value === "number") {
        volume += i.part.volume.value;
        withVolume++;
      }
    }
    const counted = new Set(items.filter((i) => i.identical).map((i) => i.geometryKey)).size;
    this.summary.textContent =
      `${items.length} Bauteile · ${types.size} Typen · ${materials.size} Materialgruppen · ` +
      `${counted} ähnliche Geometrien · ${withVolume ? `${volume.toFixed(2)} m³` : "Volumen nicht vollständig verfügbar"}`;
  }

  labels(texts: { text: string; kind: "category" | "material"; at: [number, number, number] }[]): Label[] {
    this.labelRoot.replaceChildren();
    const out: Label[] = [];
    for (const text of texts) {
      const el = h("span", { class: `catalog-label ${text.kind}`, title: text.text }, text.text);
      this.labelRoot.append(el);
      out.push({ el, at: text.at });
    }
    return out;
  }

  clearLabels(): void { this.labelRoot.replaceChildren(); }

  show2D(items: CatalogItem[]): void {
    this.items = items;
    this.twoDRoot.hidden = false;
    this.render2D();
  }

  hide2D(): void { this.twoDRoot.hidden = true; }

  resetView(): void {
    this.viewBox = { ...this.baseViewBox };
    this.updateViewBox();
  }

  /** Vergrößert die ausgewählten 2D-Geometrien (alle zusammen) mit einem kleinen Rand. */
  focusSelected(): void {
    this.focusItems([...this.selected]);
  }

  /** Vergrößert ein einzelnes 2D-Bauteil auf Basis seiner tatsächlichen Zeichnung. */
  focusItem(id: string): void {
    this.focusItems([id]);
  }

  /** Richtet den 2D-Ausschnitt auf diese Bauteile – sichtbar neben dem Katalogfeld rechts. */
  focusItems(ids: string[]): void {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of ids) {
      const g = this.drawn.get(id);
      if (!g) continue;
      const b = g.getBBox();
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
    }
    if (!Number.isFinite(x0)) return;
    const bw = x1 - x0, bh = y1 - y0;
    const rect = this.svg.getBoundingClientRect();
    // Das Katalogfeld liegt rechts über der Zeichnung: nur die freie Fläche links davon zählt.
    const panel = this.root.getBoundingClientRect();
    const covered = panel.width && panel.left > rect.left ? Math.max(0, rect.right - panel.left) : 0;
    const free = Math.max(rect.width - covered, rect.width * 0.4);
    const aspect = free / Math.max(rect.height, 1);
    // Mindestens 3 m Ausschnitt, damit auch kleine Teile mit ihrer Umgebung zu sehen sind.
    const freeWidth = Math.max(bw * 1.4, bh * 1.4 * aspect, 3 * PX);
    const height = freeWidth / aspect;
    const width = freeWidth * rect.width / free;
    const cx = x0 + bw / 2, cy = y0 + bh / 2;
    this.viewBox = { x: cx - freeWidth / 2, y: cy - height / 2, width, height };
    this.updateViewBox();
  }

  private buildFilters(): HTMLElement {
    const details = h("details", { class: "catalog-filter-box" }) as HTMLDetailsElement;
    const summaryLabel = h("summary", {}, "Filter");
    details.append(summaryLabel);
    const markActive = () => {
      const n = Object.entries(this.filters).filter(([key, value]) =>
        value !== null && value !== "" && !(key === "loadBearing" && value === "all")).length;
      summaryLabel.textContent = n ? `Filter (${n} aktiv)` : "Filter";
      details.classList.toggle("has-active", n > 0);
    };
    markActive();
    this.markActiveFilters = markActive;
    const body = h("div", { class: "catalog-filter-body" });

    const select = (label: string, options: string[], key: "model" | "category" | "material" | "storey" | "type"): HTMLSelectElement => {
      const el = h("select", { "aria-label": label }) as HTMLSelectElement;
      el.append(h("option", { value: "" }, label));
      for (const option of [...new Set(options)].sort((a, b) => a.localeCompare(b, "de"))) {
        el.append(h("option", { value: option }, option));
      }
      el.value = String((this.filters as unknown as Record<string, unknown>)[key] ?? "");
      el.onchange = () => {
        (this.filters as unknown as Record<string, unknown>)[key] = el.value;
        this.emitFilters();
      };
      return el;
    };
    const modelOptions = new Map<string, string>();
    for (const item of this.items) modelOptions.set(item.part.model, item.part.modelFile);
    const modelSelect = h("select", { "aria-label": "Alle Modelle" }) as HTMLSelectElement;
    modelSelect.append(h("option", { value: "" }, "Alle Modelle"));
    for (const [value, label] of [...modelOptions].sort((a, b) => b[1].localeCompare(a[1], "de"))) {
      modelSelect.append(h("option", { value }, label));
    }
    modelSelect.value = this.filters.model;
    modelSelect.onchange = () => { this.filters.model = modelSelect.value; this.emitFilters(); };

    const categorySelect = h("select", { "aria-label": "Alle Kategorien" }) as HTMLSelectElement;
    categorySelect.append(h("option", { value: "" }, "Alle Kategorien"));
    for (const key of Object.keys(CATEGORY_NAMES) as Category[]) {
      const label = CATEGORY_NAMES[key];
      categorySelect.append(h("option", { value: key }, label));
    }
    categorySelect.value = this.filters.category;
    categorySelect.onchange = () => { this.filters.category = categorySelect.value as Category | ""; this.emitFilters(); };

    const materials = this.items.map((i) => i.materialLabel);
    const storeys = this.items.map((i) => i.part.storeyLabel.label).filter((v) => v !== "Nicht zugeordnet");
    const types = this.items.map((i) => i.part.type);
    body.append(
      modelSelect,
      categorySelect,
      select("Alle Materialien", materials, "material"),
      select("Alle Geschosse", storeys, "storey"),
      select("Alle Bauteiltypen", types, "type"),
    );

    const load = h("select", { "aria-label": "Tragende Funktion" }) as HTMLSelectElement;
    for (const [value, label] of [["all", "Alle Tragfunktionen"], ["true", "Tragend"], ["false", "Nicht tragend"]] as const) {
      load.append(h("option", { value }, label));
    }
    load.value = this.filters.loadBearing;
    load.onchange = () => { this.filters.loadBearing = load.value as CatalogFilters["loadBearing"]; this.emitFilters(); };
    body.append(load);

    const ranges: [string, keyof CatalogFilters, keyof CatalogFilters][] = [
      ["Länge in m", "lengthMin", "lengthMax"],
      ["Breite/Dicke in m", "widthMin", "widthMax"],
      ["Höhe in m", "heightMin", "heightMax"],
      ["Volumen in m³", "volumeMin", "volumeMax"],
    ];
    for (const [label, minKey, maxKey] of ranges) {
      const min = h("input", { type: "number", step: "0.01", placeholder: "Min", "aria-label": `${label} mindestens` }) as HTMLInputElement;
      const max = h("input", { type: "number", step: "0.01", placeholder: "Max", "aria-label": `${label} höchstens` }) as HTMLInputElement;
      const minValue = this.filters[minKey];
      const maxValue = this.filters[maxKey];
      if (typeof minValue === "number") min.value = String(minValue);
      if (typeof maxValue === "number") max.value = String(maxValue);
      const update = () => {
        (this.filters as unknown as Record<string, unknown>)[minKey] = min.value === "" ? null : Number(min.value);
        (this.filters as unknown as Record<string, unknown>)[maxKey] = max.value === "" ? null : Number(max.value);
        this.emitFilters();
      };
      min.oninput = update;
      max.oninput = update;
      body.append(h("label", { class: "catalog-range" }, h("span", {}, label), min, max));
    }
    const reset = h("button", { type: "button", class: "catalog-reset" }, "Alle Filter zurücksetzen");
    reset.onclick = () => {
      this.filters = { ...EMPTY_CATALOG_FILTERS };
      for (const el of body.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")) el.value = "";
      load.value = "all";
      this.emitFilters();
    };
    body.append(reset);
    details.append(body);
    return details;
  }

  private markActiveFilters: () => void = () => {};

  private emitFilters(): void {
    this.markActiveFilters();
    this.onFilterChange({ ...this.filters });
  }

  /** Draufsicht für liegende Flächen (Decken, Dächer), sonst die Ansicht von vorn. */
  private viewFor(category: Category): "front" | "top" {
    return category === "slab" || category === "roof" ? "top" : "front";
  }

  /**
   * Der 2D-Katalog: dieselbe Ordnung wie im 3D (catalogSections), jedes Bauteil als echte orthografische
   * Zeichnung seiner Geometrie, alle im selben Massstab. Jeder Bereich beginnt eine neue Zeile, in einem
   * Bereich stehen die Gruppen nebeneinander auf Regalbrettern; die Reihenbreite passt sich dem Fenster an.
   */
  private render2D(): void {
    this.svgGroup.replaceChildren();
    this.drawn.clear();
    if (!this.items.length) {
      this.svgGroup.append(Object.assign(svg("text", { x: 30, y: 40, class: "catalog-2d-empty" }),
        { textContent: "Keine Bauteile entsprechen den Filtern." }));
      this.baseViewBox = { x: 0, y: 0, width: 1200, height: 800 };
      this.resetView();
      return;
    }
    const sections = catalogSections(this.items, this.sort);
    type Placed = { item: CatalogItem; d: Drawing; w: number; h: number };
    const drawings = new Map<string, Placed>();
    for (const section of sections) for (const group of section.groups) for (const item of group.items) {
      const raw = this.drawing(item, this.viewFor(item.category));
      if (!raw) continue;
      const d = straighten(raw);
      drawings.set(item.id, { item, d, w: Math.max(d.max[0] - d.min[0], 0.02), h: Math.max(d.max[1] - d.min[1], 0.02) });
    }

    // Masse in Metern.
    const GAP = 0.3, GROUP_GAP = 1.4, LABEL = 0.75, ROW_GAP = 0.5, HEAD = 1.5, SECTION_GAP = 1.2;
    type Row = { y: number; height: number; cells: { p: Placed; x: number; label?: string }[] };
    const layout = (rowWidth: number) => {
      const out: { heading: string; y: number; rows: Row[] }[] = [];
      let y = 0;
      let widest = 0;
      for (const section of sections) {
        const head = { heading: `${section.label}`, y: y + HEAD * 0.7, rows: [] as Row[] };
        y += HEAD;
        let row: Row = { y, height: 0, cells: [] };
        let x = 0;
        for (const group of section.groups) {
          let first = true;
          if (x > 0) x += GROUP_GAP - GAP;
          for (const item of group.items) {
            const p = drawings.get(item.id);
            if (!p) continue;
            if (x > 0 && x + p.w > rowWidth) {
              head.rows.push(row);
              y += LABEL + row.height + ROW_GAP;
              row = { y, height: 0, cells: [] };
              x = 0;
              first = true;
            }
            row.cells.push({ p, x, label: first ? group.label : undefined });
            first = false;
            row.height = Math.max(row.height, p.h);
            x += p.w + GAP;
            widest = Math.max(widest, x);
          }
        }
        head.rows.push(row);
        y += LABEL + row.height + ROW_GAP + SECTION_GAP;
        out.push(head);
      }
      return { out, width: widest, height: y };
    };
    const rect = this.svg.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1.4;
    let best = layout(30);
    let bestScore = Infinity;
    for (const rw of [10, 14, 18, 24, 30, 40, 50, 64, 80, 100]) {
      const l = layout(rw);
      const score = Math.abs(Math.log((l.width / Math.max(l.height, 0.1)) / aspect));
      if (score < bestScore) { best = l; bestScore = score; }
    }

    for (const section of best.out) {
      this.svgGroup.append(Object.assign(svg("text", { x: 0, y: section.y * PX, class: "catalog-2d-heading" }),
        { textContent: section.heading }));
      for (const row of section.rows) {
        const base = (row.y + LABEL + row.height) * PX; // die Unterkante des Regalbretts
        for (let c = 0; c < row.cells.length; c++) {
          const cell = row.cells[c];
          if (cell.label) {
            // Platz bis zur naechsten Gruppenbeschriftung in derselben Reihe.
            const next = row.cells.slice(c + 1).find((o) => o.label);
            const room = ((next ? next.x : best.width) - cell.x - 0.15) * PX;
            const maxChars = Math.max(3, Math.floor(room / 7.2));
            const text = cell.label.length > maxChars ? `${cell.label.slice(0, maxChars - 1)}…` : cell.label;
            const t = Object.assign(svg("text", { x: cell.x * PX, y: (row.y + LABEL * 0.6) * PX, class: "catalog-2d-group" }),
              { textContent: text });
            t.append(Object.assign(svg("title"), { textContent: cell.label }));
            this.svgGroup.append(t);
          }
          this.svgGroup.append(this.drawItem(cell.p.item, cell.p.d, cell.x * PX, base - cell.p.h * PX));
        }
      }
    }
    const margin = 1 * PX;
    this.baseViewBox = { x: -margin, y: -margin, width: best.width * PX + 2 * margin, height: best.height * PX + 2 * margin };
    this.fitBase();
    this.resetView();
  }

  /** Die Gesamtansicht in das Seitenverhaeltnis des Fensters bringen (zentriert). */
  private fitBase(): void {
    const rect = this.svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const aspect = rect.width / rect.height;
    const b = this.baseViewBox;
    if (b.width / b.height < aspect) {
      const w = b.height * aspect;
      this.baseViewBox = { ...b, x: b.x - (w - b.width) / 2, width: w };
    } else {
      const hgt = b.width / aspect;
      this.baseViewBox = { ...b, height: hgt };
    }
  }

  /** Ein Bauteil: Umriss (gefuellt, zum Anklicken) und seine Kanten, oben links bei (ox, oy). */
  private drawItem(item: CatalogItem, d: Drawing, ox: number, oy: number): SVGGElement {
    const tx = (x: number) => ((x - d.min[0]) * PX + ox).toFixed(1);
    const ty = (y: number) => ((y - d.min[1]) * PX + oy).toFixed(1);
    const fam = partFamily(item.part);
    const g = svg("g", { class: `catalog-2d-part${this.selected.has(item.id) ? " selected" : ""}`, style: `--mat:${fam.hex}` });
    const outline = svg("path", {
      class: "catalog-2d-fill",
      d: d.outline.map((p, i) => `${i ? "L" : "M"}${tx(p[0])},${ty(p[1])}`).join("") + "Z",
    });
    let e = "";
    for (let i = 0; i + 3 < d.edges.length; i += 4) {
      e += `M${tx(d.edges[i])},${ty(d.edges[i + 1])}L${tx(d.edges[i + 2])},${ty(d.edges[i + 3])}`;
    }
    const edges = svg("path", { class: "catalog-2d-edges", d: e });
    const title = svg("title");
    title.textContent = `${item.part.displayName} · ${item.dims.map((v) => v.toFixed(2)).join(" × ")} m`;
    g.append(title, outline, edges);
    g.addEventListener("click", (ev) => this.onPick(item.id, ev.ctrlKey || ev.metaKey));
    g.addEventListener("dblclick", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.onPick(item.id, false);
      this.focusItem(item.id);
    });
    this.drawn.set(item.id, g);
    return g;
  }

  private bindSvg(): void {
    this.svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    this.svg.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const rect = this.svg.getBoundingClientRect();
      const sx = (ev.clientX - rect.left) / Math.max(rect.width, 1);
      const sy = (ev.clientY - rect.top) / Math.max(rect.height, 1);
      const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
      const old = this.viewBox;
      const worldX = old.x + sx * old.width;
      const worldY = old.y + sy * old.height;
      const aspect = rect.width / Math.max(rect.height, 1);
      const width = Math.max(
        this.baseViewBox.width / 400,
        Math.min(this.baseViewBox.width, old.width / factor),
      );
      const height = width / aspect;
      this.viewBox = {
        x: worldX - sx * width,
        y: worldY - sy * height,
        width,
        height,
      };
      this.updateViewBox();
    });
    let down: { x: number; y: number } | null = null;
    this.svg.addEventListener("pointerdown", (ev) => {
      if ((ev.target as Element).closest(".catalog-2d-part")) return;
      down = { x: ev.clientX, y: ev.clientY };
      this.svg.setPointerCapture(ev.pointerId);
    });
    this.svg.addEventListener("pointermove", (ev) => {
      if (!down) return;
      const rect = this.svg.getBoundingClientRect();
      const dx = ev.clientX - down.x;
      const dy = ev.clientY - down.y;
      this.viewBox.x -= dx / Math.max(rect.width, 1) * this.viewBox.width;
      this.viewBox.y -= dy / Math.max(rect.height, 1) * this.viewBox.height;
      down = { x: ev.clientX, y: ev.clientY };
      this.updateViewBox();
    });
    this.svg.addEventListener("pointerup", () => { down = null; });
  }

  private updateViewBox(): void {
    const view = this.viewBox;
    this.svg.setAttribute("viewBox",
      `${view.x} ${view.y} ${view.width} ${view.height}`);
  }

  private paint(): void {
    for (const button of this.root.querySelectorAll<HTMLElement>("[data-mode]")) {
      const on = button.dataset.mode === this.mode;
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    }
    for (const button of this.root.querySelectorAll<HTMLElement>("[data-view]")) {
      const on = button.dataset.view === this.view;
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    }
    this.root.classList.toggle("active", this.mode === "catalog");
  }
}
