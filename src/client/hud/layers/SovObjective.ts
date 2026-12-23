import {
  ColoredTeams,
  GameMode,
  PlayerType,
  Team,
} from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import { Controller } from "../../Controller";
import { drawerCue } from "../../sound/DeskSounds";
import { renderDecimal, renderPercent, translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { foldForOthers, PanelOpenedEvent } from "../OnePanel";
import { TutorialHighlightEvent } from "../Tutorial";
import { ghostLeave } from "./lib/ghostLeave";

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
  public eventBus: EventBus | undefined;

  @state() private open = false;
  @state() private visible = false;
  @state() private overtime = false;
  /** The guide's last step points here. */
  @state() private highlighted = false;
  @state() private required = 0;
  @state() private leader: Standing | null = null;
  @state() private mine: number | null = null;
  @state() private hint = "";
  /** The game's great powers still standing, biggest first. */
  @state() private rivals: Standing[] = [];
  private powers: PlayerView[] | null = null;
  /** Points of land the leader must also have over the next (0: none). */
  @state() private leadNeeded = 0;

  private onDocKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") this.close();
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

  init() {
    if (this.eventBus === undefined) return;
    foldForOthers(this.eventBus, "goal", () => this.close());
    this.eventBus.on(
      TutorialHighlightEvent,
      (e) => (this.highlighted = e.target === "goal"),
    );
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
    // Won: the goal stays as it was met, while the player looks around.
    if (game.gameOver()) return;
    const elapsed = Math.floor(game.elapsedGameSeconds());
    this.overtime = sd.enabled && elapsed >= sd.startMinutes * 60;
    this.required = game.config().percentageTilesOwnedToWin(elapsed);
    const top = this.firstPlace(game);
    this.leader = top && { ...top, pct: (top.pct / land) * 100 };
    const me = game.myPlayer();
    this.mine =
      me !== null && me.isAlive() ? (me.numTilesOwned() / land) * 100 : null;
    this.leadNeeded = game.config().winLeadTenths(elapsed) / 10;
    if (this.powers === null) void this.findPowers(game);
    this.rivals = (this.powers ?? [])
      .filter((p) => p.isAlive())
      .map((p) => ({
        name: p.displayName(),
        pct: (p.numTilesOwned() / land) * 100,
        isMine: false,
      }))
      .sort((a, b) => b.pct - a.pct);
    this.hint = sd.enabled
      ? translateText(
          this.leadNeeded > 0
            ? "overtime.goal_hint_lead"
            : "overtime.goal_hint",
          {
            pct: this.required,
            lead: this.leadNeeded,
            minute: sd.startMinutes,
            drop: sd.dropPercentPerMinute,
          },
        )
      : translateText("overtime.goal_hint_fixed", { pct: this.required });
  }

  /**
   * Who the great powers of this game are: their own profiles say it. Asked
   * once, when the nations have settled.
   */
  private async findPowers(game: GameView): Promise<void> {
    this.powers = [];
    const nations = game
      .playerViews()
      .filter((p) => p.type() === PlayerType.Nation && p.isAlive());
    const profiles = await Promise.all(
      nations.map((p) => p.profile().catch(() => null)),
    );
    if (this.game !== game) return;
    // The nations think for the first time a moment after the start.
    if (!profiles.some((p) => p?.stance !== undefined)) {
      this.powers = null;
      return;
    }
    this.powers = nations.filter((_, i) => profiles[i]?.stance?.power === true);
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
    return renderDecimal(v, v < 10 ? 1 : 0);
  }

  private toggle() {
    if (this.open) {
      this.close();
      return;
    }
    this.open = true;
    drawerCue("open");
    this.eventBus?.emit(new PanelOpenedEvent("goal"));
  }

  private close() {
    if (this.open) {
      drawerCue("close");
      ghostLeave(this.querySelector(".sov-goal-panel"));
    }
    this.open = false;
  }

  render() {
    if (!this.visible) return nothing;
    const req = Math.max(1, this.required);
    // By whole hundredths: a share that creeps up at each tick would keep the
    // bar's transition running, and the page laid out again at every frame.
    const at = (v: number) => `${Math.round(Math.min(100, (v / req) * 100))}%`;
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
          class="sov-goal-btn ${this.highlighted ? "tutorial-highlight" : ""}"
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
                ${
                  this.rivals.length > 0
                    ? html`<div class="sov-goal-rivals">
                        <span>${translateText("overtime.rivals")}</span>
                        ${this.rivals.map(
                          (r) =>
                            html`<b
                              >${r.name}
                              <i
                                >${renderPercent(r.pct, r.pct < 10 ? 1 : 0)}</i
                              ></b
                            >`,
                        )}
                      </div>`
                    : nothing
                }
                <p class="sov-goal-hint">${this.hint}</p>
              </div>`
            : nothing
        }
      </div>
    `;
  }
}
