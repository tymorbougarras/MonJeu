import { Difficulty } from "@sovnation/engine-api/game/GameTypes";
import { html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { translateText } from "../Utils";

/**
 * Nation troop cap per difficulty, as a percentage of a human player's.
 * Locked to Config.startManpower/maxTroops by a test.
 */
export const DIFFICULTY_TROOP_PERCENT: Record<Difficulty, number> = {
  [Difficulty.Easy]: 50,
  [Difficulty.Medium]: 75,
  [Difficulty.Hard]: 100,
  [Difficulty.Impossible]: 125,
};

/**
 * What a difficulty changes, in one sentence on its card: always there,
 * since a "?" that only showed under the mouse was never read.
 */
@customElement("difficulty-info")
export class DifficultyInfo extends LitElement {
  @property({ type: String }) difficultyKey = "";

  createRenderRoot() {
    return this;
  }

  render() {
    const difficulty = this.difficultyKey as Difficulty;
    if (DIFFICULTY_TROOP_PERCENT[difficulty] === undefined) return nothing;
    return html`<p data-difficulty-info class="sov-diff-desc">
      ${translateText(`difficulty.desc_${difficulty.toLowerCase()}`)}
    </p>`;
  }
}
