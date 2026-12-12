import { GRAPHICS, type GraphicsSettings } from "../engine/Frame";
import { graphics, onGraphicsChanged, presetOf, setGraphics, type Preset } from "../engine/Graphics";
import type { Universe } from "../engine/Universe";
import "./view-controls.css";

const layers = {
  hyperlanes: "Hyperlanes",
  ownership: "Borders",
  centerCloud: "Galaxy core",
  stars: "Stars",
  labels: "System labels",
  ranges: "Ranges",
  footprints: "Fleet footprints",
  renderDebug: "Frame stats",
};
export type LayerState = Record<keyof typeof layers, boolean>;
const effects = {
  adaptive: "Auto resolution",
  bloom: "Bloom",
  shadows: "Shadows",
  motion: "Ambient motion",
} as const;
const icon = (path: string) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const controlsIcon = icon("M3 5h4m4 0h10M3 12h10m4 0h4M3 19h4m4 0h10M7 3v4h4V3zM13 10v4h4v-4zM7 17v4h4v-4z");
const cinemaIcon = icon("M3 9V4h6m6 0h6v5m0 6v5h-6m-6 0H3v-5M8 12h8");
const focusIcon = icon("M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0");
const label = (name: string) => `<span>${name}</span><i aria-hidden="true"></i>`;
const resolutions = Object.keys(GRAPHICS) as Preset[];

/** Persistent quality preferences are independent of match-specific overlays.
 * The view menu lives outside the tactical panels and never captures map input
 * when closed. Escape closes it before the camera receives that key. */
export class ViewControls {
  private root = document.createElement("section");
  private panel: HTMLElement;
  private toggle: HTMLButtonElement;
  private exit = document.createElement("button");
  private signal = new AbortController();
  private unlisten: () => void;
  private timer = 0;

  constructor(
    private universe: Universe,
    private state: LayerState,
    private refresh: () => void,
  ) {
    const parent = document.getElementById("spaceHudRoot") ?? document.body;
    this.root.className = "sfView";
    this.root.setAttribute("aria-label", "View controls");
    this.root.innerHTML = `
      <div class="sfViewDock">
        <button type="button" class="sfFocus" aria-label="Focus selection" title="Focus selection (F)" data-action="focus">${focusIcon}</button>
        <button type="button" aria-label="Hide interface" title="Cinematic view (C)" data-action="cinematic">${cinemaIcon}</button>
        <button type="button" aria-controls="sfDisplay" aria-expanded="false" title="View settings (V)" data-action="settings">
          ${controlsIcon}<span>View</span>
        </button>
      </div>
      <div id="sfDisplay" role="region" aria-label="View settings" hidden>
        <header><strong>View settings</strong><button type="button" aria-label="Close settings" data-action="close">${icon("M5 5l14 14M19 5 5 19")}</button></header>
        <div class="sfDevice"></div>
        <h3>Graphics <span class="sfPresetName"></span></h3>
        <div class="sfPresets">
          ${resolutions.map(name => `<button type="button" data-preset="${name}">${name}</button>`).join("")}
        </div>
        <label class="sfViewLine" for="sfScale">Render scale <output for="sfScale"></output></label>
        <input id="sfScale" type="range" min="50" max="200" step="1" />
        <div class="sfSwitches">
          ${Object.entries(effects).map(([key, name]) =>
            `<button type="button" data-setting="${key}">${label(name)}</button>`).join("")}
        </div>
        <h3>Map layers</h3>
        <div class="sfSwitches">
          ${Object.entries(layers).map(([key, name]) =>
            `<button type="button" data-layer="${key}">${label(name)}</button>`).join("")}
        </div>
        <details>
          <summary>Camera controls</summary>
          <dl>
            <dt>Wheel or pinch</dt><dd>Fly into or out of a star</dd>
            <dt>Drag or WASD</dt><dd>Move across the map</dd>
            <dt>Right drag</dt><dd>Orbit and tilt</dd>
            <dt>Double-click or F</dt><dd>Track an object</dd>
            <dt>Home</dt><dd>Frame the solar system</dd>
            <dt>C</dt><dd>Toggle cinematic view</dd>
            <dt>Esc</dt><dd>Cancel or return</dd>
          </dl>
        </details>
      </div>`;
    this.panel = this.root.querySelector("#sfDisplay")!;
    this.toggle = this.root.querySelector('[data-action="settings"]')!;
    const signal = this.signal.signal;
    this.root.addEventListener("click", this.handleAction, {signal});
    this.root.querySelector<HTMLInputElement>("#sfScale")!.addEventListener("input", event => {
      setGraphics({resolution: (event.currentTarget as HTMLInputElement).valueAsNumber / 100});
    }, {signal});
    this.root.querySelector("details")!.addEventListener("toggle", event => {
      if ((event.target as HTMLDetailsElement).open) this.panel.scrollTop = this.panel.scrollHeight;
    }, {signal});
    document.addEventListener("pointerdown", event => {
      if (!this.root.contains(event.target as Node)) this.close();
    }, {signal, capture: true});
    window.addEventListener("keydown", this.keyboard, {signal, capture: true});
    parent.append(this.root);
    // Touch users have no Escape key. A tap reveals this control briefly.
    this.exit.type = "button";
    this.exit.className = "sfRestore";
    this.exit.setAttribute("aria-label", "Show interface");
    this.exit.innerHTML = cinemaIcon + " Show interface";
    this.exit.onclick = () => this.universe.setCinematic(false);
    document.body.append(this.exit);
    universe.canvas.addEventListener("pointerdown", () => {
      if (this.universe.cinematic) this.reveal();
    }, {signal});
    this.unlisten = onGraphicsChanged(() => this.sync());
    this.sync();
  }

