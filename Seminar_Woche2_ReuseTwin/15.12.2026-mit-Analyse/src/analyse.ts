// Reiter Analyse (15.12.2026): wertet einen Entwurf gegen das Bauteillager aus – entweder eine in Rhino 8 entworfene
// .3dm-Datei oder den aktuellen Studio-Entwurf (Freies Platzieren oder Geführter Entwurf, beide aus dem Browserspeicher).
// Die Auswertung (Kennzahlen, Übersicht je Typ, Listen) lässt sich über den Druckdialog als A4-PDF speichern.
// Studio, Inventar und IFC-Import bleiben unverändert; hier wird nur gelesen.
import { api, serverUp } from "./api";
import { h, toast } from "./dom";
import { showOffline } from "./offline";
import { Parts, unitsOf } from "./parts";
import { partId } from "./selection";
import { readStudioDesign } from "./studio-design";
import { readAnchorRecords } from "./anchor-data";
import { sizeText } from "./part-groups";
import { analyse, type Analysis, type DesignObject, type StockItem } from "./analyse-core";

/** Gleicher Schlüssel wie in src/guided-design.ts (GUIDED_SELECTION_KEY). */
const GUIDED_SELECTION_KEY = "reuseTwin.guidedDesign.selection.v1";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const report = $("report");
const printButton = $<HTMLButtonElement>("print");
const upload = $<HTMLInputElement>("upload");

const nf = (digits: number) => new Intl.NumberFormat("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (part: number, whole: number) => whole ? `${Math.round(part / whole * 100)} %` : "–";
const m3 = (v: number) => `${nf(1).format(v)} m³`;
const dims = (size: [number, number, number] | null | undefined) =>
  size ? size.map((v) => nf(2).format(v)).join(" × ") + " m" : "–";

function setStatus(text: string, error = false): void {
  const s = $("status");
  s.textContent = text;
  s.classList.toggle("error", error);
}

async function loadParts(): Promise<Parts | null> {
  if (!(await serverUp())) return showOffline(), null;
  const models = (await api.models()).filter((m) => m.has_glb);
  const parts = new Parts();
  for (const m of models) {
    setStatus(`${m.file ?? m.label} wird gelesen …`);
    const [summary, data] = await Promise.all([api.summary(m.label), api.model(m.label)]);
    parts.add(m.label, m.file ?? m.label, summary.source.schema_identifier ?? "?", unitsOf(data.units), data);
  }
  return parts;
}

// --- Quellen -----------------------------------------------------------------------------------

function freeDesignObjects(parts: Parts): DesignObject[] {
  const design = readStudioDesign();
  const objects: DesignObject[] = design.placements.map((p) => {
    const part = parts.get(p.partId);
    return { id: part ? part.globalId : p.partId, layer: "Freies Platzieren", name: part?.name ?? p.partId };
  });
  const anchors = new Map(readAnchorRecords().map((record) => [record.anchorId, record]));
  for (const placed of design.anchors) {
    const record = anchors.get(placed.anchorId);
    const part = record ? parts.get(partId(record.root.model, record.root.key)) : undefined;
    objects.push({
      id: part?.globalId ?? record?.root.globalId ?? "",
      layer: "Freies Platzieren · Anker",
      name: part?.name ?? `Anker ${placed.anchorId.slice(0, 8)}`,
    });
  }
  return objects;
}

function guidedDesignObjects(parts: Parts): { objects: DesignObject[]; savedAt: string | null } {
  const raw = window.localStorage.getItem(GUIDED_SELECTION_KEY);
  if (!raw) return { objects: [], savedAt: null };
  const data = JSON.parse(raw) as { savedAt?: string; steps?: { titel: string; option: string; bauteile: string[] }[] };
  const objects: DesignObject[] = [];
  for (const step of data.steps ?? []) {
    for (const id of step.bauteile ?? []) {
      const part = parts.get(id);
      objects.push({ id: part ? part.globalId : id, layer: `${step.titel}: ${step.option}`, name: part?.name ?? id });
    }
  }
  return { objects, savedAt: data.savedAt ?? null };
}

// --- Darstellung ---------------------------------------------------------------------------------

function kpi(value: string, label: string): HTMLElement {
  return h("div", { class: "analyse-kpi" }, h("strong", {}, value), h("span", {}, label));
}

function bar(fraction: number): HTMLElement {
  const width = Math.max(0, Math.min(1, fraction)) * 100;
  return h("span", { class: "analyse-bar" }, h("i", { style: `width:${width.toFixed(1)}%` }));
}

function table(head: string[], rows: (string | Node)[][], cls = ""): HTMLElement {
  return h("table", { class: `analyse-table ${cls}` },
    h("thead", {}, h("tr", {}, ...head.map((cell) => h("th", {}, cell)))),
    h("tbody", {}, ...rows.map((row) => h("tr", {}, ...row.map((cell) => h("td", {}, cell))))));
}

function partRow(item: StockItem, extra: (string | Node)[]): (string | Node)[] {
  const p = item.part;
  return [p.name || p.displayName, h("code", {}, p.globalId), p.materialLabel.label || "–",
    sizeText(p) || "–", p.modelCode, ...extra];
}

function groupByType<T extends StockItem>(items: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    if (!groups.has(item.type)) groups.set(item.type, []);
    groups.get(item.type)!.push(item);
  }
  return groups;
}

