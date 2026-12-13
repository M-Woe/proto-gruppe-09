// Die Bauteiltabelle: sie sitzt in der rechten Panelspalte der Inventory-Seite – in dem Panel, das
// dort schon vorhanden ist („right-top"), nicht in einer eigenen Spalte daneben.
//
// Fünf Reiter mit eigenem Schwerpunkt: Bauteile, Materialien, Geschosse, Geometrie, Eigenschaften.
// Die Übersicht zeigt nur das Wesentliche; alles Weitere steht in den Details zum gewählten Bauteil.
// Jeder Wert behält seine Belegklasse (aus der Datei / berechnet / nicht vorhanden).
//
// Nichts hier verändert die Daten: gesucht, gefiltert und sortiert wird nur, was angezeigt wird.
import { h } from "./dom";
import {
  area as fmtArea, basisLabel, elevation as fmtElevation, length as fmtLength, MISSING,
  number as fmtNumber, propertyLabel, psetLabel, thickness as fmtThickness, volume as fmtVolume, yesNo,
} from "./de";
import type { Evidence, Part, Parts, Value } from "./parts";

/** Wonach sortiert werden kann. */
type SortKey = "displayName" | "type" | "storey" | "model" | "material" | "length" | "width" | "height"
  | "area" | "volume" | "count";

/** Gleiche Bauteile (gleiche Bezeichnung, gleicher Typ, gleiches Material, gleiche Maße auf den cm). */
interface PartGroup {
  key: string;
  parts: Part[];
}

/** Woran „dasselbe Bauteil" erkannt wird. Das Modell zählt nicht mit. */
function groupKey(p: Part): string {
  const r = (v: Value): string => (typeof v.value === "number" ? v.value.toFixed(2) : "–");
  return [p.displayName, p.type, p.materialLabel.label, r(p.length), r(p.width), r(p.height)].join("|");
}

/** Fasst gleiche Bauteile zusammen; die Reihenfolge der Liste bleibt erhalten. */
function groupParts(list: Part[]): PartGroup[] {
  const map = new Map<string, PartGroup>();
  for (const p of list) {
    const key = groupKey(p);
    let g = map.get(key);
    if (!g) { g = { key, parts: [] }; map.set(key, g); }
    g.parts.push(p);
  }
  return [...map.values()];
}

/** Die Maße kurz: „9,96 × 0,05 × 2,80 m" – leer, wenn eines fehlt. */
function sizeText(p: Part): string {
  const v = [p.length.value, p.width.value, p.height.value];
  if (!v.every((x) => typeof x === "number")) return "";
  return `${v.map((x) => fmtNumber(x as number, 2)).join(" × ")} m`;
}

/** Die verschiedenen Werte einer Gruppe, kurz: einer allein, sonst „n Geschosse" o. ä. */
function distinct(values: string[]): string[] {
  return [...new Set(values)];
}

interface Column {
  /** Der Schlüssel in der Zeile. */
  key: string;
  /** Die Überschrift, kurz und deutsch. */
  label: string;
  /** Wonach sortiert wird – fehlt, ist die Spalte nicht sortierbar. */
  sort?: SortKey;
  /** Rechtsbündig und mit Tabellenziffern. */
  numeric?: boolean;
  /** Der Erklärtext für den Kopf. */
  title?: string;
}

interface Filters {
  search: string;
  model: string;
  type: string;
  storey: string;
  material: string;
}

const TAB_PARTS = "Bauteile";
const TAB_MATERIAL = "Materialien";
const TAB_STOREYS = "Geschosse";
const TAB_GEOMETRY = "Geometrie";
const TAB_PROPERTIES = "Eigenschaften";
const TABS = [TAB_PARTS, TAB_MATERIAL, TAB_STOREYS, TAB_GEOMETRY, TAB_PROPERTIES];

/** Wie viele Zeilen im DOM sind; der Rest kommt, wenn man ans Ende scrollt. */
const CHUNK = 120;

/** Die Spalten des Reiters „Bauteile". */
const COL_PARTS: Column[] = [
  { key: "displayName", label: "Bauteil", sort: "displayName" },
  { key: "size", label: "Maße", sort: "length", title: "Länge × Breite × Höhe in m" },
  { key: "storey", label: "Geschoss", sort: "storey" },
  { key: "count", label: "Anzahl", sort: "count", numeric: true, title: "Wie oft es genau dieses Bauteil gibt" },
];

