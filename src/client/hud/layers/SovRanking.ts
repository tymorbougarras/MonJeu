import {
  ColoredTeams,
  GameMode,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { EventBus } from "@sovnation/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import { AlternateViewEvent } from "../../InputHandler";
import type { StatsTableKind } from "../../StatsConstants";
import { GoToPlayerEvent } from "../../TransformHandler";
import type { UIState } from "../../UIState";
import { renderPercent, showToast, translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { armInfluence, influenceStatus, statusReason } from "../Influence";
import { foldForOthers, PanelOpenedEvent } from "../OnePanel";
import { PageClass } from "../PageClass";
import { refusalText } from "../Refusal";
import type { ColumnPicker } from "./ColumnPicker";
import "./ColumnPicker";
import { smoothFold } from "./lib/ghostLeave";
import type { PlayerStats } from "./PlayerStats";
import "./PlayerStats";

interface Row {
  key: string;
  rank: number;
  name: string;
  pct: number;
  color: string;
  flag: string;
  mine: boolean;
  player: PlayerView | null;
  /** Gold on its head. */
  bounty: number;
  /** Whether I can put some more there. */
  /** Whether a bounty can be put on it: null when it makes no sense (me, my
   * team), false when the game refuses for now. */
  huntable: boolean | null;
}

const FOLDED = 3;
const OPEN = 10;
/** The interface may have changed size meanwhile, ms. */
const MEASURES_EVERY = 3000;
/** The table is worked out again this often, ms. */
const TABLE_EVERY = 1000;
const PAGES = ["land", "bounty", "table"] as const;
type Page = (typeof PAGES)[number];
const TABLES: StatsTableKind[] = ["player"];

/**
 * SovNation: the ranking, bottom right on wide screens (lg+). Folded, the
 * podium and you (with your place); a click on its head opens the top ten.
 * Each row is a nation (a team in team games) and the share of the land it
 * holds; a click on a nation takes the camera there. Below lg the full
 * leaderboard (game-left-sidebar) keeps that job.
 *
 * Open, it has two more pages. What the head of each country is worth, all of
 * them, with a button to put gold there too (on the first page a small sign
 * marks those with a price on their head). And the full leaderboard: every
 * country, sorted by any of the columns the player chose to see.
 */
@customElement("sov-ranking")
export class SovRanking extends LitElement implements Controller {
  /** The table is too wide for the end of the bar. */
  readonly pageClass = new PageClass(
    this,
    "with-rank-table",
    () => this.querySelector(".sov-rank.is-table") !== null,
  );

  public game: GameView | undefined;
  public eventBus: EventBus | undefined;
  public uiState: UIState | undefined;

  @state() private rows: Row[] = [];
  @state() private me: Row | null = null;
  @state() private open = false;
  @state() private page: Page = "land";
  @state() private alternateView = false;
  @state() private visible = false;

  /** What was measured, and when. */
  private measured = "";
  private measuredAt = 0;
  private tableAt = 0;

  /** Its height, so the notification column above stops short of it. */
  updated() {
    // Measuring makes the browser lay the page out on the spot: not at each
    // new share of the land, only when a row comes or goes, or in a while.
    const { visible, open, rows, me, page } = this;
    const shape = `${visible}${open}${page}${rows.length}${me !== null}`;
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
    // The toggle-view key switches it too.
    this.eventBus.on(AlternateViewEvent, (e) => {
      this.alternateView = e.alternateView;
    });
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
    if (this.open && this.page === "bounty") {
      this.rows = this.nations(game, land, myPlayer)
        .filter((r) => r.player?.type() !== PlayerType.Bot)
        .sort((a, b) => b.bounty - a.bounty || a.rank - b.rank);
      this.me = null;
      return;
    }
    if (this.showsTable) this.refreshTable();
    const all =
      game.config().gameConfig().gameMode === GameMode.FFA
        ? this.nations(game, land, myPlayer)
        : this.teams(game, land, myPlayer);
    this.rows = all.slice(0, this.open ? OPEN : FOLDED);
    const mine = all.find((r) => r.mine) ?? null;
    this.me = mine !== null && !this.rows.includes(mine) ? mine : null;
  }

  private nations(game: GameView, land: number, me: PlayerView | null): Row[] {
    const hunting =
      me !== null &&
      me.isAlive() &&
      influenceStatus(game, me, "bounty").state !== "locked";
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
        bounty: p.bounty(),
        huntable:
          me === null || !me.isAlive() || p === me || me.isOnSameTeam(p)
            ? null
            : hunting,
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
          bounty: 0,
          huntable: null,
        };
      });
  }

  /** The long list or the short one. */
  private setOpen(open: boolean) {
    if (open === this.open) return;
    void smoothFold(this, this.querySelector(".sov-rank"), open, () => {
      this.open = open;
      this.tick();
    });
  }

  private turnTo(page: Page) {
    if (page === this.page) return;
    this.page = page;
    this.tableAt = 0;
    this.tick();
  }

  private get showsTable(): boolean {
    return this.open && this.page === "table";
  }

  private refreshTable(at = performance.now()) {
    if (at - this.tableAt < TABLE_EVERY) return;
    this.tableAt = at;
    this.querySelector<PlayerStats>("player-stats")?.refresh();
  }

  /** Puts a bounty in hand, on that country. */
  private hunt(r: Row) {
    const { uiState: ui, eventBus } = this;
    if (r.player === null || !ui || !eventBus) return;
    const me = this.game?.myPlayer();
    if (r.huntable === false && this.game && me) {
      const status = influenceStatus(this.game, me, "bounty");
      showToast(refusalText(statusReason(this.game, me, status)), "red", 2600);
      return;
    }
    armInfluence({ ui, eventBus }, "bounty", r.player.id());
  }

  private go(r: Row) {
    if (r.player !== null) this.eventBus?.emit(new GoToPlayerEvent(r.player));
  }

  private row(r: Row) {
    const hunts = this.open && this.page === "bounty";
    return html`<button
      type="button"
      class="sov-rank-row ${r.mine ? "is-me" : ""}"
      ?disabled=${r.player === null}
      @click=${(e: MouseEvent) => {
        if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
        this.go(r);
      }}
    >
      ${
        hunts ? nothing : html`<span class="sov-rank-n da-num">${r.rank}</span>`
      }
      ${
        r.flag
          ? html`<img class="sov-rank-flag" src=${r.flag} alt="" />`
          : html`<span
              class="sov-rank-flag"
              style="--nation:${r.color}"
            ></span>`
      }
      <span class="sov-rank-name">${r.name}</span>
      ${
        r.bounty > 0 && !hunts
          ? html`<of-icon
              class="sov-rank-hunted"
              name="inf-bounty"
              size="15"
              title=${translateText("influence.on_head", {
                gold: renderNumber(r.bounty),
              })}
            ></of-icon>`
          : nothing
      }
      ${
        hunts
          ? html`<span class="sov-rank-pct da-num" ?data-none=${r.bounty === 0}
              >${r.bounty > 0 ? renderNumber(r.bounty) : "—"}</span
            >`
          : html`<span class="sov-rank-pct da-num"
              >${renderPercent(r.pct, r.pct < 10 ? 1 : 0)}</span
            >`
      }
    </button>`;
  }

  /** A country's line on the bounties' page, with the button to add some. */
  private huntRow(r: Row) {
    return html`<div class="sov-rank-hunt">
      ${this.row(r)}
      <button
        type="button"
        class="sov-rank-add"
        ?data-none=${r.huntable === null}
        aria-disabled=${r.huntable === false}
        aria-label=${translateText("influence.put_bounty_on", { name: r.name })}
        title=${translateText("influence.put_bounty_on", { name: r.name })}
        @click=${(e: MouseEvent) => {
          if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
          this.hunt(r);
        }}
      >
        <of-icon name="inf-bounty" size="16"></of-icon>
      </button>
    </div>`;
  }

  /** The two pages of the open ranking. */
  private renderPages() {
    return html`<div class="sov-rank-pages" role="tablist">
      ${PAGES.map(
        (page) =>
          html`<button
            type="button"
            role="tab"
            aria-selected=${this.page === page}
            @click=${(e: MouseEvent) => {
              if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
              this.turnTo(page);
            }}
          >
            ${translateText(`sovnation.hud.ranking_page_${page}`)}
          </button>`,
      )}
    </div>`;
  }

  /** One of the two buttons under the full leaderboard. */
  private tool(
    icon: OfIconName,
    label: string,
    onClick: (button: HTMLElement) => void,
    pressed?: boolean,
  ) {
    return html`<button
      type="button"
      class="sov-rank-tool"
      aria-pressed=${pressed ?? nothing}
      @mousedown=${(e: MouseEvent) => e.preventDefault()}
      @click=${(e: MouseEvent) => {
        const button = e.currentTarget as HTMLElement;
        if (e.detail > 0) button.blur();
        onClick(button);
      }}
    >
      <of-icon name=${icon} size="15"></of-icon>${label}
    </button>`;
  }

  /** Every country, with the columns the player chose. */
  private renderTable() {
    const picker = () => this.querySelector<ColumnPicker>("column-picker");
    return html`<div
      class="sov-rank-table"
      @columns-menu=${(
        e: CustomEvent<{ x: number; y: number; header: Element | null }>,
      ) => picker()?.toggleAt(e.detail.x, e.detail.y, e.detail.header)}
      @columns-changed=${() => {
        this.tableAt = 0;
        this.refreshTable();
      }}
    >
      <player-stats
        class="block min-w-0"
        .game=${this.game}
        .eventBus=${this.eventBus}
        .visible=${true}
      ></player-stats>
      <div class="sov-rank-tools">
        ${this.tool(
          "columns",
          translateText("sovnation.hud.ranking_columns"),
          (button) => picker()?.openFrom(button),
        )}
        ${this.tool(
          "terrain",
          translateText("sovnation.hud.ranking_relief"),
          () =>
            this.eventBus?.emit(new AlternateViewEvent(!this.alternateView)),
          this.alternateView,
        )}
      </div>
      <!-- Its menu is drawn under <body>; it takes no room here. -->
      <column-picker class="hidden" .tables=${TABLES}></column-picker>
    </div>`;
  }

  render() {
    if (!this.visible || this.rows.length === 0) return nothing;
    const hunts = this.open && this.page === "bounty";
    const table = this.showsTable;
    return html`
      <section
        class="sov-rank da-panel ${this.open ? "is-open" : ""} ${table ? "is-table" : ""}"
        translate="no"
      >
        <button
          type="button"
          class="sov-rank-head"
          aria-expanded=${this.open}
          @click=${(e: MouseEvent) => {
            if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
            const open = !this.open;
            this.setOpen(open);
            if (open) this.eventBus?.emit(new PanelOpenedEvent("ranking"));
          }}
        >
          <span>${translateText("sovnation.hud.ranking")}</span>
          <span class="da-lab"
            >${translateText(hunts ? "influence.price_on_head" : "sovnation.hud.ranking_land")}</span
          >
          <of-icon
            class="sov-rank-chev"
            name="chevron-right"
            size="12"
          ></of-icon>
        </button>
        ${this.open ? this.renderPages() : nothing}
        ${keyed(this.page, table ? this.renderTable() : this.renderList(hunts))}
      </section>
    `;
  }

  private renderList(hunts: boolean) {
    return html`<div class="sov-rank-list ${hunts ? "is-hunts" : ""}">
      ${repeat(
        this.rows,
        (r) => r.key,
        (r) => (hunts ? this.huntRow(r) : this.row(r)),
      )}
      ${
        this.me !== null
          ? html`<div class="sov-rank-dots" aria-hidden="true">···</div>
              ${this.row(this.me)}`
          : nothing
      }
    </div>`;
  }
}
