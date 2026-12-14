import * as THREE from "three";
import { anchorTypeLabel, type AnchorRecord } from "./anchor-data";
import type { MovableDirection } from "./anchor-analysis";
import { ifcDirectionLabel, type AnchorFit } from "./anchor-rules";
import { h, toast } from "./dom";
import type { Part } from "./parts";
import { partId } from "./selection";
import {
  readStudioDesign, writeStudioDesign, type QuarterTurn, type StudioAnchorPlacementRecord,
  type StudioPlacementRecord,
} from "./studio-design";
import type { Page } from "./page";
import { measureEdgeInPlane, measurePlanEdge, type Bounds } from "./viewer";

interface PlacedPart {
  record: StudioPlacementRecord;
  part: Part;
  group: THREE.Group;
  alignmentYaw: number;
  meshes: THREE.Mesh[];
}

interface PlacedAnchor {
  record: StudioAnchorPlacementRecord;
  source: AnchorRecord;
  group: THREE.Group;
  meshes: THREE.Mesh[];
  hit: THREE.Mesh;
  assumedArrow: THREE.ArrowHelper;
  mountNormal: THREE.Vector3 | null;
  directions: MovableDirection[] | null;
  sourceOrientation: THREE.Quaternion;
  alignmentResidualDeg: number | null;
  name: string;
}

interface SurfaceHit {
  host: PlacedPart;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
}

interface DragState {
  placement: PlacedPart;
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetZ: number;
  moved: boolean;
}

interface AnchorDragState {
  placement: PlacedAnchor;
  originalHost: PlacedPart | null;
  originalWorldMatrix: THREE.Matrix4;
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  surface: SurfaceHit | null;
}

interface PlacementPreview {
  part: Part;
  bounds: Bounds;
  origin: THREE.Vector3;
  record: StudioPlacementRecord;
  placed: PlacedPart | null;
  commitWhenReady: boolean;
  connection: {
    anchor: PlacedAnchor;
    fit: AnchorFit | null;
    directionIndex: number;
    lateralOffsetM: number;
  } | null;
  surface: SurfaceHit | null;
}

interface AnchorPreview {
  source: AnchorRecord;
  record: StudioAnchorPlacementRecord;
  bounds: Bounds;
  origin: THREE.Vector3;
  placed: PlacedAnchor | null;
  surface: SurfaceHit | null;
}

interface StudioPlacementOptions {
  anchors: readonly AnchorRecord[];
  directionsFor: (record: AnchorRecord) => Promise<MovableDirection[] | null>;
  fitFor: (
    record: AnchorRecord,
    part: Part,
    mountingDirection: [number, number, number] | null,
  ) => Promise<AnchorFit>;
  onAnchorSelected: (anchorId: string | null, mountNormal: [number, number, number] | null) => void;
  onChange: (partIds: string[], anchors: readonly StudioAnchorPlacementRecord[]) => void;
}

const GRID_SIZE = 24;
const GRID_HALF_DIVISIONS = 120;
const GRID_STEP = 0.1;
const SNAP_TOLERANCE = 0.05;
const GROUND_Y = 0;
const UP = new THREE.Vector3(0, 1, 0);
const TILT_AXIS = new THREE.Vector3(1, 0, 0);

function normalizedQuarterAngle(angleDeg: number): number {
  return ((angleDeg + 45) % 90 + 90) % 90 - 45;
}

function centre(bounds: Bounds): THREE.Vector3 {
  return new THREE.Vector3(
    (bounds.min[0] + bounds.max[0]) / 2,
    (bounds.min[1] + bounds.max[1]) / 2,
    (bounds.min[2] + bounds.max[2]) / 2,
  );
}

function placementIds(placements: readonly StudioPlacementRecord[]): string[] {
  return placements.map((placement) => placement.partId);
}

export class StudioPlacement {
  private readonly controls: HTMLElement;
  private readonly status: HTMLElement;
  private readonly rotateButton: HTMLButtonElement;
  private readonly tiltButton: HTMLButtonElement;
  private readonly removeButton: HTMLButtonElement;
  private readonly detachButton: HTMLButtonElement;
  private readonly existingModelsToggle: HTMLInputElement;
  private readonly tooltip: HTMLElement;
  private readonly axisLabels = new Map<string, HTMLElement>();
  private readonly grid = new THREE.Group();
  private minorGridMaterial!: THREE.LineBasicMaterial;
  private metreGridMaterial!: THREE.LineBasicMaterial;
  private tenMetreGridMaterial!: THREE.LineBasicMaterial;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly floor = new THREE.Plane(UP.clone(), 0);
  private readonly placements = new Map<string, PlacedPart>();
  private readonly anchorPlacements = new Map<string, PlacedAnchor>();
  private readonly pendingPartIds = new Set<string>();
  private readonly pendingAnchorIds = new Set<string>();
  private readonly anchorPickables: THREE.Mesh[] = [];
  private readonly records: StudioPlacementRecord[];
  private readonly anchorRecords: StudioAnchorPlacementRecord[];
  private readonly alignmentYaw: number;
  private readonly gridY: number;
  private selectedPartId: string | null = null;
  private selectedAnchorId: string | null = null;
  private drag: DragState | null = null;
  private anchorDrag: AnchorDragState | null = null;
  private placementPreview: PlacementPreview | null = null;
  private anchorPreview: AnchorPreview | null = null;
  private placementPointerId: number | null = null;
  private selectionBox: THREE.BoxHelper | null = null;
  private storageWritable = true;
  private enabled = true;

  constructor(
    private readonly page: Page,
    private readonly viewport: HTMLElement,
    private readonly options: StudioPlacementOptions,
  ) {
    this.gridY = this.findGridHeight();
    this.alignmentYaw = this.measureBuildingYaw();
    this.controls = h("div", { class: "studio-placement-controls", role: "group", "aria-label": "Bauteilplatzierung" });
    const gridInfo = h("span", { class: "studio-grid-info" }, "Raster 10 cm · IFC-Z nach oben");
    this.status = h("span", { class: "studio-placement-status", role: "status" },
      "Bauteil im Lager anklicken. R dreht, K kippt; auf Raster oder Bauteiloberflächen platzieren.");
    this.existingModelsToggle = h("input", {
      type: "checkbox",
      "aria-label": "Bestand einblenden",
    }) as HTMLInputElement;
    this.existingModelsToggle.onchange = () => this.setExistingModelsVisible(this.existingModelsToggle.checked);
    this.rotateButton = h("button", {
      type: "button", class: "secondary small", title: "Vorschau oder Auswahl um 90° drehen (R)",
      "aria-label": "Vorschau oder Auswahl um 90 Grad drehen",
    }, "Drehen 90° (R)") as HTMLButtonElement;
    this.tiltButton = h("button", {
      type: "button", class: "secondary small", title: "Ausgewähltes Bauteil um 90° kippen (K)",
      "aria-label": "Ausgewähltes Bauteil um 90 Grad kippen",
    }, "Kippen 90° (K)") as HTMLButtonElement;
    this.removeButton = h("button", {
      type: "button", class: "secondary small", title: "Ausgewähltes Bauteil oder Anker ins Lager zurücklegen",
    }, "Entfernen (Entf)") as HTMLButtonElement;
    this.detachButton = h("button", {
      type: "button", class: "secondary small", title: "Ausgewählten Anker vom Trägerbauteil lösen",
    }, "Lösen") as HTMLButtonElement;
    this.rotateButton.disabled = true;
    this.tiltButton.disabled = true;
    this.removeButton.disabled = true;
    this.detachButton.disabled = true;
    this.rotateButton.onclick = () => this.rotateSelected();
    this.tiltButton.onclick = () => this.tiltSelected();
    this.removeButton.onclick = () => this.removeSelected();
    this.detachButton.onclick = () => this.detachSelectedAnchor();
    this.controls.append(
      gridInfo,
      this.status,
      h("label", { class: "studio-existing-model-toggle" }, this.existingModelsToggle, "Bestand einblenden"),
      this.rotateButton,
      this.tiltButton,
      this.detachButton,
      this.removeButton,
    );
    this.tooltip = h("div", { class: "studio-anchor-tooltip", role: "tooltip", hidden: true });
    this.viewport.append(this.controls, this.tooltip);
    this.setExistingModelsVisible(false);
    this.createGrid();
    this.createAxisLabels();
    this.bindEvents();

    try {
      const design = readStudioDesign();
      this.records = design.placements;
      this.anchorRecords = design.anchors;
      this.options.onChange(placementIds(this.records), this.anchorRecords);
      void this.restore();
    } catch (error) {
      this.records = [];
      this.anchorRecords = [];
      this.storageWritable = false;
      this.reportError(error);
      this.options.onChange([], []);
    }
  }

  place(part: Part, point?: THREE.Vector3): void {
    if (!this.enabled) return;
    const anchor = this.selectedAnchorId
      ? this.options.anchors.find((record) => record.anchorId === this.selectedAnchorId)
      : undefined;
    this.startPlacement(part, point, Boolean(point), anchor);
  }

  placeConnected(part: Part, anchor: AnchorRecord): void {
    if (!this.enabled) return;
    this.startPlacement(part, undefined, false, anchor);
  }

  placeAnchor(record: AnchorRecord): void {
    if (!this.enabled) return;
    this.startAnchorPlacement(record);
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.controls.hidden = !enabled;
    if (!enabled) {
      this.cancelAnchorPlacement();
      this.cancelPlacement();
      this.select(null);
      this.tooltip.hidden = true;
      this.viewport.classList.remove("studio-drop-active");
    }
  }

  private startAnchorPlacement(source: AnchorRecord): void {
    if (this.anchorRecords.some((record) => record.anchorId === source.anchorId)
      || this.pendingAnchorIds.has(source.anchorId)) {
      toast("Dieser Anker ist bereits im Entwurf platziert.", true);
      return;
    }
    if (!this.placements.size) {
      toast("Platziere zuerst ein Bauteil. Danach kannst du den Anker auf dessen Oberfläche setzen.", true);
      return;
    }
    const bounds = this.page.viewer.elementBounds().get(source.root.model)?.get(source.root.key);
    if (!bounds) {
      toast("Für diesen Anker ist keine 3D-Geometrie verfügbar.", true);
      return;
    }
    if (this.placementPreview) this.cancelPlacement();
    if (this.anchorPreview) this.cancelAnchorPlacement();
    const origin = new THREE.Vector3(
      (bounds.min[0] + bounds.max[0]) / 2,
      bounds.min[1],
      (bounds.min[2] + bounds.max[2]) / 2,
    );
    const record: StudioAnchorPlacementRecord = {
      anchorId: source.anchorId,
      hostPartId: null,
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
      mountNormal: null,
      rotation: 0,
      alignmentVersion: 1,
    };
    const preview: AnchorPreview = { source, record, bounds, origin, placed: null, surface: null };
    this.anchorPreview = preview;
    this.pendingAnchorIds.add(source.anchorId);
    this.select(null);
    this.report("Ankervorschau aktiv: auf eine Bauteilfläche bewegen, R dreht, Klick befestigt, Esc bricht ab.");
    void this.createPlacedAnchor(source, record).then((placed) => {
      if (this.anchorPreview !== preview) {
        this.disposeGroup(placed.group);
        return;
      }
      placed.group.visible = false;
      preview.placed = placed;
      this.page.viewer.invalidate();
      this.report("Ankervorschau bereit: über eine Bauteilfläche bewegen und klicken.");
    }).catch((error: unknown) => {
      if (this.anchorPreview === preview) {
        this.pendingAnchorIds.delete(source.anchorId);
        this.anchorPreview = null;
        this.select(null);
        this.reportError(error);
      }
    });
  }