function render(result: Analysis, title: string, source: string, ignored = 0): void {
  const date = new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
  const typeRows = result.types.map((row) => [
    row.type, String(row.used), String(row.stock), bar(row.used / row.stock), pct(row.used, row.stock),
  ]);
  typeRows.push(["Gesamt", String(result.usedCount), String(result.stockCount),
    bar(result.usedCount / result.stockCount), pct(result.usedCount, result.stockCount)]);

  const usedSections = [...groupByType(result.used).entries()].map(([type, items]) => {
    const row = result.types.find((t) => t.type === type)!;
    const pieces = items.reduce((sum, item) => sum + item.pieces, 0);
    return h("section", { class: "analyse-type" },
      h("h3", {}, type, h("span", {}, ` ${row.used} von ${row.stock} verwendet · ${pieces} Stücke im Entwurf`)),
      table(["Bauteil", "GlobalId", "Material", "Lagermaß", "Modell", "Stücke", "Ebene"],
        items.map((item) => partRow(item, [String(item.pieces), item.layers.join(", ")]))));
  });

  const newSection = result.newCount
    ? h("section", { class: "analyse-block" },
      h("h2", {}, `Neue Teile (${result.newCount})`),
      h("p", { class: "analyse-note" }, "Objekte ohne GlobalId aus dem Lager, gruppiert nach Ebene."),
      ...result.newGroups.map((group) => h("section", { class: "analyse-type" },
        h("h3", {}, group.layer, h("span", {}, ` ${group.objects.length} Objekte`)),
        table(["Name", "Außenmaß (Bounding Box)"],
          group.objects.map((o) => [o.name || "(ohne Name)", dims(o.size)])))))
    : h("section", { class: "analyse-block" }, h("h2", {}, "Neue Teile"),
      h("p", { class: "analyse-note" }, "Keine. Alle Körper im Entwurf stammen aus dem Bauteillager."));

  const unusedGroups = [...groupByType(result.unused).entries()];
  const unused = h("details", { class: "analyse-block analyse-unused" },
    h("summary", {}, h("h2", {}, `Nicht verwendete Lagerteile (${result.unused.length})`)),
    ...unusedGroups.map(([type, items]) => h("section", { class: "analyse-type" },
      h("h3", {}, type, h("span", {}, ` ${items.length}`)),
      table(["Bauteil", "GlobalId", "Material", "Lagermaß", "Modell"], items.map((item) => partRow(item, []))))));

  const notes: string[] = [
    "Zerschnittene oder kopierte Bauteile mit derselben GlobalId zählen als ein Lagerbauteil.",
    "Lager = alle Bauteile mit 3D-Geometrie aus den importierten IFC-Modellen, ohne Öffnungen; jede GlobalId zählt einmal"
      + (result.duplicateStockIds ? ` (${result.duplicateStockIds} doppelte IDs nur einmal gezählt).` : "."),
    "Volumen: berechnetes Volumen aus dem Import, sonst Länge × Breite × Höhe (nur bis 5 m³)"
      + (result.noVolume ? `; ${result.noVolume} Lagerteile ohne bekanntes Volumen zählen dort nicht mit.` : "."),
  ];
  if (ignored) notes.push(`${ignored} Objekte ohne Körper (Texte, Kurven, Punkte) wurden nicht gezählt.`);

  report.replaceChildren(
    h("header", { class: "analyse-head" },
      h("span", { class: "analyse-eyebrow" }, "Reuse Twin · Bauteilliste"),
      h("h1", {}, title),
      h("p", {}, `${source} · Stand ${date}`)),
    h("div", { class: "analyse-kpis" },
      kpi(`${result.usedCount} / ${result.stockCount}`, "Lagerbauteile verwendet"),
      kpi(pct(result.usedCount, result.stockCount), "Anteil nach Stückzahl"),
      kpi(pct(result.usedVolume, result.stockVolume), `Anteil nach Volumen (${m3(result.usedVolume)} von ${m3(result.stockVolume)})`),
      kpi(String(result.newCount), "Neue Teile im Entwurf")),
    h("section", { class: "analyse-block" },
      h("h2", {}, "Übersicht je Bauteiltyp"),
      table(["Bauteiltyp", "verwendet", "im Lager", "", "Anteil"], typeRows, "analyse-overview"),
      h("ul", { class: "analyse-note" }, ...notes.map((n) => h("li", {}, n)))),
    newSection,
    h("section", { class: "analyse-block analyse-break" },
      h("h2", {}, "Verbaute Bauteile nach Typ"),
      ...(usedSections.length ? usedSections : [h("p", { class: "analyse-note" }, "Keine Lagerbauteile im Entwurf erkannt.")])),
    unused,
  );
  printButton.disabled = false;
  document.title = `${title} · Analyse · Reuse Twin`;
}

