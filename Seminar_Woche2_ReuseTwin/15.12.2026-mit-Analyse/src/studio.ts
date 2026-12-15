// Studio (student version): the model on a blank sheet, one empty bubble and a chat. Experiment here — diagrams over
// the sheet, other arrangements, new interactions. The same data as on the Inventory page (src/inventory.ts).
import { failed, openPage } from "./page";
import { GuidedDesign } from "./guided-design";
import { StudioWarehouse } from "./studio-warehouse";
import { StudioPlacement } from "./studio-placement";
import { isWallPart } from "./wall-suggestions";

type StudioMode = "guided" | "free";

const viewport = document.getElementById("viewport")!;
const guidedPanel = document.getElementById("guided-design")!;
const sheetHint = document.getElementById("sheet-hint")!;
const frameButton = document.getElementById("frame")!;
const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-studio-mode]"));
const guidedDesign = new GuidedDesign(guidedPanel);
let mode: StudioMode = "guided";
let placement: StudioPlacement | null = null;

function setMode(nextMode: StudioMode): void {
  mode = nextMode;
  const guided = mode === "guided";
  viewport.classList.toggle("guided-mode", guided);
  guidedPanel.hidden = !guided;
  sheetHint.hidden = guided;
  frameButton.hidden = guided;
  modeButtons.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.studioMode === mode));
  });
  placement?.setEnabled(!guided);
}

modeButtons.forEach((button) => {
  button.onclick = () => {
    const nextMode = button.dataset.studioMode;
    if (nextMode === "guided" || nextMode === "free") setMode(nextMode);
  };
});

setMode("guided");

openPage().then((page) => {
  if (!page) return;
  const warehouse = new StudioWarehouse(page, document.getElementById("left-top")!);
  guidedDesign.setInventory(page.parts.parts, warehouse.getAnchorRecords());
  const wallModels = [...new Set(page.parts.parts.filter(isWallPart).map((part) => part.model))];
  void Promise.all(wallModels.map(async (model) => ({
    model,
    relationships: (await page.model(model)).relationships,
  })))
    .then((models) => guidedDesign.setWallRelationships(models))
    .catch((error: unknown) => guidedDesign.setWallRelationshipError(error));
  const studioPlacement = new StudioPlacement(page, viewport, {
    anchors: warehouse.getAnchorRecords(),
    directionsFor: (record) => warehouse.movableDirections(record),
    fitFor: (record, part, mountNormal) => warehouse.connectionFit(record, part, mountNormal),
    onAnchorSelected: (anchorId, mountNormal) => warehouse.setSelectedAnchor(anchorId, mountNormal),
    onChange: (partIds, anchors) => warehouse.setUsedPartIds(partIds, anchors),
  });
  placement = studioPlacement;
  studioPlacement.setEnabled(mode === "free");
  warehouse.setPlaceHandler((part, anchor) => {
    if (anchor) studioPlacement.placeConnected(part, anchor);
    else studioPlacement.place(part);
  });
  warehouse.setPlaceAnchorHandler((record) => studioPlacement.placeAnchor(record));
  document.querySelector("#sheet-hint span")!.textContent =
    "Bauteile im Lager anklicken und auf Raster oder Bauteiloberflächen platzieren. R dreht, K kippt; Anker einzeln auf Bauteile setzen.";

  // --- YOUR STUDIO -------------------------------------------------------------------------------------
  //   document.getElementById("left-top")   the bubble on the left
  //   document.getElementById("viewport")   the sheet (the 3D view fills it; put your own elements on top)
  //   page.summary, page.model(), page.onSelect(…), page.viewer — as on the Inventory page
  //   page.models, page.setModelVisible(…), page.setActiveModel(…) — all models are in the 3D view at once
}).catch(failed);
