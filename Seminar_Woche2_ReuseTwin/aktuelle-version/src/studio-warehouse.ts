import {
  AnchorAnalysisPanel, type AnchorConnectionDirection, type GeometricAnchorNeighbor, type MovableDirection,
} from "./anchor-analysis";
import {
  anchorTypeLabel, detectAnchorRecords, errorMessage, readAnchorRecords, writeAnchorRecords, type AnchorRecord,
} from "./anchor-data";
import {
  anchorBoundingWidth, anchorRuleFor, assessAnchorFit, componentGroupFor, ifcDirectionLabel, partThickness,
} from "./anchor-rules";
import { MISSING } from "./de";
import { assessDismantling, type DismantlingAssessment } from "./dismantling-rules";
import { h, toast } from "./dom";
import { groupParts, groupPartsByType, sizeText, type PartGroup } from "./part-groups";
import type { Page } from "./page";
import type { Part } from "./parts";
import { partId } from "./selection";
import type { StudioAnchorPlacementRecord } from "./studio-design";
import type { WarehouseExportItem } from "./rhino-export";

function anchorPartId(record: AnchorRecord): string {
  return partId(record.root.model, record.root.key);
}

function availableCount(parts: Part[]): number {
  return parts.length;
}

export class StudioWarehouse {
  private readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private readonly connectionPanel: HTMLElement;
  private readonly filter: HTMLInputElement;
  private readonly exportButton: HTMLButtonElement;
  private readonly openTypes = new Set<string>();
  private readonly openAnchorTypes = new Set<string>();
  private readonly directionResults = new Map<string, AnchorConnectionDirection[] | null>();
  private readonly directionPromises = new Map<string, Promise<AnchorConnectionDirection[] | null>>();
  private readonly neighborResults = new Map<string, GeometricAnchorNeighbor[] | null>();
  private readonly directionErrors = new Map<string, string>();
  private readonly directionAnalysis: AnchorAnalysisPanel;
  private readonly anchorRecords: AnchorRecord[];
  private readonly usedPartIds = new Set<string>();
  private readonly usedAnchorIds = new Set<string>();
  private readonly anchorHosts = new Map<string, string | null>();
  private readonly anchorMountNormals = new Map<string, [number, number, number] | null>();
  private placeHandler: ((part: Part, anchor?: AnchorRecord) => void) | null = null;
  private placeAnchorHandler: ((record: AnchorRecord) => void) | null = null;
  private selectedAnchorId: string | null = null;
  private selectedMountNormal: [number, number, number] | null = null;
  private storageNotice = "";

  constructor(private readonly page: Page, container: HTMLElement) {
    this.root = h("div", { class: "studio-warehouse" });
    this.body = h("div", { class: "studio-warehouse-body" });
    this.connectionPanel = h("section", { class: "studio-connection-panel", hidden: true });
    this.filter = h("input", {
      type: "checkbox",
      "aria-label": "Nur lösbare Bauteile anzeigen",
    }) as HTMLInputElement;
    this.filter.onchange = () => this.render();
    this.exportButton = h("button", {
      type: "button",
      class: "secondary small",
      onclick: () => { void this.export3dm(); },
    }, "Als .3dm herunterladen") as HTMLButtonElement;
    this.directionAnalysis = new AnchorAnalysisPanel(page, () => page.viewer, document.createElement("div"));
    this.anchorRecords = this.loadAnchorRecords();

    this.root.append(
      h("div", { class: "studio-warehouse-heading" }, h("h3", {}, "Bauteillager"), this.exportButton),
      this.connectionPanel,
      h("label", { class: "studio-warehouse-filter" }, this.filter, "Nur lösbare"),
      h("p", { class: "studio-warehouse-assumption" },
        h("span", { class: "chip" }, "von uns angenommen"),
        " Die Lösbarkeit ist eine Annahme, keine IFC-Angabe und sperrt die Platzierung nicht. Nicht lösbar bedeutet: Wiederverwendung nur mit Aufwand."),
      this.body,
    );
    container.replaceChildren(this.root);
    this.render();
    void this.loadAnchorDirections();
  }

  getAnchorRecords(): readonly AnchorRecord[] {
    return this.anchorRecords;
  }

