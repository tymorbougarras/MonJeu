import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import {
  EventBus,
  type EventConstructor,
  type GameEvent,
} from "@sovnation/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import { Controller } from "../../Controller";
import { renderDecimal, translateText } from "../../Utils";
import { GameView } from "../../view";
import { FleetWatch } from "../FleetWatch";
import { TICKS_PER_SECOND } from "../GameTicks";
import {
  badgesKey,
  influenceBadges,
  type InfluenceBadge,
  ownBadgeRow,
} from "../InfluenceBadges";
import { OnboardingLowTroopsEvent } from "../Onboarding";
import { TutorialHighlight, TutorialHighlightEvent } from "../Tutorial";

/** How far back the gold income per minute looks, in game ticks. */
const GOLD_WINDOW_TICKS = 60 * TICKS_PER_SECOND;

/**
 * SovNation: your nation card, top left on wide screens (lg+). Your flag
 * (or your colour), your name, your place among the living nations and
 * your share of the land; your troops against their cap with the bar of
 * what is home and what is out attacking, and how many join each second;
 * your gold and what it brings in per minute. Below lg the bottom control
 * panel keeps those readouts and this stays hidden.
 */
@customElement("sov-top-stats")
export class TopStats extends LitElement implements Controller {
  public game: GameView | undefined;
  public eventBus: EventBus | undefined;

  @state() private name = "";
  @state() private color = "";
  @state() private flag = "";
  @state() private rank = 0;
  @state() private alive = 0;
  @state() private share = 0;
  @state() private troops = 0;
  @state() private maxTroops = 0;
  @state() private attacking = 0;
  @state() private rate = 0;
  @state() private gold = 0n;
  /** null: too little seen yet to say (first seconds, a resumed game). */
  @state() private goldPerMin: number | null = null;
  @state() private visible = false;
  /** What I am under (Influence), read again when a second went by. */
  @state() private under: InfluenceBadge[] = [];
  @state() private highlight: TutorialHighlight | null = null;
  @state() private lowTroops = false;

  private fleet = new FleetWatch();
  private unsubscribe: (() => void)[] = [];
  private earned: { tick: number; gold: number }[] = [];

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
    this.earned = [];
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
    this.flag = me.cosmetics.flag ? assetUrl(me.cosmetics.flag) : "";
    this.troops = me.troops();
    this.maxTroops = config.maxTroops(me);
    this.attacking = me.outgoingAttacks().reduce((sum, a) => sum + a.troops, 0);
    this.rate = config.troopIncreaseRate(me) * TICKS_PER_SECOND;
    this.gold = me.gold();

    const under = influenceBadges(game, me);
    const fleet = this.fleet.badge(game, me);
    if (fleet !== null) under.push(fleet);
    if (badgesKey(under) !== badgesKey(this.under)) this.under = under;

    const mine = me.numTilesOwned();
    let ahead = 0;
    let alive = 0;
    for (const p of game.playerViews()) {
      if (!p.isAlive()) continue;
      alive++;
      if (p.numTilesOwned() > mine) ahead++;
    }
    this.rank = ahead + 1;
    this.alive = alive;
    const land =
      (game.numLandTiles?.() ?? 0) - (game.numTilesWithFallout?.() ?? 0);
    this.share = land > 0 ? (mine / land) * 100 : 0;

    // Gold brought in per minute, over the last game minute.
    const tick = game.ticks();
    const earned = Number(me.goldEarned());
    const last = this.earned[this.earned.length - 1];
    if (last !== undefined && last.tick > tick) this.earned = [];
    this.earned.push({ tick, gold: earned });
    while (
      this.earned.length > 2 &&
      this.earned[1].tick <= tick - GOLD_WINDOW_TICKS
    ) {
      this.earned.shift();
    }
    const first = this.earned[0];
    const span = tick - first.tick;
    this.goldPerMin =
      span >= 5 * TICKS_PER_SECOND
        ? ((earned - first.gold) / span) * 60 * TICKS_PER_SECOND
        : null;
  }

  private hl(target: TutorialHighlight): string {
    return this.highlight === target ? "tutorial-highlight" : "";
  }

  private pct(v: number): string {
    return renderDecimal(v, v < 10 ? 1 : 0);
  }

  render() {
    if (!this.visible) return nothing;
    const cap = Math.max(this.maxTroops, 1);
    // Whole percents: a bar aimed again at every tick never stops gliding, and
    // the page is drawn again on every frame of it.
    const home = Math.round(Math.min(100, (this.troops / cap) * 100));
    const out = Math.round(Math.min(100 - home, (this.attacking / cap) * 100));
    const sign = this.rate < 0 ? "−" : "+";
    const initial = [...this.name.trim()][0]?.toUpperCase() ?? "?";
    return html`
      <div class="sov-nation" translate="no">
        <span class="sov-nation-avatar" style="--nation:${this.color}">
          ${
            this.flag
              ? html`<img src=${this.flag} alt="" draggable="false" />`
              : initial
          }
        </span>
        <span class="sov-nation-who">
          <b title=${this.name}>${this.name}</b>
          <span
            >${translateText("sovnation.hud.rank", {
              rank: this.rank,
              total: this.alive,
              pct: this.pct(this.share),
            })}</span
          >
        </span>
        <span class="sov-nation-sep"></span>
        <span
          class="sov-nation-stat sov-nation-troops ${this.hl("troops")}"
          ?data-alert=${this.lowTroops}
          title=${translateText("sovnation.top_troops_hint")}
        >
          <span class="sov-nation-v">
            <of-icon name="troops" size="18"></of-icon>
            <span class="da-num">${renderTroops(this.troops)}</span>
            <small>/ ${renderTroops(this.maxTroops)}</small>
            <span
              class="sov-nation-rate ${this.hl("troop_rate")}"
              ?data-falling=${this.rate < 0}
              >${sign}${renderTroops(Math.abs(this.rate))}/s</span
            >
          </span>
          <span class="sov-nation-bar">
            <i style="transform:scaleX(${home / 100})"></i>
            <i
              class="is-out"
              style="transform:translateX(${home}%) scaleX(${out / 100})"
            ></i>
          </span>
        </span>
        <span class="sov-nation-sep"></span>
        <span
          class="sov-nation-stat sov-nation-gold ${this.hl("gold")}"
          title=${translateText("sovnation.top_gold_hint")}
        >
          <span class="sov-nation-v">
            <of-icon name="gold" size="18"></of-icon>
            <span class="da-num">${renderNumber(this.gold)}</span>
          </span>
          <small
            >${translateText("sovnation.hud.gold_per_min", {
              n:
                this.goldPerMin === null
                  ? "…"
                  : renderNumber(Math.max(0, Math.round(this.goldPerMin))),
            })}</small
          >
        </span>
        ${ownBadgeRow(this.under)}
      </div>
    `;
  }
}
