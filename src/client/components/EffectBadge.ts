import { html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import "./OfIcon";
import type { OfIconName } from "./OfIcon";

/** Under this many seconds left, the badge blinks. */
const LEAVING = 5;

/** 48 → "0:48", 98 → "1:38". */
export function badgeClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * A small rounded square: something a country is under, and how long it lasts.
 * Its rim empties with the time left, as in games where effects wear off.
 *
 * Drawing only: what to show, its words and its accessible name belong to the
 * row or the card around it. The look is in styles/da/hud-badges.css.
 */
@customElement("effect-badge")
export class EffectBadge extends LitElement {
  @property()
  icon!: OfIconName;

  /** Suffered, or chosen for oneself. */
  @property({ reflect: true })
  tone: "bad" | "good" = "bad";

  /** Seconds left, out of `total`. A total of 0: no end in sight, full rim. */
  @property({ type: Number })
  left = 0;

  @property({ type: Number })
  total = 0;

  /** "bar": under the country's own bar. "small": in a line of a card. */
  @property({ reflect: true })
  size: "bar" | "small" = "bar";

  /** Said under the icon instead of the time left (a bounty's sum). */
  @property()
  label = "";

  createRenderRoot() {
    return this;
  }

  render() {
    const timed = this.total > 0;
    const part = timed ? Math.min(1, Math.max(0, this.left / this.total)) : 1;
    this.style.setProperty("--eb-part", `${(part * 100).toFixed(1)}%`);
    this.toggleAttribute("leaving", timed && this.left <= LEAVING);
    const said = this.label || (timed ? badgeClock(this.left) : "");
    return html`<of-icon .name=${this.icon}></of-icon>${
        this.size === "bar" && said !== "" ? html`<b>${said}</b>` : nothing
      }`;
  }
}
