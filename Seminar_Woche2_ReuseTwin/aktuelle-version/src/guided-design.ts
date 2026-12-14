import guidedStepsJson from "./guided-steps.json?raw";
import { h } from "./dom";

interface GuidedOption {
  name: string;
  beschreibung: string;
  bauteile: string[];
}

interface GuidedStep {
  titel: string;
  frage: string;
  optionen: GuidedOption[];
}

interface GuidedAnswer {
  optionIndex: number | null;
  why: string;
}

interface GuidedProgress {
  currentStep: number;
  answers: GuidedAnswer[];
}

const STORAGE_KEY = "reuseTwin.guidedDesign.v1";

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
        || !Array.isArray(option.bauteile) || !option.bauteile.every((id) => typeof id === "string")) {
        throw new Error(`Option ${optionIndex + 1} in Schritt ${stepIndex + 1} ist ungültig.`);
      }
      return {
        name: option.name,
        beschreibung: option.beschreibung,
        bauteile: option.bauteile,
      };
    });
    return { titel: step.titel, frage: step.frage, optionen };
  });
}

function blankProgress(stepCount: number): GuidedProgress {
  return {
    currentStep: 0,
    answers: Array.from({ length: stepCount }, () => ({ optionIndex: null, why: "" })),
  };
}

function parseProgress(value: unknown, steps: readonly GuidedStep[]): GuidedProgress {
  if (!isRecord(value) || value.version !== 1 || !Number.isInteger(value.currentStep)
    || (value.currentStep as number) < 0 || (value.currentStep as number) > steps.length
    || !Array.isArray(value.answers) || value.answers.length !== steps.length) {
    throw new Error("Der gespeicherte geführte Entwurf hat ein ungültiges Format.");
  }
  const answers = value.answers.map((answer, index) => {
    if (!isRecord(answer) || typeof answer.why !== "string"
      || (answer.optionIndex !== null
        && (!Number.isInteger(answer.optionIndex)
          || (answer.optionIndex as number) < 0
          || (answer.optionIndex as number) >= steps[index].optionen.length))) {
      throw new Error(`Die gespeicherte Auswahl für „${steps[index].titel}“ ist ungültig.`);
    }
    return { optionIndex: answer.optionIndex as number | null, why: answer.why };
  });
  return { currentStep: value.currentStep as number, answers };
}

export class GuidedDesign {
  private readonly steps: GuidedStep[];
  private progress: GuidedProgress;
  private storageNotice = "";
  private storageWritable = true;

  constructor(private readonly root: HTMLElement) {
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

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private readProgress(): void {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw !== null) this.progress = parseProgress(JSON.parse(raw) as unknown, this.steps);
    } catch (error) {
      this.storageWritable = false;
      this.storageNotice = `Der gespeicherte geführte Entwurf konnte nicht gelesen werden: ${this.errorMessage(error)}`;
    }
  }

  private saveProgress(): void {
    if (!this.storageWritable) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, ...this.progress }));
      this.storageNotice = "";
    } catch (error) {
      this.storageWritable = false;
      this.storageNotice = `Der geführte Entwurf konnte nicht gespeichert werden: ${this.errorMessage(error)}`;
      const notice = this.root.querySelector<HTMLElement>(".guided-design-error");
      if (notice) notice.textContent = this.storageNotice;
    }
  }

  private render(): void {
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
    const cards = h("div", { class: "guided-option-grid", role: "group", "aria-label": "Optionen" });
    step.optionen.forEach((option, optionIndex) => {
      const selected = answer.optionIndex === optionIndex;
      const card = h("button", {
        type: "button",
        class: `guided-option${selected ? " is-selected" : ""}`,
        "aria-pressed": String(selected),
      },
      h("strong", {}, option.name),
      h("span", {}, option.beschreibung));
      card.onclick = () => {
        answer.optionIndex = optionIndex;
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
      disabled: answer.optionIndex === null,
    }, index === this.steps.length - 1 ? "Zusammenfassung" : "Weiter");
    next.onclick = () => {
      if (answer.optionIndex === null) return;
      this.progress.currentStep++;
      this.saveProgress();
      this.render();
    };
    navigation.append(back, next);
    const content = h("div", { class: "guided-design-content" },
      h("p", { class: "guided-progress" }, `Schritt ${index + 1} von ${this.steps.length}`),
      h("h1", {}, step.titel),
      h("p", { class: "guided-question" }, step.frage),
      cards,
      ...(answer.optionIndex === null
        ? [h("p", { class: "guided-selection-hint" }, "Wähle eine Option, um weiterzugehen.")]
        : []),
      h("label", { class: "guided-why-label" }, "Warum?", why),
      navigation);
    this.root.replaceChildren(...(notice ? [notice] : []), content);
  }

  private renderSummary(notice: HTMLElement | null): void {
    const list = h("ol", { class: "guided-summary-list" });
    this.steps.forEach((step, index) => {
      const answer = this.progress.answers[index];
      const option = answer.optionIndex === null ? null : step.optionen[answer.optionIndex];
      list.append(h("li", {},
        h("strong", {}, step.titel),
        h("span", {}, option?.name ?? "Keine Auswahl"),
        h("p", {}, answer.why.trim() || "Keine Begründung eingetragen.")));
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
    const content = h("div", { class: "guided-design-content guided-summary" },
      h("p", { class: "guided-progress" }, "Entwurf abgeschlossen"),
      h("h1", {}, "Zusammenfassung"),
      list,
      h("div", { class: "guided-navigation" }, back, restart));
    this.root.replaceChildren(...(notice ? [notice] : []), content);
  }
}
