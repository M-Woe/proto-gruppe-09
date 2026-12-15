// Analyse (15.12.2026): gleicht einen Entwurf mit dem Bauteillager ab. Reine Rechnung ohne Oberfläche,
// damit sie für die hochgeladene Rhino-Datei und für den Studio-Entwurf gleich funktioniert.
// Regeln: Das Lager sind alle Bauteile mit 3D-Geometrie aus allen geladenen Modellen (ohne Öffnungen/Aussparungen),
// jede GlobalId zählt nur einmal.
// Mehrere Entwurfsobjekte mit derselben GlobalId (zerschnittene Teile) zählen als EIN Lagerbauteil.
// Objekte ohne bekannte GlobalId zählen als „neu“.
import type { Part } from "./parts";

/** Ein Objekt des Entwurfs: entweder mit GlobalId oder ein neues Teil. */
export interface DesignObject {
  /** GlobalId (oder IFC-Key) aus dem Entwurf; leer, wenn das Objekt keine trägt. */
  id: string;
  /** Wo das Objekt im Entwurf liegt: Rhino-Ebene oder Studio-Schritt. */
  layer: string;
  /** Der Objektname im Entwurf (für neue Teile). */
  name: string;
  /** Außenmaße in Metern (Bounding Box), falls bekannt. */
  size?: [number, number, number] | null;
}

export interface StockItem {
  part: Part;
  type: string;
  volume: number | null;
}

export interface UsedItem extends StockItem {
  pieces: number;
  layers: string[];
}

export interface TypeRow {
  type: string;
  used: number;
  stock: number;
  usedVolume: number;
  stockVolume: number;
}

export interface NewGroup {
  layer: string;
  objects: DesignObject[];
}

export interface Analysis {
  stockCount: number;
  stockVolume: number;
  usedCount: number;
  usedVolume: number;
  pieces: number;
  types: TypeRow[];
  used: UsedItem[];
  unused: StockItem[];
  newGroups: NewGroup[];
  newCount: number;
  /** IDs, die im Entwurf stehen, aber nicht im Lager zu finden sind (zählen auch als neu). */
  unknownIds: string[];
  /** Lagerteile ohne bekanntes Volumen (zählen beim Volumenanteil nicht mit). */
  noVolume: number;
  /** Doppelte GlobalIds im Lager, die nur einmal gezählt wurden. */
  duplicateStockIds: number;
}

/** Größer als das ist ein Hüllquader kein Bauteil mehr, sondern eine Gruppe (z. B. eine Möbellandschaft). */
const MAX_BOX_VOLUME = 5;

/** Volumen in m³: berechnetes Volumen aus dem Import, sonst Länge × Breite × Höhe (nur bis 5 m³), sonst unbekannt. */
export function partVolume(part: Part): number | null {
  if (typeof part.volume.value === "number" && part.volume.value > 0) return part.volume.value;
  const l = part.length.value, w = part.width.value, hgt = part.height.value;
  if (typeof l === "number" && typeof w === "number" && typeof hgt === "number" && l * w * hgt <= MAX_BOX_VOLUME) {
    return l * w * hgt;
  }
  return null;
}

/** Aussparungen und Räume sind keine Bauteile, die man wiederverwenden kann. */
const NOT_PARTS = new Set(["IfcOpeningElement", "IfcSpace", "IfcVirtualElement", "IfcAnnotation"]);

/** Das Bauteillager: Teile mit Geometrie, je GlobalId einmal. */
export function buildStock(parts: Part[]): { items: Map<string, StockItem>; byKey: Map<string, string>; duplicates: number } {
  const items = new Map<string, StockItem>();
  const byKey = new Map<string, string>();
  let duplicates = 0;
  for (const part of parts) {
    if (!part.hasGeometry || NOT_PARTS.has(part.ifcClass)) continue;
    const gid = part.globalId || part.key;
    if (items.has(gid)) {
      duplicates++;
      continue;
    }
    items.set(gid, { part, type: part.type || "Sonstiges", volume: partVolume(part) });
    byKey.set(part.key, gid);
    byKey.set(part.id, gid);
  }
  return { items, byKey, duplicates };
}

export function analyse(parts: Part[], objects: DesignObject[]): Analysis {
  const stock = buildStock(parts);
  const used = new Map<string, UsedItem>();
  const newObjects: DesignObject[] = [];
  const unknown = new Set<string>();

  for (const object of objects) {
    const raw = object.id.trim();
    const gid = raw ? (stock.items.has(raw) ? raw : stock.byKey.get(raw)) : undefined;
    if (!gid) {
      if (raw) unknown.add(raw);
      newObjects.push(object);
      continue;
    }
    let entry = used.get(gid);
    if (!entry) {
      entry = { ...stock.items.get(gid)!, pieces: 0, layers: [] };
      used.set(gid, entry);
    }
    entry.pieces++;
    if (object.layer && !entry.layers.includes(object.layer)) entry.layers.push(object.layer);
  }

  const rows = new Map<string, TypeRow>();
  let stockVolume = 0;
  for (const item of stock.items.values()) {
    let row = rows.get(item.type);
    if (!row) rows.set(item.type, row = { type: item.type, used: 0, stock: 0, usedVolume: 0, stockVolume: 0 });
    row.stock++;
    row.stockVolume += item.volume ?? 0;
    stockVolume += item.volume ?? 0;
  }
  let usedVolume = 0;
  let pieces = 0;
  for (const item of used.values()) {
    const row = rows.get(item.type)!;
    row.used++;
    row.usedVolume += item.volume ?? 0;
    usedVolume += item.volume ?? 0;
    pieces += item.pieces;
  }

  const groups = new Map<string, DesignObject[]>();
  for (const object of newObjects) {
    const layer = object.layer || "(ohne Ebene)";
    if (!groups.has(layer)) groups.set(layer, []);
    groups.get(layer)!.push(object);
  }

  const byName = (a: StockItem, b: StockItem) =>
    a.type.localeCompare(b.type, "de") || (a.part.name || "").localeCompare(b.part.name || "", "de")
    || a.part.globalId.localeCompare(b.part.globalId);

  return {
    stockCount: stock.items.size,
    stockVolume,
    usedCount: used.size,
    usedVolume,
    pieces,
    types: [...rows.values()].sort((a, b) => b.used / b.stock - a.used / a.stock || b.used - a.used
      || a.type.localeCompare(b.type, "de")),
    used: [...used.values()].sort(byName),
    unused: [...stock.items.entries()].filter(([gid]) => !used.has(gid)).map(([, item]) => item).sort(byName),
    newGroups: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "de"))
      .map(([layer, list]) => ({ layer, objects: list })),
    newCount: newObjects.length,
    unknownIds: [...unknown],
    duplicateStockIds: stock.duplicates,
    noVolume: [...stock.items.values()].filter((item) => item.volume === null).length,
  };
}