  movableDirections(record: AnchorRecord): Promise<MovableDirection[] | null> {
    return this.connectionDirections(record).then((directions) =>
      directions?.filter((direction) => direction.allowed)
        .map(({ label, vector }) => ({ label, vector })) ?? null);
  }

  connectionDirections(record: AnchorRecord): Promise<AnchorConnectionDirection[] | null> {
    if (this.directionResults.has(record.anchorId)) {
      return Promise.resolve(this.directionResults.get(record.anchorId) ?? null);
    }
    let pending = this.directionPromises.get(record.anchorId);
    if (!pending) {
      pending = this.directionAnalysis.connectionDirections(record).then((directions) => {
        this.directionResults.set(record.anchorId, directions);
        return directions;
      }).catch((error: unknown) => {
        this.directionErrors.set(record.anchorId, errorMessage(error));
        throw error;
      }).finally(() => this.directionPromises.delete(record.anchorId));
      this.directionPromises.set(record.anchorId, pending);
    }
    return pending;
  }

  geometricNeighbors(record: AnchorRecord): Promise<GeometricAnchorNeighbor[] | null> {
    let result = this.neighborResults.get(record.anchorId);
    if (result !== undefined) return Promise.resolve(result);
    return this.directionAnalysis.geometricNeighbors(record).then((neighbors) => {
      this.neighborResults.set(record.anchorId, neighbors);
      return neighbors;
    });
  }

  async connectionFit(
    record: AnchorRecord,
    part: Part,
    mountingDirection?: [number, number, number] | null,
  ) {
    const directions = await this.connectionDirections(record);
    const anchorPart = this.page.parts.get(anchorPartId(record));
    const assumedDirection = mountingDirection === undefined
      ? this.selectedAnchorId === record.anchorId ? this.selectedMountNormal : null
      : mountingDirection;
    return assessAnchorFit(record, anchorPart, part, directions, assumedDirection);
  }

  setSelectedAnchor(anchorId: string | null, mountNormal: [number, number, number] | null = null): void {
    this.selectedAnchorId = anchorId;
    this.selectedMountNormal = mountNormal;
    this.render();
  }

  private selectedAnchor(): AnchorRecord | undefined {
    return this.anchorRecords.find((record) => record.anchorId === this.selectedAnchorId);
  }

  setPlaceHandler(handler: (part: Part, anchor?: AnchorRecord) => void): void {
    this.placeHandler = handler;
    this.render();
  }

  setPlaceAnchorHandler(handler: (record: AnchorRecord) => void): void {
    this.placeAnchorHandler = handler;
    this.render();
  }

  setUsedPartIds(ids: readonly string[], anchors: readonly StudioAnchorPlacementRecord[]): void {
    this.usedPartIds.clear();
    ids.forEach((id) => this.usedPartIds.add(id));
    this.usedAnchorIds.clear();
    this.anchorHosts.clear();
    this.anchorMountNormals.clear();
    for (const anchor of anchors) {
      this.usedAnchorIds.add(anchor.anchorId);
      this.anchorHosts.set(anchor.anchorId, anchor.hostPartId);
      this.anchorMountNormals.set(anchor.anchorId, anchor.mountNormal ?? null);
    }
    this.render();
  }

  private loadAnchorRecords(): AnchorRecord[] {
    let stored: AnchorRecord[];
    try {
      stored = readAnchorRecords();
    } catch (error) {
      this.storageNotice = `Ankerdaten konnten nicht gelesen werden: ${errorMessage(error)}`;
      return detectAnchorRecords(this.page.parts.parts, [], (model) => this.page.modelFingerprint(model));
    }

    const detected = detectAnchorRecords(this.page.parts.parts, stored, (model) => this.page.modelFingerprint(model));
    if (detected !== stored) {
      try {
        writeAnchorRecords(detected);
      } catch (error) {
        this.storageNotice = `Erkannte Anker konnten nicht gespeichert werden: ${errorMessage(error)}`;
      }
    }
    return detected;
  }

  private async loadAnchorDirections(): Promise<void> {
    for (const record of this.anchorRecords) {
      try {
        await Promise.all([this.connectionDirections(record), this.geometricNeighbors(record)]);
      } catch (error) {
        this.directionErrors.set(record.anchorId, errorMessage(error));
      }
    }
    this.render();
  }

