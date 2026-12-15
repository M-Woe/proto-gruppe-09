import rhino3dm from "rhino3dm";
import wasmUrl from "rhino3dm/rhino3dm.wasm?url";
import * as THREE from "three";
import type { Mesh as RhinoMesh } from "rhino3dm";
import { categoryOf } from "./catalog";
import { MISSING } from "./de";
import { partFamily } from "./material-colors";
import { sizeText } from "./part-groups";
import type { Page } from "./page";
import type { Part } from "./parts";

export interface WarehouseExportItem {
  part: Part;
  kind: "part" | "anchor";
  type: string;
  solvable: boolean;
}

const TYPE_NAMES: Record<ReturnType<typeof categoryOf>, string> = {
  column: "Stützen",
  beam: "Träger",
  wall: "Wände",
  slab: "Platten",
  roof: "Dächer",
  window: "Fenster",
  door: "Türen",
  stair: "Treppen",
  furniture: "Einrichtungen",
  other: "Sonstige Bauteile",
};

const TYPE_THEME_COLOURS: Record<string, string> = {
  "Stützen": "--accent",
  "Träger": "--ev-computed",
  "Wände": "--green",
  "Platten": "--muted",
  "Fundamente": "--ev-inferred",
  "Anker": "--ev-source",
  "Dächer": "--soft",
  "Fenster": "--ev-unknown",
  "Türen": "--accent-ink",
  "Treppen": "--on-bg",
  "Einrichtungen": "--code",
  "Sonstige Bauteile": "--paper",
};

function layerType(item: WarehouseExportItem): string {
  if (item.kind === "anchor") return "Anker";
  if (/fundament/i.test(item.part.type) || ["IfcFooting", "IfcPile"].includes(item.part.ifcClass)) return "Fundamente";
  if (item.part.type === "Anker" || ["IfcAnchor", "IfcMechanicalFastener"].includes(item.part.ifcClass)) return "Anker";
  if (item.part.ifcClass === "IfcPlate" || /platte/i.test(item.part.type)) return "Platten";
  return TYPE_NAMES[categoryOf(item.part)];
}

function rgb(hex: string): { r: number; g: number; b: number; a: number } {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`Ungültige Layerfarbe: ${hex}`);
  const value = Number.parseInt(match[1], 16);
  return { r: value >> 16, g: (value >> 8) & 0xff, b: value & 0xff, a: 255 };
}

function themeColour(name: string): { r: number; g: number; b: number; a: number } {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) throw new Error(`Die Theme-Farbe ${name} ist nicht verfügbar.`);
  return rgb(value);
}

function blendColour(
  base: { r: number; g: number; b: number; a: number },
  tint: { r: number; g: number; b: number; a: number },
): { r: number; g: number; b: number; a: number } {
  const mix = (a: number, b: number) => Math.round(a * 0.75 + b * 0.25);
  return { r: mix(base.r, tint.r), g: mix(base.g, tint.g), b: mix(base.b, tint.b), a: 255 };
}

function safeLayerName(name: string): string {
  return name.replace(/::/g, " - ").trim() || MISSING;
}

function addItemMesh(
  output: RhinoMesh,
  meshes: ReturnType<Page["viewer"]["elementMeshes"]>,
  offset: [number, number, number],
  origin: [number, number, number],
): number {
  const vertices = output.vertices;
  const faces = output.faces;
  const point = new THREE.Vector3();
  let triangles = 0;

  for (const source of meshes) {
    const positions = source.geometry.getAttribute("position");
    if (!positions || positions.count === 0) throw new Error("Ein Bauteilmesh enthält keine Positionen.");
    const index = source.geometry.getIndex();
    const count = index?.count ?? positions.count;
    if (count % 3 !== 0) throw new Error("Ein Bauteilmesh enthält keine vollständigen Dreiecke.");
    const vertexOffset = vertices.count;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(source.transform);
      // Remove the viewer-only alignment, then convert glTF Y-up coordinates back to IFC Z-up.
      vertices.add(
        point.x - offset[0] + origin[0],
        -(point.z - offset[2]) + origin[1],
        point.y - offset[1] + origin[2],
      );
    }
    for (let i = 0; i < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      faces.addFace(vertexOffset + a, vertexOffset + b, vertexOffset + c);
      triangles++;
    }
  }

  if (!triangles || !output.normals.computeNormals() || !output.isValid) {
    throw new Error("Für ein Bauteil konnte kein gültiges Rhino-Mesh erstellt werden.");
  }
  return triangles;
}

