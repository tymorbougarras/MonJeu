import {
  BuildableUnit,
  Gold,
  PlayerBuildableUnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { UIState } from "../../UIState";
import { GameView } from "../../view";
import { BUILD_CATEGORIES } from "../BuildCategories";

export interface BuildItemDisplay {
  unitType: PlayerBuildableUnitType;
  icon: string;
  description: string;
  key: string;
  countable: boolean;
}

/** Everything the build bar sells, for the wheel (same order, same icons). */
export const flattenedBuildTable: readonly BuildItemDisplay[] =
  BUILD_CATEGORIES.flatMap((category) =>
    category.items.flatMap((item): BuildItemDisplay[] =>
      item.kind === "unit"
        ? [
            {
              unitType: item.type,
              icon: assetUrl(`images/sov/${item.icon}.svg`),
              description: `build_menu.desc.${item.key}`,
              key: `unit_type.${item.key}`,
              countable: item.counted,
            },
          ]
        : [],
    ),
  );

/**
 * What can be built on the tile the wheel is open on, and at what price: the
 * wheel's build and missile rings read it, MainRadialMenu keeps it fresh.
 */
export class BuildMenu {
  public playerBuildables: BuildableUnit[] | null = null;

  constructor(
    private game: GameView,
    private uiState: UIState,
  ) {}

  public canBuildOrUpgrade(item: BuildItemDisplay): boolean {
    if (this.game.myPlayer() === null || this.playerBuildables === null) {
      return false;
    }
    const unit = this.playerBuildables.find((u) => u.type === item.unitType);
    if (unit === undefined) return false;
    if (unit.canBuild !== false) return true;
    return !this.uiState.preventStacking && unit.canUpgrade !== false;
  }

  public cost(item: BuildItemDisplay): Gold {
    for (const bu of this.playerBuildables ?? []) {
      if (bu.type === item.unitType) {
        return bu.cost;
      }
    }
    return 0n;
  }

  public count(item: BuildItemDisplay): string {
    const player = this.game.myPlayer();
    if (player === null) {
      return "?";
    }
    return player.totalUnitLevels(item.unitType).toString();
  }
}
