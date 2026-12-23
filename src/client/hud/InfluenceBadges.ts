import { InfluenceView } from "@sovnation/engine-api/game/Influences";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { badgeClock } from "../components/EffectBadge";
import type { OfIconName } from "../components/OfIcon";
import { translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";
import { influenceIcon } from "./BuildCategories";

/**
 * SovNation: what a country is under, as small rounded squares with the time
 * left, and the words around them. Whoever looks sees the same thing: none of
 * them says who is behind it.
 */
export interface InfluenceBadge {
  id: number;
  /** An influence, or one's own fleet without a port (FleetWatch). */
  kind: InfluenceView["kind"] | "fleet";
  icon: OfIconName;
  /** Chosen for oneself, or suffered. */
  tone: "good" | "bad";
  /** Seconds left, and in all. */
  left: number;
  total: number;
  /** What stands under the icon: the time left, or the gold on its head. */
  said: string;
  name: string;
  /** Said beside it without being asked: what to do before the time is up. */
  todo?: string;
}

export function influenceBadges(
  game: GameView,
  player: PlayerView,
): InfluenceBadge[] {
  const on = player.influence?.()?.on ?? [];
  return on.map((i) => {
    const left = Math.max(0, (i.until - game.ticks()) / 10);
    return {
      id: i.id,
      kind: i.kind,
      icon: influenceIcon(i.kind),
      tone: i.kind === "mobilization" ? "good" : "bad",
      left,
      total: (i.until - i.since) / 10,
      said: i.kind === "bounty" ? renderNumber(i.pot) : badgeClock(left),
      name: translateText(`influence.name.${i.kind}`),
    };
  });
}

/** Tells one draw from another: the seconds, and what they stand on. */
export function badgesKey(badges: readonly InfluenceBadge[]): string {
  return badges.map((b) => `${b.id}:${b.said}:${Math.ceil(b.left)}`).join();
}

const badge = (b: InfluenceBadge, size: "bar" | "small") =>
  html`<effect-badge
    .icon=${b.icon}
    .tone=${b.tone}
    .left=${b.left}
    .total=${b.total}
    .label=${b.kind === "bounty" ? b.said : ""}
    .size=${size}
    aria-hidden="true"
  ></effect-badge>`;

/**
 * What it does and what to do about it: to oneself ("me") or, in a country's
 * window, to somebody else ("them"). A bounty tells its sum.
 */
const words = (b: InfluenceBadge, on: "me" | "them") =>
  translateText(`influence.${on === "me" ? "under" : "on_them"}.${b.kind}`, {
    gold: b.said,
  });

/**
 * Under one's own card: large, each with its explanation on hover. The names
 * are "sov-under…": "sov-fx" belongs to the small effects of the interface
 * (fx/UiFx.ts), whose boxes cut off all that sticks out.
 */
export function ownBadgeRow(
  badges: readonly InfluenceBadge[],
): TemplateResult | typeof nothing {
  if (badges.length === 0) return nothing;
  return html`<ul class="sov-under-row" translate="no">
    ${repeat(
      badges,
      (b) => b.id,
      (b) =>
        html`<li
          class="sov-under"
          data-kind=${b.kind}
          data-tone=${b.tone}
          tabindex="0"
        >
          ${badge(b, "bar")}
          ${b.todo ? html`<span class="sov-under-todo">${b.todo}</span>` : nothing}
          <span class="sov-under-tip" role="tooltip">
            <span class="sov-under-head">
              <b>${b.name}</b>
              <span class="da-num"
                >${translateText("influence.ends_in", {
                  time: badgeClock(b.left),
                })}</span
              >
            </span>
            <span>${words(b, "me")}</span>
            <small>${translateText(`influence.cope.${b.kind}`)}</small>
          </span>
        </li>`,
    )}
  </ul>`;
}

/**
 * In a country's card: small, each with its name and its time. `told`: with
 * what it does as well, where there is room to read (the country's window).
 */
export function cardBadgeRow(
  badges: readonly InfluenceBadge[],
  told: "me" | "them" | null = null,
): TemplateResult | typeof nothing {
  if (badges.length === 0) return nothing;
  return html`<ul class="sov-under-list" translate="no">
    ${repeat(
      badges,
      (b) => b.id,
      (b) =>
        html`<li
          class="sov-under-chip"
          data-kind=${b.kind}
          data-tone=${b.tone}
          aria-label="${b.name}, ${b.said}"
        >
          ${badge(b, "small")}<span>${b.name}</span
          ><b class="da-num">${b.said}</b>${
            told === null ? nothing : html`<small>${words(b, told)}</small>`
          }
        </li>`,
    )}
  </ul>`;
}
