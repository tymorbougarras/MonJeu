import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import "./OfIcon";
import type { OfIconName } from "./OfIcon";

/**
 * SovNation's difficulty emblems, from peaceful to merciless neighbours: a
 * leaf, a shield, a sword, a crown. They are interface icons like the
 * others, so each art direction draws and colours them its own way.
 */
const ICONS: Record<string, OfIconName> = {
  Easy: "leaf",
  Medium: "shield",
  Hard: "sword",
  Impossible: "crown",
};

@customElement("difficulty-display")
export class DifficultyDisplay extends LitElement {
  @property({ type: String }) difficultyKey = "";

  createRenderRoot() {
    return this;
  }

  render() {
    return html`
      <div
        class="sn-difficulty-icon flex justify-center items-center h-12 mt-1"
        data-difficulty=${this.difficultyKey}
      >
        <of-icon
          name=${ICONS[this.difficultyKey] ?? "help"}
          size="32"
        ></of-icon>
      </div>
    `;
  }
}
