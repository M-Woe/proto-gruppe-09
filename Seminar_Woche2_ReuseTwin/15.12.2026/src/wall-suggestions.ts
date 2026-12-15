import { assessDismantling } from "./dismantling-rules";
import type { Part } from "./parts";

export type WallSuggestionKey = "with-opening" | "closed" | "solvable";
export type OpeningDataState = "loading" | "ready" | "error";

export interface WallSuggestion {
  key: WallSuggestionKey;
  name: string;
  beschreibung: string;
  bauteile: string[];
  vomToolVorgeschlagen: true;
}

interface WallCandidate {
  part: Part;
  lengthM: number;
  lengthUnits: number;
  hasOpening: boolean;
  notSolvable: boolean;
}

interface Combination {
  parts: WallCandidate[];
  openingCount: number;
  notSolvableCount: number;
  lengthM: number;
}

const UNITS_PER_M = 10_000;
const TOLERANCE_UNITS = 1_000;
// This small guard absorbs per-part rounding; candidate sums are checked against the exact tolerance afterward.
const ROUNDING_GUARD_UNITS = 25;

export function isWallPart(part: Pick<Part, "ifcClass">): boolean {
  return part.ifcClass.startsWith("IfcWall") || part.ifcClass === "IfcCurtainWall";
}

function compareCombinations(
  first: Combination,
  second: Combination,
  strategy: WallSuggestionKey,
  targetLengthM: number,
): number {
  // Openings are maximized; closed walls minimize piece count; solvable walls minimize non-solvable parts.
  if (strategy === "with-opening" && first.openingCount !== second.openingCount) {
    return second.openingCount - first.openingCount;
  }
  if (strategy === "solvable" && first.notSolvableCount !== second.notSolvableCount) {
    return first.notSolvableCount - second.notSolvableCount;
  }
  if (first.parts.length !== second.parts.length) return first.parts.length - second.parts.length;

  const firstDifference = Math.abs(first.lengthM - targetLengthM);
  const secondDifference = Math.abs(second.lengthM - targetLengthM);
  if (firstDifference !== secondDifference) return firstDifference - secondDifference;

  return 0;
}

function findCombination(
  candidates: readonly WallCandidate[],
  targetLengthM: number,
  strategy: WallSuggestionKey,
): Combination | null {
  const targetUnits = Math.round(targetLengthM * UNITS_PER_M);
  const maximumUnits = targetUnits + TOLERANCE_UNITS + ROUNDING_GUARD_UNITS;
  const minimumLengthM = targetLengthM - 0.1;
  const maximumLengthM = targetLengthM + 0.1;
  const states = new Map<number, Combination>([
    [0, { parts: [], openingCount: 0, notSolvableCount: 0, lengthM: 0 }],
  ]);

  // Snapshot each stage so an inventory wall can only be used once in a combination.
  for (const candidate of candidates) {
    for (const [sumUnits, previous] of Array.from(states.entries())) {
      const nextUnits = sumUnits + candidate.lengthUnits;
      const nextLengthM = previous.lengthM + candidate.lengthM;
      if (nextUnits > maximumUnits || nextLengthM > maximumLengthM) continue;

      const next: Combination = {
        parts: [...previous.parts, candidate],
        openingCount: previous.openingCount + Number(candidate.hasOpening),
        notSolvableCount: previous.notSolvableCount + Number(candidate.notSolvable),
        lengthM: nextLengthM,
      };
      const existing = states.get(nextUnits);
      if (!existing || compareCombinations(next, existing, strategy, targetLengthM) < 0) {
        states.set(nextUnits, next);
      }
    }
  }

  let best: Combination | null = null;
  for (const combination of states.values()) {
    if (!combination.parts.length
      || combination.lengthM < minimumLengthM
      || combination.lengthM > maximumLengthM
      || (strategy === "with-opening" && combination.openingCount === 0)) {
      continue;
    }
    if (!best || compareCombinations(combination, best, strategy, targetLengthM) < 0) best = combination;
  }
  return best;
}