/** Die Spalten des Reiters „Geometrie". */
const COL_GEOMETRY: Column[] = [
  { key: "displayName", label: "Bauteil", sort: "displayName" },
  { key: "length", label: "Länge", sort: "length", numeric: true },
  { key: "width", label: "Breite", sort: "width", numeric: true },
  { key: "height", label: "Höhe", sort: "height", numeric: true },
  { key: "area", label: "Fläche", sort: "area", numeric: true },
  { key: "volume", label: "Volumen", sort: "volume", numeric: true },
  { key: "count", label: "Anz.", sort: "count", numeric: true, title: "Wie oft es genau dieses Bauteil gibt" },
];

/** Der Punkt, der zeigt, woher ein Wert kommt. */
function evDot(v: Value, show = true): HTMLElement | null {
  if (!show) return null;
  const cls = `ev-${v.evidence}`;
  const title = v.evidence === "source" ? "aus der IFC-Datei gelesen"
    : v.evidence === "computed" ? "vom Core aus der Geometrie berechnet"
    : v.evidence === "inferred" ? "von uns zugeordnet – nicht aus der IFC-Datei" : "in der IFC-Datei nicht vorhanden";
  return h("i", { class: `evd ${cls}`, title, "aria-label": title });
}

/** Der Wert einer Zelle, mit Einheit und Belegpunkt. */
function cellValue(v: Value, format: (n: number) => string): HTMLElement {
  const box = h("span", { class: "v" });
  if (typeof v.value === "number") box.append(format(v.value));
  else if (v.value === null) box.append(h("span", { class: "muted" }, MISSING));
  else box.append(String(v.value));
  const dot = evDot(v, v.evidence !== "source");
  if (dot) box.append(dot);
  box.title = v.note ?? "";
  return box;
}

/** Der Vergleichswert einer Spalte. */
function sortValue(p: Part, key: SortKey): number | string {
  switch (key) {
    case "displayName": return p.displayName;
    case "type": return p.type;
    case "storey": return p.storeyLabel.label;
    case "model": return p.modelCode;
    case "material": return p.materialLabel.label;
    case "length": return typeof p.length.value === "number" ? p.length.value : -Infinity;
    case "width": return typeof p.width.value === "number" ? p.width.value : -Infinity;
    case "height": return typeof p.height.value === "number" ? p.height.value : -Infinity;
    case "area": return typeof p.area.value === "number" ? p.area.value : -Infinity;
    case "volume": return typeof p.volume.value === "number" ? p.volume.value : -Infinity;
    case "count": return 0;
  }
}
/** Die Bauteiltabelle in der rechten Panelspalte. */
export class PartsPanel {
  private readonly root: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly filtersEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private tab = TAB_PARTS;
  private sort: { key: SortKey; dir: 1 | -1 } = { key: "displayName", dir: 1 };
  private filters: Filters = { search: "", model: "", type: "", storey: "", material: "" };
  private catalogFilter: Set<string> | null = null;
  /** Die ausgewählten Bauteile (die eindeutigen Ids). Die Auswahl selbst führt die Seite. */
  private selected = new Set<string>();

  /** Wird aufgerufen, wenn in der Tabelle ein Bauteil angeklickt wird (Strg/Cmd: zur Auswahl dazu). */
  onPick: (id: string, additive: boolean) => void = () => {};
  /** Eine zusammengefasste Zeile wurde angeklickt: alle ihre Bauteile wählen. */
  onPickMany: (ids: string[], additive: boolean) => void = () => {};
  /** Welche Gruppen (Geschosse, Materialien) aufgeklappt sind. */
  private openGroups = new Set<string>();
  /** Wird aufgerufen, wenn die Kamera auf die Auswahl zoomen soll. */
  onFocus: () => void = () => {};
  /** Wird aufgerufen, wenn sich der Filter aendert (für die Sichtbarkeit im 3D). */
  onFilter: () => void = () => {};

  /** Die Ids der Bauteile, die der aktuelle Filter findet - für die Sichtbarkeit im 3D. */
  filteredIds(): string[] {
    return this.visible().map((p) => p.id);
  }

  /** Beschraenkt die Tabelle auf die Elemente des aktiven Katalogfilters. */
  setCatalogFilter(ids: string[] | null): void {
    this.catalogFilter = ids === null ? null : new Set(ids);
    this.render();
  }

