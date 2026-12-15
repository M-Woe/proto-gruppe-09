import guidedStepsJson from "./guided-steps.json?raw";
import type { IngestResult } from "./api";
import type { AnchorRecord } from "./anchor-data";
import { assessAnchorFit } from "./anchor-rules";
import { assessDismantling } from "./dismantling-rules";
import { h } from "./dom";
import type { Part, Value } from "./parts";
import { partId } from "./selection";
import {
  suggestWalls,
  type OpeningDataState,
  type WallSuggestionKey,
} from "./wall-suggestions";

interface GuidedOption {
  name: string;
  beschreibung: string;
  bauteile: string[];
  laenge?: number;
  breite?: number;
  vomToolVorgeschlagen?: true;
  suggestionKey?: WallSuggestionKey;
}

interface GuidedStep {
  titel: string;
  frage: string;
  optionen: GuidedOption[];
}

interface GuidedAnswer {
  optionIndex: number | null;
  suggestionKey: WallSuggestionKey | null;
  why: string;
}

interface GuidedOptionChoice {
  option: GuidedOption;
  optionIndex: number | null;
  suggestionKey: WallSuggestionKey | null;
}

interface GuidedProgress {
  currentStep: number;
  answers: GuidedAnswer[];
}

interface OptionMetrics {
  count: number;
  notSolvable: number;
  anchorCompatible: number;
  anchorUnverified: number;
  newConnections: number;
  missingIds: string[];
  usedIds: string[];
}

interface GuidedTotals {
  used: number;
  reusePercent: number;
  notSolvable: number;
  newConnections: number;
  remaining: number;
}

const STORAGE_KEY = "reuseTwin.guidedDesign.v1";
/** Wird vom Reiter Analyse gelesen (src/analyse.ts). */
export const GUIDED_SELECTION_KEY = "reuseTwin.guidedDesign.selection.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSteps(value: unknown): GuidedStep[] {
  if (!Array.isArray(value) || !value.length) {
    throw new Error("Die geführten Entwurfsschritte fehlen oder sind ungültig.");
  }
  return value.map((step, stepIndex) => {
    if (!isRecord(step) || typeof step.titel !== "string" || typeof step.frage !== "string"
      || !Array.isArray(step.optionen) || step.optionen.length !== 2) {
      throw new Error(`Entwurfsschritt ${stepIndex + 1} ist ungültig.`);
    }
    const optionen = step.optionen.map((option, optionIndex) => {
      if (!isRecord(option) || typeof option.name !== "string" || typeof option.beschreibung !== "string"
        || !Array.isArray(option.bauteile) || !option.bauteile.every((id) => typeof id === "string")
        || ((option.laenge === undefined) !== (option.breite === undefined))
        || (option.laenge !== undefined
          && (typeof option.laenge !== "number" || !Number.isFinite(option.laenge) || option.laenge <= 0))
        || (option.breite !== undefined
          && (typeof option.breite !== "number" || !Number.isFinite(option.breite) || option.breite <= 0))) {
        throw new Error(`Option ${optionIndex + 1} in Schritt ${stepIndex + 1} ist ungültig.`);
      }
      return {
        name: option.name,
        beschreibung: option.beschreibung,
        bauteile: option.bauteile,
        ...(option.laenge !== undefined ? { laenge: option.laenge as number } : {}),
        ...(option.breite !== undefined ? { breite: option.breite as number } : {}),
      };
    });
    return { titel: step.titel, frage: step.frage, optionen };
  });
}

function blankProgress(stepCount: number): GuidedProgress {
  return {
    currentStep: 0,
    answers: Array.from({ length: stepCount }, () => ({ optionIndex: null, suggestionKey: null, why: "" })),
  };
}