  private startPlacement(
    part: Part,
    point?: THREE.Vector3,
    commitWhenReady = false,
    connectionRecord?: AnchorRecord,
  ): void {
    if (this.records.some((record) => record.partId === part.id) || this.pendingPartIds.has(part.id)) {
      toast("Dieses Bauteil ist bereits im Entwurf platziert.", true);
      return;
    }
    const bounds = this.partBounds(part);
    if (!bounds) {
      toast(`Für ${part.displayName} ist keine 3D-Geometrie verfügbar.`, true);
      return;
    }
    const connectionAnchor = connectionRecord
      ? this.anchorPlacements.get(connectionRecord.anchorId)
      : undefined;
    if (connectionRecord && !connectionAnchor) {
      toast(`Anker ${connectionRecord.anchorId} ist nicht im Arbeitsbereich platziert.`, true);
      return;
    }
    if (this.anchorPreview) this.cancelAnchorPlacement();
    if (this.placementPreview) this.cancelPlacement();
    const origin = centre(bounds);
    const position = point ? this.positionAt(point, bounds, origin) : this.nextPosition(bounds);
    const record: StudioPlacementRecord = { partId: part.id, position, rotation: 0, tilt: 0 };
    const mountingDirection = connectionAnchor ? this.mountNormalWorld(connectionAnchor) : null;
    const preview: PlacementPreview = {
      part, bounds, origin, record, placed: null, commitWhenReady,
      connection: connectionAnchor
        ? { anchor: connectionAnchor, fit: null, directionIndex: 0, lateralOffsetM: 0 }
        : null,
      surface: null,
    };
    this.placementPreview = preview;
    this.pendingPartIds.add(part.id);
    this.select(null);
    this.report("Vorschau aktiv: Maus bewegen, R dreht, Klick setzt ab, Esc bricht ab.");
    void this.createPlacedPart(part, origin, record).then(async (placed) => {
      if (this.placementPreview !== preview) {
        this.disposeGroup(placed.group);
        return;
      }
      preview.placed = placed;
      if (preview.connection && connectionRecord) {
        const fit = await this.options.fitFor(
          connectionRecord,
          part,
          mountingDirection ? [mountingDirection.x, mountingDirection.y, mountingDirection.z] : null,
        );
        if (this.placementPreview !== preview) {
          this.disposeGroup(placed.group);
          return;
        }
        preview.connection.fit = fit;
        this.updateConnectedPreview(preview);
      }
      this.updatePreview(preview);
      if (preview.connection && !preview.connection.fit?.valid) {
        this.reportError(new Error(this.connectionFailure(preview)));
      } else {
        this.report(`Vorschau für ${part.displayName} bereit: Klick setzt ab, Esc bricht ab.`);
      }
      if (preview.commitWhenReady) this.commitPlacement();
    }).catch((error: unknown) => {
      if (this.placementPreview === preview) {
        this.pendingPartIds.delete(part.id);
        this.placementPreview = null;
        this.select(null);
        this.reportError(error);
      }
    });
  }

  private setExistingModelsVisible(visible: boolean): void {
    for (const model of this.page.models) {
      this.page.viewer.setDisplay([], "ghost", model.label);
      this.page.setModelVisible(model.label, visible);
    }
    this.page.viewer.invalidate();
  }