  private reveal(): void {
    this.exit.classList.add("shown");
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.exit.classList.remove("shown"), 2600);
  }

  private handleAction = (event: Event): void => {
    const target = (event.target as HTMLElement).closest("button");
    if (!target) return;
    const {action, preset, setting, layer} = target.dataset;
    if (action === "settings") this.open(this.panel.hidden);
    if (action === "close") this.close(true);
    if (action === "focus") {
      this.close();
      this.universe.focusSelection();
    }
    if (action === "cinematic") {
      this.close();
      this.universe.setCinematic(true);
      this.reveal();
    }
    if (preset) {
      const quality = GRAPHICS[preset as Preset];
      setGraphics({...quality, motion: graphics.motion});
    }
    if (setting) {
      const key = setting as keyof typeof effects;
      const patch: Partial<GraphicsSettings> = {[key]: !graphics[key]};
      setGraphics(patch);
    }
    if (layer) {
      const key = layer as keyof LayerState;
      this.state[key] = !this.state[key];
      this.refresh();
      this.sync();
    }
  };

  private keyboard = (ev: KeyboardEvent): void => {
    if (ev.defaultPrevented || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.code === "Escape" && !this.panel.hidden) {
      this.close(true);
      ev.preventDefault();
      return;
    }
    if (ev.code === "KeyV" && !(ev.target as Element)?.closest?.("input,textarea,select,[contenteditable=true]")) {
      if (this.universe.cinematic) this.universe.setCinematic(false);
      this.open(this.panel.hidden);
      ev.preventDefault();
    } else if (ev.code === "KeyC") this.close();
  };

  private open(visible: boolean): void {
    if (visible) this.sync();
    this.toggle.setAttribute("aria-expanded", String(visible));
    this.panel.hidden = !visible;
  }

  private close(focus = false): void {
    if (this.panel.hidden) return;
    this.open(false);
    if (focus) this.toggle.focus({preventScroll: true});
  }

  sync(): void {
    const current = presetOf();
    const device = this.universe.view.name;
    const portable = device === "WebGL 2";
    this.root.querySelector(".sfDevice")!.textContent = portable ? "WebGL 2  ·  Compatibility mode" : device;
    this.root.querySelector(".sfPresetName")!.textContent = current;
    const ratio = String(Math.round(graphics.resolution * 100));
    this.root.querySelector("output")!.textContent = ratio + "%";
    this.root.querySelector<HTMLInputElement>("#sfScale")!.value = ratio;
    this.root.querySelectorAll("button").forEach(button => {
      const {preset, setting, layer} = button.dataset;
      if (preset) button.setAttribute("aria-pressed", String(current === preset));
      if (setting) {
        const unsupported = portable && (setting === "shadows" || setting === "bloom");
        button.disabled = unsupported;
        button.title = unsupported ? "Requires WebGPU" : "";
        button.setAttribute("aria-pressed", String(!unsupported && graphics[setting as keyof typeof effects]));
      }
      if (layer) button.setAttribute("aria-pressed", String(this.state[layer as keyof LayerState]));
    });
  }

  dispose(): void {
    this.signal.abort();
    this.unlisten();
    window.clearTimeout(this.timer);
    this.root.remove();
    this.exit.remove();
  }
}
