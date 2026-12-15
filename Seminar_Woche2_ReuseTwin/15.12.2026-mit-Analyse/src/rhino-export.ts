import rhino3dm from "rhino3dm";
import wasmUrl from "rhino3dm/rhino3dm.wasm?url";
import * as THREE from "three";
import {
  buildCatalog, catalogRotation, catalogSections, categoryOf, CATEGORY_ORDER, orientationOf,
} from "./catalog";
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

type Point3 = [number, number, number];

interface OrientedGeometry {
  vertices: Point3[];
  faces: [number, number, number][];
  min: Point3;
  max: Point3;
  volume: number;
}

interface PreparedItem {
  item: WarehouseExportItem;
  typeName: string;
  layer: string;
  categoryOrder: number;
  catalogOrder: number;
  geometry: OrientedGeometry;
  x: number;
  rowY: number;
}

interface LayoutRow {
  typeName: string;
  rowY: number;
  depth: number;
  items: PreparedItem[];
}

const PART_GAP = 0.5;
const ROW_WIDTH = 56;
const ROW_GAP = 1;
const TYPE_TEXT_HEIGHT = 0.16;
const ID_TEXT_HEIGHT = 0.03;

function orientedGeometry(
  meshes: ReturnType<Page["viewer"]["elementMeshes"]>,
  rotation: number[],
): OrientedGeometry {
  const point = new THREE.Vector3();
  const vertices: Point3[] = [];
  const faces: [number, number, number][] = [];
  let volume = 0;

  for (const source of meshes) {
    const positions = source.geometry.getAttribute("position");
    if (!positions || positions.count === 0) throw new Error("Ein Bauteilmesh enthält keine Positionen.");
    const index = source.geometry.getIndex();
    const count = index?.count ?? positions.count;
    if (count % 3 !== 0) throw new Error("Ein Bauteilmesh enthält keine vollständigen Dreiecke.");
    const vertexOffset = vertices.length;
    const sourceVertices: Point3[] = [];
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(source.transform);
      const oriented: Point3 = [
        rotation[0] * point.x + rotation[3] * point.y + rotation[6] * point.z,
        rotation[1] * point.x + rotation[4] * point.y + rotation[7] * point.z,
        rotation[2] * point.x + rotation[5] * point.y + rotation[8] * point.z,
      ];
      sourceVertices.push(oriented);
      vertices.push(oriented);
    }
    const reference = sourceVertices[0];
    let signedVolume = 0;
    for (let i = 0; i < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      const pa = sourceVertices[a];
      const pb = sourceVertices[b];
      const pc = sourceVertices[c];
      if (!pa || !pb || !pc) {
        throw new Error("Ein Bauteilmesh enthält ungültige Dreiecke.");
      }
      faces.push([vertexOffset + a, vertexOffset + b, vertexOffset + c]);
      const ax = pa[0] - reference[0], ay = pa[1] - reference[1], az = pa[2] - reference[2];
      const bx = pb[0] - reference[0], by = pb[1] - reference[1], bz = pb[2] - reference[2];
      const cx = pc[0] - reference[0], cy = pc[1] - reference[1], cz = pc[2] - reference[2];
      signedVolume += (
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx)
      ) / 6;
    }
    volume += Math.abs(signedVolume);
  }

  if (!faces.length) throw new Error("Für ein Bauteil konnte kein gültiges Mesh erstellt werden.");
  const min: Point3 = [Infinity, Infinity, Infinity];
  const max: Point3 = [-Infinity, -Infinity, -Infinity];
  for (const vertex of vertices) for (let axis = 0; axis < 3; axis++) {
    min[axis] = Math.min(min[axis], vertex[axis]);
    max[axis] = Math.max(max[axis], vertex[axis]);
  }
  return { vertices, faces, min, max, volume };
}