function suggestion(
  key: WallSuggestionKey,
  name: string,
  beschreibung: string,
  bauteile: string[] = [],
): WallSuggestion {
  return { key, name, beschreibung, bauteile, vomToolVorgeschlagen: true };
}

function noMatch(key: WallSuggestionKey, name: string): WallSuggestion {
  return suggestion(key, name, "Keine passende Kombination, Neuteil nötig.");
}

function formatLength(length: number): string {
  return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(length);
}

function buildSolvableSuggestion(
  candidates: readonly WallCandidate[],
  targetLengthM: number,
  name: string,
): WallSuggestion {
  const combination = findCombination(candidates, targetLengthM, "solvable");
  if (!combination) return noMatch("solvable", name);
  return suggestion(
    "solvable",
    name,
    `Ziel ${formatLength(targetLengthM)} m; Summe ${formatLength(combination.lengthM)} m, `
      + `${combination.notSolvableCount} nicht lösbare Wand/Wände.`,
    combination.parts.map(({ part }) => part.id),
  );
}

export function suggestWalls(
  parts: readonly Part[],
  usedPartIds: ReadonlySet<string>,
  openedWallIds: ReadonlySet<string>,
  targetLengthM: number | null,
  openingDataState: OpeningDataState,
  openingDataError = "",
): WallSuggestion[] {
  const names: Record<WallSuggestionKey, string> = {
    "with-opening": "Mit Öffnung – möglichst viele Wände mit Öffnung",
    closed: "Geschlossen – möglichst wenige, lange Wände ohne Öffnung",
    solvable: "Möglichst lösbar – möglichst wenige nicht lösbare Wände",
  };
  const keys: WallSuggestionKey[] = ["with-opening", "closed", "solvable"];

  if (targetLengthM === null) {
    return keys.map((key) => suggestion(key, names[key], "Bitte zuerst eine Größenoption auswählen."));
  }

  const candidates = parts.flatMap((part): WallCandidate[] => {
    const lengthM = part.length.value;
    if (!isWallPart(part) || usedPartIds.has(part.id)
      || typeof lengthM !== "number" || !Number.isFinite(lengthM) || lengthM <= 0) {
      return [];
    }
    const lengthUnits = Math.round(lengthM * UNITS_PER_M);
    if (lengthUnits <= 0
      || lengthUnits > Math.round((targetLengthM + 0.1) * UNITS_PER_M) + ROUNDING_GUARD_UNITS) return [];
    return [{
      part,
      lengthM,
      lengthUnits,
      hasOpening: openedWallIds.has(part.id),
      notSolvable: !assessDismantling(part).solvable,
    }];
  });

  if (openingDataState !== "ready") {
    const message = openingDataState === "loading"
      ? "IFC-Öffnungsdaten werden geladen."
      : `IFC-Öffnungsdaten konnten nicht geladen werden: ${openingDataError}`;
    return [
      suggestion("with-opening", names["with-opening"], message),
      suggestion("closed", names.closed, message),
      buildSolvableSuggestion(candidates, targetLengthM, names.solvable),
    ];
  }

  const withOpening = findCombination(candidates, targetLengthM, "with-opening");
  const closed = findCombination(candidates.filter((candidate) => !candidate.hasOpening), targetLengthM, "closed");
  const solvable = buildSolvableSuggestion(candidates, targetLengthM, names.solvable);

  return [
    withOpening
      ? suggestion(
        "with-opening",
        names["with-opening"],
        `Ziel ${formatLength(targetLengthM)} m; Summe ${formatLength(withOpening.lengthM)} m, `
          + `${withOpening.openingCount} Wand/Wände mit IFC-Öffnung.`,
        withOpening.parts.map(({ part }) => part.id),
      )
      : noMatch("with-opening", names["with-opening"]),
    closed
      ? suggestion(
        "closed",
        names.closed,
        `Ziel ${formatLength(targetLengthM)} m; Summe ${formatLength(closed.lengthM)} m, `
          + `${closed.parts.length} Wand/Wände ohne IFC-Öffnung.`,
        closed.parts.map(({ part }) => part.id),
      )
      : noMatch("closed", names.closed),
    solvable,
  ];
}
