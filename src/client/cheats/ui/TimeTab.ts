import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { OfIconName } from "../../components/OfIcon";
import { ReplaySpeedMultiplier } from "../../utilities/ReplaySpeedMultiplier";
import { renderClock, renderDuration, translateText } from "../../Utils";
import {
  HEART,
  type Moment,
  MOMENTS,
  monthAt,
  monthName,
  seasonOf,
  turnCalendar,
  turnToMoment,
  YEAR_SEASONS,
  type YearSeason,
} from "../Calendar";
import { type CheatMarker, MAX_MARKERS } from "../CheatStore";
import { READY_GAMES } from "../ReadyGames";
import type { Journey } from "../TimeTravel";
import { CheatTab } from "./CheatTab";
import { action, choices, empty, group, sheet, slider, tiles } from "./parts";

const PACES: readonly [ReplaySpeedMultiplier, times: number][] = [
  [ReplaySpeedMultiplier.tenth, 0.1],
  [ReplaySpeedMultiplier.quarter, 0.25],
  [ReplaySpeedMultiplier.slow, 0.5],
  [ReplaySpeedMultiplier.normal, 1],
  [ReplaySpeedMultiplier.fast, 2],
];
/** The minutes one click away. */
const JUMPS = [10, 20, 30, 50] as const;
const LAST_MINUTE = 90;
/** The slider of the months rests this long before the calendar moves. */
const SLIDE_REST_MS = 300;

const MOMENT_ICONS: Record<Moment, OfIconName> = {
  monsoon: "flood",
  amazon: "flood",
  harvest: "farm",
};

/** "Time": how fast it goes, forward, back, the season, and how it ends. */
@customElement("cheat-tab-time")
export class TimeTab extends CheatTab {
  protected readonly beat = 5;

  @state() private renaming: string | null = null;
  /** The month under the slider, until it rests there. */
  @state() private month: number | null = null;
  private sliding: number | undefined;

  connectedCallback(): void {
    super.connectedCallback();
    void this.travel.load();
  }

  disconnectedCallback(): void {
    clearTimeout(this.sliding);
    this.month = null;
    super.disconnectedCallback();
  }

  render() {
    const { journey } = this.travel;
    return html`
      ${this.clock()}
      ${journey === null ? this.ahead() : this.onTheWay(journey)}
      ${this.season()} ${this.returnPoints()} ${this.readyGames()}
      ${this.endings()}
    `;
  }

  // ----------------------------------------------------------------- clock

  private clock(): TemplateResult {
    const { desk } = this;
    const { paused } = desk;
    return group(
      translateText("cheat_panel.group.pace"),
      html`${choices<number>(
          translateText("cheat_panel.group.pace"),
          [
            ...PACES.map(([value, times]) => ({
              value: value as number,
              text: `×${times.toLocaleString(document.documentElement.lang || "en")}`,
            })),
            {
              value: ReplaySpeedMultiplier.fastest as number,
              text: translateText("cheat_panel.time.fastest"),
            },
          ],
          desk.pace,
          (pace) => desk.setPace(pace),
        )}
        <div class="ct-actions is-even">
          ${action(
            translateText(
              paused ? "cheat_panel.time.resume" : "cheat_panel.time.pause",
            ),
            () => desk.setPaused(!paused),
            {
              icon: paused ? "play" : "pause",
              kind: paused ? "main" : undefined,
            },
          )}
          ${action(translateText("cheat_panel.time.step"), () => desk.step(1), {
            icon: "step",
            title: translateText("cheat_panel.time.step_hint"),
          })}
          ${action(
            translateText("cheat_panel.time.second"),
            () => desk.step(10),
            {
              icon: "speed",
            },
          )}
        </div>`,
      html`<b class="ct-clock da-num">
        ${renderClock(desk.game.elapsedGameSeconds())}
      </b>`,
    );
  }

  // ----------------------------------------------------------------- ahead

