/**
 * The small pieces the test panel's tabs are made of: groups, rows, choices,
 * switches, sliders, amounts. Drawn by styles/da/hud-cheats.css in whichever
 * art direction is on.
 */

import { html, nothing, type TemplateResult } from "lit";
import type { OfIconName } from "../../components/OfIcon";
import { translateText } from "../../Utils";

type Content = TemplateResult | string | typeof nothing | readonly unknown[];

/** A titled group. `aside` stands at the end of its title. */
export function group(
  title: string,
  body: Content,
  aside: Content = nothing,
): TemplateResult {
  return html`<section class="ct-group">
    <header class="ct-group-head">
      <h3>${title}</h3>
      ${aside}
    </header>
    ${body}
  </section>`;
}

/** The sheet a group's rows are written on. */
export function sheet(rows: Content, kind = ""): TemplateResult {
  return html`<div class="ct-sheet ${kind}">${rows}</div>`;
}

export interface Choice<T> {
  value: T;
  text: string;
  icon?: OfIconName;
  /** Said by the browser on hover, when the text is short. */
  title?: string;
  /** The old panel's name for it, that test scripts still press. */
  cheat?: string;
  disabled?: boolean;
}

/** One of a few, side by side, with a lens that slides to the one chosen. */
export function choices<T>(
  label: string,
  options: readonly Choice<T>[],
  value: T,
  pick: (value: T) => void,
  kind = "",
): TemplateResult {
  const at = options.findIndex((o) => o.value === value);
  return html`<div
    class="ct-choices ${kind} ${at < 0 ? "is-none" : ""}"
    role="radiogroup"
    aria-label=${label}
    style="--n:${options.length};--i:${Math.max(0, at)}"
  >
    ${options.map(
      (o) =>
        html`<button
          type="button"
          role="radio"
          aria-checked=${o.value === value}
          title=${o.title ?? nothing}
          aria-label=${o.title ?? o.text}
          data-cheat=${o.cheat ?? nothing}
          ?disabled=${o.disabled === true}
          @click=${() => pick(o.value)}
        >
          ${
            o.icon === undefined
              ? nothing
              : html`<of-icon .name=${o.icon} .size=${13}></of-icon>`
          }
          ${o.text === "" ? nothing : html`<span>${o.text}</span>`}
        </button>`,
    )}
  </div>`;
}

/** A line with a drawing, what it is, what it does, and its control. */
export function row(
  icon: OfIconName | null,
  title: string,
  hint: string,
  control: Content,
  kind = "",
): TemplateResult {
  return html`<div class="ct-row ${kind}">
    ${icon === null ? nothing : html`<i class="ct-badge"><of-icon .name=${icon} .size=${14}></of-icon></i>`}
    <div class="ct-row-words">
      <b>${title}</b>
      ${hint === "" ? nothing : html`<span>${hint}</span>`}
    </div>
    ${control}
  </div>`;
}

/** A line that is itself a switch. */
export function flip(
  icon: OfIconName | null,
  title: string,
  hint: string,
  on: boolean,
  toggle: () => void,
  disabled = false,
): TemplateResult {
  return html`<button
    type="button"
    class="ct-row ct-flip ${on ? "is-on" : ""}"
    role="switch"
    aria-checked=${on}
    ?disabled=${disabled}
    @click=${toggle}
  >
    ${icon === null ? nothing : html`<i class="ct-badge"><of-icon .name=${icon} .size=${14}></of-icon></i>`}
    <span class="ct-row-words">
      <b>${title}</b>
      ${hint === "" ? nothing : html`<span>${hint}</span>`}
    </span>
    <i class="ct-switch"></i>
  </button>`;
}

export interface Tile {
  key: string;
  icon: OfIconName;
  text: string;
  title?: string;
  on?: boolean;
  tone?: "bad" | "good";
  disabled?: boolean;
  act: () => void;
}