// --- Ablauf --------------------------------------------------------------------------------------

const partsReady = loadParts().then((parts) => {
  if (parts) setStatus(`Bauteillager bereit: ${parts.parts.filter((p) => p.hasGeometry).length} Bauteile mit Geometrie aus ${parts.models.length} Modellen.`);
  return parts;
}).catch((error: unknown) => {
  setStatus(`Das Bauteillager konnte nicht geladen werden: ${(error as Error).message}`, true);
  return null;
});

report.replaceChildren(h("p", { class: "analyse-empty" },
  "Lade einen Rhino-Entwurf hoch oder wähle den aktuellen Studio-Entwurf, um die Auswertung zu sehen."));

$("upload-button").onclick = () => upload.click();
upload.onchange = async () => {
  const file = upload.files?.[0];
  upload.value = "";
  if (!file) return;
  const parts = await partsReady;
  if (!parts) return;
  try {
    setStatus(`${file.name} wird gelesen …`);
    const { readRhinoDesign } = await import("./rhino-import");
    const design = await readRhinoDesign(new Uint8Array(await file.arrayBuffer()));
    const result = analyse(parts.parts, design.objects);
    render(result, file.name.replace(/\.3dm$/i, ""), `Rhino-Entwurf ${file.name} · ${design.objects.length} Körper`, design.ignored);
    setStatus(`${file.name}: ${result.usedCount} Lagerbauteile erkannt, ${result.newCount} neue Teile.`);
  } catch (error) {
    setStatus(`${file.name} konnte nicht ausgewertet werden: ${(error as Error).message}`, true);
    toast("Die Datei konnte nicht ausgewertet werden.", true);
  }
};

$("from-free").onclick = async () => {
  const parts = await partsReady;
  if (!parts) return;
  const objects = freeDesignObjects(parts);
  if (!objects.length) return toast("Im Studio ist noch nichts frei platziert.", true);
  const result = analyse(parts.parts, objects);
  render(result, "Studio-Entwurf (Freies Platzieren)", `${objects.length} platzierte Bauteile und Anker aus dem Studio`);
  setStatus(`Studio-Entwurf: ${result.usedCount} Lagerbauteile.`);
};

$("from-guided").onclick = async () => {
  const parts = await partsReady;
  if (!parts) return;
  let guided: ReturnType<typeof guidedDesignObjects>;
  try {
    guided = guidedDesignObjects(parts);
  } catch {
    return toast("Der geführte Entwurf konnte nicht gelesen werden.", true);
  }
  if (!guided.objects.length) {
    return toast(guided.savedAt
      ? "Im geführten Entwurf sind noch keine Bauteile gewählt."
      : "Kein geführter Entwurf gefunden. Öffne einmal das Studio und wähle Optionen.", true);
  }
  const result = analyse(parts.parts, guided.objects);
  render(result, "Studio-Entwurf (Geführter Entwurf)", `${guided.objects.length} gewählte Bauteile aus dem Studio`);
  setStatus(`Geführter Entwurf: ${result.usedCount} Lagerbauteile.`);
};

printButton.onclick = () => window.print();
