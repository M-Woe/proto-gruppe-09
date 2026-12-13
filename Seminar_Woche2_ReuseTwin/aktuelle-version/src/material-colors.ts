// Die Materialfarben: jedes Bauteil wird im 3D-Viewer und im 2D-Katalog nach seinem Material eingefärbt.
//
// Gruppiert wird nach der deutschen Materialbezeichnung (auch „von uns zugeordnet"). Ändern: eine Zeile in
// FAMILIES. Die Reihenfolge zählt – die erste passende Familie gewinnt.
import * as THREE from "three";

export interface MaterialFamily {
  name: string;
  hex: string;
}

const FAMILIES: (MaterialFamily & { match: RegExp })[] = [
  { name: "Glas", hex: "#9fc2c0", match: /glas|glass|vidrio/i },
  { name: "Dämmung", hex: "#e3cf8e", match: /dämm|insul|aislam|wolle|kork|\beps\b|\bxps\b/i },
  { name: "Stahl", hex: "#6c7778", match: /stahl(?!beton)|steel|acero|metall|alumin|blech/i },
  { name: "Beton", hex: "#a3a099", match: /beton|concrete|hormig|zement|mörtel|estrich/i },
  { name: "Holz", hex: "#c8a06c", match: /holz|wood|madera|\bosb\b|sperrholz|\bclt\b|latte|\bc24\b|gl\d\dh|palette|kiefer|fichte|lärche/i },
  { name: "Gips / Putz", hex: "#e4ddcd", match: /gips|putz|plaster|yeso|fermacell|gipskarton/i },
];

export const OTHER: MaterialFamily = { name: "Sonstiges", hex: "#b8b99a" };
export const NONE: MaterialFamily = { name: "Ohne Material", hex: "#e9e4d6" };

/** Alle Familien in der Reihenfolge der Legende. */
export const LEGEND: MaterialFamily[] = [
  ...["Holz", "Beton", "Stahl", "Dämmung", "Glas", "Gips / Putz"].map((n) => FAMILIES.find((f) => f.name === n)!),
  OTHER, NONE,
];

/** Die Materialfamilie zu einer Bezeichnung (null oder leer: ohne Material). */
export function materialFamily(label: string | null | undefined, hasMaterial = true): MaterialFamily {
  if (!label || !hasMaterial) return NONE;
  return FAMILIES.find((f) => f.match.test(label)) ?? OTHER;
}

const colours = new Map<string, THREE.Color>();
/** Die Farbe einer Familie als three.js-Farbe (geteilt). */
export function familyColour(family: MaterialFamily): THREE.Color {
  let c = colours.get(family.hex);
  if (!c) { c = new THREE.Color(family.hex); colours.set(family.hex, c); }
  return c;
}

/** Was es von einem Bauteil braucht (passt auf Part aus parts.ts). */
interface PartLike {
  material: string | null;
  materialAssigned: unknown;
  materialLabel: { label: string };
  layers: { label: string; thickness: number | null }[];
}

/**
 * Die Materialfamilie eines Bauteils. Bei Schichtaufbauten (z. B. „Standardwand (2 Schichten)") zählt die
 * dickste Schicht, die eine Familie hat – der Name des Aufbaus selbst sagt nichts über das Material.
 */
export function partFamily(p: PartLike): MaterialFamily {
  if (!p.material && !p.materialAssigned) return NONE;
  if (p.layers.length) {
    const layers = [...p.layers].sort((a, b) => (b.thickness ?? 0) - (a.thickness ?? 0));
    for (const l of layers) {
      const fam = materialFamily(l.label);
      if (fam !== OTHER) return fam;
    }
  }
  return materialFamily(p.materialLabel.label);
}
