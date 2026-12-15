import {
  ColoredTeams,
  GameMode,
  Team,
} from "@sovnation/engine-api/game/GameTypes";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import { Controller } from "../../Controller";
import { translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";

interface Standing {
  name: string;
  pct: number;
  isMine: boolean;
}

/**
 * SovNation: the goal, top centre on wide screens (lg+). A button (Tymor,
 * 15 Dec 2026): it says what wins at a glance, and a click opens the
 * details under it (the land you hold, the leader's, the share that wins
 * and how it drops in overtime); another click folds them. It sits in the
 * top row between your nation card and the clock, so it never covers them.
 * Below lg the compact overtime bar keeps that job.
 */
@customElement("sov-objective")
export class SovObjective extends LitElement implements Controller {
  public game: GameView | undefined;

  @state() private open = false;
  @state() private visible = false;
  @state() private overtime = false;
  @state() private required = 0;
  @state() private leader: Standing | null = null;
  @state() private mine: number | null = null;
  @state() private hint = "";

  private onDocKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.open) this.open = false;
  };

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener("keydown", this.onDocKey);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("keydown", this.onDocKey);
  }

  getTickIntervalMs() {
    return 500;
  }

  tick() {
    const game = this.game;
    const sd = game?.config().overtimeConfig();
    const land =
      (game?.numLandTiles() ?? 0) - (game?.numTilesWithFallout() ?? 0);
    if (!game || !sd || game.inSpawnPhase() || land <= 0) {
      this.visible = false;
      return;
    }
    this.visible = true;
    const elapsed = Math.floor(game.elapsedGameSeconds());
    this.overtime = sd.enabled && elapsed >= sd.startMinutes * 60;
    this.required = game.config().percentageTilesOwnedToWin(elapsed);
    const top = this.firstPlace(game);
    this.leader = top && { ...top, pct: (top.pct / land) * 100 };
    const me = game.myPlayer();
    this.mine =
      me !== null && me.isAlive() ? (me.numTilesOwned() / land) * 100 : null;
    this.hint = sd.enabled
      ? translateText("overtime.goal_hint", {
          pct: this.required,
          minute: sd.startMinutes,
          drop: sd.dropPercentPerMinute,
        })
      : translateText("overtime.goal_hint_fixed", { pct: this.required });
  }

  /** First place by land: a player in FFA, a team otherwise (as the win check). */
  private firstPlace(game: GameView): Standing | null {
    const me = game.myPlayer();
    const alive = game.playerViews().filter((p) => p.isAlive());
    if (game.config().gameConfig().gameMode === GameMode.FFA) {
      let top: PlayerView | null = null;
      for (const p of alive) {
        if (top === null || p.numTilesOwned() > top.numTilesOwned()) top = p;
      }
      return top === null
        ? null
        : {
            name: top.displayName(),
            pct: top.numTilesOwned(),
            isMine: me !== null && top.id() === me.id(),
          };
    }
    const tiles = new Map<Team, number>();
    for (const p of alive) {
      const team = p.team();
      if (team === null) continue;
      tiles.set(team, (tiles.get(team) ?? 0) + p.numTilesOwned());
    }
    let best: [Team, number] | null = null;
    for (const entry of tiles)
      if (best === null || entry[1] > best[1]) best = entry;
    if (best === null || best[0] === ColoredTeams.Bot) return null;
    const key = `team_colors.${best[0].toLowerCase()}`;
    const name = translateText(key);
    return {
      name: name !== key ? name : best[0],
      pct: best[1],
      isMine: me !== null && me.team() === best[0],
    };
  }

  private pct(v: number): string {
    return v.toLocaleString(document.documentElement.lang || "en", {
      minimumFractionDigits: v < 10 ? 1 : 0,
      maximumFractionDigits: v < 10 ? 1 : 0,
    });
  }

  private toggle() {
    this.open = !this.open;
  }

  render() {
    if (!this.visible) return nothing;
    const req = Math.max(1, this.required);
    const at = (v: number) => `${Math.min(100, (v / req) * 100)}%`;
    const leader = this.leader;
    const mine = this.mine;
    // The track runs from 0 to the winning share: how far each one is.
    const lead = leader?.pct ?? 0;
    return html`
      <div
        class="sov-goal ${this.open ? "is-open" : ""}"
        ?data-overtime=${this.overtime}
      >
        <button
          type="button"
          class="sov-goal-btn"
          aria-expanded=${this.open}
          title=${this.hint}
          @click=${(e: MouseEvent) => {
            // A mouse click leaves no focus ring behind (the game's keys
            // would show it).
            if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
            this.toggle();
          }}
        >
          <of-icon name="target" size="16"></of-icon>
          <span class="sov-goal-lab"
            >${translateText(this.overtime ? "overtime.title" : "overtime.goal")}</span
          >
          <b>${translateText("overtime.to_win", { pct: this.required })}</b>
          <span class="sov-goal-mini" aria-hidden="true">
            <i style="width:${at(lead)}"></i>
            ${
              mine !== null && !leader?.isMine
                ? html`<i class="is-me" style="width:${at(mine)}"></i>`
                : nothing
            }
          </span>
          <of-icon
            class="sov-goal-chev"
            name="chevron-right"
            size="12"
          ></of-icon>
        </button>
        ${
          this.open
            ? html`<div class="sov-goal-panel da-panel" role="region">
                <div class="sov-goal-track">
                  <span class="sov-goal-end"></span>
                  ${
                    leader !== null
                      ? html`<span
                          class="sov-goal-m ${leader.isMine ? "is-me" : "is-lead"}"
                          style="left:${at(leader.pct)}"
                        ></span>`
                      : nothing
                  }
                  ${
                    mine !== null && !leader?.isMine
                      ? html`<span
                          class="sov-goal-m is-me"
                          style="left:${at(mine)}"
                        ></span>`
                      : nothing
                  }
                </div>
                <div class="sov-goal-legend">
                  ${
                    mine !== null
                      ? html`<span class="is-me"
                          >${translateText("overtime.you", { pct: this.pct(mine) })}</span
                        >`
                      : nothing
                  }
                  ${
                    leader !== null && !leader.isMine
                      ? html`<span class="is-lead"
                          >${translateText("sovnation.hud.goal_leader", {
                            name: leader.name,
                            pct: this.pct(leader.pct),
                          })}</span
                        >`
                      : nothing
                  }
                </div>
                <p class="sov-goal-hint">${this.hint}</p>
              </div>`
            : nothing
        }
      </div>
    `;
  }
}
