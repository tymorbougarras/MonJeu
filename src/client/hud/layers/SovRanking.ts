import { ColoredTeams, GameMode } from "@sovnation/engine-api/game/GameTypes";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { EventBus } from "@sovnation/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import "../../components/OfIcon";
import { Controller } from "../../Controller";
import { GoToPlayerEvent } from "../../TransformHandler";
import { renderPercent, translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { foldForOthers, PanelOpenedEvent } from "../OnePanel";

interface Row {
  key: string;
  rank: number;
  name: string;
  pct: number;
  color: string;
  flag: string;
  mine: boolean;
  player: PlayerView | null;
}

const FOLDED = 3;
const OPEN = 10;
/** The interface may have changed size meanwhile, ms. */
const MEASURES_EVERY = 3000;

/**
 * SovNation: the ranking, bottom right on wide screens (lg+). Folded, the
 * podium and you (with your place); a click on its head opens the top ten.
 * Each row is a nation (a team in team games) and the share of the land it
 * holds; a click on a nation takes the camera there. Below lg the full
 * leaderboard (game-left-sidebar) keeps that job.
 */
@customElement("sov-ranking")
export class SovRanking extends LitElement implements Controller {
  public game: GameView | undefined;
  public eventBus: EventBus | undefined;

  @state() private rows: Row[] = [];
  @state() private me: Row | null = null;
  @state() private open = false;
  @state() private visible = false;

  /** What was measured, and when. */
  private measured = "";
  private measuredAt = 0;

  /** Its height, so the notification column above stops short of it. */
  updated() {
    // Measuring makes the browser lay the page out on the spot: not at each
    // new share of the land, only when a row comes or goes, or in a while.
    const { visible, open, rows, me } = this;
    const shape = `${visible}${open}${rows.length}${me !== null}`;
    const now = performance.now();
    if (shape === this.measured && now - this.measuredAt < MEASURES_EVERY) {
      return;
    }
    this.measured = shape;
    this.measuredAt = now;
    const zoom = this.currentCSSZoom ?? 1;
    const root = document.documentElement.style;
    root.setProperty(
      "--sov-rank-h",
      `${Math.round(this.offsetHeight * zoom)}px`,
    );
    root.setProperty(
      "--sov-rank-w",
      `${Math.round(this.offsetWidth * zoom)}px`,
    );
  }

  createRenderRoot() {
    return this;
  }

  init() {
    if (this.eventBus === undefined) return;
    foldForOthers(this.eventBus, "ranking", () => this.setOpen(false));
  }

  getTickIntervalMs() {
    return 500;
  }

  tick() {
    const game = this.game;
    if (!game || game.inSpawnPhase()) {
      this.visible = false;
      return;
    }
    this.visible = true;
    const land = Math.max(1, game.numLandTiles() - game.numTilesWithFallout());
    const myPlayer = game.myPlayer();
    const all =
      game.config().gameConfig().gameMode === GameMode.FFA
        ? this.nations(game, land, myPlayer)
        : this.teams(game, land, myPlayer);
    this.rows = all.slice(0, this.open ? OPEN : FOLDED);
    const mine = all.find((r) => r.mine) ?? null;
    this.me = mine !== null && !this.rows.includes(mine) ? mine : null;
  }

  private nations(game: GameView, land: number, me: PlayerView | null): Row[] {
    return game
      .playerViews()
      .filter((p) => p.isAlive())
      .sort((a, b) => b.numTilesOwned() - a.numTilesOwned())
      .map((p, i) => ({
        key: p.id(),
        rank: i + 1,
        name: p.displayName(),
        pct: (p.numTilesOwned() / land) * 100,
        color: p.territoryColor().toHex(),
        flag: p.cosmetics.flag ? assetUrl(p.cosmetics.flag) : "",
        mine: me !== null && p.id() === me.id(),
        player: p,
      }));
  }

  private teams(game: GameView, land: number, me: PlayerView | null): Row[] {
    const tiles = new Map<string, { n: number; color: string }>();
    for (const p of game.playerViews()) {
      const team = p.team();
      if (!p.isAlive() || team === null || team === ColoredTeams.Bot) continue;
      const t = tiles.get(team) ?? { n: 0, color: p.territoryColor().toHex() };
      t.n += p.numTilesOwned();
      tiles.set(team, t);
    }
    return [...tiles.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .map(([team, t], i) => {
        const key = `team_colors.${team.toLowerCase()}`;
        const name = translateText(key);
        return {
          key: team,
          rank: i + 1,
          name: name !== key ? name : team,
          pct: (t.n / land) * 100,
          color: t.color,
          flag: "",
          mine: me !== null && me.team() === team,
          player: null,
        };
      });
  }

  /** The long list or the short one. */
  private setOpen(open: boolean) {
    if (open === this.open) return;
    this.open = open;
    this.tick();
  }

  private go(r: Row) {
    if (r.player !== null) this.eventBus?.emit(new GoToPlayerEvent(r.player));
  }

  private row(r: Row) {
    return html`<button
      type="button"
      class="sov-rank-row ${r.mine ? "is-me" : ""}"
      ?disabled=${r.player === null}
      @click=${(e: MouseEvent) => {
        if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
        this.go(r);
      }}
    >
      <span class="sov-rank-n da-num">${r.rank}</span>
      ${
        r.flag
          ? html`<img class="sov-rank-flag" src=${r.flag} alt="" />`
          : html`<span
              class="sov-rank-flag"
              style="--nation:${r.color}"
            ></span>`
      }
      <span class="sov-rank-name">${r.name}</span>
      <span class="sov-rank-pct da-num"
        >${renderPercent(r.pct, r.pct < 10 ? 1 : 0)}</span
      >
    </button>`;
  }

  render() {
    if (!this.visible || this.rows.length === 0) return nothing;
    return html`
      <section
        class="sov-rank da-panel ${this.open ? "is-open" : ""}"
        translate="no"
      >
        <button
          type="button"
          class="sov-rank-head"
          aria-expanded=${this.open}
          @click=${(e: MouseEvent) => {
            if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
            this.setOpen(!this.open);
            if (this.open) {
              this.eventBus?.emit(new PanelOpenedEvent("ranking"));
            }
          }}
        >
          <span>${translateText("sovnation.hud.ranking")}</span>
          <span class="da-lab"
            >${translateText("sovnation.hud.ranking_land")}</span
          >
          <of-icon
            class="sov-rank-chev"
            name="chevron-right"
            size="12"
          ></of-icon>
        </button>
        <div class="sov-rank-list">
          ${repeat(
            this.rows,
            (r) => r.key,
            (r) => this.row(r),
          )}
          ${
            this.me !== null
              ? html`<div class="sov-rank-dots" aria-hidden="true">···</div>
                  ${this.row(this.me)}`
              : nothing
          }
        </div>
      </section>
    `;
  }
}