export async function downloadWarehouse3dm(page: Page, items: WarehouseExportItem[]): Promise<number> {
  const prepared = items.map((item) => {
    const origin = page.modelOrigin(item.part.model);
    if (!origin) throw new Error(`Die IFC-Weltposition von ${item.part.modelFile} ist nicht verfügbar.`);
    const meshes = page.viewer.elementMeshes(item.part.model, item.part.key);
    if (!meshes.length) throw new Error(`Die Geometrie von ${item.part.displayName} ist nicht verfügbar.`);
    return { item, origin, offset: page.modelOffset(item.part.model), meshes, layer: layerType(item) };
  });
  const rhino = await rhino3dm({ locateFile: (path) => path.endsWith(".wasm") ? wasmUrl : path });
  const file = new rhino.File3dm();
  file.applicationName = "Reuse Twin";
  file.settings.modelUnitSystem = rhino.UnitSystem.Meters;

  const parentLayers = new Map<string, { index: number; id: string; color: ReturnType<typeof rgb> }>();
  const materialLayers = new Map<string, number>();
  for (const { item, origin, offset, meshes, layer } of prepared) {
    let parent = parentLayers.get(layer);
    if (!parent) {
      const color = themeColour(TYPE_THEME_COLOURS[layer] ?? "--soft");
      const index = file.layers.addLayer(safeLayerName(layer), color);
      if (index < 0) throw new Error(`Der Rhino-Layer „${layer}“ konnte nicht angelegt werden.`);
      parent = { index, id: file.layers.get(index).id, color };
      parentLayers.set(layer, parent);
    }

    const material = item.part.materialLabel.label || MISSING;
    const materialKey = `${layer}\0${material.toLocaleLowerCase("de")}`;
    let layerIndex = materialLayers.get(materialKey);
    if (layerIndex === undefined) {
      const color = blendColour(parent.color, rgb(partFamily(item.part).hex));
      layerIndex = file.layers.addLayer(safeLayerName(material), color, parent.id);
      if (layerIndex < 0) throw new Error(`Der Material-Layer „${material}“ konnte nicht angelegt werden.`);
      materialLayers.set(materialKey, layerIndex);
    }

    const mesh = new rhino.Mesh();
    addItemMesh(mesh, meshes, offset, origin);
    const attributes = new rhino.ObjectAttributes();
    attributes.layerIndex = layerIndex;
    attributes.name = item.part.key;
    const userText: Record<string, string> = {
      ID: item.part.key,
      Typ: item.type,
      Material: material,
      Maße: sizeText(item.part) || MISSING,
      Lösbar: item.solvable ? "ja" : "nein",
      Modell: item.part.modelFile,
    };
    for (const [key, value] of Object.entries(userText)) {
      if (!attributes.setUserString(key, value)) throw new Error(`Das Rhino-Attribut „${key}“ konnte nicht gesetzt werden.`);
    }
    if (!file.objects.addMesh(mesh, attributes)) {
      throw new Error(`Das Bauteil ${item.part.key} konnte nicht in die Rhino-Datei geschrieben werden.`);
    }
  }

  const options = new rhino.File3dmWriteOptions();
  options.version = 8;
  const bytes = file.toByteArray(options);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: "application/octet-stream" });
  const date = new Date();
  const day = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bauteillager_${day}.3dm`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return prepared.length;
}