  private render(): void {
    const normalParts = this.page.parts.parts.filter((part) =>
      !this.anchorRecords.some((record) => anchorPartId(record) === part.id));
    const visibleParts = this.filter.checked
      ? normalParts.filter((part) => assessDismantling(part).solvable)
      : normalParts;
    const sortedParts = [...visibleParts].sort((a, b) => a.displayName.localeCompare(b.displayName, "de"));
    const groups = groupParts(sortedParts, (part) => String(assessDismantling(part).solvable));
    const folders = groupPartsByType(groups);
    const table = h("table", { class: "parts-table studio-stock-table" });
    const headings = h("tr", {},
      h("th", { class: "col-displayName" }, "Bauteil"),
      h("th", { class: "col-size" }, "Maße"),
      h("th", { class: "col-material" }, "Material"),
      h("th", { class: "col-status" }, "Status"),
      h("th", { class: "col-count num" }, "Anzahl"),
    );
    const tbody = h("tbody");
    table.append(h("thead", {}, headings), tbody);

    const count = visibleParts.length === normalParts.length
      ? `${visibleParts.length} Bauteile`
      : `${visibleParts.length} von ${normalParts.length} Bauteilen`;
    const caption = h("div", { class: "parts-caption" },
      h("span", {}, count),
      h("span", { class: "muted" }, "verfügbar / verwendet"));

    if (!visibleParts.length) {
      tbody.append(h("tr", {}, h("td", { class: "parts-empty", colspan: "5" },
        this.filter.checked ? "Keine lösbaren Bauteile vorhanden." : "Keine Bauteile vorhanden.")));
    }

    const fragments: Node[] = [];
    for (const [type, variants] of folders) {
      const key = `folder:${type}`;
      const open = this.openTypes.has(key);
      const typeParts = normalParts.filter((part) => part.type === type);
      const used = typeParts.filter((part) => this.usedPartIds.has(part.id)).length;
      const available = Math.max(0, availableCount(typeParts) - used);
      const header = h("tr", {
        class: `parts-folder${open ? " open" : ""}`,
        title: open ? "Zuklappen" : "Aufklappen",
      });
      header.append(
        h("td", { colspan: "4" },
          h("span", { class: "parts-folder-arrow" }, "▸"),
          h("strong", {}, type),
          h("span", { class: "muted" }, variants.length > 1 ? ` · ${variants.length} Varianten` : "")),
        h("td", { class: "num studio-stock-count" }, `${available} / ${used}`),
      );
      header.onclick = () => {
        if (open) this.openTypes.delete(key);
        else this.openTypes.add(key);
        this.render();
      };
      fragments.push(header);
      if (open) for (const group of variants) fragments.push(this.partRow(group));
    }
    tbody.append(...fragments);
    this.body.replaceChildren(caption, table);

    const notice = this.storageNotice
      ? h("p", { class: "studio-warehouse-error", role: "alert" }, this.storageNotice)
      : null;
    const anchors = this.renderAnchors();
    this.renderConnectionPanel();
    this.body.prepend(anchors);
    if (notice) this.body.prepend(notice);
  }

  private warehouseExportItems(): { items: WarehouseExportItem[]; skipped: number } {
    const anchorIds = new Set(this.anchorRecords.map(anchorPartId));
    const items: WarehouseExportItem[] = [];
    let skipped = 0;
    const add = (part: Part | undefined, kind: WarehouseExportItem["kind"], type: string): void => {
      if (!part) {
        if (!this.filter.checked) skipped++;
        return;
      }
      const solvable = assessDismantling(part).solvable;
      if (this.filter.checked && !solvable) return;
      if (!part.hasGeometry) {
        skipped++;
        return;
      }
      items.push({ part, kind, type, solvable });
    };

    for (const part of this.page.parts.parts) {
      if (!anchorIds.has(part.id)) add(part, "part", part.type);
    }
    for (const anchor of this.anchorRecords) {
      add(this.page.parts.get(anchorPartId(anchor)), "anchor", anchorTypeLabel(anchor.anchorType));
    }
    return { items, skipped };
  }