  private ahead(): TemplateResult {
    const { travel, picks } = this;
    const refusal = travel.refusal();
    const now = this.desk.game.elapsedGameSeconds() / 60;
    const first = Math.min(LAST_MINUTE, Math.floor(now) + 1);
    const minute = Math.max(first, picks.minute);
    const go = (m: number) => void travel.jumpTo(m, picks.pilot);
    return group(
      translateText("cheat_panel.group.ahead"),
      refusal !== null
        ? empty(refusal)
        : sheet([
            html`<div class="ct-jumps">
              ${JUMPS.map(
                (m) =>
                  html`<button
                    type="button"
                    class="ct-jump"
                    data-jump=${m}
                    ?disabled=${m <= now || travel.busy}
                    @click=${() => go(m)}
                  >
                    <b class="da-num">${m}</b>
                    <span>${translateText("cheat_panel.time.minute")}</span>
                  </button>`,
              )}
            </div>`,
            html`<div class="ct-block">
              ${slider(
                translateText("cheat_panel.time.other_minute"),
                minute,
                translateText("cheat_panel.time.minute_n", { minute }),
                { min: first, max: LAST_MINUTE },
                (m) => this.pick({ minute: m }),
              )}
              ${action(
                translateText("cheat_panel.time.go", { minute }),
                () => go(minute),
                { icon: "speed", disabled: travel.busy || minute <= now },
              )}
            </div>`,
            html`<div class="ct-block">
              <div class="ct-row-words">
                <b>${translateText("cheat_panel.time.meanwhile")}</b>
                <span>
                  ${translateText(`cheat_panel.time.pilot_hint.${picks.pilot}`)}
                </span>
              </div>
              ${choices(
                translateText("cheat_panel.time.meanwhile"),
                [
                  {
                    value: "nation" as const,
                    text: translateText("cheat_panel.time.pilot.nation"),
                  },
                  {
                    value: "still" as const,
                    text: translateText("cheat_panel.time.pilot.still"),
                  },
                ],
                picks.pilot,
                (pilot) => this.pick({ pilot }),
              )}
            </div>`,
          ]),
    );
  }

  private onTheWay(j: Journey): TemplateResult {
    const { share, seconds, leftMs } = j.progress;
    return group(
      translateText("cheat_panel.group.ahead"),
      sheet([
        html`<div class="ct-block ct-journey">
          <div class="ct-journey-head">
            <b class="da-num">${renderClock(seconds)}</b>
            <span>
              ${translateText("cheat_panel.time.toward", { minute: j.minute })}
            </span>
          </div>
          <div
            class="ct-bar"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow=${Math.round(share * 100)}
          >
            <i style="width:${share * 100}%"></i>
          </div>
          <span class="ct-journey-left">
            ${
              j.landing
                ? translateText("cheat_panel.time.landing")
                : leftMs === null
                  ? translateText("cheat_panel.time.measuring")
                  : translateText("cheat_panel.time.left", {
                      time: renderDuration(Math.ceil(leftMs / 1000)),
                    })
            }
          </span>
          <div class="ct-actions is-even">
            ${action(
              translateText("cheat_panel.time.stop_here"),
              () => this.travel.stopHere(),
              { icon: "pin", disabled: j.landing },
            )}
            ${action(
              translateText("cheat_panel.time.call_off"),
              () => this.travel.cancel(),
              { icon: "close", disabled: j.landing },
            )}
          </div>
        </div>`,
      ]),
    );
  }

  // ---------------------------------------------------------------- season

  private season(): TemplateResult {
    const { desk } = this;
    const { game } = desk;
    const title = translateText("cheat_panel.group.season");
    if (!game.config().seasons()) {
      return group(title, empty(translateText("cheat_panel.season.none")));
    }
    const month =
      this.month ?? monthAt(game.ticks(), game.config().seasonShift());
    return group(
      title,
      html`<p class="ct-lead">${translateText("cheat_panel.season.lead")}</p>
        ${sheet([
          html`<div class="ct-block" data-season>
            ${choices<YearSeason>(
              title,
              YEAR_SEASONS.map((value) => ({
                value,
                text: translateText(`cheat_panel.season.${value}`),
              })),
              seasonOf(month),
              (s) => this.turnTo(HEART[s]),
            )}
            ${slider(
              translateText("cheat_panel.season.month"),
              month,
              monthName(month),
              { min: 0, max: 11 },
              (m) => this.slideTo(m),
            )}
          </div>`,
        ])}
        ${tiles(
          MOMENTS.map((m) => ({
            key: `moment_${m}`,
            icon: MOMENT_ICONS[m],
            text: translateText(`cheat_panel.season.${m}`),
            act: () => {
              clearTimeout(this.sliding);
              this.month = null;
              const farms = desk.me()?.units(UnitType.Farm).length ?? 0;
              const said = m === "harvest" && farms === 0 ? "no_farm" : m;
              turnToMoment(
                desk,
                m,
                translateText(`cheat_panel.season.said_${said}`),
              );
            },
          })),
          "is-three",
        )}`,
    );
  }

  /** While it slides, the year waits: the seas freeze or thaw at once. */
  private slideTo(month: number): void {
    this.month = month;
    clearTimeout(this.sliding);
    this.sliding = window.setTimeout(() => this.turnTo(month), SLIDE_REST_MS);
  }

  private turnTo(month: number): void {
    clearTimeout(this.sliding);
    this.month = null;
    turnCalendar(
      this.desk,
      month,
      translateText("cheat_panel.season.said", { month: monthName(month) }),
    );
  }

  // --------------------------------------------------------- return points

