export type QuarterTurn = 0 | 90 | 180 | 270;

export interface StudioPlacementConnectionRecord {
  anchorId: string;
  direction: [number, number, number];
  localPosition: [number, number, number];
  localQuaternion: [number, number, number, number];
}

export interface StudioPlacementRecord {
  partId: string;
  /** Translation in the 3D viewer's metre-based coordinates (Y points up). */
  position: [number, number, number];
  /** Rotation around the viewer's vertical Y axis, in degrees. */
  rotation: QuarterTurn;
  /** Tilt around the viewer's horizontal X axis, in degrees; absent in older browser records. */
  tilt?: QuarterTurn;
  connection?: StudioPlacementConnectionRecord;
}

export interface StudioAnchorPlacementRecord {
  anchorId: string;
  hostPartId: string | null;
  /** Host-local when attached; viewer coordinates when detached. */
  position: [number, number, number];
  /** Host-local when attached; viewer orientation when detached. */
  quaternion: [number, number, number, number];
  /** Outward surface normal in host-local coordinates; absent in older browser records. */
  mountNormal?: [number, number, number] | null;
  rotation: QuarterTurn;
  alignmentVersion?: 1;
}

export interface StudioDesignData {
  placements: StudioPlacementRecord[];
  anchors: StudioAnchorPlacementRecord[];
}

interface StoredStudioDesignV2 extends StudioDesignData {
  version: 2;
}

const STORAGE_KEY_V1 = "reuseTwin.studioDesign.v1";
const STORAGE_KEY_V2 = "reuseTwin.studioDesign.v2";
const QUARTER_TURNS: QuarterTurn[] = [0, 90, 180, 270];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumberTuple(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length
    && value.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate));
}

function isPlacement(value: unknown): value is StudioPlacementRecord {
  return isRecord(value) && typeof value.partId === "string" && value.partId.length > 0
    && isNumberTuple(value.position, 3)
    && (value.connection === undefined || (isRecord(value.connection)
      && typeof value.connection.anchorId === "string" && value.connection.anchorId.length > 0
      && isNumberTuple(value.connection.direction, 3)
      && Math.hypot(...value.connection.direction) > 1e-8
      && isNumberTuple(value.connection.localPosition, 3)
      && isNumberTuple(value.connection.localQuaternion, 4)
      && Math.hypot(...value.connection.localQuaternion) > 1e-8))
    && (value.tilt === undefined || QUARTER_TURNS.includes(value.tilt as QuarterTurn))
    && QUARTER_TURNS.includes(value.rotation as QuarterTurn);
}

function isAnchorPlacement(value: unknown): value is StudioAnchorPlacementRecord {
  return isRecord(value) && typeof value.anchorId === "string" && value.anchorId.length > 0
    && (value.hostPartId === null || (typeof value.hostPartId === "string" && value.hostPartId.length > 0))
    && isNumberTuple(value.position, 3)
    && isNumberTuple(value.quaternion, 4)
    && Math.hypot(...value.quaternion) > 1e-8
    && (value.mountNormal === undefined || value.mountNormal === null
      || (isNumberTuple(value.mountNormal, 3) && Math.hypot(...value.mountNormal) > 1e-8))
    && (value.alignmentVersion === undefined || value.alignmentVersion === 1)
    && QUARTER_TURNS.includes(value.rotation as QuarterTurn);
}

function parseJson(raw: string, context: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(`${context}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parsePlacements(value: unknown): StudioPlacementRecord[] {
  if (!Array.isArray(value) || !value.every(isPlacement)) {
    throw new Error("Der gespeicherte Entwurf enthält ungültige Bauteilplatzierungen.");
  }
  const ids = value.map((placement) => placement.partId);
  if (new Set(ids).size !== ids.length) {
    throw new Error("Der gespeicherte Entwurf enthält ein Bauteil mehrfach.");
  }
  return value;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    throw new Error(`Der Entwurf konnte nicht aus dem Browserspeicher gelesen werden: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function readStudioDesign(): StudioDesignData {
  const current = readStorage(STORAGE_KEY_V2);
  if (current !== null) {
    const parsed = parseJson(current, "Der gespeicherte Entwurf ist ungültig");
    if (!isRecord(parsed) || parsed.version !== 2) {
      throw new Error("Der gespeicherte Entwurf hat ein unbekanntes Format.");
    }
    const placements = parsePlacements(parsed.placements);
    if (!Array.isArray(parsed.anchors) || !parsed.anchors.every(isAnchorPlacement)) {
      throw new Error("Der gespeicherte Entwurf enthält ungültige Ankerplatzierungen.");
    }
    const anchorIds = parsed.anchors.map((anchor) => anchor.anchorId);
    if (new Set(anchorIds).size !== anchorIds.length) {
      throw new Error("Der gespeicherte Entwurf enthält einen Anker mehrfach.");
    }
    return { placements, anchors: parsed.anchors };
  }

  const legacy = readStorage(STORAGE_KEY_V1);
  if (legacy === null) return { placements: [], anchors: [] };
  const parsed = parseJson(legacy, "Der gespeicherte Entwurf ist ungültig");
  if (!isRecord(parsed) || parsed.version !== 1) {
    throw new Error("Der gespeicherte Entwurf hat ein unbekanntes Format.");
  }
  return { placements: parsePlacements(parsed.placements), anchors: [] };
}

export function writeStudioDesign(design: StudioDesignData): void {
  const stored: StoredStudioDesignV2 = {
    version: 2,
    placements: [...design.placements],
    anchors: [...design.anchors],
  };
  try {
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(stored));
  } catch (error) {
    throw new Error(`Der Entwurf konnte nicht im Browserspeicher gespeichert werden: ${error instanceof Error ? error.message : String(error)}`);
  }
}