  constructor(private readonly parts: Parts, container: HTMLElement) {
    this.root = h("div", { class: "parts-panel" });
    this.tabsEl = h("div", { class: "parts-tabs", role: "tablist", "aria-label": "Ansicht der Bauteile" });
    this.filtersEl = h("div", { class: "parts-filters" });
    this.bodyEl = h("div", { class: "parts-body" });
    this.root.append(this.tabsEl, this.filtersEl, this.bodyEl);
    container.replaceChildren(this.root);
    this.buildTabs();
    this.buildFilters();
    this.render();
  }

  /** Die Reiter über der Tabelle. */
  private buildTabs(): void {
    for (const name of TABS) {
      const b = h("button", {
        class: "parts-tab", type: "button", role: "tab",
        "aria-selected": name === this.tab ? "true" : "false",
      }, name);
      b.onclick = () => {
        if (this.tab === name) return;
        this.tab = name;
        for (const other of this.tabsEl.children) other.setAttribute("aria-selected", "false");
        b.setAttribute("aria-selected", "true");
        this.render();
      };
      this.tabsEl.append(b);
    }
  }

  /** Suche, Filter und Zurücksetzen. */
  private buildFilters(): void {
    const search = h("input", {
      class: "parts-search", type: "search", placeholder: "Suchen…",
      "aria-label": "Bauteile durchsuchen",
    }) as HTMLInputElement;
    search.oninput = () => {
      this.filters.search = search.value.trim().toLowerCase();
      this.render();
      this.onFilter();
    };
    const model = this.selectFilter(
      "Alle Modelle",
      this.parts.models.map((m) => ({ value: m.label, label: `${m.code} – ${m.file}` })),
      (v) => { this.filters.model = v; this.render(); this.onFilter(); },
    );
    const type = this.selectFilter(
      "Alle Typen",
      this.parts.types.map((t) => ({ value: t, label: t })),
      (v) => { this.filters.type = v; this.render(); this.onFilter(); },
    );
    const storey = this.selectFilter(
      "Alle Geschosse",
      this.parts.storeys.map((s) => ({ value: s, label: s })),
      (v) => { this.filters.storey = v; this.render(); this.onFilter(); },
    );
    const material = this.selectFilter(
      "Alle Materialien",
      this.parts.materials.map((s) => ({ value: s, label: s })),
      (v) => { this.filters.material = v; this.render(); this.onFilter(); },
    );
    const reset = h("button", { class: "parts-reset", type: "button", title: "Alle Filter zurücksetzen" },
      "Zurücksetzen");
    reset.onclick = () => this.resetFilters();
    this.filtersEl.append(search, model, type, storey, material, reset);
  }

  /** Ein Auswahlfeld mit einem Platzhalter an erster Stelle. */
  private selectFilter(
    placeholder: string,
    options: { value: string; label: string }[],
    onChange: (value: string) => void,
  ): HTMLSelectElement {
    const sel = h("select", { class: "parts-select", "aria-label": placeholder }) as HTMLSelectElement;
    sel.append(h("option", { value: "" }, placeholder));
    for (const o of options) sel.append(h("option", { value: o.value }, o.label));
    sel.onchange = () => onChange(sel.value);
    return sel;
  }

