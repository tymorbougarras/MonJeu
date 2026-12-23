import type { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { hasLevels } from "@sovnation/engine-lib/game/Resources";
import { html, nothing, type TemplateResult } from "lit";
import "../../components/OfIcon";
import { stageOf } from "../../render/gl/places/Stages";
import { STUDY_ORDER } from "../../render/gl/study/StudyOrder";
import { translateText } from "../../Utils";
import type { PlayerView } from "../../view";
import { BUILD_CATEGORIES, type BuildItem } from "../BuildCategories";

/**
 * All the buildings of a country, told in the study view (Space) by the names
 * their stages have: 5 cities, 2 large cities, 1 metropolis.
 */

const ITEMS = BUILD_CATEGORIES.flatMap((c) => c.items);

/** One kind it owns, and how many at each stage. */
export interface OwnedKind {
  item: BuildItem;
  stages: readonly [number, number, number];
}

export function ownedKinds(player: PlayerView): OwnedKind[] {
  return STUDY_ORDER.flatMap((type) => {
    const stages: [number, number, number] = [0, 0, 0];
    for (const unit of player.units(type)) {
      if (!unit.isActive()) continue;
      stages[hasLevels(type) ? stageOf(unit.level()) - 1 : 0]++;
    }
    const item = ITEMS.find((i) => i.type === type);
    return item === undefined || stages.every((n) => n === 0)
      ? []
      : [{ item, stages }];
  });
}

/** Whether the list above speaks of that `type`. */
export function isListed(type: UnitType): boolean {
  return (STUDY_ORDER as readonly UnitType[]).includes(type);
}

/** `tight`: short of room, a kind's icon is enough to name its first stage. */
export function ownedList(
  player: PlayerView,
  tight: boolean,
): TemplateResult | typeof nothing {
  const kinds = ownedKinds(player);
  if (kinds.length === 0) return nothing;
  return html`<div class="sov-hc-owned" translate="no">
    ${kinds.map(
      ({ item, stages }) =>
        html`<div>
          <of-icon name=${item.icon} size="13"></of-icon>
          ${stages.map((n, stage) =>
            n === 0
              ? nothing
              : html`<span
                  ><b>${n}</b> ${
                    tight && stage === 0
                      ? nothing
                      : translateText(`owned.${item.key}.${stage + 1}`, { n })
                  }</span
                >`,
          )}
        </div>`,
    )}
  </div>`;
}