  private returnPoints(): TemplateResult {
    const { travel } = this;
    const { markers } = travel;
    const refusal = travel.refusal();
    return group(
      translateText("cheat_panel.group.return_points"),
      html`<p class="ct-lead">
          ${translateText("cheat_panel.time.return_lead", {
            most: MAX_MARKERS,
          })}
        </p>
        ${action(
          translateText("cheat_panel.time.mark"),
          () => void travel.mark(),
          {
            icon: "pin",
            kind: "main",
            disabled: travel.busy || refusal !== null,
          },
        )}
        ${
          markers.length === 0
            ? nothing
            : html`<div class="ct-markers">
                ${markers.map((m) => this.marker(m))}
              </div>`
        }`,
    );
  }

  private marker(m: CheatMarker): TemplateResult {
    const { travel } = this;
    const old = !travel.readable(m);
    const name = m.name !== "" ? m.name : renderClock(m.seconds);
    const rename = (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (this.renaming !== m.id) return;
      this.renaming = null;
      if (input.value.trim() !== m.name) void travel.rename(m, input.value);
    };
    return html`<div class="ct-marker ${old ? "is-old" : ""}">
      <button
        type="button"
        class="ct-marker-go"
        title=${translateText(
          old ? "cheat_panel.time.too_old" : "cheat_panel.time.go_back",
        )}
        ?disabled=${old || travel.busy}
        @click=${() => void travel.goBack(m)}
      >
        ${
          m.picture === null
            ? html`<of-icon name="map" .size=${20}></of-icon>`
            : html`<img src=${m.picture} alt="" />`
        }
        <span class="da-num">${renderClock(m.seconds)}</span>
      </button>
      <div class="ct-marker-foot">
        ${
          this.renaming === m.id
            ? html`<input
                type="text"
                maxlength="60"
                autocomplete="off"
                .value=${m.name}
                placeholder=${translateText("cheat_panel.time.name_it")}
                @change=${rename}
                @blur=${rename}
                @keydown=${(e: KeyboardEvent) => {
                  if (e.key === "Enter") (e.target as HTMLElement).blur();
                  if (e.key !== "Escape") return;
                  e.stopPropagation();
                  this.renaming = null;
                }}
              />`
            : html`<button
                type="button"
                class="ct-marker-name"
                title=${translateText("cheat_panel.time.rename")}
                @click=${() => this.rename(m)}
              >
                ${name}
              </button>`
        }
        <button
          type="button"
          class="ct-marker-off"
          title=${translateText("cheat_panel.time.forget")}
          aria-label=${translateText("cheat_panel.time.forget")}
          @click=${() => void travel.remove(m)}
        >
          <of-icon name="trash" .size=${10}></of-icon>
        </button>
      </div>
    </div>`;
  }

  private async rename(m: CheatMarker): Promise<void> {
    this.renaming = m.id;
    await this.updateComplete;
    this.querySelector<HTMLInputElement>(".ct-marker input")?.focus();
  }

  // ----------------------------------------------------------- ready games

  private readyGames(): TemplateResult {
    return group(
      translateText("cheat_panel.group.ready_games"),
      html`<p class="ct-lead">
          ${translateText("cheat_panel.time.ready_lead")}
        </p>
        <div class="ct-ready">
          ${READY_GAMES.map(
            (g) =>
              html`<button
                type="button"
                data-ready=${g.key}
                ?disabled=${this.travel.busy}
                @click=${() => void this.travel.open(g)}
              >
                <b>${translateText(`cheat_panel.ready.${g.key}`)}</b>
                <span>
                  ${translateText("cheat_panel.time.minute_n", {
                    minute: g.minute,
                  })}
                </span>
              </button>`,
          )}
        </div>`,
    );
  }

  // --------------------------------------------------------------- endings

  private endings(): TemplateResult {
    const { desk } = this;
    const end = (how: "win" | "lose") => () =>
      void desk.order({ do: "end", how }, null);
    const finale = desk.cheats.finaleMinute !== undefined;
    return group(
      translateText("cheat_panel.group.endings"),
      html`<p class="ct-lead">
          ${translateText("cheat_panel.time.endings_lead")}
        </p>
        <div class="ct-actions is-even">
          ${action(
            translateText("cheat_panel.end.finale"),
            () =>
              desk.setRules(
                {
                  ...desk.cheats,
                  finaleMinute: finale
                    ? undefined
                    : desk.game.elapsedGameSeconds() / 60,
                },
                translateText(
                  finale
                    ? "cheat_panel.end.finale_off"
                    : "cheat_panel.end.finale_on",
                ),
              ),
            { icon: "hourglass", on: finale },
          )}
          ${action(translateText("cheat_panel.end.win"), end("win"), {
            icon: "crown",
          })}
          ${action(translateText("cheat_panel.end.lose"), end("lose"), {
            icon: "skull",
            kind: "danger",
          })}
        </div>`,
    );
  }
}
