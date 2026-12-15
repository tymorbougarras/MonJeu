import {
  ColoredTeams,
  GameMode,
  Team,
} from "@sovnation/engine-api/game/GameTypes";
import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { translateText } from "../Utils";
import { GameView, PlayerView } from "../view";

/**
 * The goal readout: the tile share required to win against first place's
 * current share (the top player in FFA, the top team otherwise — the same
 * split WinCheckExecution judges) and the viewer's own. On screen from the
 * end of the spawn phase, so the player always knows what wins; once
 * Overtime has kicked in it shows the bar coming down. Embedded by
 * game-right-sidebar so it stacks under the game timer, like the
 * doomsday-clock panel. Hidden after a winner. First place is global info,
 * so spectators and eliminated players see the full readout too.
 */
@customElement("overtime-panel")
export class OvertimePanel extends LitElement {
  @property({ attribute: false }) game!: GameView;
  @property({ attribute: false }) hasWinner = false;
  // Bumped by the parent each tick so the readout advances every second.
  @property({ attribute: false }) refreshKey = 0;
  // Whether the left sidebar's leaderboard is open; hides the compact bar.
  @property({ attribute: false }) leaderboardOpen = false;

  // Light DOM so Tailwind classes apply and it stacks in the parent's flex.
  createRenderRoot() {
    return this;
  }

  private isTeamGame(): boolean {
    return this.game.config().gameConfig().gameMode !== GameMode.FFA;
  }

  // The side closest to winning, judged the way WinCheckExecution judges it:
  // the top alive player in FFA, the top team by combined alive tiles
  // otherwise. `isMine` says whether that side is the viewer's own (always
  // false for spectators and replay viewers, who have no side).
  private firstPlace(): {
    name: string;
    tiles: number;
    isMine: boolean;
  } | null {
    const me = this.game.myPlayer();
    const alive = this.game.playerViews().filter((p) => p.isAlive());
    if (!this.isTeamGame()) {
      let top: PlayerView | null = null;
      for (const p of alive) {
        if (top === null || p.numTilesOwned() > top.numTilesOwned()) top = p;
      }
      return top !== null
        ? {
            name: top.displayName(),
            tiles: top.numTilesOwned(),
            isMine: me !== null && top.id() === me.id(),
          }
        : null;
    }
    const teamTiles = new Map<Team, number>();
    for (const p of alive) {
      const team = p.team();
      if (team === null) continue;
      teamTiles.set(team, (teamTiles.get(team) ?? 0) + p.numTilesOwned());
    }
    let topTeam: [Team, number] | null = null;
    for (const entry of teamTiles) {
      if (topTeam === null || entry[1] > topTeam[1]) topTeam = entry;
    }
    // While the bot team holds the most tiles nobody can win on tiles: the
    // sim's win check only ever evaluates the overall max and bails out for
    // bots, never falling through to the runner-up. So there is no first
    // place to show — not the bot team (it can't win) and not the runner-up
    // (its bar crossing the threshold wouldn't end the game).
    if (topTeam !== null && topTeam[0] === ColoredTeams.Bot) return null;
    return topTeam !== null
      ? {
          name: this.teamDisplayName(topTeam[0]),
          tiles: topTeam[1],
          isMine: me !== null && me.team() === topTeam[0],
        }
      : null;
  }

  // Localized team name (e.g. "Red"); falls back to the raw id for numbered teams.
  private teamDisplayName(team: Team): string {
    const key = `team_colors.${team.toLowerCase()}`;
    const translated = translateText(key);
    return translated !== key ? translated : team;
  }

