// Full-page notice when the core is not running; reconnects (reloads) as soon as it answers again.
import { serverUp } from "./api";
import { h } from "./dom";

let offline = false;

export function showOffline(): void {
  if (offline) return;
  offline = true;
  const el = document.getElementById("offline") as HTMLElement;
  el.replaceChildren(h("div", { class: "card" },
    h("h3", {}, "Der Datenkern läuft nicht"),
    h("p", {}, "Der Datenkern liest IFC-Dateien ein, führt Importe aus und stellt die Modelle bereit. ",
      "Starte ihn zusammen mit den Seiten mit ", h("code", {}, "npm start"), " im Projektordner oder allein mit ",
      h("code", {}, "npm run core"), "."),
    h("p", { class: "muted" }, "Diese Seite verbindet sich automatisch erneut, sobald der Datenkern wieder läuft.")));
  el.hidden = false;
  const retry = async () => {
    if (await serverUp()) location.reload();
    else window.setTimeout(retry, 2000);
  };
  window.setTimeout(retry, 2000);
}
