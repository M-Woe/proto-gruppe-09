import { number as fmtNumber } from "./de";
import type { Part, Value } from "./parts";

export interface PartGroup {
  key: string;
  parts: Part[];
}

function groupKey(part: Part): string {
  const rounded = (value: Value): string => typeof value.value === "number" ? value.value.toFixed(2) : "–";
  return [
    part.displayName,
    part.type,
    part.materialLabel.label,
    rounded(part.length),
    rounded(part.width),
    rounded(part.height),
  ].join("|");
}

export function groupParts(parts: Part[], extraKey?: (part: Part) => string): PartGroup[] {
  const groups = new Map<string, PartGroup>();
  for (const part of parts) {
    const key = extraKey ? `${groupKey(part)}|${extraKey(part)}` : groupKey(part);
    let group = groups.get(key);
    if (!group) {
      group = { key, parts: [] };
      groups.set(key, group);
    }
    group.parts.push(part);
  }
  return [...groups.values()];
}

export function groupPartsByType(groups: PartGroup[]): Map<string, PartGroup[]> {
  const folders = new Map<string, PartGroup[]>();
  for (const group of groups) {
    const type = group.parts[0].type;
    const variants = folders.get(type) ?? [];
    variants.push(group);
    folders.set(type, variants);
  }
  return folders;
}

export function sizeText(part: Part): string {
  const values = [part.length.value, part.width.value, part.height.value];
  if (!values.every((value): value is number => typeof value === "number")) return "";
  return `${values.map((value) => fmtNumber(value, 2)).join(" × ")} m`;
}