  private async export3dm(): Promise<void> {
    const { items, skipped } = this.warehouseExportItems();
    if (!items.length) {
      toast(skipped
        ? `${skipped} Bauteile haben keine 3D-Geometrie und können nicht exportiert werden.`
        : "Keine Bauteile entsprechen dem aktuellen Filter.", true);
      return;
    }

    this.exportButton.disabled = true;
    this.exportButton.textContent = "3dm wird erstellt …";
    try {
      const { downloadWarehouse3dm } = await import("./rhino-export");
      const result = await downloadWarehouse3dm(this.page, items);
      const skippedText = skipped ? ` ${skipped} Bauteile ohne 3D-Geometrie wurden ausgelassen.` : "";
      toast(
        `${result.count} Bauteile als .3dm heruntergeladen. ` +
        `${result.nurbs} Bauteile als NURBS, ${result.mesh} als Mesh.${skippedText}`,
      );
    } catch (error) {
      toast(`.3dm-Export fehlgeschlagen: ${errorMessage(error)}`, true);
    } finally {
      this.exportButton.disabled = false;
      this.exportButton.textContent = "Als .3dm herunterladen";
    }
  }

  private renderConnectionPanel(): void {
    const anchor = this.anchorRecords.find((record) => record.anchorId === this.selectedAnchorId);
    this.connectionPanel.hidden = !anchor;
    if (!anchor) {
      this.connectionPanel.replaceChildren();
      return;
    }

    const rule = anchorRuleFor(anchor);
    const anchorPart = this.page.parts.get(anchorPartId(anchor));
    const directions = this.directionResults.get(anchor.anchorId);
    const anchorWidth = anchorPart ? anchorBoundingWidth(anchorPart) : null;
    const neighbors = this.neighborResults.get(anchor.anchorId);
    const candidateParts = this.page.parts.parts.filter((part) =>
      !this.anchorRecords.some((record) => anchorPartId(record) === part.id)
      && !this.usedPartIds.has(part.id)
      && part.hasGeometry
      && !!rule
      && !!componentGroupFor(part, rule));
    const fits = candidateParts.map((part) => ({
      part,
      fit: assessAnchorFit(anchor, anchorPart, part, directions ?? null, this.selectedMountNormal),
    }));
    const matching = fits.filter(({ fit }) => fit.valid);
    const nearbyIds = new Set((neighbors ?? []).map((neighbor) => neighbor.partId));

    const assumedDirectionText = this.selectedMountNormal
      ? `Angenommene Anschlussrichtung: von der Montagefläche weg (${ifcDirectionLabel(this.selectedMountNormal)}).`
      : "Anschlussrichtung erst bestimmbar, wenn der Anker auf einer Bauteilfläche befestigt ist.";
    const freedomText = directions === null || directions === undefined
      ? "Bestands-Freiheitsgrade (nur Info): werden geprüft."
      : `Bestands-Freiheitsgrade (nur Info): ${
        directions.filter((direction) => direction.allowed).map((direction) => ifcDirectionLabel(direction.vector)).join(", ") || "keine offene Richtung"
      }; gesperrt: ${directions.filter((direction) => !direction.allowed).map((direction) => {
        const blockers = direction.blockedBy.length ? ` durch ${direction.blockedBy.slice(0, 2).join(", ")}` : "";
        return `${ifcDirectionLabel(direction.vector)}${blockers}`;
      }).join("; ") || "keine Angabe"}.`;
    const directionText = `${assumedDirectionText} ${freedomText}`;
    const explanation = h("p", { class: "studio-connection-explanation" },
      "Passend = angenommener Bauteiltyp und, falls vergleichbar, kleinste Anker-Bounding-Box-Ausdehnung gegen Bauteilstärke (Toleranz ±10 mm). Fehlende oder nicht vergleichbare Maße werden als „Maß ungeprüft“ gezeigt, nicht ausgeschlossen. Die Anschlussrichtung ist eine Annahme aus der Montagefläche; Bestands-Freiheitsgrade und geometrische Nachbarn sind nur Hinweise, kein Verbindungs- oder Sicherheitsnachweis.");
    const heading = h("div", { class: "studio-connection-heading" },
      h("strong", {}, `Passt an diesen Anker · ${anchorTypeLabel(anchor.anchorType)}`),
      h("span", { class: "chip" }, "von uns angenommen"));
    const ruleText = rule
      ? `Bauteiltypen: ${rule.componentGroups.map((group) =>
        group.label === "Schwellen" ? "Schwellen (im Lager: Holzträger/Träger)" : group.label).join(", ")}.`
      : "Für diesen Ankertyp ist keine Anschlussregel hinterlegt.";
    const widthText = anchorWidth === null
      ? "Ankermaß aus der Geometrie nicht bestimmbar."
      : `Gemessene Ankerbreite: ${(anchorWidth * 1000).toFixed(0)} mm.`;
    const neighborText = neighbors === undefined
      ? "Geometrische Nachbarn werden geprüft."
      : neighbors === null
        ? "Geometrische Nachbarn sind nicht bestimmbar."
        : neighbors.length
          ? `Im Bestand geometrisch benachbart (nur Bounding-Box-Hinweis, kein Verbindungsnachweis): ${neighbors.slice(0, 5).map((neighbor) => neighbor.name).join(", ")}${neighbors.length > 5 ? ` und ${neighbors.length - 5} weitere` : ""}.`
          : "Keine geometrischen Bounding-Box-Nachbarn gefunden.";
    const details = h("p", { class: "studio-connection-rules" }, `${ruleText} ${directionText}`);
    const resultList = h("div", { class: "studio-connection-candidates" });
    for (const group of groupParts(matching.map(({ part }) => part))) {
      const available = group.parts.filter((part) => !this.usedPartIds.has(part.id));
      const part = available[0];
      if (!part) continue;
      const fit = fits.find((item) => item.part.id === part.id)?.fit;
      if (!fit) continue;
      const thickness = partThickness(part);
      const adjacent = available.some((item) => nearbyIds.has(item.id));
      const measurementText = fit.sizeStatus === "unverified"
        ? "Maß ungeprüft"
        : `Stärke ${thickness === null ? MISSING : `${(thickness * 1000).toFixed(0)} mm`}`;
      const button = h("button", {
        type: "button",
        class: "studio-connection-candidate",
        disabled: !this.placeHandler || !fit.allowedDirections.length,
        title: fit.allowedDirections.length
          ? fit.sizeStatus === "unverified"
            ? "Bauteiltyp passt; Maß ungeprüft. Anschlussrichtung ist von uns angenommen."
            : "Dieses Bauteil erfüllt die aktuell angenommenen Typ- und Maßregeln."
          : "Anker erst auf einer Bauteilfläche befestigen, damit die Anschlussrichtung bestimmt werden kann.",
      },
      h("strong", {}, part.displayName),
      h("span", {}, `${sizeText(part) || MISSING} · ${measurementText} · ${available.length} verfügbar`),
      ...(adjacent ? [h("span", { class: "studio-connection-neighbor" }, "im Bestand benachbart")] : []));
      button.onclick = () => this.placeHandler?.(part, anchor);
      resultList.append(button);
    }

    if (!matching.length) {
      const message = rule && anchorPart
        ? "Keine verfügbaren Bauteile der angenommenen Gruppen erfüllen die vergleichbaren Maßregeln."
        : "Regel oder Ankergeometrie fehlt; passende Bauteile können nicht sicher bestimmt werden.";
      resultList.append(h("p", { class: "studio-connection-empty" }, message));
    }
    if (this.directionErrors.has(anchor.anchorId)) {
      resultList.append(h("p", { class: "studio-connection-error", role: "alert" },
        `Freiheitsgrade konnten nicht geprüft werden: ${this.directionErrors.get(anchor.anchorId)}`));
    }
    this.connectionPanel.replaceChildren(
      heading,
      explanation,
      h("p", { class: "studio-connection-rules" }, widthText),
      details,
      h("p", { class: "studio-connection-rules" }, neighborText),
      resultList,
    );
  }