/** A shelf of things to press, each a drawing over its name. */
export function tiles(items: readonly Tile[], kind = ""): TemplateResult {
  return html`<div class="ct-tiles ${kind}">
    ${items.map(
      (t) =>
        html`<button
          type="button"
          class="ct-tile"
          data-tile=${t.key}
          data-tone=${t.tone ?? nothing}
          aria-pressed=${t.on === undefined ? nothing : t.on}
          title=${t.title ?? nothing}
          ?disabled=${t.disabled === true}
          @click=${t.act}
        >
          <of-icon .name=${t.icon} .size=${17}></of-icon>
          <span>${t.text}</span>
        </button>`,
    )}
  </div>`;
}

export interface ActionOptions {
  icon?: OfIconName;
  kind?: "main" | "danger" | "quiet";
  disabled?: boolean;
  on?: boolean;
  title?: string;
  /** The old panel's name for it, that test scripts still press. */
  cheat?: string;
}

export function action(
  text: string,
  act: () => void,
  { icon, kind, disabled, on, title, cheat }: ActionOptions = {},
): TemplateResult {
  return html`<button
    type="button"
    class="ct-btn ${kind === undefined ? "" : `is-${kind}`} ${text === "" ? "is-round" : ""}"
    title=${title ?? nothing}
    aria-label=${title ?? text}
    aria-pressed=${on === undefined ? nothing : on}
    data-cheat=${cheat ?? nothing}
    ?disabled=${disabled === true}
    @click=${act}
  >
    ${icon === undefined ? nothing : html`<of-icon .name=${icon} .size=${13}></of-icon>`}
    ${text === "" ? nothing : html`<span>${text}</span>`}
  </button>`;
}

/** A slider with its name and what it is on. */
export function slider(
  label: string,
  value: number,
  shown: string,
  { min, max, step = 1 }: { min: number; max: number; step?: number },
  set: (value: number) => void,
): TemplateResult {
  const share = ((value - min) / (max - min)) * 100;
  return html`<label class="ct-slider">
    <span class="ct-slider-head"><span>${label}</span><b>${shown}</b></span>
    <input
      type="range"
      min=${min}
      max=${max}
      step=${step}
      .value=${String(value)}
      style="--share:${share}%"
      @input=${(e: Event) => set(Number((e.target as HTMLInputElement).value))}
    />
  </label>`;
}

/** A number that goes up and down one by one (by ten with Shift). */
export function stepper(
  label: string,
  value: number,
  { min, max }: { min: number; max: number },
  set: (value: number) => void,
): TemplateResult {
  const go = (by: number) => (e: MouseEvent) =>
    set(Math.min(max, Math.max(min, value + by * (e.shiftKey ? 10 : 1))));
  return html`<div class="ct-stepper" role="group" aria-label=${label}>
    <span>${label}</span>
    <button
      type="button"
      aria-label=${translateText("cheat_panel.less")}
      ?disabled=${value <= min}
      @click=${go(-1)}
    >
      <of-icon name="minus" .size=${10}></of-icon>
    </button>
    <b>${value}</b>
    <button
      type="button"
      aria-label=${translateText("cheat_panel.more")}
      ?disabled=${value >= max}
      @click=${go(1)}
    >
      <of-icon name="plus" .size=${10}></of-icon>
    </button>
  </div>`;
}

/** "Nothing here yet", in place of a list. */
export function empty(text: string): TemplateResult {
  return html`<p class="ct-empty">${text}</p>`;
}

const UNITS: Record<string, number> = {
  "": 1,
  k: 1e3,
  m: 1e6,
  md: 1e9,
  b: 1e9,
  g: 1e9,
};

/** "10M", "2,5 k", "1 000 000", "1Md": what a person writes for an amount;
 *  null when it is none. */
export function readAmount(text: string): number | null {
  const m = /^([\d.]+)([a-z]*)$/.exec(
    text
      .toLowerCase()
      .replace(/[\s_'’]/g, "")
      .replace(",", "."),
  );
  if (m === null) return null;
  const unit = UNITS[m[2]];
  const value = Number(m[1]);
  return unit === undefined || Number.isNaN(value) ? null : value * unit;
}
