import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import {
  EventBus,
  type EventConstructor,
  type GameEvent,
} from "@sovnation/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import { Controller } from "../../Controller";
import { translateText } from "../../Utils";
import { GameView } from "../../view";
import { TICKS_PER_SECOND } from "../GameTicks";
import { OnboardingLowTroopsEvent } from "../Onboarding";
import { TutorialHighlight, TutorialHighlightEvent } from "../Tutorial";

/**
 * SovNation: the left of the top bar on wide screens (lg+): your country,
 * your troops against their cap with the growth per second, and your gold.
 * The bottom control panel drops those readouts at that width (it keeps the
 * attack share), so each figure is shown once, where the eye starts.
 * Below lg the control panel keeps them and this stays hidden.
 */
@customElement("sov-top-stats")
export class TopStats extends LitElement implements Controller {
  public game: GameView | undefined;
  public eventBus: EventBus | undefined;

  @state() private name = "";
  @state() private color = "";
  @state() private troops = 0;
  @state() private maxTroops = 0;
  @state() private attacking = 0;
  @state() private rate = 0;
  @state() private gold = 0n;
  @state() private visible = false;
  @state() private highlight: TutorialHighlight | null = null;
  @state() private lowTroops = false;

  private unsubscribe: (() => void)[] = [];

  createRenderRoot() {
    return this;
  }

  init() {
    this.dispose();
    const bus = this.eventBus;
    if (bus) {
      const on = <T extends GameEvent>(
        type: EventConstructor<T>,
        fn: (e: T) => void,
      ) => {
        bus.on(type, fn);
        this.unsubscribe.push(() => bus.off?.(type, fn));
      };
      on(TutorialHighlightEvent, (e) => (this.highlight = e.target));
      on(OnboardingLowTroopsEvent, (e) => (this.lowTroops = e.low));
    }
    return () => this.dispose();
  }

  dispose() {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
  }

  tick() {
    const game = this.game;
    const me = game?.myPlayer() ?? null;
    if (!game || me === null || !me.isAlive() || game.inSpawnPhase()) {
      this.visible = false;
      return;
    }
    const config = game.config();
    this.visible = true;
    this.name = me.displayName();
    this.color = me.territoryColor().toHex();
    this.troops = me.troops();
    this.maxTroops = config.maxTroops(me);
    this.attacking = me.outgoingAttacks().reduce((sum, a) => sum + a.troops, 0);
    this.rate = config.troopIncreaseRate(me) * TICKS_PER_SECOND;
    this.gold = me.gold();
  }

  private hl(target: TutorialHighlight): string {
    return this.highlight === target ? "tutorial-highlight" : "";
  }

  render() {
    if (!this.visible) return nothing;
    const cap = Math.max(this.maxTroops, 1);
    const home = Math.min(100, (this.troops / cap) * 100);
    const out = Math.min(100 - home, (this.attacking / cap) * 100);
    const sign = this.rate < 0 ? "−" : "+";
    return html`
      <div class="sov-top-stats" translate="no">
        <span class="sov-top-country" title=${this.name}>
          <span class="sov-top-swatch" style="background:${this.color}"></span>
          <span class="sov-top-name">${this.name}</span>
        </span>
        <span
          class="sov-top-troops ${this.hl("troops")}"
          ?data-alert=${this.lowTroops}
          title=${translateText("sovnation.top_troops_hint")}
        >
          <of-icon name="troops" size="16"></of-icon>
          <span class="sov-top-figures">
            <span class="sov-top-value"
              >${renderTroops(this.troops)}<span class="sov-top-cap">
                / ${renderTroops(this.maxTroops)}</span
              ></span
            >
            <span class="sov-top-bar">
              <span class="sov-top-fill" style="width:${home}%"></span>
              <span
                class="sov-top-fill is-out"
                style="left:${home}%;width:${out}%"
              ></span>
            </span>
          </span>
          <span
            class="sov-top-rate ${this.hl("troop_rate")}"
            ?data-falling=${this.rate < 0}
            >${sign}${renderTroops(Math.abs(this.rate))}/s</span
          >
        </span>
        <span
          class="sov-top-gold ${this.hl("gold")}"
          title=${translateText("sovnation.top_gold_hint")}
        >
          <of-icon name="gold" size="16"></of-icon>
          <span class="sov-top-value">${renderNumber(this.gold)}</span>
        </span>
      </div>
    `;
  }
}
