import {
  type BuildableUnit,
  type PlayerBuildableUnitType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { AIRLIFT_TROOPS_PER_LEVEL } from "@sovnation/engine-lib/game/Airlift";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import { hasLevels } from "@sovnation/engine-lib/game/Resources";
import { BOMBERS_PER_AIRPORT_LEVEL } from "@sovnation/engine-lib/game/StrikeRules";
import { STAGE_LEVELS, stageOf } from "../render/gl/places/Stages";
import { renderDecimal, translateText } from "../Utils";
import type { GameView, PlayerView, UnitView } from "../view";
import { unitTypeKey, unitTypeName } from "./BuildCategories";
import { farmPercent } from "./BuildFacts";

/**
 * SovNation: a building that grows is told by a name, never by a number: a
 * city becomes a large city, then a metropolis. The engine's levels are the
 * steps between two names.
 */
export { stageOf };

/** "City", "Large city", "Metropolis". */
export function stageName(type: UnitType, level: number): string {
  const stage = hasLevels(type) ? stageOf(level) : 1;
  const key = unitTypeKey(type);
  return stage === 1 || key === null
    ? unitTypeName(type)
    : translateText(`building_stage.${key}.${stage}`);
}

/** The name a building takes next and the steps it takes, null at the top. */
export function nextStage(
  type: UnitType,
  level: number,
): { name: string; steps: number } | null {
  const stage = stageOf(level);
  if (stage === 3 || !hasLevels(type)) return null;
  const from = STAGE_LEVELS[stage];
  return { name: stageName(type, from), steps: from - level };
}

/** Whether a `building` that stands and stays can be made larger at all. */
export function canGrow(building: UnitView): boolean {
  return (
    Structures.has(building.type()) &&
    hasLevels(building.type()) &&
    !building.isUnderConstruction() &&
    building.markedForDeletion() === false
  );
}

/** What `steps` more levels of that building bring: "+25,000 soldiers". */
export function growthGain(
  game: GameView,
  me: PlayerView,
  building: UnitView,
  steps: number,
): string {
  const config = game.config();
  const type = building.type();
  const level = building.level();
  const say = (params: Record<string, string | number> = {}) =>
    translateText(`building_gain.${unitTypeKey(type)}`, {
      n: steps,
      ...params,
    });
  const troops = (raw: number) => renderDecimal(Math.round(raw / 10), 0);
  switch (type) {
    case UnitType.City:
      return say({ troops: troops(config.cityTroopIncrease() * steps) });
    case UnitType.Farm:
      return say({ percent: farmPercent(game, me, steps) });
    case UnitType.Airport:
      return say({
        bombers: BOMBERS_PER_AIRPORT_LEVEL * steps,
        troops: troops(AIRLIFT_TROOPS_PER_LEVEL * steps),
      });
    case UnitType.SAMLauncher:
      return say({
        range: Math.round(
          config.samRange(level + steps) - config.samRange(level),
        ),
      });
    case UnitType.CoastalBattery:
      return say({
        range: Math.round(
          coastalBatteryRange(level + steps) - coastalBatteryRange(level),
        ),
      });
    default:
      return say();
  }
}

/** What each building costs to grow is told by its type, wherever it is. */
export function askGrowth(
  me: PlayerView,
  building: UnitView,
): Promise<BuildableUnit | null> {
  const type = building.type() as PlayerBuildableUnitType;
  return me
    .buildables(building.tile(), [type])
    .then((sales) => sales.find((sale) => sale.type === type) ?? null);
}