function parseProgress(value: unknown, steps: readonly GuidedStep[]): GuidedProgress {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2) || !Number.isInteger(value.currentStep)
    || (value.currentStep as number) < 0 || (value.currentStep as number) > steps.length
    || !Array.isArray(value.answers) || value.answers.length !== steps.length) {
    throw new Error("Der gespeicherte geführte Entwurf hat ein ungültiges Format.");
  }
  const answers = value.answers.map((answer, index) => {
    const suggestionKey = value.version === 1 ? null : answer && isRecord(answer) ? answer.suggestionKey : undefined;
    if (!isRecord(answer) || typeof answer.why !== "string"
      || (answer.optionIndex !== null
        && (!Number.isInteger(answer.optionIndex)
          || (answer.optionIndex as number) < 0
          || (answer.optionIndex as number) >= steps[index].optionen.length))
      || (suggestionKey !== null
        && (suggestionKey !== "with-opening" && suggestionKey !== "closed" && suggestionKey !== "solvable"))
      || (answer.optionIndex !== null && suggestionKey !== null)
      || (suggestionKey !== null && !steps[index].titel.startsWith("Wände "))) {
      throw new Error(`Die gespeicherte Auswahl für „${steps[index].titel}“ ist ungültig.`);
    }
    return {
      optionIndex: answer.optionIndex as number | null,
      suggestionKey: suggestionKey as WallSuggestionKey | null,
      why: answer.why,
    };
  });
  return { currentStep: value.currentStep as number, answers };
}

export class GuidedDesign {
  private readonly steps: GuidedStep[];
  private partsById: ReadonlyMap<string, Part>;
  private anchors: readonly AnchorRecord[];
  private openedWallIds = new Set<string>();
  private openingDataState: OpeningDataState = "loading";
  private openingDataError = "";
  private openingFillCount = 0;
  private inventoryReady: boolean;
  private progress: GuidedProgress;
  private storageNotice = "";
  private storageWritable = true;

  constructor(
    private readonly root: HTMLElement,
    parts?: readonly Part[],
    anchors: readonly AnchorRecord[] = [],
  ) {
    this.partsById = new Map((parts ?? []).map((part) => [part.id, part]));
    this.anchors = anchors;
    this.inventoryReady = parts !== undefined;
    try {
      this.steps = parseSteps(JSON.parse(guidedStepsJson) as unknown);
    } catch (error) {
      this.steps = [];
      this.storageWritable = false;
      this.storageNotice = `Geführte Entwurfsschritte konnten nicht geladen werden: ${this.errorMessage(error)}`;
    }
    this.progress = blankProgress(this.steps.length);
    if (this.steps.length && this.storageWritable) this.readProgress();
    this.render();
  }

  setInventory(parts: readonly Part[], anchors: readonly AnchorRecord[]): void {
    this.partsById = new Map(parts.map((part) => [part.id, part]));
    this.anchors = anchors;
    this.inventoryReady = true;
    this.render();
  }

  setWallRelationships(models: readonly {
    model: string;
    relationships: IngestResult["relationships"];
  }[]): void {
    this.openedWallIds = new Set();
    this.openingFillCount = 0;
    for (const { model, relationships } of models) {
      for (const relationship of relationships) {
        if (relationship.kind === "voids") {
          this.openedWallIds.add(partId(model, relationship.relating_key));
        } else if (relationship.kind === "fills") {
          this.openingFillCount++;
        }
      }
    }
    this.openingDataState = "ready";
    this.openingDataError = "";
    this.render();
  }