function layoutRows(items: PreparedItem[]): LayoutRow[] {
  const groups = new Map<string, PreparedItem[]>();
  for (const item of items) {
    const group = groups.get(item.typeName) ?? [];
    group.push(item);
    groups.set(item.typeName, group);
  }

  const orderedGroups = [...groups.entries()].sort((a, b) =>
    a[1][0].categoryOrder - b[1][0].categoryOrder || a[0].localeCompare(b[0], "de"));
  const rows: LayoutRow[] = [];
  let nextY = 0;
  for (const [typeName, group] of orderedGroups) {
    group.sort((a, b) => a.catalogOrder - b.catalogOrder);
    let x = 0;
    let depth = 0;
    let rowItems: PreparedItem[] = [];
    const finishRow = (): void => {
      if (!rowItems.length) return;
      rows.push({ typeName, rowY: nextY, depth, items: rowItems });
      nextY += depth + ROW_GAP;
      x = 0;
      depth = 0;
      rowItems = [];
    };

    for (const item of group) {
      const width = item.geometry.max[0] - item.geometry.min[0];
      if (rowItems.length && x + width > ROW_WIDTH) finishRow();
      item.x = x;
      item.rowY = nextY;
      rowItems.push(item);
      x += width + PART_GAP;
      depth = Math.max(depth, item.geometry.max[2] - item.geometry.min[2]);
    }
    finishRow();
  }
  return rows;
}

function isBox(geometry: OrientedGeometry): boolean {
  const volume = (geometry.max[0] - geometry.min[0]) *
    (geometry.max[1] - geometry.min[1]) *
    (geometry.max[2] - geometry.min[2]);
  return volume > 0 && geometry.volume > 0 && Math.abs(geometry.volume - volume) / volume <= 0.02;
}

