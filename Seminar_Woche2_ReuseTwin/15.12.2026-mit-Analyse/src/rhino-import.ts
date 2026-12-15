// Analyse: liest eine in Rhino 8 entworfene .3dm-Datei im Browser (rhino3dm, erst beim Upload geladen) und macht aus
// jedem Körper ein Entwurfsobjekt mit GlobalId, Ebene, Name und Außenmaßen. Die GlobalId kommt aus dem User Text
// „GlobalId“ (Pavillon-Skripte) oder „ID“ (Export aus dem Studio), sonst aus dem Objektnamen.
import rhino3dm from "rhino3dm";
import wasmUrl from "rhino3dm/rhino3dm.wasm?url";
import type { DesignObject } from "./analyse-core";

export interface RhinoDesign {
  objects: DesignObject[];
  /** Objekte, die keine Körper sind (Texte, Kurven, Punkte …) und darum nicht gezählt werden. */
  ignored: number;
}

const SOLIDS = new Set([16, 32, 4096, 262144, 1073741824, 8]); // Brep, Mesh, Block, SubD, Extrusion, Fläche

type Loose = Record<string, unknown>;

function enumValue(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (value && typeof value === "object" && typeof (value as Loose).value === "number") return (value as Loose).value as number;
  return null;
}

function coord(point: unknown, axis: 0 | 1 | 2): number | null {
  if (Array.isArray(point)) return typeof point[axis] === "number" ? point[axis] : null;
  if (point && typeof point === "object") {
    const p = point as Loose;
    const v = p["XYZ"[axis]] ?? p["xyz"[axis]];
    return typeof v === "number" ? v : null;
  }
  return null;
}

function sizeOf(geometry: Loose): [number, number, number] | null {
  try {
    const box = (geometry.getBoundingBox as (accurate: boolean) => Loose)(true) as Loose;
    const min = box.Min ?? box.min, max = box.Max ?? box.max;
    const size = [0, 1, 2].map((axis) => {
      const a = coord(min, axis as 0 | 1 | 2), b = coord(max, axis as 0 | 1 | 2);
      return a === null || b === null ? NaN : b - a;
    });
    return size.every((v) => Number.isFinite(v) && v >= 0) ? size as [number, number, number] : null;
  } catch {
    return null;
  }
}

/** Faktor von der Einheit der Datei nach Metern (Rhino: 2 = mm, 3 = cm, 4 = m). */
function unitScale(file: Loose): number {
  try {
    const settings = file.settings as Loose;
    const unit = enumValue(settings?.modelUnitSystem);
    return unit === 2 ? 0.001 : unit === 3 ? 0.01 : unit === 1 ? 1e-6 : 1;
  } catch {
    return 1;
  }
}

export async function readRhinoDesign(bytes: Uint8Array): Promise<RhinoDesign> {
  const rhino = await rhino3dm({ locateFile: (path: string) => path.endsWith(".wasm") ? wasmUrl : path });
  const file = rhino.File3dm.fromByteArray(bytes) as unknown as Loose | null;
  if (!file) throw new Error("Die Datei konnte nicht gelesen werden. Ist es eine Rhino-Datei (.3dm)?");
  const scale = unitScale(file);
  const layers = file.layers as { findIndex(index: number): Loose | null };
  const layerName = (index: number): string => {
    try {
      const layer = layers.findIndex(index);
      return String(layer?.fullPath || layer?.name || "");
    } catch {
      return "";
    }
  };

  const objects: DesignObject[] = [];
  let ignored = 0;
  const table = file.objects as { iterator(): Iterable<Loose> };
  for (const item of table.iterator()) {
    const geometry = item.geometry as Loose;
    const attributes = item.attributes as Loose & { getUserString(key: string): string };
    if (attributes.isInstanceDefinitionObject) continue; // Inhalt einer Blockdefinition, zählt über den Block
    const type = enumValue(geometry?.objectType);
    if (type === null || !SOLIDS.has(type)) {
      ignored++;
      continue;
    }
    const name = String(attributes.name || "");
    const id = (attributes.getUserString("GlobalId") || attributes.getUserString("ID") || name).trim();
    const size = sizeOf(geometry);
    objects.push({
      id,
      name,
      layer: layerName(attributes.layerIndex as number),
      size: size ? size.map((v) => v * scale) as [number, number, number] : null,
    });
  }
  return { objects, ignored };
}