  setWallRelationshipError(error: unknown): void {
    this.openingDataState = "error";
    this.openingDataError = this.errorMessage(error);
    this.render();
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private readProgress(): void {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as unknown;
        this.progress = parseProgress(parsed, this.steps);
        if (isRecord(parsed) && parsed.version === 1) this.saveProgress();
      }
    } catch (error) {
      this.storageWritable = false;
      this.storageNotice = `Der gespeicherte geführte Entwurf konnte nicht gelesen werden: ${this.errorMessage(error)}`;
    }
  }

  private saveProgress(): void {
    if (!this.storageWritable) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, ...this.progress }));
      this.storageNotice = "";
    } catch (error) {
      this.storageWritable = false;
      this.storageNotice = `Der geführte Entwurf konnte nicht gespeichert werden: ${this.errorMessage(error)}`;
      const notice = this.root.querySelector<HTMLElement>(".guided-design-error");
      if (notice) notice.textContent = this.storageNotice;
    }
  }

  private idsFor(option: GuidedOption): string[] {
    return [...new Set(option.bauteile)];
  }

  private usedBefore(stepIndex: number): Set<string> {
    const used = new Set<string>();
    for (let index = 0; index < stepIndex; index++) {
      const selected = this.selectedChoice(index, used);
      if (!selected) continue;
      for (const id of selected.option.bauteile) used.add(id);
    }
    return used;
  }

  private targetLengthForWall(stepIndex: number): number | null {
    const sizeIndex = this.steps.findIndex((step) => step.titel === "Größe");
    if (sizeIndex < 0) return null;
    const sizeAnswer = this.progress.answers[sizeIndex];
    if (sizeAnswer.optionIndex === null) return null;
    const size = this.steps[sizeIndex].optionen[sizeAnswer.optionIndex];
    const side = this.steps[stepIndex].titel;
    const target = side === "Wände Nord" || side === "Wände Süd" ? size.laenge : size.breite;
    return typeof target === "number" ? target : null;
  }

  private optionsForStep(stepIndex: number, usedBefore: ReadonlySet<string>): GuidedOptionChoice[] {
    const staticOptions = this.steps[stepIndex].optionen.map((option, optionIndex) => ({
      option,
      optionIndex,
      suggestionKey: null,
    }));
    if (!this.steps[stepIndex].titel.startsWith("Wände ")) return staticOptions;

    const suggestions = suggestWalls(
      [...this.partsById.values()],
      usedBefore,
      this.openedWallIds,
      this.targetLengthForWall(stepIndex),
      this.openingDataState,
      this.openingDataError,
    );
    return [
      ...staticOptions,
      ...suggestions.map((option) => ({
        option: { ...option, suggestionKey: option.key },
        optionIndex: null,
        suggestionKey: option.key,
      })),
    ];
  }

  private selectedChoice(
    stepIndex: number,
    usedBefore = new Set<string>(),
  ): GuidedOptionChoice | null {
    const answer = this.progress.answers[stepIndex];
    if (answer.optionIndex === null && answer.suggestionKey === null) return null;
    return this.optionsForStep(stepIndex, usedBefore).find((choice) =>
      choice.optionIndex === answer.optionIndex && choice.suggestionKey === answer.suggestionKey) ?? null;
  }

  private anchorStatus(part: Part): "compatible" | "unverified" | "new" {
    const fits = this.anchors.map((anchor) => {
      const anchorPart = this.partsById.get(partId(anchor.root.model, anchor.root.key));
      return assessAnchorFit(anchor, anchorPart, part, null);
    }).filter((fit) => fit.valid);
    if (!fits.length) return "new";
    return fits.some((fit) => fit.sizeStatus === "matches") ? "compatible" : "unverified";
  }

  private optionMetrics(option: GuidedOption, usedBefore: ReadonlySet<string>): OptionMetrics {
    const ids = this.idsFor(option);
    const knownParts = ids
      .map((id) => this.partsById.get(id))
      .filter((part): part is Part => part !== undefined);
    let notSolvable = 0;
    let anchorCompatible = 0;
    let anchorUnverified = 0;
    let newConnections = 0;
    for (const part of knownParts) {
      if (!assessDismantling(part).solvable) notSolvable++;
      const status = this.anchorStatus(part);
      if (status === "compatible") anchorCompatible++;
      else if (status === "unverified") anchorUnverified++;
      else newConnections++;
    }
    return {
      count: ids.length,
      notSolvable,
      anchorCompatible,
      anchorUnverified,
      newConnections,
      missingIds: ids.filter((id) => !this.partsById.has(id)),
      usedIds: ids.filter((id) => usedBefore.has(id)),
    };
  }

  private selectedOptions(): { stepIndex: number; option: GuidedOption }[] {
    const selected: { stepIndex: number; option: GuidedOption }[] = [];
    const used = new Set<string>();
    this.steps.forEach((_step, stepIndex) => {
      const choice = this.selectedChoice(stepIndex, used);
      if (!choice) return;
      selected.push({ stepIndex, option: choice.option });
      for (const id of choice.option.bauteile) used.add(id);
    });
    return selected;
  }

  private totals(): GuidedTotals {
    const selectedIds = new Set<string>();
    for (const { option } of this.selectedOptions()) {
      for (const id of option.bauteile) selectedIds.add(id);
    }
    const selectedParts = [...selectedIds]
      .map((id) => this.partsById.get(id))
      .filter((part): part is Part => part !== undefined);
    const notSolvable = selectedParts.filter((part) => !assessDismantling(part).solvable).length;
    const newConnections = selectedParts.filter((part) => this.anchorStatus(part) === "new").length;
    const stockSize = this.partsById.size;
    return {
      used: selectedParts.length,
      reusePercent: stockSize ? selectedParts.length / stockSize * 100 : 0,
      notSolvable,
      newConnections,
      remaining: Math.max(0, stockSize - selectedParts.length),
    };
  }

  private renderOverview(): HTMLElement {
    const totals = this.totals();
    const metric = (label: string, value: string): HTMLElement => h("div", { class: "guided-total-metric" },
      h("span", {}, label),
      h("strong", {}, this.inventoryReady ? value : "…"));
    const percent = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(totals.reusePercent);
    return h("section", { class: "guided-overview", "aria-label": "Auswahl und Lager" },
      h("div", { class: "guided-total-bar" },
        metric("Verwendete Bauteile", String(totals.used)),
        metric("Wiederverwendungsanteil am Lager", `${percent} %`),
        metric("Nicht lösbare Teile", String(totals.notSolvable)),
        metric("Neue Verbindungen nötig", String(totals.newConnections)),
        metric("Restlager", String(totals.remaining))),
      h("p", { class: "guided-overview-note" },
        this.inventoryReady
          ? "Anteil = eindeutige gewählte Lagerteile / Gesamtbestand. Ankerpassung folgt Typ- und Maßregeln, nicht bestätigten IFC-Verbindungen."
          : "Lagerkennzahlen werden geladen."));
  }

  private metricsText(metrics: OptionMetrics): string {
    return `${metrics.count} Bauteile; ${metrics.notSolvable} nicht lösbar; `
      + `${metrics.anchorCompatible} nach Ankerregel passend; `
      + `${metrics.anchorUnverified} Ankermaße ungeprüft; `
      + `${metrics.newConnections} neue Verbindung(en) nötig`;
  }

  private renderOptionMetrics(metrics: OptionMetrics): HTMLElement {
    if (!this.inventoryReady) {
      return h("div", { class: "guided-option-metrics" },
        h("span", {}, "Lagerkennzahlen werden geladen."));
    }
    const detail: Node[] = [
      h("span", {}, `Bauteile: ${metrics.count}`),
      h("span", {}, `Davon nicht lösbar: ${metrics.notSolvable}`),
      h("span", {}, `Nach Ankerregel passend: ${metrics.anchorCompatible}`),
      h("span", {}, `Maß ungeprüft: ${metrics.anchorUnverified}`),
      h("span", {}, `Neue Verbindung nötig: ${metrics.newConnections}`),
    ];
    if (metrics.usedIds.length) {
      detail.push(h("span", { class: "guided-used-parts" },
        `Bereits verwendet: ${metrics.usedIds.join(", ")}`));
    }
    if (metrics.missingIds.length) {
      detail.push(h("span", { class: "guided-missing-parts" },
        `Fehlend: ${metrics.missingIds.join(", ")}`));
    }
    return h("div", { class: "guided-option-metrics" }, ...detail);
  }

  private dimension(value: Value): number | null {
    return typeof value.value === "number" && Number.isFinite(value.value) ? value.value : null;
  }

  private formatMeters(value: number): string {
    return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 }).format(value);
  }

  private renderSuggestedParts(option: GuidedOption): HTMLElement | null {
    if (!option.vomToolVorgeschlagen || !option.bauteile.length) return null;
    const parts = option.bauteile.map((id) => {
      const part = this.partsById.get(id);
      if (!part) return id;
      const length = this.dimension(part.length);
      return `${part.displayName} [${part.modelCode}:${part.key}]`
        + (length === null ? "" : ` (${this.formatMeters(length)} m)`);
    });
    return h("span", { class: "guided-suggested-parts" }, `Aus Lager: ${parts.join("; ")}`);
  }

  private wallAssumptionNote(): HTMLElement {
    const fillStatus = this.openingDataState === "ready"
      ? this.openingFillCount === 0
        ? " In den geladenen IFC-Daten ist keine Fensterfüllung nachgewiesen."
        : ` Die Daten enthalten ${this.openingFillCount} Füllbeziehung(en); der Vorschlag zählt trotzdem nur Öffnungen.`
      : "";
    return h("p", { class: "guided-assumption-note" },
      "Von uns angenommen: Nord/Süd = Hauslänge, Ost/West = Hausbreite; zulässige Längenabweichung ±10 cm. "
      + "„Mit Öffnung“ wird über IfcRelVoidsElement erkannt und belegt keinen Fenstereinbau."
      + fillStatus
      + " Die Lösbarkeit folgt der bestehenden Lösbarkeitsregel.");
  }

  /** Für den Reiter Analyse: die gewählten Bauteil-IDs je Schritt (nur lesen, ändert den Entwurf nicht). */
  private publishSelection(): void {
    try {
      const steps = this.selectedOptions().map(({ stepIndex, option }) => ({
        titel: this.steps[stepIndex].titel,
        option: option.name,
        bauteile: [...option.bauteile],
      }));
      window.localStorage.setItem(GUIDED_SELECTION_KEY, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), steps }));
    } catch {
      /* Analyse zeigt dann keinen geführten Entwurf an */
    }
  }

  private render(): void {
    this.publishSelection();
    const notice = this.storageNotice
      ? h("p", { class: "guided-design-error", role: "alert" }, this.storageNotice)
      : null;
    if (!this.steps.length) {
      this.root.replaceChildren(...(notice ? [notice] : []));
      return;
    }
    if (this.progress.currentStep === this.steps.length) {
      this.renderSummary(notice);
      return;
    }
    this.renderStep(notice);
  }

  private renderStep(notice: HTMLElement | null): void {
    const index = this.progress.currentStep;
    const step = this.steps[index];
    const answer = this.progress.answers[index];
    const alreadyUsed = this.usedBefore(index);
    const cards = h("div", { class: "guided-option-grid", role: "group", "aria-label": "Optionen" });
    this.optionsForStep(index, alreadyUsed).forEach((choice) => {
      const { option, optionIndex, suggestionKey } = choice;
      const selected = answer.optionIndex === optionIndex && answer.suggestionKey === suggestionKey;
      const metrics = this.optionMetrics(option, alreadyUsed);
      const details: Node[] = [
        h("strong", {}, option.name),
        h("span", {}, option.beschreibung),
      ];
      if (option.vomToolVorgeschlagen) {
        details.push(h("small", { class: "guided-suggestion-tag" }, "Vom Tool vorgeschlagen"));
      }
      const suggestedParts = this.renderSuggestedParts(option);
      if (suggestedParts) details.push(suggestedParts);
      if (option.laenge !== undefined && option.breite !== undefined) {
        details.push(h("span", { class: "guided-option-dimensions" },
          `Grundfläche: ${this.formatMeters(option.laenge)} × ${this.formatMeters(option.breite)} m`));
      }
      const card = h("button", {
        type: "button",
        class: `guided-option${selected ? " is-selected" : ""}`,
        "aria-pressed": String(selected),
      }, ...details, this.renderOptionMetrics(metrics));
      card.onclick = () => {
        answer.optionIndex = optionIndex;
        answer.suggestionKey = suggestionKey;
        this.saveProgress();
        this.render();
      };
      cards.append(card);
    });
    const why = h("textarea", {
      class: "guided-why-input",
      rows: "3",
      maxlength: "2000",
      "aria-label": "Warum? Begründung",
      placeholder: "Warum wählst du diese Option?",
    }) as HTMLTextAreaElement;
    why.value = answer.why;
    why.oninput = () => {
      answer.why = why.value;
      this.saveProgress();
    };
    const navigation = h("div", { class: "guided-navigation" });
    const back = h("button", {
      type: "button",
      class: "secondary",
      disabled: index === 0,
    }, "Zurück");
    back.onclick = () => {
      if (index === 0) return;
      this.progress.currentStep--;
      this.saveProgress();
      this.render();
    };
    const next = h("button", {
      type: "button",
      disabled: answer.optionIndex === null && answer.suggestionKey === null,
    }, index === this.steps.length - 1 ? "Zusammenfassung" : "Weiter");
    next.onclick = () => {
      if (answer.optionIndex === null && answer.suggestionKey === null) return;
      this.progress.currentStep++;
      this.saveProgress();
      this.render();
    };
    const selected = this.selectedChoice(index, alreadyUsed);
    navigation.append(back, next);
    const content = h("div", { class: "guided-design-content" },
      h("p", { class: "guided-progress" }, `Schritt ${index + 1} von ${this.steps.length}`),
      h("h1", {}, step.titel),
      h("p", { class: "guided-question" }, step.frage),
      cards,
      ...(step.titel.startsWith("Wände ") ? [this.wallAssumptionNote()] : []),
      ...(!selected
        ? [h("p", { class: "guided-selection-hint" }, "Wähle eine Option, um weiterzugehen.")]
        : []),
      h("label", { class: "guided-why-label" }, "Warum?", why),
      navigation);
    this.root.replaceChildren(...(notice ? [notice] : []), this.renderOverview(), content);
  }

  private dateStamp(): string {
    const date = new Date();
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")]
      .join("-");
  }

  private download(filename: string, contents: string, type: string): void {
    const url = URL.createObjectURL(new Blob([contents], { type }));
    const link = h("a", { href: url, download: filename });
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private exportMarkdown(): string {
    const totals = this.totals();
    const lines = [
      "# Geführter Entwurf – Reuse Twin",
      "",
      `Erstellt am: ${this.dateStamp()}`,
      "",
      "## Gesamtkennzahlen",
      `- Verwendete Bauteile: ${totals.used}`,
      `- Wiederverwendungsanteil am Lager: ${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(totals.reusePercent)} %`,
      `- Nicht lösbare Teile: ${totals.notSolvable}`,
      `- Neue Verbindungen nötig: ${totals.newConnections}`,
      `- Restlager: ${totals.remaining}`,
      "",
      "> Die Anker-Passung beruht auf angenommenen Typ- und Maßregeln; sie bestätigt keine bestehende IFC-Verbindung.",
      "",
    ];
    this.steps.forEach((step, stepIndex) => {
      const answer = this.progress.answers[stepIndex];
      const alreadyUsed = this.usedBefore(stepIndex);
      const choices = this.optionsForStep(stepIndex, alreadyUsed);
      const selectedChoice = this.selectedChoice(stepIndex, alreadyUsed);
      const selectedOption = selectedChoice?.option ?? null;
      lines.push(`## ${step.titel}`, "", `**Frage:** ${step.frage}`, "");
      if (selectedOption) {
        const metrics = this.optionMetrics(selectedOption, alreadyUsed);
        lines.push(
          `**Gewählte Option:** ${selectedOption.name}${selectedOption.vomToolVorgeschlagen ? " (vom Tool vorgeschlagen)" : ""}`,
          "",
          selectedOption.beschreibung,
          "",
          `**Begründung:** ${answer.why.trim() || "Keine Begründung eingetragen."}`,
          "",
          "**Kennzahlen:**",
          `- ${this.metricsText(metrics)}`,
          `- Fehlende IDs: ${metrics.missingIds.length ? metrics.missingIds.join(", ") : "keine"}`,
          `- Bereits verwendet: ${metrics.usedIds.length ? metrics.usedIds.join(", ") : "keine"}`,
          "",
        );
      } else {
        lines.push("**Gewählte Option:** Keine Auswahl", "", "**Begründung:** Keine", "");
      }
      lines.push("**Verworfene Optionen:**", "");
      choices.forEach((choice) => {
        if (choice.optionIndex === selectedChoice?.optionIndex
          && choice.suggestionKey === selectedChoice?.suggestionKey) return;
        const { option } = choice;
        const metrics = this.optionMetrics(option, alreadyUsed);
        lines.push(
          `- **${option.name}${option.vomToolVorgeschlagen ? " (vom Tool vorgeschlagen)" : ""}:** ${option.beschreibung}`,
          `  - ${this.metricsText(metrics)}`,
          `  - Fehlende IDs: ${metrics.missingIds.length ? metrics.missingIds.join(", ") : "keine"}`,
          `  - Bereits verwendet: ${metrics.usedIds.length ? metrics.usedIds.join(", ") : "keine"}`,
        );
      });
      lines.push("");
    });
    return lines.join("\n");
  }

  private exportSelection(): string {
    const alreadySelected = new Set<string>();
    const bauteile = this.selectedOptions().flatMap(({ stepIndex, option }) => {
      const step = this.steps[stepIndex];
      return this.idsFor(option).map((id) => {
        const part = this.partsById.get(id);
        const selectedPart = {
          id,
          typ: part?.type ?? null,
          material: part?.materialLabel.label ?? null,
          maße: part ? {
            länge: this.dimension(part.length),
            breite: this.dimension(part.width),
            höhe: this.dimension(part.height),
          } : null,
          schritt: step.titel,
          imLagerVorhanden: Boolean(part),
          bereitsVerwendet: alreadySelected.has(id),
        };
        alreadySelected.add(id);
        return selectedPart;
      });
    });
    return JSON.stringify({ einheit: "m", bauteile }, null, 2);
  }

  private renderSummary(notice: HTMLElement | null): void {
    const list = h("ol", { class: "guided-summary-list" });
    this.steps.forEach((step, index) => {
      const answer = this.progress.answers[index];
      const alreadyUsed = this.usedBefore(index);
      const option = this.selectedChoice(index, alreadyUsed)?.option ?? null;
      const itemChildren: Node[] = [
        h("strong", {}, step.titel),
        h("span", {}, option
          ? `${option.name}${option.vomToolVorgeschlagen ? " (vom Tool vorgeschlagen)" : ""}`
          : "Keine Auswahl"),
        h("p", {}, answer.why.trim() || "Keine Begründung eingetragen."),
      ];
      if (option) itemChildren.push(this.renderOptionMetrics(this.optionMetrics(option, alreadyUsed)));
      list.append(h("li", {}, ...itemChildren));
    });
    const back = h("button", { type: "button", class: "secondary" }, "Zurück");
    back.onclick = () => {
      this.progress.currentStep = this.steps.length - 1;
      this.saveProgress();
      this.render();
    };
    const restart = h("button", { type: "button" }, "Neu beginnen");
    restart.onclick = () => {
      this.progress = blankProgress(this.steps.length);
      this.storageWritable = true;
      this.saveProgress();
      this.render();
    };
    const markdown = h("button", {
      type: "button",
      class: "secondary",
      disabled: !this.inventoryReady,
    }, "Protokoll herunterladen");
    markdown.onclick = () => this.download(
      `reuse-twin-protokoll-${this.dateStamp()}.md`,
      this.exportMarkdown(),
      "text/markdown;charset=utf-8",
    );
    const json = h("button", {
      type: "button",
      class: "secondary",
      disabled: !this.inventoryReady,
    }, "Auswahl herunterladen");
    json.onclick = () => this.download(
      `reuse-twin-auswahl-${this.dateStamp()}.json`,
      this.exportSelection(),
      "application/json;charset=utf-8",
    );
    const content = h("div", { class: "guided-design-content guided-summary" },
      h("p", { class: "guided-progress" }, "Entwurf abgeschlossen"),
      h("h1", {}, "Zusammenfassung"),
      list,
      h("div", { class: "guided-downloads" }, markdown, json),
      h("div", { class: "guided-navigation" }, back, restart));
    this.root.replaceChildren(...(notice ? [notice] : []), this.renderOverview(), content);
  }
}
