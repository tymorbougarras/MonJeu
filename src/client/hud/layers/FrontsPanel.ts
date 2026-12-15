import { AttackUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import "../../components/OfIcon";
import { Controller } from "../../Controller";
import { GoToPlayerEvent, GoToPositionEvent } from "../../TransformHandler";
import { translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { LeaderboardVisibleEvent } from "./GameLeftSidebar";
import { compactHud, onCompactHud } from "./lib/compactHud";
import { smoothFold } from "./lib/ghostLeave";

/** Rows shown before the list folds the rest into "+N". */
const MAX_ROWS = 10;
/**
 * Wars that touch neither me nor an ally are not listed (15 Dec overhaul:
 * the panel is about your wars; with 100 nations it used to list far-away
 * ones and bury mine).
 */
const WORLD_ROWS = 0;
/** Gap kept between the leaderboard and the panel under it. */
const GAP_PX = 8;
/** Room kept free at the bottom for the control bar. */
const BOTTOM_RESERVE_PX = 150;
/** Below this much room the list folds into its title. */
const MIN_LIST_PX = 110;

interface FrontRow {
  /** The pair's biggest attack: the camera goes to it. */
  attack: AttackUpdate;
  /** Every attack the attacker runs on the target, summed. */
  troops: number;
  attacker: PlayerView;
  target: PlayerView;
  /** "in": against me, "out": mine, "ally": involves an ally, "world". */
  tone: "in" | "out" | "ally" | "world";
}

/**
 * SovNation "Fronts": the wars going on, on the left edge, one row per
 * attacker and target (several attacks between the same two are one front).
 * Attacks on me come first, then mine, then my allies'; wars elsewhere in
 * the world are left out. Each row names who attacks whom
 * with how many troops, and its button flies the camera to where the
 * fighting is. The title counts the fronts that touch me or an ally.
 */
@customElement("fronts-panel")
export class FrontsPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;

  @state() private open = !compactHud();
  @state() private rows: FrontRow[] = [];
  @state() private folded = 0;
  /** Fronts that touch me or an ally, for the title. */
  @state() private near = 0;
  private ticks = 0;
  private leaderboardOpen = false;
  /** The panel folded itself for the leaderboard (not the player's choice). */
  private autoFolded = false;

  createRenderRoot() {
    return this;
  }

  /**
   * From lg the list heads the right column: the notifications start
   * under it (styles/da/hud-feed.css reads its height).
   */
  updated() {
    const h = this.offsetHeight * (this.currentCSSZoom ?? 1);
    document.documentElement.style.setProperty(
      "--sov-fronts-h",
      h > 0 ? `${Math.round(h + 8)}px` : "0px",
    );
  }

  init() {
    this.eventBus?.on(LeaderboardVisibleEvent, (e) => {
      this.leaderboardOpen = e.visible;
      // The table animates open: place again once it has its height.
      this.place();
      requestAnimationFrame(() => this.place());
      setTimeout(() => this.place(), 350);
    });
    window.addEventListener("resize", () => this.place());
    onCompactHud(() => (this.open = false));
  }

  tick() {
    if (!this.game) return;
    if (this.ticks++ % 5 !== 0) return;
    this.refresh();
    this.place();
  }

  /**
   * Below lg the panel sits at mid-height on the left, where the
   * leaderboard opens too. While the leaderboard is open the panel moves under it, with its
   * list cut to the room left, and folds into its title when that room is
   * too small; it unfolds again when the leaderboard closes.
   */
  private place() {
    // From lg the panel hangs on the right under the top bar (hud.css), clear
    // of the leaderboard: nothing to dodge.
    const wide =
      typeof matchMedia === "function" &&
      matchMedia("(min-width: 64rem)").matches;
    const table =
      this.leaderboardOpen && !wide
        ? document.querySelector("game-left-sidebar aside")
        : null;
    if (table === null) {
      this.style.top = "";
      this.style.transform = "";
      this.style.removeProperty("--fronts-max");
      if (this.autoFolded) {
        this.autoFolded = false;
        this.open = true;
      }
      return;
    }
    const top = table.getBoundingClientRect().bottom + GAP_PX;
    const room = window.innerHeight - top - BOTTOM_RESERVE_PX;
    this.style.top = `${Math.round(top)}px`;
    this.style.transform = "none";
    this.style.setProperty(
      "--fronts-max",
      `${Math.max(0, Math.round(room))}px`,
    );
    if (room < MIN_LIST_PX && this.open) {
      this.open = false;
      this.autoFolded = true;
    } else if (room >= MIN_LIST_PX && this.autoFolded) {
      this.autoFolded = false;
      this.open = true;
    }
  }

  private refresh() {
    const me = this.game.myPlayer();
    const rows: FrontRow[] = [];
    for (const attacker of this.game.playerViews()) {
      if (!attacker.isAlive()) continue;
      const pairs = new Map<number, FrontRow>();
      for (const attack of attacker.outgoingAttacks()) {
        if (attack.retreating || attack.targetID === 0) continue;
        const same = pairs.get(attack.targetID);
        if (same !== undefined) {
          same.troops += attack.troops;
          if (attack.troops > same.attack.troops) same.attack = attack;
          continue;
        }
        const target = this.game.playerBySmallID(attack.targetID);
        if (!(target instanceof PlayerView)) continue;
        let tone: FrontRow["tone"] = "world";
        if (me !== null && target === me) tone = "in";
        else if (me !== null && attacker === me) tone = "out";
        else if (
          me !== null &&
          (me.isFriendly(attacker) || me.isFriendly(target))
        )
          tone = "ally";
        const row = { attack, troops: attack.troops, attacker, target, tone };
        pairs.set(attack.targetID, row);
        rows.push(row);
      }
    }
    const rank = { in: 0, out: 1, ally: 2, world: 3 } as const;
    rows.sort((a, b) => rank[a.tone] - rank[b.tone] || b.troops - a.troops);
    const near = rows.filter((r) => r.tone !== "world").length;
    const shown = Math.min(
      MAX_ROWS,
      near + Math.min(WORLD_ROWS, rows.length - near),
    );
    this.near = near;
    this.folded = Math.max(0, near - shown);
    this.rows = rows.slice(0, shown);
  }

  private async goTo(row: FrontRow) {
    try {
      const clusters = await row.attacker.attackClusteredPositions(
        row.attack.id,
      );
      const pos = clusters[0]?.positions[0];
      if (pos) {
        this.eventBus.emit(new GoToPositionEvent(pos.x, pos.y));
        return;
      }
    } catch {
      // The attack ended meanwhile: show the defender instead.
    }
    this.eventBus.emit(new GoToPlayerEvent(row.target));
  }

  private swatch(p: PlayerView) {
    return html`<span
      class="fronts-swatch"
      style="background:${p.territoryColor().toRgbString()}"
    ></span>`;
  }

  render() {
    if (!this.game || (this.rows.length === 0 && this.folded === 0)) {
      return html``;
    }
    return html`
      <section class="fronts-panel hud-panel ${this.open ? "" : "is-closed"}">
        <button
          type="button"
          class="fronts-head"
          aria-expanded=${this.open ? "true" : "false"}
          @click=${(e: Event) => {
            const next = !this.open;
            this.autoFolded = false;
            void smoothFold(
              this,
              (e.currentTarget as Element).closest(".fronts-panel"),
              next,
              () => (this.open = next),
            );
          }}
        >
          <of-icon name="sword" size="14"></of-icon>
          <span
            >${
              this.near > 0
                ? translateText("fronts.title", { count: this.near })
                : translateText("fronts.title_none")
            }</span
          >
        </button>
        ${
          this.open
            ? html`<ul class="fronts-list">
                ${repeat(
                  this.rows,
                  (r) => r.attack.id,
                  (r) =>
                    html`<li class="fronts-row is-${r.tone}">
                      <button
                        type="button"
                        class="fronts-go"
                        title=${`${r.attacker.displayName()} → ${r.target.displayName()} · ${translateText("fronts.go_hint")}`}
                        @click=${() => this.goTo(r)}
                      >
                        <span class="fronts-pair">
                          ${this.swatch(r.attacker)}
                          <span class="fronts-name"
                            >${r.attacker.displayName()}</span
                          >
                        </span>
                        <span class="fronts-meta">
                          <of-icon
                            name="chevron-right"
                            size="12"
                            class="fronts-arrow"
                          ></of-icon>
                          ${this.swatch(r.target)}
                          <span class="fronts-name"
                            >${r.target.displayName()}</span
                          >
                          <span class="fronts-troops"
                            >${renderTroops(r.troops)}</span
                          >
                          <of-icon
                            name="focus"
                            size="14"
                            class="fronts-eye"
                          ></of-icon>
                        </span>
                      </button>
                    </li>`,
                )}
                ${
                  this.folded > 0
                    ? html`<li class="fronts-more">
                        ${translateText("fronts.others", {
                          count: this.folded,
                        })}
                      </li>`
                    : nothing
                }
              </ul>`
            : nothing
        }
      </section>
    `;
  }
}