export async function downloadWarehouse3dm(
  page: Page,
  items: WarehouseExportItem[],
): Promise<{ count: number; nurbs: number; mesh: number }> {
  const frames = page.viewer.elementFrames();
  const catalogItems = buildCatalog(page.parts, frames);
  const catalogById = new Map(catalogItems.map((item) => [item.id, item]));
  const catalogOrder = new Map<string, number>();
  let order = 0;
  for (const section of catalogSections(catalogItems)) {
    for (const group of section.groups) {
      for (const item of group.items) catalogOrder.set(item.id, order++);
    }
  }
  const catalogRankFallback = new Map(items.map((item, index) => [item.part.id, order + index]));
  const prepared: PreparedItem[] = items.map((item) => {
    const frame = frames.get(item.part.model)?.get(item.part.key);
    if (!frame) throw new Error(`Die Katalogausrichtung von ${item.part.displayName} ist nicht verfügbar.`);
    const half: Point3 = [
      (frame.max[0] - frame.min[0]) / 2,
      (frame.max[1] - frame.min[1]) / 2,
      (frame.max[2] - frame.min[2]) / 2,
    ];
    const catalogItem = catalogById.get(item.part.id);
    const rotation = catalogItem?.rotation ?? (() => {
      const orientation = orientationOf(categoryOf(item.part), frame.axes, half);
      return catalogRotation(frame.axes, half, orientation.target);
    })();
    const meshes = page.viewer.elementMeshes(item.part.model, item.part.key);
    if (!meshes.length) throw new Error(`Die Geometrie von ${item.part.displayName} ist nicht verfügbar.`);
    const typeName = item.kind === "anchor" ? "Anker" : item.part.type;
    return {
      item,
      typeName,
      layer: layerType(item),
      categoryOrder: CATEGORY_ORDER.indexOf(categoryOf(item.part)),
      catalogOrder: catalogOrder.get(item.part.id) ?? catalogRankFallback.get(item.part.id)!,
      geometry: orientedGeometry(meshes, rotation),
      x: 0,
      rowY: 0,
    };
  });
  const rows = layoutRows(prepared);
  const rhino = await rhino3dm({ locateFile: (path) => path.endsWith(".wasm") ? wasmUrl : path });
  const file = new rhino.File3dm();
  file.applicationName = "Reuse Twin";
  file.settings.modelUnitSystem = rhino.UnitSystem.Meters;

  const parentLayers = new Map<string, { index: number; id: string; color: ReturnType<typeof rgb> }>();
  const materialLayers = new Map<string, number>();

  const ensureLayers = (preparedItem: PreparedItem): { parentIndex: number; materialIndex: number } => {
    const { item } = preparedItem;
    const layer = preparedItem.layer;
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
    return { parentIndex: parent.index, materialIndex: layerIndex };
  };

  const addText = (
    text: string,
    name: string,
    layerIndex: number,
    x: number,
    y: number,
    height: number,
    justification: typeof rhino.TextJustification[keyof typeof rhino.TextJustification],
  ): void => {
    const attributes = new rhino.ObjectAttributes();
    attributes.layerIndex = layerIndex;
    attributes.name = name;
    const plane = new rhino.Plane(
      new rhino.Point3d(x, y, 0.01),
      new rhino.Vector3d(1, 0, 0),
      new rhino.Vector3d(0, 1, 0),
    );
    const id = file.objects.addText(text, plane, height, "Arial", false, false, justification, attributes);
    if (!id || id === "00000000-0000-0000-0000-000000000000") {
      throw new Error(`Der Text „${text}“ konnte nicht in die Rhino-Datei geschrieben werden.`);
    }
  };

  let nurbsCount = 0;
  let meshCount = 0;
  for (const row of rows) {
    const firstLayers = ensureLayers(row.items[0]);
    addText(
      row.typeName,
      `Typ: ${row.typeName}`,
      firstLayers.parentIndex,
      0,
      row.rowY + row.depth + 0.2,
      TYPE_TEXT_HEIGHT,
      rhino.TextJustification.BottomLeft,
    );
    for (const preparedItem of row.items) {
      const { item, geometry } = preparedItem;
      const { materialIndex } = ensureLayers(preparedItem);
      const width = geometry.max[0] - geometry.min[0];
      const depth = geometry.max[2] - geometry.min[2];
      const height = geometry.max[1] - geometry.min[1];
      const attributes = new rhino.ObjectAttributes();
      attributes.layerIndex = materialIndex;
      attributes.name = item.part.key;
      const nurbs = isBox(geometry);
      const userText: Record<string, string> = {
        ID: item.part.key,
        Typ: item.type,
        Material: item.part.materialLabel.label || MISSING,
        Maße: sizeText(item.part) || MISSING,
        Lösbar: item.solvable ? "ja" : "nein",
        Modell: item.part.modelFile,
        Geometrie: nurbs ? "NURBS" : "Mesh",
      };
      for (const [key, value] of Object.entries(userText)) {
        if (!attributes.setUserString(key, value)) {
          throw new Error(`Das Rhino-Attribut „${key}“ konnte nicht gesetzt werden.`);
        }
      }

      if (nurbs) {
        const box = new rhino.BoundingBox(
          new rhino.Point3d(preparedItem.x, preparedItem.rowY, 0),
          new rhino.Point3d(preparedItem.x + width, preparedItem.rowY + depth, height),
        );
        const brep = rhino.Brep.createFromBox(box);
        if (!brep || !file.objects.addBrep(brep, attributes)) {
          throw new Error(`Das NURBS-Bauteil ${item.part.key} konnte nicht geschrieben werden.`);
        }
        nurbsCount++;
      } else {
        const mesh = new rhino.Mesh();
        for (const vertex of geometry.vertices) {
          mesh.vertices.add(
            preparedItem.x + vertex[0] - geometry.min[0],
            preparedItem.rowY + geometry.max[2] - vertex[2],
            vertex[1] - geometry.min[1],
          );
        }
        for (const [a, b, c] of geometry.faces) mesh.faces.addFace(a, b, c);
        if (!mesh.normals.computeNormals() || !mesh.isValid || !file.objects.addMesh(mesh, attributes)) {
          throw new Error(`Das Mesh-Bauteil ${item.part.key} konnte nicht geschrieben werden.`);
        }
        meshCount++;
      }

      addText(
        item.part.key,
        `ID: ${item.part.key}`,
        materialIndex,
        preparedItem.x + width / 2,
        preparedItem.rowY - 0.12,
        ID_TEXT_HEIGHT,
        rhino.TextJustification.BottomCenter,
      );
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
  return { count: prepared.length, nurbs: nurbsCount, mesh: meshCount };
}
