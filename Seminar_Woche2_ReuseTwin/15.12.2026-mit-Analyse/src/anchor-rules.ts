import type { AnchorConnectionDirection } from "./anchor-analysis";
import type { AnchorRecord } from "./anchor-data";
import type { Part } from "./parts";

export type ComponentAlignment = "wall-plane" | "longitudinal";

export interface AnchorComponentGroup {
  label: string;
  partTypes: readonly string[];
  alignment: ComponentAlignment;
}

export interface AnchorRule {
  code: string;
  label: string;
  allowedDirections: "mounting-surface-normal";
  componentGroups: readonly AnchorComponentGroup[];
  sizeToleranceM: number;
  anchorWidth: "smallest-geometry-extent";
}

export interface AnchorFit {
  rule: AnchorRule | null;
  directions: AnchorConnectionDirection[] | null;
  allowedDirections: AnchorConnectionDirection[];
  blockedDirections: AnchorConnectionDirection[];
  componentGroup: AnchorComponentGroup | null;
  anchorWidthM: number | null;
  partThicknessM: number | null;
  sizeStatus: "matches" | "unverified" | "mismatch";
  valid: boolean;
  reasons: string[];
}

const FOUNDATION_COMPONENT_GROUPS: readonly AnchorComponentGroup[] = [
  { label: "Wände", partTypes: ["Wand", "Außenwand", "Innenwand"], alignment: "wall-plane" },
  { label: "Stützen", partTypes: ["Stütze", "Holzstütze"], alignment: "longitudinal" },
  {
    label: "Schwellen",
    partTypes: ["Schwelle", "Holzträger", "Träger"],
    alignment: "longitudinal",
  },
];

const FOUNDATION_ANCHOR_CODES = ["A2-A2", "A1", "N3", "N4", "N2", "NM"] as const;

export const ANCHOR_RULES: Readonly<Record<string, AnchorRule>> = Object.fromEntries(
  FOUNDATION_ANCHOR_CODES.map((code) => [code, {
    code,
    label: "Fundamentanker",
    allowedDirections: "mounting-surface-normal",
    componentGroups: FOUNDATION_COMPONENT_GROUPS,
    sizeToleranceM: 0.01,
    anchorWidth: "smallest-geometry-extent",
  }]),
);

function positiveDimensions(part: Part): number[] {
  return [part.length.value, part.width.value, part.height.value]
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
}

function anchorCode(anchorType: string): string | null {
  const normalized = anchorType.trim().toLocaleUpperCase("en");
  return FOUNDATION_ANCHOR_CODES.find((code) => normalized === code
    || normalized.startsWith(`${code}_`)
    || normalized.startsWith(`${code} `)) ?? null;
}

export function anchorRuleFor(record: AnchorRecord): AnchorRule | null {
  const code = anchorCode(record.anchorType);
  return code ? ANCHOR_RULES[code] ?? null : null;
}

export function componentGroupFor(part: Part, rule: AnchorRule): AnchorComponentGroup | null {
  return rule.componentGroups.find((group) => group.partTypes.includes(part.type)) ?? null;
}

export function anchorBoundingWidth(part: Part): number | null {
  const dimensions = positiveDimensions(part);
  return dimensions.length ? Math.min(...dimensions) : null;
}

export function partThickness(part: Part): number | null {
  if (typeof part.thickness === "number" && Number.isFinite(part.thickness) && part.thickness > 0) {
    return part.thickness;
  }
  return anchorBoundingWidth(part);
}

export function assessAnchorFit(
  record: AnchorRecord,
  anchorPart: Part | undefined,
  part: Part,
  directions: AnchorConnectionDirection[] | null,
  mountingDirection: [number, number, number] | null = null,
): AnchorFit {
  const rule = anchorRuleFor(record);
  const allowedDirections: AnchorConnectionDirection[] = rule?.allowedDirections === "mounting-surface-normal"
    && mountingDirection
    ? [{
      label: "von der Montagefläche weg",
      vector: [...mountingDirection],
      allowed: true,
      blockedBy: [],
    }]
    : [];
  const blockedDirections = directions?.filter((direction) => !direction.allowed) ?? [];
  const componentGroup = rule ? componentGroupFor(part, rule) : null;
  const anchorWidthM = anchorPart ? anchorBoundingWidth(anchorPart) : null;
  const partThicknessM = partThickness(part);
  const reasons: string[] = [];

  if (!rule) reasons.push("Für diesen Ankertyp ist keine Anschlussregel hinterlegt.");
  if (!componentGroup) reasons.push(`${part.type} gehört nicht zu den angenommenen Bauteiltypen dieses Ankers.`);
  const sizeStatus = anchorWidthM === null || partThicknessM === null
    ? "unverified"
    : rule && Math.abs(anchorWidthM - partThicknessM) <= rule.sizeToleranceM
      ? "matches"
      : "mismatch";
  if (sizeStatus === "mismatch" && anchorWidthM !== null && partThicknessM !== null && rule
    && Math.abs(anchorWidthM - partThicknessM) > rule.sizeToleranceM) {
    reasons.push(`Maß passt nicht: Anker-Bounding-Box ${anchorWidthM.toFixed(3)} m, Bauteilstärke ${partThicknessM.toFixed(3)} m (Toleranz ±${(rule.sizeToleranceM * 1000).toFixed(0)} mm).`);
  }

  return {
    rule,
    directions,
    allowedDirections,
    blockedDirections,
    componentGroup,
    anchorWidthM,
    partThicknessM,
    sizeStatus,
    valid: reasons.length === 0,
    reasons,
  };
}

export function ifcDirectionLabel(vector: [number, number, number]): string {
  const ifc = [vector[0], -vector[2], vector[1]];
  const axis = ifc.reduce((best, value, index) =>
    Math.abs(value) > Math.abs(ifc[best]) ? index : best, 0);
  if (Math.abs(ifc[axis]) < 0.92) return "schräg";
  return `${ifc[axis] > 0 ? "+" : "−"}${["X", "Y", "Z"][axis]}`;
}