  render() {
    const sd = this.game?.config().overtimeConfig();
    const elapsed = Math.floor(this.game?.elapsedGameSeconds() ?? 0);
    // SovNation: the goal is on screen from the first minute (what share of
    // the land wins, where first place and you stand); once Overtime starts
    // the same readout shows the bar coming down.
    const spawning = this.game?.inSpawnPhase?.() ?? false;
    // No land to share (a game still loading): nothing to aim at yet.
    const land =
      (this.game?.numLandTiles?.() ?? 0) -
      (this.game?.numTilesWithFallout?.() ?? 0);
    const visible = !!sd && !this.hasWinner && !spawning && land > 0;
    this.style.display = visible ? "block" : "none";
    if (!visible || !sd) return html``;
    const overtime = sd.enabled && elapsed >= sd.startMinutes * 60;

    // The exact bar the sim checks — one shared formula, never re-derived
    // here (see Config.percentageTilesOwnedToWin).
    const requiredPct = this.game.config().percentageTilesOwnedToWin(elapsed);
    const leader = this.firstPlace();
    const leaderPct =
      land > 0 && leader !== null ? (leader.tiles / land) * 100 : 0;
    // Whole percentages only in the readout; floored, so we never overstate
    // the leader's share against the "hold more than X%" bar.
    const leaderPctShown = Math.floor(leaderPct);
    // Green when your own side is in front — or when you have no side to
    // root for (spectators, replays) — red when another side is closest to
    // winning.
    const me = this.game.myPlayer();
    const behind = leader !== null && me !== null && !leader.isMine;
    const barClass = behind ? "bg-red-400" : "bg-green-400";
    // Your own share, drawn over first place's while someone else leads.
    const mine =
      behind && !this.isTeamGame() && me.isAlive() && land > 0
        ? (me.numTilesOwned() / land) * 100
        : null;
    const titleKey = overtime ? "overtime.title" : "overtime.goal";
    const accent = overtime ? "text-orange-400" : "text-[var(--hud-gold)]";
    const hint = sd.enabled
      ? translateText("overtime.goal_hint", {
          pct: requiredPct,
          minute: sd.startMinutes,
          drop: sd.dropPercentPerMinute,
        })
      : translateText("overtime.goal_hint_fixed", { pct: requiredPct });

    const panel =
      "w-fit flex flex-col gap-1.5 py-2 px-4 hud-panel rounded-l-lg text-white text-sm";

    // Below lg the readout shrinks to a thin bar hung flush under the timer
    // box: the whole bar is the map's land, the fill first place's share, the
    // orange line the share needed to win. The open leaderboard runs under
    // the timer there, so the bar steps aside while it is open.
    const compact = html`
      <div
        title=${hint}
        class="relative h-4 w-full overflow-hidden rounded-bl-lg hud-panel lg:hidden ${this.leaderboardOpen ? "hidden" : ""}"
      >
        <div
          class="absolute inset-y-0 left-0 opacity-50 ${barClass}"
          style="width:${Math.min(100, leaderPct)}%"
        ></div>
        <div
          class="absolute inset-y-0 w-0.5 bg-orange-400"
          style="left:${Math.min(100, requiredPct)}%"
        ></div>
        <div
          class="absolute inset-0 flex items-center gap-1.5 px-2 text-[10px] leading-none font-bold whitespace-nowrap text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.9)]"
        >
          <span class="shrink-0 tracking-wide uppercase ${accent}">
            ${translateText(titleKey)}
          </span>
          <span class="shrink-0 text-orange-200">
            ${translateText("overtime.to_win", { pct: requiredPct })}
          </span>
        </div>
      </div>
    `;

    return html`
      ${compact}
      <div class="${panel} max-lg:hidden" title=${hint}>
        <div class="flex items-center justify-between gap-3">
          <span class="font-bold tracking-wide ${accent}">
            ${translateText(titleKey)}
          </span>
          <span
            class="font-bold ${overtime ? "text-orange-300" : "text-white/90"}"
          >
            ${translateText("overtime.to_win", { pct: requiredPct })}
          </span>
        </div>
        <div class="relative h-2.5 w-60 overflow-hidden rounded bg-gray-600/60">
          <!-- first place's held share (green when that's your side, red when
               an opponent leads) vs the win threshold (orange bar): the gap
               between them is how close the game is to ending. -->
          <div
            class="absolute inset-y-0 left-0 ${barClass}"
            style="width:${Math.min(100, leaderPct)}%"
          ></div>
          ${
            mine !== null
              ? html`<div
                  data-own-share
                  class="absolute inset-y-0 left-0 bg-emerald-300"
                  style="width:${Math.min(100, mine)}%"
                ></div>`
              : ""
          }
          <div
            class="absolute inset-y-0 w-0.5 bg-orange-400"
            style="left:${Math.min(100, requiredPct)}%"
          ></div>
        </div>
        ${
          leader !== null
            ? html`<div
                class="flex w-60 flex-wrap items-center justify-between gap-x-2 text-xs text-gray-300"
              >
                <span class="min-w-0">
                  ${translateText("overtime.first_place", {
                    name: leader.name,
                    pct: leaderPctShown,
                  })}
                </span>
                ${
                  mine !== null
                    ? html`<span class="shrink-0 text-emerald-300">
                        ${translateText("overtime.you", {
                          pct:
                            mine < 1
                              ? mine.toLocaleString(
                                  document.documentElement.lang || "en",
                                  {
                                    minimumFractionDigits: 1,
                                    maximumFractionDigits: 1,
                                  },
                                )
                              : Math.floor(mine),
                        })}
                      </span>`
                    : ""
                }
              </div>`
            : ""
        }
      </div>
    `;
  }
}
