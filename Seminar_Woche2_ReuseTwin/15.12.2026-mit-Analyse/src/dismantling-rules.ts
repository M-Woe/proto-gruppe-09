import type { Part } from "./parts";

export interface DismantlingAssessment {
  solvable: boolean;
  reason: string;
}

const SOLVABLE_MATERIAL = /\b(?:holz|brettsperrholz|stahl)\b/i;
const POINT_FOUNDATION_IDENTIFIERS = /\bCF[EF]\b/i;
const CAST_CONCRETE_IDENTIFIERS = /^(01\.bak|02|03\.dwg|05\.dwg|0000003_|06\.dwg)$/i;
const CONCRETE_COMPONENT_NAME = /\b(?:ortbeton|bodenplatte|u[-\s]?wand)\b/i;

function text(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

export function assessDismantling(part: Part): DismantlingAssessment {
  const identifiers = [part.objectType, part.typeName, part.reference, part.name]
    .map(text)
    .filter(Boolean);
  const material = part.materialLabel.label.trim().toLocaleLowerCase("de");

  if (part.type === "Fundament" && identifiers.some((identifier) => POINT_FOUNDATION_IDENTIFIERS.test(identifier))) {
    return {
      solvable: true,
      reason: "Punktfundament CFE/CFF: ausgrabbar und über Anker verbunden; von uns als lösbar angenommen.",
    };
  }

  if (identifiers.some((identifier) => CAST_CONCRETE_IDENTIFIERS.test(identifier))
    || (CONCRETE_COMPONENT_NAME.test(identifiers.join(" ")) && /beton|concrete/i.test(material))) {
    return { solvable: false, reason: "Ortbeton-Bodenplatte bzw. U-Wand: von uns als nicht lösbar angenommen." };
  }

  if (SOLVABLE_MATERIAL.test(material)) {
    return { solvable: true, reason: `${part.materialLabel.label}: von uns als lösbar angenommen.` };
  }

  return { solvable: false, reason: "Keine passende Lösbarkeitsregel: vorsorglich als nicht lösbar angenommen." };
}
