// Unsere eigene Materialzuordnung fuer Bauteile, denen die IFC-Datei kein Material gibt.
//
// Die Zuordnungen hat die Gruppe festgelegt (Stand 13.12.2026). Sie sind KEINE IFC-Daten: die App
// kennzeichnet sie ueberall als „von uns zugeordnet“ (orange Belegfarbe „abgeleitet“), das Original
// bleibt „nicht vorhanden“. Eine Zuordnung greift nur, wenn die Datei selbst kein Material nennt.
//
// Aendern oder ergaenzen: eine Zeile in RULES. `match` wird gegen den ObjectType (Familienname) und die
// Eigenschaft Reference des Bauteils geprueft (Gross-/Kleinschreibung egal).
//
// Bewusst offen (noch nicht zugeordnet):
// - die Treppe („Escalera ensamblada“) – die Gruppe schaut sie sich noch an

export interface MaterialAssignment {
  /** Der Materialname, wie er in der App erscheint. */
  material: string;
  /** Warum: die Regel in Worten (erscheint als Hinweis). */
  reason: string;
}

const RULES: { match: RegExp; material: string; reason: string }[] = [
  { match: /^CF[EF]\b/i, material: "Stahlbeton", reason: "Fundament (Familie CFF/CFE): üblicherweise Stahlbeton" },
  { match: /\bpalet/i, material: "Holz", reason: "Palette: Holz" },
  { match: /anclajes?\s+met[aá]lico/i, material: "Stahl", reason: "Metallanker („anclaje metálico“): Stahl" },
  { match: /^CLT_/i, material: "Brettsperrholz", reason: "CLT-Platte (Cross Laminated Timber): Brettsperrholz" },
  { match: /^(01\.bak|02|03\.dwg|05\.dwg|0000003_)$/i, material: "Beton", reason: "Bodenplatte EG (importiertes Zeichnungsteil, 12 cm): Beton" },
  { match: /^06\.dwg$/i, material: "Beton", reason: "U-förmige Wand (importiertes Zeichnungsteil): Beton" },
  { match: /^N1b$/i, material: "Stahl", reason: "„N1b“: dünnes Blech in Ankergröße (0,60 × 0,60 × 0,51 m, 0,013 m³) – Stahl" },
];

/** Die Zuordnung fuer ein Bauteil ohne IFC-Material, oder null. */
export function assignedMaterial(objectType: string | null, reference: string | null): MaterialAssignment | null {
  for (const rule of RULES) {
    if ((objectType && rule.match.test(objectType)) || (reference && rule.match.test(reference))) {
      return { material: rule.material, reason: rule.reason };
    }
  }
  return null;
}