  private partRow(group: PartGroup): HTMLElement {
    const part = group.parts[0];
    const assessment = assessDismantling(part);
    const remaining = group.parts.filter((item) => !this.usedPartIds.has(item.id));
    const placeable = this.placeHandler
      ? remaining.find((item) => item.hasGeometry)
      : undefined;
    const reuseNotice = "Nicht lösbar, Wiederverwendung nur mit Aufwand.";
    const actionText = placeable
      ? "Klicken oder Enter drücken, um den Platziermodus zu starten."
      : remaining.length
        ? "Für dieses Bauteil ist keine 3D-Geometrie verfügbar."
        : "Alle Stücke dieses Typs sind bereits im Entwurf.";
    const title = `${!assessment.solvable ? `${reuseNotice} ` : ""}${actionText}`;
    const row = h("tr", {
      class: `${assessment.solvable ? "studio-stock-available" : "studio-stock-unavailable studio-stock-informational"}${placeable ? " studio-stock-placeable" : ""}`,
      title,
    });
    row.append(
      h("td", { title: `${part.fullName}${assessment.solvable ? "" : `. ${reuseNotice}`}` }, part.displayName),
      h("td", { title: `${sizeText(part) || MISSING}${assessment.solvable ? "" : `. ${reuseNotice}`}` }, sizeText(part) || MISSING),
      h("td", { title: `${part.materialLabel.label}${assessment.solvable ? "" : `. ${reuseNotice}`}` }, part.materialLabel.label),
      h("td", {
        class: "studio-stock-status",
        title: assessment.solvable ? "Lösbar" : reuseNotice,
      }, assessment.solvable ? "lösbar" : "nicht lösbar"),
      h("td", { class: "num" }, String(remaining.length)),
    );
    if (placeable) {
      row.draggable = true;
      row.tabIndex = 0;
      row.setAttribute("aria-label", `${placeable.displayName}, ${sizeText(placeable) || MISSING}.${assessment.solvable ? "" : ` ${reuseNotice}`} Klicken oder Enter startet den Platziermodus.`);
      row.onclick = () => this.placeHandler?.(placeable, this.selectedAnchor());
      row.onkeydown = (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        this.placeHandler?.(placeable, this.selectedAnchor());
      };
      row.ondragstart = (event) => {
        event.dataTransfer?.setData("text/plain", encodeURIComponent(placeable.id));
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
      };
    }
    return row;
  }

