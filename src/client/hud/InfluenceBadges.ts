import { InfluenceView } from "@sovnation/engine-api/game/Influences";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { badgeClock } from "../components/EffectBadge";
import "../components/EffectBadge";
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
  kind: InfluenceView["kind"];
  icon: OfIconName;
  /** Chosen for oneself, or suffered. */
  tone: "good" | "bad";
  /** Seconds left, and in all. */
  left: number;
  total: number;
  /** What stands under the icon: the time left, or the gold on its head. */
  said: string;
  name: string;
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

/** Under one's own card: large, each with its explanation on hover. */
export function ownBadgeRow(
  badges: readonly InfluenceBadge[],
): TemplateResult | typeof nothing {
  if (badges.length === 0) return nothing;
  return html`<ul class="sov-fx-row" translate="no">
    ${repeat(
      badges,
      (b) => b.id,
      (b) =>
        html`<li class="sov-fx" data-kind=${b.kind} tabindex="0">
          ${badge(b, "bar")}
          <span class="sov-fx-tip" role="tooltip">
            <b>${b.name}</b>
            <span>${translateText(`influence.under.${b.kind}`)}</span>
            <small
              >${translateText("influence.ends_in", {
                time: badgeClock(b.left),
              })}</small
            >
          </span>
        </li>`,
    )}
  </ul>`;
}

/** In a country's card: small, with the time beside each. */
export function cardBadgeRow(
  badges: readonly InfluenceBadge[],
  named = false,
): TemplateResult | typeof nothing {
  if (badges.length === 0) return nothing;
  return html`<ul class="sov-fx-list" translate="no">
    ${repeat(
      badges,
      (b) => b.id,
      (b) =>
        html`<li
          class="sov-fx-chip"
          data-kind=${b.kind}
          data-tone=${b.tone}
          aria-label="${b.name}, ${b.said}"
        >
          ${badge(b, "small")}${named ? html`<span>${b.name}</span>` : nothing}<b
            class="da-num"
            >${b.said}</b
          >
        </li>`,
    )}
  </ul>`;
}