  private async restore(): Promise<void> {
    const unresolved: string[] = [];
    let migratedAnchorAlignment = false;
    let migratedMountNormals = false;
    for (const record of this.records) {
      const part = this.page.parts.get(record.partId);
      if (!part) {
        unresolved.push(record.partId);
        continue;
      }
      const bounds = this.partBounds(part);
      if (!bounds) {
        unresolved.push(record.partId);
        continue;
      }
      try {
        const placed = await this.createPlacedPart(part, centre(bounds), record);
        this.placements.set(part.id, placed);
      } catch (error) {
        unresolved.push(`${part.displayName}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const record of this.anchorRecords) {
      const source = this.options.anchors.find((anchor) => anchor.anchorId === record.anchorId);
      if (!source) {
        unresolved.push(`Anker ${record.anchorId} ist im geladenen Lager nicht vorhanden.`);
        continue;
      }
      if (record.hostPartId && !this.placements.has(record.hostPartId)) {
        unresolved.push(`Trägerbauteil für Anker ${record.anchorId} ist nicht platziert.`);
        continue;
      }
      try {
        const needsMountNormalMigration = Boolean(record.hostPartId && !record.mountNormal);
        if (record.hostPartId && record.alignmentVersion !== 1) {
          const correction = new THREE.Quaternion().setFromAxisAngle(UP, this.alignmentYaw);
          const orientation = new THREE.Quaternion(...record.quaternion).normalize().multiply(correction);
          record.quaternion = [orientation.x, orientation.y, orientation.z, orientation.w];
          record.alignmentVersion = 1;
          migratedAnchorAlignment = true;
        }
        const placed = await this.createPlacedAnchor(source, record);
        this.anchorPlacements.set(record.anchorId, placed);
        if (needsMountNormalMigration && placed.mountNormal) migratedMountNormals = true;
      } catch (error) {
        unresolved.push(`Anker ${record.anchorId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const record of this.records) {
      if (!record.connection) continue;
      const placement = this.placements.get(record.partId);
      const anchor = this.anchorPlacements.get(record.connection.anchorId);
      if (!placement || !anchor) {
        unresolved.push(`Verbindung von ${placement?.part.displayName ?? record.partId} zu Anker ${record.connection.anchorId} konnte nicht wiederhergestellt werden.`);
        continue;
      }
      anchor.group.add(placement.group);
      placement.group.position.fromArray(record.connection.localPosition);
      placement.group.quaternion.fromArray(record.connection.localQuaternion).normalize();
    }
    this.page.viewer.scene.updateMatrixWorld(true);
    if (unresolved.length) {
      this.reportError(new Error(`Einige gespeicherte Platzierungen konnten nicht dargestellt werden: ${unresolved.join("; ")}`));
    } else if (this.records.length || this.anchorRecords.length) {
      this.report("Entwurf aus dem Browserspeicher geladen.");
    }
    this.notifyChange();
    if ((migratedAnchorAlignment || migratedMountNormals) && this.storageWritable) {
      try {
        writeStudioDesign({ placements: this.records, anchors: this.anchorRecords });
        this.report("Gespeicherte Anker wurden ausgerichtet und ihre Montageflächen im Browser aktualisiert.");
      } catch (error) {
        this.storageWritable = false;
        this.reportError(error);
      }
    }
  }

  private async createPlacedPart(
    part: Part,
    origin: THREE.Vector3,
    record: StudioPlacementRecord,
  ): Promise<PlacedPart> {
    const group = this.page.viewer.cloneElements([{ model: part.model, key: part.key }], origin);
    group.position.fromArray(record.position);
    group.quaternion.setFromAxisAngle(UP, this.alignmentYaw);
    this.page.viewer.scene.add(group);
    this.page.viewer.scene.updateMatrixWorld(true);
    const meshes = this.meshesIn(group);
    const measurement = measurePlanEdge(meshes);
    if (!measurement) {
      this.disposeGroup(group);
      throw new Error(`Die Kanten von ${part.displayName} konnten nach dem Ausrichten nicht gemessen werden.`);
    }
    const residual = normalizedQuarterAngle(measurement.angleDeg);
    console.info("Studio: Ausrichtung nach dem Platzieren", {
      bauteil: part.displayName,
      gemessenerKantenwinkelGrad: measurement.angleDeg,
      RestwinkelZumRasterGrad: residual,
      innerhalbToleranz: Math.abs(residual) < 0.1,
    });
    if (Math.abs(residual) >= 0.1) {
      this.disposeGroup(group);
      throw new Error(`${part.displayName} liegt nach der Ausrichtung noch ${residual.toFixed(3)}° schräg zum Raster.`);
    }
    group.quaternion.copy(this.placementQuaternion(record, this.alignmentYaw));
    this.page.viewer.scene.updateMatrixWorld(true);
    const placed: PlacedPart = {
      record, part, group, alignmentYaw: this.alignmentYaw, meshes,
    };
    this.page.viewer.invalidate();
    return placed;
  }

  private async createPlacedAnchor(
    source: AnchorRecord,
    record: StudioAnchorPlacementRecord,
  ): Promise<PlacedAnchor> {
    const bounds = this.page.viewer.elementBounds().get(source.root.model)?.get(source.root.key);
    if (!bounds) throw new Error("Für den Anker ist keine 3D-Geometrie verfügbar.");
    const origin = new THREE.Vector3(
      (bounds.min[0] + bounds.max[0]) / 2,
      bounds.min[1],
      (bounds.min[2] + bounds.max[2]) / 2,
    );
    const references = [source.root, ...source.components].map(({ model, key }) => ({ model, key }));
    const group = this.page.viewer.cloneElements(references, origin);
    const meshes = this.meshesIn(group);
    const sourceOrientation = this.sourceOrientation(source);
    const part = this.page.parts.get(partId(source.root.model, source.root.key));
    let directions: MovableDirection[] | null = null;
    try {
      directions = await this.options.directionsFor(source);
    } catch (error) {
      this.reportError(error);
    }
    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, colorWrite: false, depthWrite: false }),
    );
    hit.userData.reuseTwinOwnedGeometry = true;
    hit.userData.reuseTwinOwnedMaterials = true;
    group.add(hit);
    const assumedArrow = new THREE.ArrowHelper(UP, new THREE.Vector3(), 0.3, 0xc8643b, 0.09, 0.055);
    assumedArrow.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        object.userData.reuseTwinOwnedGeometry = true;
        object.userData.reuseTwinOwnedMaterials = true;
      }
    });
    assumedArrow.visible = Boolean(record.hostPartId && record.mountNormal);
    group.add(assumedArrow);
    const placed: PlacedAnchor = {
      record,
      source,
      group,
      meshes,
      hit,
      assumedArrow,
      mountNormal: record.mountNormal ? new THREE.Vector3(...record.mountNormal).normalize() : null,
      directions,
      sourceOrientation,
      alignmentResidualDeg: null,
      name: part?.displayName || anchorTypeLabel(source.anchorType),
    };
    this.anchorPickables.push(hit);
    const host = record.hostPartId ? this.placements.get(record.hostPartId) : undefined;
    if (host) host.group.add(group);
    else this.page.viewer.scene.add(group);
    group.position.fromArray(record.position);
    group.quaternion.fromArray(record.quaternion).normalize();
    if (!placed.mountNormal && record.hostPartId) {
      const host = this.placements.get(record.hostPartId);
      if (host) {
        this.page.viewer.scene.updateMatrixWorld(true);
        const hostOrientation = host.group.getWorldQuaternion(new THREE.Quaternion());
        const worldOrientation = group.getWorldQuaternion(new THREE.Quaternion());
        const correction = new THREE.Quaternion().setFromAxisAngle(UP, this.alignmentYaw);
        const surfaceOrientation = worldOrientation.multiply(correction.invert()).multiply(sourceOrientation);
        placed.mountNormal = UP.clone()
          .applyQuaternion(surfaceOrientation)
          .applyQuaternion(hostOrientation.invert())
          .normalize();
        record.mountNormal = [placed.mountNormal.x, placed.mountNormal.y, placed.mountNormal.z];
      }
    }
    this.updateAnchorTooltip(placed);
    this.page.viewer.scene.updateMatrixWorld(true);
    this.page.viewer.invalidate();
    return placed;
  }

  private sourceOrientation(anchor: AnchorRecord): THREE.Quaternion {
    const frame = this.page.viewer.elementFrames().get(anchor.root.model)?.get(anchor.root.key);
    if (!frame) throw new Error(`Die Ausrichtung von ${anchorTypeLabel(anchor.anchorType)} ist nicht verfügbar.`);
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(...frame.axes.x),
      new THREE.Vector3(...frame.axes.y),
      new THREE.Vector3(...frame.axes.z),
    );
    return new THREE.Quaternion().setFromRotationMatrix(basis).normalize();
  }

  private updateAnchorTooltip(placement: PlacedAnchor): void {
    const host = placement.record.hostPartId
      ? this.placements.get(placement.record.hostPartId)?.part.displayName ?? "nicht mehr im Entwurf"
      : "nicht befestigt";
    const normal = this.mountNormalWorld(placement);
    this.refreshAssumedArrow(placement);
    const directionText = normal
      ? `von der Montagefläche weg (${ifcDirectionLabel([normal.x, normal.y, normal.z])})`
      : "nicht bestimmbar, solange der Anker nicht befestigt ist";
    const freedoms = placement.directions === null
      ? "im Bestand nicht bestimmbar"
      : placement.directions.length
        ? `im Bestand geometrisch offen: ${placement.directions.map((direction) => direction.label).join(", ")}`
        : "im Bestand keine geometrisch offene Richtung";
    placement.hit.userData.studioTooltip =
      `Ankertyp: ${anchorTypeLabel(placement.source.anchorType)} · Trägerbauteil: ${host} · angenommene Anschlussrichtung: ${directionText} · Bestands-Freiheitsgrade nur Info: ${freedoms}.`;
  }

  private measureBuildingYaw(): number {
    const relevant = this.page.parts.parts.filter((part) => part.type === "Fundament" || part.type === "Wand");
    const keysByModel = new Map<string, Set<string>>();
    for (const part of relevant) {
      const keys = keysByModel.get(part.model) ?? new Set<string>();
      keys.add(part.key);
      keysByModel.set(part.model, keys);
    }
    const measurements = this.page.viewer.elementPlanEdges(keysByModel);
    const rows = relevant.flatMap((part) => {
      const measurement = measurements.get(part.model)?.get(part.key);
      return measurement ? [{
        part,
        measurement,
        normalizedAngle: normalizedQuarterAngle(measurement.angleDeg),
      }] : [];
    });
    if (!rows.length) throw new Error("Gebäudewinkel konnte aus den Fundament- und Wandgeometrien nicht bestimmt werden.");
    const bins = new Map<number, number>();
    for (const row of rows) {
      const bin = Math.round(row.normalizedAngle * 10) / 10;
      bins.set(bin, (bins.get(bin) ?? 0) + row.measurement.length);
    }
    const mode = [...bins].sort((a, b) => b[1] - a[1])[0][0];
    const cluster = rows.filter((row) => Math.abs(normalizedQuarterAngle(row.normalizedAngle - mode)) < 1);
    const vectors = cluster.map(({ normalizedAngle, measurement }) => ({
      angle: THREE.MathUtils.degToRad(normalizedAngle * 4),
      weight: measurement.length,
    }));
    const sine = vectors.reduce((sum, item) => sum + Math.sin(item.angle) * item.weight, 0);
    const cosine = vectors.reduce((sum, item) => sum + Math.cos(item.angle) * item.weight, 0);
    const angleDeg = normalizedQuarterAngle(THREE.MathUtils.radToDeg(Math.atan2(sine, cosine) / 4));
    console.groupCollapsed("Studio: gemessene längste waagrechte Kanten");
    console.table(rows.map(({ part, measurement, normalizedAngle }) => ({
      typ: part.type,
      bauteil: part.displayName,
      modell: part.model,
      kantenlänge_m: Number(measurement.length.toFixed(3)),
      kantenwinkel_grad: Number(measurement.angleDeg.toFixed(4)),
      winkel_modulo_90_grad: Number(normalizedAngle.toFixed(4)),
    })));
    console.info(`Gemeinsamer Gebäudewinkel: ${angleDeg.toFixed(4)}°; Messwerte: ${rows.length}; Korrektur beim Klonen: +${angleDeg.toFixed(4)}°.`);
    console.groupEnd();
    return THREE.MathUtils.degToRad(angleDeg);
  }

  private meshesIn(group: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    return meshes;
  }

  private findGridHeight(): number {
    const bounds = this.page.viewer.elementBounds();
    const levels = this.page.parts.parts
      .filter((part) => part.type === "Fundament")
      .map((part) => bounds.get(part.model)?.get(part.key)?.min[1])
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    return levels.length ? Math.min(...levels) : 0;
  }

  private createGrid(): void {
    const styles = getComputedStyle(document.documentElement);
    const sageColor = styles.getPropertyValue("--soft").trim() || styles.getPropertyValue("--text").trim();
    const textColor = styles.getPropertyValue("--text").trim() || sageColor;
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#c8643b";
    const lineSets: Record<"minor" | "metre" | "tenMetre", number[]> = {
      minor: [],
      metre: [],
      tenMetre: [],
    };
    const half = GRID_SIZE / 2;
    for (let index = -GRID_HALF_DIVISIONS; index <= GRID_HALF_DIVISIONS; index++) {
      const category = index === 0 ? "metre"
        : index % 100 === 0 ? "tenMetre"
          : index % 10 === 0 ? "metre" : "minor";
      const offset = index * GRID_STEP;
      lineSets[category].push(offset, this.gridY - 0.003, -half, offset, this.gridY - 0.003, half);
      lineSets[category].push(-half, this.gridY - 0.003, offset, half, this.gridY - 0.003, offset);
    }
    const addLines = (positions: number[], color: string): THREE.LineBasicMaterial => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
      const lines = new THREE.LineSegments(geometry, material);
      lines.frustumCulled = false;
      this.grid.add(lines);
      return material;
    };
    this.minorGridMaterial = addLines(lineSets.minor, sageColor);
    this.metreGridMaterial = addLines(lineSets.metre, textColor);
    this.tenMetreGridMaterial = addLines(lineSets.tenMetre, sageColor);
    this.grid.add(new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, this.gridY, 0), half, accent, 0.28, 0.13));
    this.grid.add(new THREE.ArrowHelper(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, this.gridY, 0), half, sageColor, 0.28, 0.13));
    this.grid.add(new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, this.gridY, 0), half, "#4d83c4", 0.28, 0.13));
    this.grid.add(new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, this.gridY, 0), half, sageColor, 0.28, 0.13));
    this.grid.add(new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, this.gridY, 0), 1.2, "#4d83c4", 0.2, 0.1));
    this.page.viewer.scene.add(this.grid);
    this.updateGridLod();
    this.page.viewer.invalidate();
  }

  private updateGridLod = (): void => {
    const height = this.page.viewer.canvas.clientHeight;
    if (!height) return;
    const distance = this.page.viewer.camera.position.distanceTo(this.page.viewer.controls.target);
    const pixelsPerMetre = height / (
      2 * Math.tan(THREE.MathUtils.degToRad(this.page.viewer.camera.fov / 2)) * Math.max(distance, 0.01)
    );
    const smooth = (value: number, start: number, end: number): number => {
      const t = THREE.MathUtils.clamp((value - start) / (end - start), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const setOpacity = (material: THREE.LineBasicMaterial, opacity: number): void => {
      material.opacity = opacity;
      material.visible = opacity > 0.005;
    };
    setOpacity(this.minorGridMaterial, 0.3 * smooth(pixelsPerMetre * GRID_STEP, 0.55, 1.8));
    setOpacity(this.metreGridMaterial, 0.52 * smooth(pixelsPerMetre, 0.55, 2.2));
    const tenMetreSpacing = pixelsPerMetre * 10;
    setOpacity(this.tenMetreGridMaterial,
      0.24 * smooth(tenMetreSpacing, 0.45, 1.4) * (1 - smooth(tenMetreSpacing, 8, 16)));
  }
  private createAxisLabels(): void {
    for (const text of ["+X", "−X", "+Y", "−Y", "+Z"]) {
      const label = h("span", { class: "studio-grid-axis-label" }, text);
      this.viewport.append(label);
      this.axisLabels.set(text, label);
    }
    this.page.viewer.controls.addEventListener("change", this.updateAxisLabels);
    this.page.viewer.controls.addEventListener("change", this.updateGridLod);
    new ResizeObserver(() => {
      this.updateAxisLabels();
      this.updateGridLod();
    }).observe(this.page.viewer.canvas);
    this.updateAxisLabels();
  }

  private updateAxisLabels = (): void => {
    const rect = this.page.viewer.canvas.getBoundingClientRect();
    for (const [text, label] of this.axisLabels) {
      const point = this.axisPosition(text).project(this.page.viewer.camera);
      const x = (point.x * 0.5 + 0.5) * rect.width;
      const y = (-point.y * 0.5 + 0.5) * rect.height;
      const hidden = point.z < -1 || point.z > 1 || x < 0 || x > rect.width || y < 0 || y > rect.height;
      label.hidden = hidden;
      if (!hidden) {
        label.style.left = `${x}px`;
        label.style.top = `${y}px`;
      }
    }
  };

  private axisPosition(label: string): THREE.Vector3 {
    const positions: Record<string, [number, number, number]> = {
      "+X": [GRID_SIZE / 2, this.gridY, 0],
      "−X": [-GRID_SIZE / 2, this.gridY, 0],
      "+Y": [0, this.gridY, -GRID_SIZE / 2],
      "−Y": [0, this.gridY, GRID_SIZE / 2],
      "+Z": [0, this.gridY + 1.25, 0],
    };
    return new THREE.Vector3(...positions[label]);
  }

  private bindEvents(): void {
    const canvas = this.page.viewer.canvas;
    canvas.addEventListener("pointerdown", this.onPointerDown, true);
    canvas.addEventListener("pointermove", this.onPointerMove, true);
    canvas.addEventListener("pointerup", this.onPointerUp, true);
    canvas.addEventListener("pointercancel", this.onPointerUp, true);
    canvas.addEventListener("pointerleave", () => { this.tooltip.hidden = true; }, true);
    this.viewport.addEventListener("dragover", this.onDragOver);
    this.viewport.addEventListener("dragleave", this.onDragLeave);
    this.viewport.addEventListener("drop", this.onDrop);
    window.addEventListener("keydown", this.onKeyDown);
  }

  private onDragOver = (event: DragEvent): void => {
    if (!this.enabled) return;
    if (!event.dataTransfer?.types.includes("text/plain")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    this.viewport.classList.add("studio-drop-active");
  };

  private onDragLeave = (event: DragEvent): void => {
    if (!this.enabled) {
      this.viewport.classList.remove("studio-drop-active");
      return;
    }
    if (event.relatedTarget instanceof Node && this.viewport.contains(event.relatedTarget)) return;
    this.viewport.classList.remove("studio-drop-active");
  };

  private onDrop = (event: DragEvent): void => {
    this.viewport.classList.remove("studio-drop-active");
    if (!this.enabled) return;
    const encodedId = event.dataTransfer?.getData("text/plain");
    if (!encodedId) return;
    event.preventDefault();
    let id: string;
    try {
      id = decodeURIComponent(encodedId);
    } catch {
      toast("Das gezogene Bauteil enthält keine gültige Kennung.", true);
      return;
    }
    const part = this.page.parts.get(id);
    if (!part) {
      toast("Das gezogene Bauteil ist im geladenen Modell nicht vorhanden.", true);
      return;
    }
    this.place(part, this.pointOnGrid(event.clientX, event.clientY) ?? undefined);
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (!this.enabled) return;
    if (event.button !== 0) return;
    if (this.anchorPreview) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.updateAnchorPreview(this.anchorPreview, event.clientX, event.clientY);
      this.placementPointerId = event.pointerId;
      this.page.viewer.canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (this.placementPreview) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.updatePlacementPreviewFromPointer(this.placementPreview, event.clientX, event.clientY);
      this.placementPointerId = event.pointerId;
      this.page.viewer.canvas.setPointerCapture(event.pointerId);
      return;
    }
    const anchor = this.anchorAt(event.clientX, event.clientY);
    if (anchor) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.selectAnchor(anchor.source.anchorId);
      this.page.viewer.scene.updateMatrixWorld(true);
      const originalHost = anchor.record.hostPartId
        ? this.placements.get(anchor.record.hostPartId) ?? null
        : null;
      const originalWorldMatrix = anchor.group.matrixWorld.clone();
      this.page.viewer.scene.attach(anchor.group);
      this.anchorDrag = {
        placement: anchor,
        originalHost,
        originalWorldMatrix,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        surface: null,
      };
      this.page.viewer.canvas.setPointerCapture(event.pointerId);
      return;
    }
    const placement = this.placementAt(event.clientX, event.clientY);
    if (!placement) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.select(placement.part.id);
    const point = this.pointOnGrid(event.clientX, event.clientY);
    const worldPosition = placement.group.getWorldPosition(new THREE.Vector3());
    this.drag = {
      placement,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: point ? worldPosition.x - point.x : 0,
      offsetZ: point ? worldPosition.z - point.z : 0,
      moved: false,
    };
    this.page.viewer.canvas.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.enabled) return;
    if (this.anchorPreview) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.updateAnchorPreview(this.anchorPreview, event.clientX, event.clientY);
      this.updateTooltip(event.clientX, event.clientY);
      return;
    }
    if (this.placementPreview) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.updatePlacementPreviewFromPointer(this.placementPreview, event.clientX, event.clientY);
      this.updateTooltip(event.clientX, event.clientY);
      return;
    }
    if (this.anchorDrag && this.anchorDrag.pointerId === event.pointerId) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (Math.hypot(event.clientX - this.anchorDrag.startX, event.clientY - this.anchorDrag.startY) > 3) {
        this.anchorDrag.moved = true;
      }
      if (this.anchorDrag.moved) this.updateAnchorDrag(this.anchorDrag, event.clientX, event.clientY);
      return;
    }
    if (this.drag && this.drag.pointerId === event.pointerId) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const drag = this.drag;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3) drag.moved = true;
      if (!drag.moved) return;
      const surface = this.findSurface(event.clientX, event.clientY, drag.placement.part.id);
      let snapHint: string | null;
      if (surface) {
        snapHint = this.moveExistingToSurface(drag.placement, surface);
      } else {
        const point = this.pointOnGrid(event.clientX, event.clientY);
        if (!point) return;
        snapHint = this.moveExistingToGround(drag.placement, point, drag.offsetX, drag.offsetZ);
      }
      this.selectionBox?.update();
      this.page.viewer.invalidate();
      this.report(snapHint
        ? `${drag.placement.part.displayName}: ${snapHint}.`
        : `${drag.placement.part.displayName} verschieben; am 10-cm-Raster ausrichten.`);
      return;
    }
    this.updateTooltip(event.clientX, event.clientY);
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.enabled) return;
    if (this.placementPointerId === event.pointerId) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.placementPointerId = null;
      if (this.page.viewer.canvas.hasPointerCapture(event.pointerId)) {
        this.page.viewer.canvas.releasePointerCapture(event.pointerId);
      }
      if (event.type === "pointerup") {
        if (this.anchorPreview) {
          this.updateAnchorPreview(this.anchorPreview, event.clientX, event.clientY);
          this.commitAnchorPlacement();
        } else {
          this.commitPlacement();
        }
      }
      return;
    }
    if (this.anchorDrag && this.anchorDrag.pointerId === event.pointerId) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const drag = this.anchorDrag;
      this.anchorDrag = null;
      if (this.page.viewer.canvas.hasPointerCapture(event.pointerId)) {
        this.page.viewer.canvas.releasePointerCapture(event.pointerId);
      }
      if (event.type !== "pointerup" || !drag.moved) {
        const parent = drag.originalHost?.group ?? this.page.viewer.scene;
        this.page.viewer.scene.updateMatrixWorld(true);
        parent.add(drag.placement.group);
        const localMatrix = parent.matrixWorld.clone().invert().multiply(drag.originalWorldMatrix);
        localMatrix.decompose(
          drag.placement.group.position,
          drag.placement.group.quaternion,
          drag.placement.group.scale,
        );
        drag.placement.record.hostPartId = drag.originalHost?.part.id ?? null;
        this.storeAnchorTransform(drag.placement);
        this.updateAnchorTooltip(drag.placement);
        this.page.viewer.invalidate();
        return;
      }
      if (drag.surface) {
        if (!this.attachAnchor(drag.placement, drag.surface)) {
          drag.placement.record.hostPartId = null;
          this.storeAnchorTransform(drag.placement);
          return;
        }
      } else {
        drag.placement.record.hostPartId = null;
        this.storeAnchorTransform(drag.placement);
      }
      this.changed(drag.surface ? "Anker verschoben und befestigt." : "Anker gelöst.");
      return;
    }
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const moved = drag.moved;
    this.drag = null;
    if (this.page.viewer.canvas.hasPointerCapture(event.pointerId)) {
      this.page.viewer.canvas.releasePointerCapture(event.pointerId);
    }
    if (moved) this.changed(`${drag.placement.part.displayName} verschoben.`);
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled) return;
    const target = event.target;
    if (target instanceof HTMLElement
      && (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
    if (event.key.toLowerCase() === "r"
      && (this.selectedPartId || this.selectedAnchorId || this.placementPreview || this.anchorPreview)) {
      event.preventDefault();
      this.rotateSelected();
    } else if (event.key.toLowerCase() === "k"
      && (this.selectedPartId || this.placementPreview)) {
      event.preventDefault();
      this.tiltSelected();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const connectedPreview = this.placementPreview?.connection;
      const connectedSelection = this.selectedPartId
        ? this.placements.get(this.selectedPartId)?.record.connection
        : undefined;
      if (connectedPreview || connectedSelection) {
        event.preventDefault();
        this.nudgeConnectedPart(event.key === "ArrowRight" ? GRID_STEP : -GRID_STEP);
      }
    } else if ((event.key === "Delete" || event.key === "Backspace")
      && (this.selectedPartId || this.selectedAnchorId)) {
      event.preventDefault();
      this.removeSelected();
    } else if (event.key === "Escape") {
      if (this.anchorPreview) this.cancelAnchorPlacement();
      else if (this.placementPreview) this.cancelPlacement();
      else this.select(null);
    }
  };

  private updatePlacementPreviewFromPointer(
    preview: PlacementPreview,
    clientX: number,
    clientY: number,
  ): void {
    if (preview.connection) {
      this.updateConnectedPreview(preview);
      return;
    }
    const surface = this.findSurface(clientX, clientY);
    if (surface) {
      const snapHint = this.movePreviewToSurface(preview, surface);
      this.report(snapHint
        ? `Vorschau: ${snapHint}.`
        : `Vorschau auf der Oberfläche von ${surface.host.part.displayName}.`);
      return;
    }
    const point = this.pointOnGrid(clientX, clientY);
    if (point) {
      const snapHint = this.movePreview(preview, point);
      if (snapHint) this.report(`Vorschau: ${snapHint}.`);
    }
  }

  private movePreview(preview: PlacementPreview, point: THREE.Vector3): string | null {
    if (preview.connection) {
      this.updateConnectedPreview(preview);
      return null;
    }
    preview.surface = null;
    if (!preview.placed) {
      preview.record.position = this.positionAt(point, preview.bounds, preview.origin);
      return null;
    }
    const group = preview.placed.group;
    group.quaternion.copy(this.placementQuaternion(preview.record, preview.placed.alignmentYaw));
    this.placeGroupOnGround(group, preview.placed.meshes, point);
    const snapHint = this.snapToPlacedGeometry(group, preview.placed.meshes);
    this.saveWorldPosition(preview.placed);
    this.page.viewer.invalidate();
    return snapHint;
  }

  private movePreviewToSurface(preview: PlacementPreview, surface: SurfaceHit): string | null {
    preview.surface = surface;
    if (!preview.placed || preview.connection) return null;
    const group = preview.placed.group;
    group.quaternion.copy(this.placementQuaternion(preview.record, preview.placed.alignmentYaw));
    group.position.copy(surface.point);
    this.page.viewer.scene.updateMatrixWorld(true);
    const bounds = this.meshBounds(preview.placed.meshes);
    const minimum = this.boxProjectionMinimum(bounds, surface.normal);
    group.position.addScaledVector(surface.normal, surface.point.dot(surface.normal) - minimum);
    const snapHint = this.snapToPlacedGeometry(group, preview.placed.meshes);
    this.saveWorldPosition(preview.placed);
    this.page.viewer.invalidate();
    return snapHint;
  }

  private updatePreview(preview: PlacementPreview): void {
    if (!preview.placed) return;
    if (preview.connection) {
      this.updateConnectedPreview(preview);
      return;
    }
    if (preview.surface) {
      this.movePreviewToSurface(preview, preview.surface);
    } else {
      this.movePreview(preview, new THREE.Vector3(
        preview.record.position[0],
        GROUND_Y,
        preview.record.position[2],
      ));
    }
  }

  private placementQuaternion(record: StudioPlacementRecord, alignmentYaw: number): THREE.Quaternion {
    const yaw = new THREE.Quaternion().setFromAxisAngle(
      UP,
      alignmentYaw + THREE.MathUtils.degToRad(record.rotation),
    );
    const tilt = new THREE.Quaternion().setFromAxisAngle(
      TILT_AXIS,
      THREE.MathUtils.degToRad(record.tilt ?? 0),
    );
    return yaw.multiply(tilt);
  }

  private meshBounds(meshes: readonly THREE.Mesh[]): THREE.Box3 {
    const bounds = new THREE.Box3();
    for (const mesh of meshes) bounds.expandByObject(mesh);
    return bounds;
  }

  private boxProjectionMinimum(bounds: THREE.Box3, axis: THREE.Vector3): number {
    return bounds.getCenter(new THREE.Vector3()).dot(axis)
      - this.boxRadiusAlong(bounds, axis);
  }

  private setGroupWorldPosition(group: THREE.Group, worldPosition: THREE.Vector3): void {
    const localPosition = worldPosition.clone();
    if (group.parent) group.parent.worldToLocal(localPosition);
    group.position.copy(localPosition);
  }

  private placeGroupOnGround(group: THREE.Group, meshes: readonly THREE.Mesh[], point: THREE.Vector3): void {
    this.setGroupWorldPosition(group, new THREE.Vector3(this.snap(point.x), GROUND_Y, this.snap(point.z)));
    this.page.viewer.scene.updateMatrixWorld(true);
    const bounds = this.meshBounds(meshes);
    const worldPosition = group.getWorldPosition(new THREE.Vector3());
    worldPosition.y += GROUND_Y - bounds.min.y;
    this.setGroupWorldPosition(group, worldPosition);
    this.page.viewer.scene.updateMatrixWorld(true);
  }

  private keepPlacementOnSupport(placement: PlacedPart): void {
    const bounds = this.meshBounds(placement.meshes);
    if (Math.abs(bounds.min.y - GROUND_Y) <= SNAP_TOLERANCE) {
      const position = placement.group.getWorldPosition(new THREE.Vector3());
      this.placeGroupOnGround(placement.group, placement.meshes, position);
    }
    this.saveWorldPosition(placement);
  }

  private saveWorldPosition(placement: PlacedPart): void {
    this.page.viewer.scene.updateMatrixWorld(true);
    const position = placement.group.getWorldPosition(new THREE.Vector3());
    placement.record.position = [position.x, position.y, position.z];
    if (placement.record.connection) {
      placement.record.connection.localPosition = [
        placement.group.position.x,
        placement.group.position.y,
        placement.group.position.z,
      ];
      placement.record.connection.localQuaternion = [
        placement.group.quaternion.x,
        placement.group.quaternion.y,
        placement.group.quaternion.z,
        placement.group.quaternion.w,
      ];
    }
  }

  private moveExistingToGround(
    placement: PlacedPart,
    point: THREE.Vector3,
    offsetX: number,
    offsetZ: number,
  ): string | null {
    this.setGroupWorldPosition(placement.group, new THREE.Vector3(
      this.snap(point.x + offsetX),
      GROUND_Y,
      this.snap(point.z + offsetZ),
    ));
    this.page.viewer.scene.updateMatrixWorld(true);
    const bounds = this.meshBounds(placement.meshes);
    const worldPosition = placement.group.getWorldPosition(new THREE.Vector3());
    worldPosition.y += GROUND_Y - bounds.min.y;
    this.setGroupWorldPosition(placement.group, worldPosition);
    this.page.viewer.scene.updateMatrixWorld(true);
    const snapHint = this.snapToPlacedGeometry(placement.group, placement.meshes, placement.part.id);
    this.saveWorldPosition(placement);
    return snapHint;
  }

  private moveExistingToSurface(placement: PlacedPart, surface: SurfaceHit): string | null {
    const worldPosition = surface.point.clone();
    this.setGroupWorldPosition(placement.group, worldPosition);
    this.page.viewer.scene.updateMatrixWorld(true);
    const bounds = this.meshBounds(placement.meshes);
    const minimum = this.boxProjectionMinimum(bounds, surface.normal);
    worldPosition.addScaledVector(surface.normal, surface.point.dot(surface.normal) - minimum);
    this.setGroupWorldPosition(placement.group, worldPosition);
    this.page.viewer.scene.updateMatrixWorld(true);
    const snapHint = this.snapToPlacedGeometry(placement.group, placement.meshes, placement.part.id);
    this.saveWorldPosition(placement);
    return snapHint ?? `auf Fläche von ${surface.host.part.displayName} gefangen`;
  }

  private snapToPlacedGeometry(
    group: THREE.Group,
    meshes: readonly THREE.Mesh[],
    excludePartId?: string,
  ): string | null {
    const movingBounds = this.meshBounds(meshes);
    const movingFaces = [
      [movingBounds.min.x, movingBounds.max.x],
      [movingBounds.min.y, movingBounds.max.y],
      [movingBounds.min.z, movingBounds.max.z],
    ];
    let best: { delta: THREE.Vector3; distance: number; relations: number; target: PlacedPart } | null = null;

    for (const target of this.placements.values()) {
      if (target.part.id === excludePartId) continue;
      const targetBounds = this.meshBounds(target.meshes);
      const targetFaces = [
        [targetBounds.min.x, targetBounds.max.x],
        [targetBounds.min.y, targetBounds.max.y],
        [targetBounds.min.z, targetBounds.max.z],
      ];
      const offsets = movingFaces.map((faces, axis) => {
        const values = [0];
        for (const movingFace of faces) for (const targetFace of targetFaces[axis]) {
          const offset = targetFace - movingFace;
          if (Math.abs(offset) <= SNAP_TOLERANCE && Math.abs(offset) > 0.001) values.push(offset);
        }
        return [...new Set(values)];
      });

      for (const dx of offsets[0]) for (const dy of offsets[1]) for (const dz of offsets[2]) {
        const delta = new THREE.Vector3(dx, dy, dz);
        const distance = delta.length();
        if (distance < 0.001 || distance > SNAP_TOLERANCE || (best && distance > best.distance)) continue;
        const candidate = movingBounds.clone().translate(delta);
        const gaps = [
          Math.max(0, targetBounds.min.x - candidate.max.x, candidate.min.x - targetBounds.max.x),
          Math.max(0, targetBounds.min.y - candidate.max.y, candidate.min.y - targetBounds.max.y),
          Math.max(0, targetBounds.min.z - candidate.max.z, candidate.min.z - targetBounds.max.z),
        ];
        if (gaps.some((gap) => gap > SNAP_TOLERANCE)) continue;
        const alignedAxes = [
          [candidate.min.x, candidate.max.x, targetBounds.min.x, targetBounds.max.x],
          [candidate.min.y, candidate.max.y, targetBounds.min.y, targetBounds.max.y],
          [candidate.min.z, candidate.max.z, targetBounds.min.z, targetBounds.max.z],
        ].filter(([aMin, aMax, bMin, bMax]) =>
          Math.abs(aMin - bMin) <= SNAP_TOLERANCE || Math.abs(aMin - bMax) <= SNAP_TOLERANCE
          || Math.abs(aMax - bMin) <= SNAP_TOLERANCE || Math.abs(aMax - bMax) <= SNAP_TOLERANCE).length;
        if (!best || distance < best.distance - 1e-6
          || (Math.abs(distance - best.distance) <= 1e-6 && alignedAxes > best.relations)) {
          best = { delta, distance, relations: alignedAxes, target };
        }
      }
    }

    if (!best) return null;
    const worldPosition = group.getWorldPosition(new THREE.Vector3()).add(best.delta);
    this.setGroupWorldPosition(group, worldPosition);
    this.page.viewer.scene.updateMatrixWorld(true);
    const relation = best.relations >= 3 ? "Ecke" : best.relations === 2 ? "Kante" : "Fläche";
    return `an ${best.target.part.displayName} (${relation}) gefangen`;
  }

  private updateConnectedPreview(preview: PlacementPreview): void {
    const placed = preview.placed;
    const connection = preview.connection;
    if (!placed || !connection) return;

    this.page.viewer.scene.updateMatrixWorld(true);
    const anchorBox = new THREE.Box3();
    for (const mesh of connection.anchor.meshes) anchorBox.expandByObject(mesh);
    const mountingDirection = this.mountNormalWorld(connection.anchor);
    const fit = connection.fit;
    if (!fit?.valid || !fit.allowedDirections.length || !mountingDirection) {
      placed.group.position.copy(anchorBox.getCenter(new THREE.Vector3()));
      this.setConnectionPreviewInvalid(placed, true);
      this.page.viewer.invalidate();
      return;
    }

    const direction = mountingDirection;
    const align = new THREE.Quaternion().setFromUnitVectors(UP, direction);
    placed.group.quaternion.copy(align.multiply(
      this.placementQuaternion(placed.record, placed.alignmentYaw),
    ));
    placed.group.position.set(0, 0, 0);
    this.page.viewer.scene.updateMatrixWorld(true);
    const partBox = new THREE.Box3();
    for (const mesh of placed.meshes) partBox.expandByObject(mesh);
    const anchorRadius = this.boxRadiusAlong(anchorBox, direction);
    const partRadius = this.boxRadiusAlong(partBox, direction);
    const anchorFaceCenter = anchorBox.getCenter(new THREE.Vector3())
      .addScaledVector(direction, anchorRadius);
    const partFaceCenter = partBox.getCenter(new THREE.Vector3())
      .addScaledVector(direction, -partRadius);
    placed.group.position.copy(anchorFaceCenter).sub(partFaceCenter);
    const axis = this.connectionAxis(placed);
    if (axis) placed.group.position.addScaledVector(axis, connection.lateralOffsetM);
    placed.record.position = [placed.group.position.x, placed.group.position.y, placed.group.position.z];
    this.setConnectionPreviewInvalid(placed, false);
    this.page.viewer.invalidate();
  }

  private connectionAxis(placement: PlacedPart): THREE.Vector3 | null {
    const measurement = measurePlanEdge(placement.meshes);
    if (!measurement) return null;
    const radians = THREE.MathUtils.degToRad(measurement.angleDeg);
    return new THREE.Vector3(Math.cos(radians), 0, Math.sin(radians)).normalize();
  }

  private mountNormalWorld(placement: PlacedAnchor): THREE.Vector3 | null {
    if (!placement.mountNormal || !placement.record.hostPartId) return null;
    const host = this.placements.get(placement.record.hostPartId);
    if (!host) return null;
    const orientation = host.group.getWorldQuaternion(new THREE.Quaternion());
    return placement.mountNormal.clone().applyQuaternion(orientation).normalize();
  }

  private refreshAssumedArrow(placement: PlacedAnchor): void {
    const normal = this.mountNormalWorld(placement);
    if (!normal) {
      placement.assumedArrow.visible = false;
      return;
    }
    this.page.viewer.scene.updateMatrixWorld(true);
    const groupOrientation = placement.group.getWorldQuaternion(new THREE.Quaternion());
    placement.assumedArrow.setDirection(normal.applyQuaternion(groupOrientation.invert()).normalize());
    placement.assumedArrow.visible = true;
  }

  private boxRadiusAlong(box: THREE.Box3, direction: THREE.Vector3): number {
    const size = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    return Math.abs(direction.x) * size.x + Math.abs(direction.y) * size.y + Math.abs(direction.z) * size.z;
  }

  private setConnectionPreviewInvalid(placement: PlacedPart, invalid: boolean): void {
    for (const mesh of placement.meshes) {
      const state = mesh.userData.connectionPreviewMaterials as {
        original: THREE.Material | THREE.Material[];
        preview: THREE.Material | THREE.Material[];
      } | undefined;
      if (invalid && !state) {
        const original = mesh.material;
        const preview = Array.isArray(original)
          ? original.map((material) => material.clone())
          : original.clone();
        const materials = Array.isArray(preview) ? preview : [preview];
        const color = new THREE.Color(
          getComputedStyle(document.documentElement).getPropertyValue("--red").trim() || "#c8643b",
        );
        materials.forEach((material) => {
          if ("color" in material) (material as THREE.MeshStandardMaterial).color.copy(color);
          if ("emissive" in material) (material as THREE.MeshStandardMaterial).emissive.copy(color);
        });
        mesh.userData.connectionPreviewMaterials = { original, preview };
        mesh.material = preview;
      } else if (!invalid && state) {
        mesh.material = state.original;
        (Array.isArray(state.preview) ? state.preview : [state.preview]).forEach((material) => material.dispose());
        delete mesh.userData.connectionPreviewMaterials;
      }
    }
  }

  private connectionFailure(preview: PlacementPreview): string {
    const connection = preview.connection;
    const fit = preview.connection?.fit;
    if (connection && fit && !fit.allowedDirections.length) {
      return this.mountNormalWorld(connection.anchor)
        ? `Anker ${connection.anchor.source.anchorId}: Anschlussrichtung konnte nicht bestimmt werden.`
        : `Anker ${connection.anchor.source.anchorId} muss auf einer Bauteilfläche befestigt sein, damit die angenommene Anschlussrichtung feststeht.`;
    }
    const reasons = fit?.reasons ?? [];
    return reasons.length
      ? `Anschluss nicht möglich: ${reasons.join(" ")}`
      : "Anschluss nicht möglich: Regeln oder Freiheitsgrade des Ankers fehlen.";
  }

  private updateAnchorPreview(preview: AnchorPreview, clientX: number, clientY: number): void {
    if (!preview.placed) return;
    const surface = this.findSurface(clientX, clientY);
    preview.surface = surface;
    if (!surface) {
      preview.placed.group.visible = false;
      this.tooltip.hidden = true;
      this.report("Anker auf eine sichtbare Fläche eines platzierten Bauteils bewegen.");
      this.page.viewer.invalidate();
      return;
    }
    preview.placed.group.visible = true;
    this.applyAnchorSurfaceTransform(preview.placed, surface);
    preview.record.hostPartId = surface.host.part.id;
    preview.placed.record.hostPartId = surface.host.part.id;
    this.updateAnchorTooltip(preview.placed);
    this.page.viewer.invalidate();
  }

  private updateAnchorDrag(drag: AnchorDragState, clientX: number, clientY: number): void {
    const surface = this.findSurface(clientX, clientY);
    drag.surface = surface;
    if (!surface) {
      drag.placement.record.hostPartId = null;
      this.updateAnchorTooltip(drag.placement);
      this.tooltip.hidden = true;
      this.report("Anker über eine Bauteilfläche ziehen. Zum Lösen außerhalb der Bauteile loslassen.");
      this.page.viewer.invalidate();
      return;
    }
    this.applyAnchorSurfaceTransform(drag.placement, surface);
    drag.placement.record.hostPartId = surface.host.part.id;
    this.updateAnchorTooltip(drag.placement);
    this.report(`${drag.placement.name} auf ${surface.host.part.displayName} verschieben.`);
    this.page.viewer.invalidate();
  }

  private applyAnchorSurfaceTransform(placement: PlacedAnchor, surface: SurfaceHit): void {
    const normal = surface.normal.clone().normalize();
    const tangent = surface.tangent.clone().projectOnPlane(normal);
    if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0).projectOnPlane(normal);
    if (tangent.lengthSq() < 1e-8) tangent.set(0, 0, 1).projectOnPlane(normal);
    tangent.normalize();
    const zAxis = tangent.clone().cross(normal).normalize();
    const xAxis = normal.clone().cross(zAxis).normalize();
    const targetOrientation = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(xAxis, normal, zAxis),
    );
    targetOrientation.multiply(new THREE.Quaternion().setFromAxisAngle(
      UP,
      THREE.MathUtils.degToRad(placement.record.rotation),
    ));
    const correction = new THREE.Quaternion().setFromAxisAngle(UP, this.alignmentYaw);
    placement.group.position.copy(surface.point);
    placement.group.quaternion.copy(
      targetOrientation.multiply(placement.sourceOrientation.clone().invert()).multiply(correction),
    );
    const hostOrientation = surface.host.group.getWorldQuaternion(new THREE.Quaternion()).invert();
    placement.mountNormal = normal.clone().applyQuaternion(hostOrientation).normalize();
    placement.record.mountNormal = [
      placement.mountNormal.x,
      placement.mountNormal.y,
      placement.mountNormal.z,
    ];
    placement.record.alignmentVersion = 1;
    this.page.viewer.scene.updateMatrixWorld(true);
    let residual = this.measureAnchorResidual(placement, surface);
    if (residual !== null && Math.abs(residual) >= 0.1) {
      placement.group.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(
        normal,
        THREE.MathUtils.degToRad(-residual),
      ));
      this.page.viewer.scene.updateMatrixWorld(true);
      residual = this.measureAnchorResidual(placement, surface);
    }
    placement.alignmentResidualDeg = residual;
    this.selectionBox?.update();
  }

  private measureAnchorResidual(placement: PlacedAnchor, surface: SurfaceHit): number | null {
    const anchorEdge = measureEdgeInPlane(placement.meshes, surface.normal, surface.tangent);
    const hostEdge = measureEdgeInPlane(surface.host.meshes, surface.normal, surface.tangent);
    if (!anchorEdge || !hostEdge) return null;
    return normalizedQuarterAngle(anchorEdge.angleDeg - hostEdge.angleDeg);
  }

  private logAnchorAlignment(placement: PlacedAnchor, surface: SurfaceHit): void {
    this.page.viewer.scene.updateMatrixWorld(true);
    const anchorEdge = measureEdgeInPlane(placement.meshes, surface.normal, surface.tangent);
    const hostEdge = measureEdgeInPlane(surface.host.meshes, surface.normal, surface.tangent);
    const residual = this.measureAnchorResidual(placement, surface);
    placement.alignmentResidualDeg = residual;
    console.info("Studio: Anker-Ausrichtung nach dem Platzieren", {
      ankertyp: anchorTypeLabel(placement.source.anchorType),
      traegerbauteil: surface.host.part.displayName,
      angewendeteWinkelkorrekturGrad: THREE.MathUtils.radToDeg(this.alignmentYaw),
      gemessenerAnkerkantenwinkelGrad: anchorEdge?.angleDeg ?? null,
      gemessenerTraegerkantenwinkelGrad: hostEdge?.angleDeg ?? null,
      RestwinkelZumRasterGrad: residual,
      innerhalbToleranz: residual !== null && Math.abs(residual) < 0.1,
    });
  }

  private findSurface(clientX: number, clientY: number, excludePartId?: string): SurfaceHit | null {
    if (!this.setRayFromPointer(clientX, clientY)) return null;
    let best: { host: PlacedPart; point: THREE.Vector3; normal: THREE.Vector3; distance: number } | null = null;
    for (const host of this.placements.values()) {
      if (host.part.id === excludePartId) continue;
      const intersection = this.raycaster.intersectObjects(host.meshes, false)[0];
      if (!intersection || (best && intersection.distance >= best.distance) || !intersection.face) continue;
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(intersection.object.matrixWorld);
      const normal = intersection.face.normal.clone().applyMatrix3(normalMatrix).normalize();
      if (normal.dot(this.raycaster.ray.direction) > 0) normal.negate();
      best = { host, point: intersection.point.clone(), normal, distance: intersection.distance };
    }
    if (!best) return null;
    const edge = measurePlanEdge(best.host.meshes);
    const angle = THREE.MathUtils.degToRad(edge?.angleDeg ?? 0);
    const tangent = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    tangent.projectOnPlane(best.normal);
    if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0).projectOnPlane(best.normal);
    if (tangent.lengthSq() < 1e-8) tangent.set(0, 0, 1).projectOnPlane(best.normal);
    return {
      host: best.host,
      point: best.point,
      normal: best.normal,
      tangent: tangent.normalize(),
    };
  }

  private attachAnchor(placement: PlacedAnchor, surface: SurfaceHit): boolean {
    const residual = this.measureAnchorResidual(placement, surface);
    if (residual === null || Math.abs(residual) >= 0.1) {
      this.reportError(new Error(
        `Der Anker liegt noch ${residual === null ? "nicht messbar" : `${residual.toFixed(3)}°`} zur Trägerkante verdreht. Er wurde nicht befestigt.`,
      ));
      return false;
    }
    surface.host.group.attach(placement.group);
    placement.record.hostPartId = surface.host.part.id;
    this.storeAnchorTransform(placement);
    this.updateAnchorTooltip(placement);
    this.logAnchorAlignment(placement, surface);
    return true;
  }

  private storeAnchorTransform(placement: PlacedAnchor): void {
    placement.record.position = [
      placement.group.position.x,
      placement.group.position.y,
      placement.group.position.z,
    ];
    placement.record.quaternion = [
      placement.group.quaternion.x,
      placement.group.quaternion.y,
      placement.group.quaternion.z,
      placement.group.quaternion.w,
    ];
    placement.record.mountNormal = placement.record.hostPartId && placement.mountNormal
      ? [placement.mountNormal.x, placement.mountNormal.y, placement.mountNormal.z]
      : null;
  }

  private commitAnchorPlacement(): void {
    const preview = this.anchorPreview;
    if (!preview) return;
    if (!preview.placed || !preview.surface) {
      this.report("Zum Befestigen muss die Ankervorschau eine Fläche eines platzierten Bauteils treffen.");
      return;
    }
    const residual = preview.placed.alignmentResidualDeg;
    if (residual === null || Math.abs(residual) >= 0.1) {
      this.reportError(new Error(
        `Der Anker liegt noch ${residual === null ? "nicht messbar" : `${residual.toFixed(3)}°`} zur Trägerkante verdreht. Die Platzierung wurde nicht gespeichert.`,
      ));
      return;
    }
    if (!this.attachAnchor(preview.placed, preview.surface)) return;
    this.anchorPreview = null;
    this.placementPointerId = null;
    this.pendingAnchorIds.delete(preview.source.anchorId);
    this.anchorPlacements.set(preview.source.anchorId, preview.placed);
    this.anchorRecords.push(preview.record);
    this.selectAnchor(preview.source.anchorId);
    this.changed(`Anker befestigt (Restwinkel ${residual.toFixed(4).replace(".", ",")}°).`);
  }

  private cancelAnchorPlacement(): void {
    const preview = this.anchorPreview;
    if (!preview) return;
    this.anchorPreview = null;
    if (this.placementPointerId !== null
      && this.page.viewer.canvas.hasPointerCapture(this.placementPointerId)) {
      this.page.viewer.canvas.releasePointerCapture(this.placementPointerId);
    }
    this.placementPointerId = null;
    this.pendingAnchorIds.delete(preview.source.anchorId);
    if (preview.placed) this.disposeGroup(preview.placed.group);
    this.select(null);
    this.report("Ankerplatzierung abgebrochen; der Anker bleibt im Lager.");
  }

  private commitPlacement(): void {
    const preview = this.placementPreview;
    if (!preview) return;
    if (!preview.placed) {
      this.report("Die Bauteilgeometrie wird noch geladen. Bitte kurz warten.");
      return;
    }
    if (preview.connection) {
      const fit = preview.connection.fit;
      if (!fit?.valid || !fit.allowedDirections.length) {
        this.reportError(new Error(this.connectionFailure(preview)));
        return;
      }
      const direction = fit.allowedDirections[
        preview.connection.directionIndex % fit.allowedDirections.length
      ];
      this.setConnectionPreviewInvalid(preview.placed, false);
      this.page.viewer.scene.updateMatrixWorld(true);
      preview.connection.anchor.group.attach(preview.placed.group);
      this.page.viewer.scene.updateMatrixWorld(true);
      const worldPosition = preview.placed.group.getWorldPosition(new THREE.Vector3());
      preview.record.position = [worldPosition.x, worldPosition.y, worldPosition.z];
      preview.record.connection = {
        anchorId: preview.connection.anchor.source.anchorId,
        direction: [...direction.vector],
        localPosition: [
          preview.placed.group.position.x,
          preview.placed.group.position.y,
          preview.placed.group.position.z,
        ],
        localQuaternion: [
          preview.placed.group.quaternion.x,
          preview.placed.group.quaternion.y,
          preview.placed.group.quaternion.z,
          preview.placed.group.quaternion.w,
        ],
      };
    }
    this.placementPreview = null;
    this.placementPointerId = null;
    this.pendingPartIds.delete(preview.part.id);
    this.placements.set(preview.part.id, preview.placed);
    this.records.push(preview.record);
    this.select(preview.part.id);
    this.changed(`${preview.part.displayName} platziert.`);
  }

  private cancelPlacement(): void {
    const preview = this.placementPreview;
    if (!preview) return;
    this.placementPreview = null;
    if (this.placementPointerId !== null
      && this.page.viewer.canvas.hasPointerCapture(this.placementPointerId)) {
      this.page.viewer.canvas.releasePointerCapture(this.placementPointerId);
    }
    this.placementPointerId = null;
    this.pendingPartIds.delete(preview.part.id);
    if (preview.placed) {
      this.setConnectionPreviewInvalid(preview.placed, false);
      this.disposeGroup(preview.placed.group);
    }
    this.select(null);
    this.report(`Platzieren abgebrochen; ${preview.part.displayName} bleibt im Lager.`);
  }

  private detachSelectedAnchor(): void {
    const placement = this.selectedAnchorId ? this.anchorPlacements.get(this.selectedAnchorId) : undefined;
    if (!placement || !placement.record.hostPartId) return;
    this.page.viewer.scene.updateMatrixWorld(true);
    this.page.viewer.scene.attach(placement.group);
    placement.record.hostPartId = null;
    placement.mountNormal = null;
    this.storeAnchorTransform(placement);
    this.updateAnchorTooltip(placement);
    this.changed("Anker vom Trägerbauteil gelöst.");
  }

  private pointOnGrid(clientX: number, clientY: number): THREE.Vector3 | null {
    if (!this.setRayFromPointer(clientX, clientY)) return null;
    return this.raycaster.ray.intersectPlane(this.floor, new THREE.Vector3());
  }

  private setRayFromPointer(clientX: number, clientY: number): boolean {
    const rect = this.page.viewer.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.page.viewer.camera);
    return true;
  }

  private placementAt(clientX: number, clientY: number): PlacedPart | null {
    if (!this.setRayFromPointer(clientX, clientY)) return null;
    for (const placement of this.placements.values()) {
      if (this.raycaster.intersectObjects(placement.meshes, false).length) return placement;
    }
    return null;
  }

  private anchorAt(clientX: number, clientY: number): PlacedAnchor | null {
    if (!this.setRayFromPointer(clientX, clientY)) return null;
    const hit = this.raycaster.intersectObjects(this.anchorPickables, false)[0]?.object;
    return hit ? [...this.anchorPlacements.values()].find((placement) => placement.hit === hit) ?? null : null;
  }

  private updateTooltip(clientX: number, clientY: number): void {
    if (!this.setRayFromPointer(clientX, clientY)) return;
    const anchorHit = this.raycaster.intersectObjects(this.anchorPickables, false)[0]?.object;
    const connectedPart = [...this.placements.values()].find((placement) =>
      placement.record.connection
      && this.raycaster.intersectObjects(placement.meshes, false).length > 0);
    const connectedAnchor = connectedPart?.record.connection
      ? this.anchorPlacements.get(connectedPart.record.connection.anchorId)
      : undefined;
    const message = typeof anchorHit?.userData.studioTooltip === "string"
      ? anchorHit.userData.studioTooltip
      : connectedPart && connectedAnchor
        ? `${connectedPart.part.displayName} · angeschlossen an Anker ${anchorTypeLabel(connectedAnchor.source.anchorType)} (${connectedAnchor.source.anchorId}).`
        : undefined;
    if (typeof message !== "string") {
      this.tooltip.hidden = true;
      return;
    }
    const parentRect = this.viewport.getBoundingClientRect();
    this.tooltip.textContent = message;
    this.tooltip.style.left = `${clientX - parentRect.left + 12}px`;
    this.tooltip.style.top = `${clientY - parentRect.top + 12}px`;
    this.tooltip.hidden = false;
  }

  private positionAt(point: THREE.Vector3, bounds: Bounds, origin: THREE.Vector3): [number, number, number] {
    return [
      this.snap(point.x),
      GROUND_Y - (bounds.min[1] - origin.y),
      this.snap(point.z),
    ];
  }

  private nextPosition(bounds: Bounds): [number, number, number] {
    const sizeX = bounds.max[0] - bounds.min[0];
    const sizeZ = bounds.max[2] - bounds.min[2];
    const stepX = Math.max(GRID_STEP, Math.ceil((sizeX + GRID_STEP) / GRID_STEP) * GRID_STEP);
    const stepZ = Math.max(GRID_STEP, Math.ceil((sizeZ + GRID_STEP) / GRID_STEP) * GRID_STEP);
    const target = this.page.viewer.controls.target;
    const baseX = this.snap(target.x);
    const baseZ = this.snap(target.z);
    const modelBounds = [...this.page.viewer.elementBounds().values()]
      .flatMap((byKey) => [...byKey.values()]);
    let firstFree: [number, number, number] | null = null;
    for (let radius = 0; radius < 40; radius++) {
      for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== radius) continue;
        const candidate = new THREE.Vector3(baseX + x * stepX, 0, baseZ + z * stepZ);
        const candidateBox = new THREE.Box3(
          new THREE.Vector3(candidate.x - sizeX / 2, -Infinity, candidate.z - sizeZ / 2),
          new THREE.Vector3(candidate.x + sizeX / 2, Infinity, candidate.z + sizeZ / 2),
        );
        const overlapsModel = modelBounds.some((modelBounds) =>
          candidateBox.min.x <= modelBounds.max[0] && candidateBox.max.x >= modelBounds.min[0]
          && candidateBox.min.z <= modelBounds.max[2] && candidateBox.max.z >= modelBounds.min[2]);
        const occupied = overlapsModel || [...this.placements.values()].some((placement) => {
          const box = new THREE.Box3().setFromObject(placement.group);
          box.min.y = -Infinity;
          box.max.y = Infinity;
          return candidateBox.intersectsBox(box);
        });
        if (occupied) continue;
        const position: [number, number, number] = [
          this.snap(candidate.x),
          GROUND_Y - (bounds.min[1] - centre(bounds).y),
          this.snap(candidate.z),
        ];
        if (!firstFree) firstFree = position;
        const projected = new THREE.Vector3(
          candidate.x,
          GROUND_Y + (bounds.max[1] - bounds.min[1]) / 2,
          candidate.z,
        ).project(this.page.viewer.camera);
        if (projected.x >= -0.9 && projected.x <= 0.9
          && projected.y >= -0.8 && projected.y <= 0.75
          && projected.z >= -1 && projected.z <= 1) return position;
      }
    }
    return firstFree ?? [baseX, GROUND_Y - (bounds.min[1] - centre(bounds).y), baseZ];
  }

  private partBounds(part: Part): Bounds | null {
    return this.page.viewer.elementBounds().get(part.model)?.get(part.key) ?? null;
  }

  private snap(value: number): number {
    return Math.round(value / GRID_STEP) * GRID_STEP;
  }

  private select(partIdValue: string | null): void {
    this.selectedPartId = partIdValue;
    this.selectedAnchorId = null;
    this.options.onAnchorSelected(null, null);
    this.rotateButton.disabled = !partIdValue && !this.placementPreview && !this.anchorPreview;
    this.tiltButton.disabled = !partIdValue && !this.placementPreview;
    this.removeButton.disabled = !partIdValue;
    this.detachButton.disabled = true;
    this.clearSelectionBox();
    const placement = partIdValue ? this.placements.get(partIdValue) : undefined;
    if (placement) {
      this.selectionBox = new THREE.BoxHelper(placement.group, 0xc8643b);
      this.page.viewer.scene.add(this.selectionBox);
      this.report(`${placement.part.displayName} ausgewählt · ziehen zum Verschieben.`);
    }
    this.page.viewer.invalidate();
  }

  private selectAnchor(anchorId: string | null): void {
    this.selectedAnchorId = anchorId;
    this.selectedPartId = null;
    const placement = anchorId ? this.anchorPlacements.get(anchorId) : undefined;
    const normal = placement ? this.mountNormalWorld(placement) : null;
    this.options.onAnchorSelected(
      anchorId,
      normal ? [normal.x, normal.y, normal.z] : null,
    );
    this.rotateButton.disabled = !anchorId && !this.placementPreview && !this.anchorPreview;
    this.tiltButton.disabled = true;
    this.removeButton.disabled = !anchorId;
    this.detachButton.disabled = !placement?.record.hostPartId;
    this.clearSelectionBox();
    if (placement) {
      this.selectionBox = new THREE.BoxHelper(placement.group, 0xc8643b);
      this.page.viewer.scene.add(this.selectionBox);
      const host = placement.record.hostPartId
        ? this.placements.get(placement.record.hostPartId)?.part.displayName ?? "unbekannt"
        : "nicht befestigt";
      this.report(`${placement.name} ausgewählt · Trägerbauteil: ${host} · ziehen zum Verschieben.`);
    }
    this.page.viewer.invalidate();
  }

  private rotateSelected(): void {
    const connectedPreview = this.placementPreview;
    if (connectedPreview && connectedPreview.connection) {
      const preview = connectedPreview;
      const connection = connectedPreview.connection;
      const directions = connection.fit?.allowedDirections ?? [];
      if (!directions.length) {
        this.reportError(new Error(this.connectionFailure(preview)));
        return;
      }
      const rotatesOnSurface = connection.fit?.rule?.allowedDirections === "mounting-surface-normal";
      if (rotatesOnSurface) {
        preview.record.rotation = ((preview.record.rotation + 90) % 360) as QuarterTurn;
      } else {
        connection.directionIndex = (connection.directionIndex + 1) % directions.length;
      }
      this.updateConnectedPreview(preview);
      this.report(rotatesOnSurface
        ? "Vorschau um 90° auf der Anschlussfläche gedreht."
        : `Vorschauausrichtung geändert (${connection.directionIndex + 1}/${directions.length} erlaubte Richtungen).`);
      return;
    }
    if (this.anchorPreview) {
      const preview = this.anchorPreview;
      preview.record.rotation = ((preview.record.rotation + 90) % 360) as QuarterTurn;
      if (preview.placed && preview.surface) this.applyAnchorSurfaceTransform(preview.placed, preview.surface);
      this.page.viewer.invalidate();
      this.report("Ankervorschau um 90° gedreht. Klick befestigt, Esc bricht ab.");
      return;
    }
    if (this.placementPreview) {
      this.placementPreview.record.rotation =
        ((this.placementPreview.record.rotation + 90) % 360) as QuarterTurn;
      this.updatePreview(this.placementPreview);
      this.report("Vorschau um 90° gedreht. Klick setzt ab, Esc bricht ab.");
      return;
    }
    const anchor = this.selectedAnchorId ? this.anchorPlacements.get(this.selectedAnchorId) : undefined;
    if (anchor) {
      anchor.record.rotation = ((anchor.record.rotation + 90) % 360) as QuarterTurn;
      anchor.group.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2));
      this.storeAnchorTransform(anchor);
      this.updateAnchorTooltip(anchor);
      this.selectionBox?.update();
      this.changed("Anker um 90° gedreht.");
      return;
    }
    const placement = this.selectedPartId ? this.placements.get(this.selectedPartId) : undefined;
    if (!placement) return;
    if (placement.record.connection) {
      const connection = placement.record.connection;
      const anchor = this.anchorPlacements.get(connection.anchorId);
      const direction = anchor ? this.mountNormalWorld(anchor) : null;
      if (!anchor || !direction) {
        this.reportError(new Error("Die angenommene Anschlussrichtung des Ankers ist nicht bestimmbar."));
        return;
      }
      placement.record.rotation = ((placement.record.rotation + 90) % 360) as QuarterTurn;
      const anchorWorldOrientation = anchor.group.getWorldQuaternion(new THREE.Quaternion());
      const worldOrientation = new THREE.Quaternion().setFromUnitVectors(UP, direction)
        .multiply(this.placementQuaternion(placement.record, placement.alignmentYaw));
      placement.group.quaternion.copy(anchorWorldOrientation.clone().invert().multiply(worldOrientation));
      this.page.viewer.scene.updateMatrixWorld(true);
      this.saveWorldPosition(placement);
      this.selectionBox?.update();
      this.changed(`${placement.part.displayName} um 90° auf der Anschlussfläche gedreht.`);
      return;
    }
    const rotation = ((placement.record.rotation + 90) % 360) as QuarterTurn;
    placement.record.rotation = rotation;
    placement.group.quaternion.copy(this.placementQuaternion(placement.record, placement.alignmentYaw));
    this.keepPlacementOnSupport(placement);
    this.selectionBox?.update();
    this.changed(`${placement.part.displayName} um 90° gedreht.`);
  }

  private tiltSelected(): void {
    const preview = this.placementPreview;
    if (preview) {
      preview.record.tilt = (((preview.record.tilt ?? 0) + 90) % 360) as QuarterTurn;
      this.updatePreview(preview);
      this.report(`Vorschau gekippt (${preview.record.tilt}°). K setzt weiter, R dreht um 90°.`);
      return;
    }

    const placement = this.selectedPartId ? this.placements.get(this.selectedPartId) : undefined;
    if (!placement) return;
    placement.record.tilt = (((placement.record.tilt ?? 0) + 90) % 360) as QuarterTurn;
    if (placement.record.connection) {
      const connection = placement.record.connection;
      const anchor = this.anchorPlacements.get(connection.anchorId);
      if (anchor) {
        const anchorOrientation = anchor.group.getWorldQuaternion(new THREE.Quaternion());
        const localDirection = new THREE.Vector3(...connection.direction)
          .applyQuaternion(anchor.sourceOrientation.clone().invert())
          .normalize();
        const worldDirection = localDirection.applyQuaternion(anchorOrientation).normalize();
        const worldOrientation = new THREE.Quaternion().setFromUnitVectors(UP, worldDirection)
          .multiply(this.placementQuaternion(placement.record, placement.alignmentYaw));
        placement.group.quaternion.copy(anchorOrientation.clone().invert().multiply(worldOrientation));
      }
    } else {
      placement.group.quaternion.copy(this.placementQuaternion(placement.record, placement.alignmentYaw));
    }
    this.keepPlacementOnSupport(placement);
    this.selectionBox?.update();
    this.changed(`${placement.part.displayName} um 90° gekippt.`);
  }

  private nudgeConnectedPart(distance: number): void {
    const preview = this.placementPreview;
    if (preview?.connection) {
      const connection = preview.connection;
      if (!preview.placed || !connection.fit?.valid || !this.mountNormalWorld(connection.anchor)) {
        this.reportError(new Error("Die Bauteilverschiebung benötigt einen befestigten Anker und eine passende Vorschau."));
        return;
      }
      const axis = this.connectionAxis(preview.placed);
      if (!axis) {
        this.reportError(new Error("Die Bauteilachse konnte nicht bestimmt werden; Pfeilverschiebung nicht möglich."));
        return;
      }
      connection.lateralOffsetM += distance;
      this.updateConnectedPreview(preview);
      this.report(`${preview.part.displayName} entlang seiner Achse um ${distance > 0 ? "10 cm" : "−10 cm"} verschoben.`);
      return;
    }

    const placement = this.selectedPartId ? this.placements.get(this.selectedPartId) : undefined;
    const connection = placement?.record.connection;
    const anchor = connection ? this.anchorPlacements.get(connection.anchorId) : undefined;
    if (!placement || !connection || !anchor || !this.mountNormalWorld(anchor)) return;
    const axis = this.connectionAxis(placement);
    if (!axis) {
      this.reportError(new Error("Die Bauteilachse konnte nicht bestimmt werden; Pfeilverschiebung nicht möglich."));
      return;
    }
    const position = placement.group.getWorldPosition(new THREE.Vector3()).addScaledVector(axis, distance);
    this.setGroupWorldPosition(placement.group, position);
    this.saveWorldPosition(placement);
    this.selectionBox?.update();
    this.changed(`${placement.part.displayName} entlang seiner Achse um ${distance > 0 ? "10 cm" : "−10 cm"} verschoben.`);
  }

  private removeSelected(): void {
    const anchor = this.selectedAnchorId ? this.anchorPlacements.get(this.selectedAnchorId) : undefined;
    if (anchor) {
      for (const connected of [...this.placements.values()]) {
        if (connected.record.connection?.anchorId !== anchor.source.anchorId) continue;
        this.page.viewer.scene.attach(connected.group);
        delete connected.record.connection;
        const worldPosition = connected.group.getWorldPosition(new THREE.Vector3());
        connected.record.position = [worldPosition.x, worldPosition.y, worldPosition.z];
      }
      this.disposeGroup(anchor.group);
      this.anchorPlacements.delete(anchor.source.anchorId);
      const index = this.anchorRecords.findIndex((record) => record.anchorId === anchor.source.anchorId);
      if (index >= 0) this.anchorRecords.splice(index, 1);
      this.select(null);
      this.changed("Anker zurück ins Lager gelegt.");
      return;
    }
    const placement = this.selectedPartId ? this.placements.get(this.selectedPartId) : undefined;
    if (!placement) return;
    for (const anchor of [...this.anchorPlacements.values()]) {
      if (anchor.record.hostPartId !== placement.part.id) continue;
      for (const connected of [...this.placements.values()]) {
        if (connected.record.connection?.anchorId !== anchor.source.anchorId) continue;
        this.disposeGroup(connected.group);
        this.placements.delete(connected.part.id);
        const connectedIndex = this.records.findIndex((record) => record.partId === connected.part.id);
        if (connectedIndex >= 0) this.records.splice(connectedIndex, 1);
      }
      this.disposeGroup(anchor.group);
      this.anchorPlacements.delete(anchor.source.anchorId);
      const anchorIndex = this.anchorRecords.findIndex((record) => record.anchorId === anchor.source.anchorId);
      if (anchorIndex >= 0) this.anchorRecords.splice(anchorIndex, 1);
    }
    this.disposeGroup(placement.group);
    this.placements.delete(placement.part.id);
    const index = this.records.findIndex((record) => record.partId === placement.part.id);
    if (index >= 0) this.records.splice(index, 1);
    this.select(null);
    this.changed(`${placement.part.displayName} und befestigte Anker zurück ins Lager gelegt.`);
  }

  private disposeGroup(group: THREE.Group): void {
    group.parent?.remove(group);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        if (object.userData.reuseTwinOwnedGeometry) geometries.add(object.geometry);
        if (object.userData.reuseTwinOwnedMaterials) {
          const list = Array.isArray(object.material) ? object.material : [object.material];
          list.forEach((material) => materials.add(material));
        }
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.anchorPickables.splice(0, this.anchorPickables.length,
      ...this.anchorPickables.filter((mesh) => !group.getObjectById(mesh.id)));
    this.page.viewer.invalidate();
  }

  private clearSelectionBox(): void {
    if (!this.selectionBox) return;
    this.page.viewer.scene.remove(this.selectionBox);
    this.selectionBox.geometry.dispose();
    const material = this.selectionBox.material;
    (Array.isArray(material) ? material : [material]).forEach((item) => item.dispose());
    this.selectionBox = null;
  }

  private changed(message: string): void {
    this.notifyChange();
    if (this.storageWritable) {
      try {
        writeStudioDesign({ placements: this.records, anchors: this.anchorRecords });
        this.report(`${message} Entwurf im Browser gespeichert.`);
      } catch (error) {
        this.storageWritable = false;
        this.reportError(error);
      }
    } else {
      this.report(`${message} Speicherung derzeit nicht verfügbar.`);
    }
    this.page.viewer.invalidate();
  }

  private notifyChange(): void {
    this.options.onChange(placementIds(this.records), this.anchorRecords);
  }

  private report(message: string): void {
    this.status.textContent = message;
    this.status.classList.remove("error");
  }

  private reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.status.textContent = message;
    this.status.classList.add("error");
    toast(message, true);
  }
}