  private renderAnchors(): HTMLElement {
    const anchors = this.anchorRecords.map((record) => {
      const part = this.page.parts.get(anchorPartId(record));
      return {
        record,
        part,
        assessment: part
          ? assessDismantling(part)
          : { solvable: false, reason: "Bauteil ist im geladenen Modell nicht vorhanden." },
      };
    });
    const visible = this.filter.checked
      ? anchors.filter((anchor) => anchor.assessment.solvable)
      : anchors;
    const byType = new Map<string, typeof visible>();
    for (const anchor of visible) {
      const type = anchor.record.anchorType;
      const group = byType.get(type) ?? [];
      group.push(anchor);
      byType.set(type, group);
    }
    const allAvailable = availableCount(anchors.flatMap((anchor) => anchor.part ? [anchor.part] : []));
    const usedCount = anchors.filter((anchor) => this.usedAnchorIds.has(anchor.record.anchorId)).length;
    const folder = h("details", { class: "studio-anchor-folder" }) as HTMLDetailsElement;
    const summary = h("summary", {},
      h("span", {}, "Anker"),
      h("span", { class: "studio-stock-count" }, `${Math.max(0, allAvailable - usedCount)} verfügbar / ${usedCount} verwendet`),
      h("span", { class: "muted" }, `${visible.length}${visible.length !== anchors.length ? ` von ${anchors.length}` : ""}`));
    folder.append(summary);
    if (!visible.length) {
      folder.append(h("p", { class: "studio-anchor-empty" },
        anchors.length ? "Keine lösbaren Anker im Filter." : "Keine Anker im Anker-Explorer erfasst."));
    }
    for (const [type, items] of byType) {
      const key = `anchor:${type}`;
      const allOfType = anchors.filter((anchor) => anchor.record.anchorType === type);
      const usedOfType = allOfType.filter((anchor) => this.usedAnchorIds.has(anchor.record.anchorId)).length;
      const availableOfType = Math.max(0,
        availableCount(allOfType.flatMap((anchor) => anchor.part ? [anchor.part] : [])) - usedOfType);
      const group = h("details", { class: "studio-anchor-type" }) as HTMLDetailsElement;
      if (this.openAnchorTypes.has(key)) group.open = true;
      const groupSummary = h("summary", {},
        h("span", {}, anchorTypeLabel(type)),
        h("span", { class: "studio-stock-count" }, `${availableOfType} verfügbar / ${usedOfType} verwendet`));
      group.append(groupSummary);
      group.ontoggle = () => {
        if (group.open) this.openAnchorTypes.add(key);
        else this.openAnchorTypes.delete(key);
      };
      for (const item of items) group.append(      this.anchorRow(item.record, item.part, item.assessment));
      folder.append(group);
    }
    folder.ontoggle = () => {
      if (folder.open) this.openTypes.add("anchors");
      else this.openTypes.delete("anchors");
    };
    if (this.openTypes.has("anchors")) folder.open = true;
    if (this.storageNotice) folder.open = true;
    return folder;
  }