  /** Die Bauteile, die den Filtern entsprechen, sortiert. */
  private visible(): Part[] {
    const f = this.filters;
    const q = f.search;
    const list = this.parts.parts.filter((p) => {
      if (this.catalogFilter && !this.catalogFilter.has(p.id)) return false;
      if (f.model && p.model !== f.model) return false;
      if (f.type && p.type !== f.type) return false;
      if (f.storey && p.storeyLabel.label !== f.storey) return false;
      if (f.material && p.materialLabel.label !== f.material) return false;
      if (!q) return true;
      const hay = [
        p.displayName, p.fullName, p.type, p.name, p.objectType ?? "", p.typeName ?? "",
        p.globalId, p.reference ?? "", p.ifcClass, p.materialLabel.label, p.storeyLabel.label, p.modelCode,
      ].join(" ").toLowerCase();
      return hay.includes(q);
    });
    const { key, dir } = this.sort;
    return list.sort((a, b) => {
      const av = sortValue(a, key);
      const bv = sortValue(b, key);
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv), "de") * dir;
    });
  }

  /** Baut die Ansicht neu auf – mit erhaltenem Scrollstand. */
  private render(): void {
    const top = this.bodyEl.scrollTop;
    const list = this.visible();
    if (this.tab === TAB_PROPERTIES) this.renderDetails();
    else if (this.tab === TAB_MATERIAL) this.renderMaterials(list);
    else if (this.tab === TAB_STOREYS) this.renderStoreys(list);
    else if (this.tab === TAB_GEOMETRY) this.renderTable(list, COL_GEOMETRY);
    else this.renderTable(list, COL_PARTS);
    const notice = this.notice();
    if (notice) this.bodyEl.prepend(notice);
    this.bodyEl.scrollTop = top;
  }

  /** Die Übersichtstabelle (Bauteile und Geometrie) – gleiche Bauteile stehen in einer Zeile. */
  private renderTable(list: Part[], cols: Column[]): void {
    const groups = groupParts(list);
    if (this.sort.key === "count") {
      const dir = this.sort.dir;
      groups.sort((a, b) => (a.parts.length - b.parts.length) * dir
        || a.parts[0].displayName.localeCompare(b.parts[0].displayName, "de"));
    }
    // Ausgewaehlte Zeilen, die erst spaeter nachgeladen wuerden, stehen oben – so ist die Auswahl immer sichtbar.
    const isSel = (g: PartGroup): boolean => g.parts.some((p) => this.selected.has(p.id));
    const pinned = groups.filter((g, index) => index >= CHUNK && isSel(g));
    const rows = pinned.length ? [...pinned, ...groups.filter((g) => !pinned.includes(g))] : groups;
    const table = h("table", { class: "parts-table" });
    const head = h("tr");
    for (const c of cols) {
      const th = h("th", { class: `${c.numeric ? "num" : ""} col-${c.key}`, title: c.title ?? "" });
      th.append(c.label);
      const key = c.sort;
      if (key) {
        th.classList.add("sortable");
        if (this.sort.key === key) {
          th.classList.add("sorted");
          th.append(h("span", { class: "parts-arrow" }, this.sort.dir > 0 ? "▲" : "▼"));
        }
        th.onclick = () => {
          if (this.sort.key === key) this.sort = { key, dir: this.sort.dir > 0 ? -1 : 1 };
          else this.sort = { key, dir: key === "count" ? -1 : 1 };
          this.render();
        };
      }
      head.append(th);
    }
    table.append(h("thead", {}, head));
    const tbody = h("tbody");
    table.append(tbody);

    const text = list.length === this.parts.parts.length
      ? `${list.length} Bauteile in ${groups.length} Zeilen`
      : `${list.length} von ${this.parts.parts.length} Bauteilen in ${groups.length} Zeilen`;
    const caption = this.caption(text, this.unitsNote());
    if (!list.length) {
      tbody.append(h("tr", {}, h("td", { class: "parts-empty", colspan: cols.length },
        "Keine Bauteile in der Auswahl.")));
      this.bodyEl.replaceChildren(caption, table);
      return;
    }

    // Ordner nach Bauteiltyp (z. B. „Außenwand"): zugeklappt eine Zeile mit der Gesamtzahl, aufgeklappt die
    // verschiedenen Varianten mit ihrer Anzahl. Ein Ordner mit ausgewähltem Bauteil öffnet sich von selbst.
    const folders = new Map<string, PartGroup[]>();
    for (const g of rows) {
      const name = g.parts[0].type;
      const list2 = folders.get(name) ?? [];
      list2.push(g);
      folders.set(name, list2);
    }
    const searching = !!this.filters.search;
    const frag = document.createDocumentFragment();
    for (const [name, variants] of folders) {
      const key = `folder:${name}`;
      const total = variants.reduce((sum, g) => sum + g.parts.length, 0);
      const open = searching || this.openGroups.has(key);
      const head2 = h("tr", { class: `parts-folder${open ? " open" : ""}`, title: open ? "Zuklappen" : "Aufklappen" });
      const nameCell = h("td", { colspan: cols.length - 1 },
        h("span", { class: "parts-folder-arrow" }, "▸"),
        h("strong", {}, name),
        h("span", { class: "muted" }, variants.length > 1 ? ` · ${variants.length} Varianten` : ""));
      head2.append(nameCell, h("td", { class: "num" }, String(total)));
      head2.onclick = () => {
        if (open) this.openGroups.delete(key);
        else this.openGroups.add(key);
        this.render();
      };
      frag.append(head2);
      if (open) for (const g of variants) frag.append(this.row(g, cols));
    }
    tbody.append(frag);
    const all = this.parts.parts.length;
    caption.querySelector("span")!.textContent =
      `${list.length}${list.length !== all ? ` von ${all}` : ""} Bauteile in ${folders.size} Ordnern`;
    this.bodyEl.replaceChildren(caption, table);
  }

  /** Eine Zeile der Übersichtstabelle: ein Bauteil oder mehrere gleiche. */
  private row(g: PartGroup, cols: Column[]): HTMLElement {
    const p = g.parts[0];
    const n = g.parts.length;
    const tr = h("tr", { "data-part": p.id, title: n > 1 ? `${n} gleiche Bauteile – ein Klick wählt alle` : p.fullName });
    if (g.parts.some((x) => this.selected.has(x.id))) tr.classList.add("selected");
    for (const c of cols) {
      const td = h("td", { class: c.numeric ? "num" : "" });
      switch (c.key) {
        case "displayName":
          td.append(p.displayName);
          td.title = n > 1 ? `${n} × ${p.fullName}` : `${p.fullName}\nOriginal: ${p.name}`;
          break;
        case "type":
          td.append(p.type);
          td.title = `${p.type} – belegt durch ${basisLabel(p.naming.basis)}: ${p.naming.raw}`;
          break;
        case "storey": {
          const st = distinct(g.parts.map((x) => x.storeyLabel.short));
          td.append(st.length === 1 ? st[0] : `${st.length} Geschosse`);
          td.title = distinct(g.parts.map((x) => x.storeyLabel.label)).join("\n");
          break;
        }
        case "model": {
          const m = distinct(g.parts.map((x) => x.modelCode));
          td.append(m.join(" + "));
          td.title = distinct(g.parts.map((x) => x.modelFile)).join("\n");
          break;
        }
        case "count": td.append(String(n)); break;
        case "size": td.append(sizeText(p) || MISSING); td.title = sizeText(p); break;
        case "length": td.append(cellValue(p.length, fmtLength)); break;
        case "width": td.append(cellValue(p.width, fmtLength)); break;
        case "height": td.append(cellValue(p.height, fmtLength)); break;
        case "area": td.append(cellValue(p.area, fmtArea)); break;
        case "volume": td.append(cellValue(p.volume, fmtVolume)); break;
      }
      tr.append(td);
    }
    tr.onclick = (ev) => this.chooseGroup(g, ev.ctrlKey || ev.metaKey);
    return tr;
  }

  /** Wählt alle Bauteile einer Zeile (bei einem einzelnen wie bisher). */
  private chooseGroup(g: PartGroup, additive: boolean): void {
    if (g.parts.length === 1) this.choose(g.parts[0].id, additive);
    else this.onPickMany(g.parts.map((x) => x.id), additive);
  }

  /** Eine einklappbare Gruppe (Geschoss oder Material); merkt sich, was aufgeklappt ist. */
  private foldGroup(key: string, summary: HTMLElement[], body: () => HTMLElement[]): HTMLElement {
    const box = h("details", { class: "parts-group" }) as HTMLDetailsElement;
    const fill = (): void => {
      if (box.dataset.filled) return;
      box.dataset.filled = "1";
      box.append(...body());
    };
    box.open = this.openGroups.has(key);
    if (box.open) fill();
    box.ontoggle = () => {
      if (box.open) { this.openGroups.add(key); fill(); } else this.openGroups.delete(key);
    };
    box.append(h("summary", {}, ...summary));
    return box;
  }

  /** Die Bauteile einer Gruppe als kurze Liste, gleiche zusammengefasst mit Anzahl. */
  private groupList(parts: Part[]): HTMLElement {
    const ul = h("ul", { class: "parts-group-list" });
    const sorted = [...parts].sort((a, b) => a.displayName.localeCompare(b.displayName, "de"));
    for (const g of groupParts(sorted)) {
      const p = g.parts[0];
      const n = g.parts.length;
      const size = sizeText(p);
      const li = h("li", { "data-part": p.id, title: n > 1 ? `${n} gleiche Bauteile${size ? ` (${size})` : ""} – ein Klick wählt alle` : `${p.fullName}${size ? ` (${size})` : ""}` },
        h("span", { class: "parts-group-item" }, p.displayName),
        h("span", { class: "muted" }, size),
        h("span", { class: "parts-count" }, n > 1 ? `${n}×` : ""));
      if (g.parts.some((x) => this.selected.has(x.id))) li.classList.add("selected");
      li.onclick = (ev) => this.chooseGroup(g, ev.ctrlKey || ev.metaKey);
      ul.append(li);
    }
    return ul;
  }

  /** Die Zeile über der Tabelle: was gerade steht, und in welchen Einheiten. */
  private caption(text: string, note: string): HTMLElement {
    const cap = h("div", { class: "parts-caption" },
      h("span", {}, text),
      h("span", { class: "muted", title: note }, note));
    if (this.selected.size) {
      const zoom = h("button", { class: "parts-zoom", type: "button", title: "Die Kamera auf die Auswahl richten" },
        "Zoomen");
      zoom.onclick = () => this.onFocus();
      cap.append(zoom);
    }
    return cap;
  }

  /**
   * Der Hinweis über der Tabelle: die Auswahl ist da, aber vom Filter verborgen. Dann ist das
   * Bauteil zwar im 3D-Viewer markiert, in der Liste aber nicht zu sehen – der Hinweis bietet an,
   * die Filter zurückzusetzen.
   */
  private notice(): HTMLElement | null {
    if (!this.selected.size) return null;
    if (this.visible().some((p) => this.selected.has(p.id))) return null;
    const bar = h("div", { class: "parts-notice" },
      h("span", {}, "Die Auswahl ist vom Filter verborgen."),
      h("button", { class: "parts-notice-btn", type: "button" }, "Filter zurücksetzen"));
    const btn = bar.querySelector("button");
    if (btn) btn.onclick = () => this.resetFilters();
    return bar;
  }

  /** Setzt alle Filter zurück. */
  private resetFilters(): void {
    this.filters = { search: "", model: "", type: "", storey: "", material: "" };
    for (const el of this.filtersEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")) {
      el.value = "";
    }
    this.render();
    this.onFilter();
  }

  /** Der Hinweis auf der rechten Seite der Kopfzeile. */
  private unitsNote(): string {
    return this.tab === TAB_GEOMETRY
      ? "Länge, Breite und Höhe in m · Fläche in m² · Volumen in m³"
      : `${this.parts.models.length} Modelle`;
  }
  /** Der Reiter „Materialien": je Material eine einklappbare Gruppe mit den Bauteilen daraus. */
  private renderMaterials(list: Part[]): void {
    interface Mat { key: string; label: string; assigned: boolean; parts: Part[]; volume: number; hasVolume: boolean }
    const mats = new Map<string, Mat>();
    for (const p of list) {
      const has = Boolean(p.material || p.materialAssigned);
      const key = !has ? "ohne" : p.materialAssigned ? `zug:${p.materialAssigned.material}` : p.materialLabel.raw;
      let m = mats.get(key);
      if (!m) {
        m = { key, label: has ? p.materialLabel.label : "Ohne Material", assigned: Boolean(p.materialAssigned),
          parts: [], volume: 0, hasVolume: false };
        mats.set(key, m);
      }
      m.parts.push(p);
      if (typeof p.volume.value === "number") { m.volume += p.volume.value; m.hasVolume = true; }
    }
    const rows = [...mats.values()].sort((a, b) =>
      Number(a.key === "ohne") - Number(b.key === "ohne") || b.parts.length - a.parts.length
      || a.label.localeCompare(b.label, "de"));
    const wrap = h("div", { class: "parts-groups" });
    for (const m of rows) {
      const summary = [
        h("span", { class: "parts-group-name", title: m.label }, m.label),
      ];
      if (m.assigned) summary.push(evDot({ value: m.label, evidence: "inferred" }) ?? h("span"));
      summary.push(
        h("span", { class: "muted", title: "Volumen zusammen" }, m.hasVolume ? fmtVolume(m.volume) : ""),
        h("span", { class: "chip" }, `${m.parts.length} Bauteile`));
      wrap.append(this.foldGroup(`mat:${m.key}`, summary, () => {
        const out: HTMLElement[] = [];
        const p = m.parts.find((x) => x.layers.length);
        if (p) {
          const layers = p.layers.map((l) => l.thickness === null ? l.label : `${l.label} ${fmtThickness(l.thickness)}`);
          out.push(h("p", { class: "parts-group-note" }, `Schichten: ${layers.join(" · ")}`));
        }
        out.push(this.groupList(m.parts));
        return out;
      }));
    }
    if (!rows.length) wrap.append(h("p", { class: "parts-empty" }, "Keine Materialien in der Auswahl."));
    const count = rows.filter((m) => m.key !== "ohne").length;
    this.bodyEl.replaceChildren(this.caption(`${count} Materialien`, "aufklappen zeigt die Bauteile"), wrap);
  }

  /** Der Reiter „Geschosse": die Bauteile nach Gebäude und Geschoss gruppiert. */
  private renderStoreys(list: Part[]): void {
    interface Storey {
      building: string;
      name: string;
      raw: string;
      translated: boolean;
      elevation: number | null;
      parts: Part[];
      models: Set<string>;
    }
    const storeys = new Map<string, Storey>();
    for (const p of list) {
      // Der Geschossschlüssel ist in jedem Modell desselben Gebäudes derselbe, so landen die
      // Geschosse beider Modelle in derselben Gruppe.
      const key = `${p.building ?? ""} ${p.storeyKey ?? p.storeyLabel.label}`;
      let s = storeys.get(key);
      if (!s) {
        s = {
          building: p.building ?? "Gebäude", name: p.storeyLabel.label, raw: p.storey ?? "",
          translated: p.storeyLabel.translated,
          elevation: p.storeyElevation, parts: [], models: new Set(),
        };
        storeys.set(key, s);
      }
      s.parts.push(p);
      s.models.add(p.modelCode);
    }
    const groups = [...storeys.values()].sort((a, b) =>
      a.building.localeCompare(b.building, "de") || (a.elevation ?? 0) - (b.elevation ?? 0));
    const wrap = h("div", { class: "parts-groups" });
    for (const s of groups) {
      const summary = [
        h("span", {
          class: "parts-group-name",
          title: s.raw ? `Original: ${s.raw}${s.translated ? "" : " – das Kürzel ließ sich nicht übersetzen"}` : s.name,
        }, s.name),
        h("span", { class: "muted" }, s.elevation === null ? "" : fmtElevation(s.elevation)),
        h("span", { class: "chip" }, `${s.parts.length} Bauteile`),
      ];
      wrap.append(this.foldGroup(`st:${s.building}|${s.name}`, summary, () => [this.groupList(s.parts)]));
    }
    if (!groups.length) wrap.append(h("p", { class: "parts-empty" }, "Keine Geschosse in der Auswahl."));
    this.bodyEl.replaceChildren(this.caption(`${groups.length} Geschosse`, "aufklappen zeigt die Bauteile"), wrap);
  }

  /** Der Reiter „Eigenschaften": die Details zum gewählten Bauteil. */
  private renderDetails(): void {
    const first = [...this.selected][0];
    const p = first ? this.parts.get(first) : undefined;
    if (!p) {
      this.bodyEl.replaceChildren(
        this.caption("Eigenschaften", this.unitsNote()),
        h("p", { class: "parts-empty" },
          "Kein Bauteil gewählt. Ein Klick in der Übersicht zeigt hier seine Eigenschaften."));
      return;
    }
    const wrap = h("div", { class: "parts-detail" });
    const more = this.selected.size > 1 ? ` (+${this.selected.size - 1} weitere gewählt)` : "";
    wrap.append(h("div", { class: "parts-detail-head" },
      h("strong", { title: `Original: ${p.name}` }, p.displayName),
      h("span", { class: "muted" }, `${p.storeyLabel.short} · ${p.modelCode}${more}`)));

    // 2. Geometrie
    wrap.append(this.section("Geometrie", [
      ["Länge", fmtLength(p.length.value as number | null), p.length.evidence],
      ["Breite", fmtLength(p.width.value as number | null), p.width.evidence],
      ["Höhe", fmtLength(p.height.value as number | null), p.height.evidence],
      ["Fläche", fmtArea(p.area.value as number | null), p.area.evidence],
      ["Volumen", fmtVolume(p.volume.value as number | null), p.volume.evidence],
    ]));

    // 3. Material
    const matRows: [string, string, Evidence][] = [
      ["Material", p.materialAssigned ? `${p.materialLabel.label} (von uns zugeordnet)` : p.materialLabel.label,
        p.material ? "source" : p.materialAssigned ? "inferred" : "unknown"],
    ];
    if (p.layers.length) matRows.push(["Gesamtdicke", fmtThickness(p.thickness), p.thickness !== null ? "source" : "unknown"]);
    for (const l of p.layers) {
      matRows.push([`Schicht: ${l.label}`, fmtThickness(l.thickness), l.thickness !== null ? "source" : "unknown"]);
    }
    wrap.append(this.section("Material", matRows));

    // 4. Weitere Eigenschaften
    const other: [string, string, Evidence][] = [
      ["Tragende Funktion", yesNo(p.loadBearing.value === null ? null : Boolean(p.loadBearing.value)), p.loadBearing.evidence],
      ["Außen- oder Innenbauteil", yesNo(p.isExternal.value === null ? null : Boolean(p.isExternal.value)), p.isExternal.evidence],
      ["Feuerwiderstand", p.fireRating.value === null ? MISSING : String(p.fireRating.value), p.fireRating.evidence],
      ["Wärmedurchgangskoeffizient", p.thermalTransmittance.value === null
        ? MISSING : `${fmtNumber(Number(p.thermalTransmittance.value), 2)} W/m²K`, p.thermalTransmittance.evidence],
    ];
    const known = new Set(["LoadBearing", "IsExternal", "FireRating", "ThermalTransmittance", "Reference"]);
    const rest = p.psets.filter((x) => !known.has(x.name));
    wrap.append(this.section("Weitere Eigenschaften", other));
    if (rest.length) {
      const byPset = new Map<string, { name: string; value: string }[]>();
      for (const x of rest) {
        const list3 = byPset.get(x.pset) ?? [];
        list3.push(x);
        byPset.set(x.pset, list3);
      }
      for (const [pset, props] of byPset) {
        wrap.append(this.section(psetLabel(pset), props.map((x) =>
          [propertyLabel(x.name), x.value, "source"] as [string, string, Evidence])));
      }
    }

    // 5. Die Angaben aus der IFC-Datei, für wer es genau wissen will (zugeklappt)
    wrap.append(this.section("IFC-Angaben", [
      ["Ursprünglicher Name", p.name || MISSING, "source"],
      ["IFC-Klasse", p.ifcClass, "source"],
      ["PredefinedType", p.predefinedType ?? MISSING, "source"],
      ["GlobalId", p.globalId, "source"],
      ["Datei", p.modelFile, "source"],
      ["Planbezug", p.reference ?? MISSING, "source"],
      ...p.naming.sources.map((x) => [`Name aus ${x.label}`, x.value, "source"] as [string, string, Evidence]),
    ]));
    this.bodyEl.replaceChildren(wrap);
  }

  /** Ein Abschnitt der Detailansicht, ein- und ausklappbar; fehlende Werte nur als kurze Sammelzeile. */
  private section(title: string, rows: [string, string, Evidence][]): HTMLElement {
    const dl = h("dl", { class: "facts" });
    const missing: string[] = [];
    for (const [k, v, evidence] of rows) {
      if (v === MISSING) { missing.push(k); continue; }
      const dot = evDot({ value: v, evidence }, true);
      dl.append(h("dt", {}, k), h("dd", {}, v, dot ?? ""));
    }
    // Ein Abschnitt ganz ohne Werte bleibt weg – er wäre nur Text ohne Inhalt.
    if (!dl.children.length && title !== "Geometrie") return h("span", { hidden: "" });
    const box = h("details", { class: "parts-detail-section" }) as HTMLDetailsElement;
    box.open = title === "Geometrie" || title === "Material";
    box.append(h("summary", {}, title), dl);
    if (missing.length) box.append(h("p", { class: "info-missing" }, `Nicht vorhanden: ${missing.join(", ")}`));
    return box;
  }

  /** Ein Bauteil wurde angeklickt: die Seite entscheidet, was das für die Auswahl bedeutet. */
  private choose(id: string, additive: boolean): void {
    this.onPick(id, additive);
  }

  /** Setzt die Auswahl (von der Seite aus) und markiert die Zeilen. */
  setSelection(ids: string[]): void {
    this.selected = new Set(ids);
    // Die Ordner der gewählten Bauteile gehen auf, damit die Auswahl in der Tabelle zu sehen ist.
    for (const id of ids) {
      const part = this.parts.get(id);
      if (part) this.openGroups.add(`folder:${part.type}`);
    }
    this.render();
    this.bodyEl.querySelector<HTMLElement>(".selected[data-part]")?.scrollIntoView({ block: "nearest" });
  }
}
