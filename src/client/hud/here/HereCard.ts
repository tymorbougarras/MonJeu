import { html, nothing, type TemplateResult } from "lit";
import "../../components/OfIcon";
import { renderClock, translateText } from "../../Utils";
import type { GameView, PlayerView } from "../../view";
import type { Told } from "./Here";
import { MOST_LINES, say, sideOf, type Line, type Sheet } from "./Look";

/**
 * How the corner card is drawn, whatever it speaks of: what it is, whose, its
 * state, and one line for each thing to know. No clicks, no animation: a line
 * that changes just changes.
 */

const swatch = (p: PlayerView): TemplateResult =>
  html`<span
    class="sov-unit-swatch"
    style="background:${p.territoryColor().toRgbString()}"
  ></span>`;

/** One line for each thing to know. */
export function hereLines(
  lines: readonly Line[],
  me: PlayerView | null,
): TemplateResult | typeof nothing {
  if (lines.length === 0) return nothing;
  return html`<div class="sov-here-lines">
    ${lines.map(
      ({ icon, text, tone, who, left }) =>
        html`<div class="sov-here-line ${tone ? `is-${tone}` : ""}">
          <of-icon name=${icon} size="13"></of-icon>
          <span class="sov-here-text"
            >${text}${
              who
                ? html` <span class="sov-here-who"
                    >${swatch(who)}${
                      who === me ? say("your_land") : who.displayName()
                    }</span
                  >`
                : ""
            }</span
          >
          ${
            left
              ? html`<span class="sov-here-left" translate="no"
                  >${renderClock(left)}</span
                >`
              : ""
          }
        </div>`,
    )}
  </div>`;
}

/** What the card says at once, and the rest once the cursor stays. */
export function shownLines({ lines, more }: Told, rested: boolean): Line[] {
  return rested ? [...lines, ...more].slice(0, MOST_RESTED) : lines;
}

/** However much there is to say, the card stays in its corner. */
const MOST_RESTED = MOST_LINES * 2;

/** Where its country stands with me, in a word. */
function standing(
  game: GameView,
  me: PlayerView | null,
  owner: PlayerView,
): TemplateResult | string {
  const side = sideOf(me, owner);
  if (side !== "other") {
    return html`<span class="sov-unit-tag"
      >${translateText(`unit_info.${side}`)}</span
    >`;
  }
  if (me === null) return "";
  if ((me.peaceUntil?.(owner) ?? 0) > game.ticks()) {
    return html`<span class="sov-unit-tag is-peace"
      >${translateText("unit_info.at_peace")}</span
    >`;
  }
  return me.isAtWarWith?.(owner)
    ? html`<span class="sov-unit-tag is-war"
        >${translateText("unit_info.at_war")}</span
      >`
    : "";
}

/**
 * The card of one thing: a ship, a building, an animal, the ground. The
 * country it is in stays named at its foot, when it is not its owner's.
 */
export function sheetCard(
  sheet: Sheet,
  lines: readonly Line[],
  game: GameView,
  country: PlayerView | null = null,
): TemplateResult {
  const me = game.myPlayer();
  const { icon, title, kind, owner, where, meter } = sheet;
  return html`<div
    class="sov-unit-card sov-here"
    data-here=${sheet.key}
    data-relation=${owner === null ? "other" : sideOf(me, owner)}
  >
    <div class="sov-here-head">
      <div
        class="sov-unit-badge ${owner === null ? "is-wild" : ""}"
        style=${
          owner === null
            ? ""
            : `--owner:${owner.territoryColor().toRgbString()}`
        }
      >
        <of-icon name=${icon} size="20"></of-icon>
      </div>
      <div class="sov-unit-main">
        <div class="sov-unit-title">
          ${title}${
            kind === undefined
              ? ""
              : html` <span class="sov-unit-kind">${kind}</span>`
          }
        </div>
        ${
          owner === null && !where
            ? ""
            : html`<div class="sov-unit-owner">
                ${
                  owner === null
                    ? ""
                    : html`${
                        owner === me
                          ? ""
                          : html`${swatch(owner)}<span class="sov-unit-name"
                                >${owner.displayName()}</span
                              >`
                      }${standing(game, me, owner)}`
                }
                ${where ? html`<span class="sov-here-where">${where}</span>` : ""}
              </div>`
        }
      </div>
    </div>
    ${
      meter === undefined
        ? ""
        : html`<div
            class="sov-unit-hp"
            title=${translateText("unit_info.health")}
          >
            ${
              meter.share === null
                ? ""
                : html`<span class="sov-unit-health"
                    ><span
                      class="sov-unit-health-fill"
                      data-low=${meter.share < 0.35}
                      style="width:${Math.round(meter.share * 100)}%"
                    ></span
                  ></span>`
            }
            <span class="sov-unit-hp-n" translate="no">${meter.label}</span>
          </div>`
    }
    ${hereLines(lines, me)}
    ${
      country === null || country === owner
        ? ""
        : html`<div class="sov-here-land">
            ${say("on_land")} ${swatch(country)}
            <span class="sov-unit-name"
              >${country === me ? say("your_land") : country.displayName()}</span
            >
          </div>`
    }
  </div>`;
}