  private anchorRow(
    record: AnchorRecord,
    part: Part | undefined,
    assessment: DismantlingAssessment,
  ): HTMLElement {
    const row = h("article", {
      class: `studio-anchor-item${assessment.solvable ? "" : " studio-stock-unavailable studio-stock-informational"}${this.selectedAnchorId === record.anchorId ? " is-selected" : ""}`,
      title: assessment.solvable ? "Lösbar" : "Nicht lösbar, Wiederverwendung nur mit Aufwand.",
    });
    const name = part?.displayName || part?.name || record.root.globalId;
    const dimensions = part ? sizeText(part) || MISSING : MISSING;
    const material = part?.materialLabel.label ?? MISSING;
    const directions = this.directionErrors.get(record.anchorId)
      ? `Bestands-Freiheitsgrade (nur Info), Analyse fehlgeschlagen: ${this.directionErrors.get(record.anchorId)}`
      : this.directionResults.has(record.anchorId)
        ? this.directionResults.get(record.anchorId) === null
          ? "Bestands-Freiheitsgrade (nur Info): nicht bestimmbar (Geometrie oder IFC-Zuordnung fehlt)."
          : this.directionResults.get(record.anchorId)!.some((direction) => direction.allowed)
            ? `Bestands-Freiheitsgrade (nur Info): geometrisch frei: ${this.directionResults.get(record.anchorId)!.filter((direction) => direction.allowed).map((direction) => direction.label).join(", ")}`
            : "Bestands-Freiheitsgrade (nur Info): keine geometrisch freie Verschieberichtung."
        : "Bestands-Freiheitsgrade werden geprüft … (nur Info)";
    const used = this.usedAnchorIds.has(record.anchorId);
    const hostPartId = this.anchorHosts.get(record.anchorId);
    const host = hostPartId ? this.page.parts.get(hostPartId)?.displayName ?? "unbekannt" : "nicht befestigt";
    const mountNormal = this.anchorMountNormals.get(record.anchorId);
    const assumedDirection = hostPartId
      ? mountNormal
        ? "Angenommene Anschlussrichtung: von der Montagefläche weg."
        : "Angenommene Anschlussrichtung: nach gespeicherter Montagefläche nicht bestimmbar."
      : "Anschlussrichtung wird nach Befestigung an einer Bauteilfläche bestimmt.";
    row.append(
      h("div", { class: "studio-anchor-item-heading" },
        h("strong", {}, name),
        h("span", { class: `studio-stock-status${assessment.solvable ? " is-available" : " is-unavailable"}` },
          assessment.solvable ? "lösbar" : "nicht lösbar")),
      h("p", {}, `Anzahl: 1 · Maße: ${dimensions} · Material: ${material}`),
          h("p", { class: "studio-anchor-directions" }, assumedDirection),
      h("p", { class: "studio-anchor-directions" }, directions),
      ...(used ? [h("p", { class: "studio-anchor-host" }, `Im Entwurf verwendet · Trägerbauteil: ${host}`)] : []),
    );
    const place = h("button", {
      type: "button",
      class: "secondary small studio-anchor-place",
      disabled: used || !part?.hasGeometry || !this.placeAnchorHandler,
      "aria-label": `${name} im Studio platzieren`,
    }, used ? "Verwendet" : "Platzieren") as HTMLButtonElement;
    place.onclick = () => this.placeAnchorHandler?.(record);
    row.append(place);
    return row;
  }
}
