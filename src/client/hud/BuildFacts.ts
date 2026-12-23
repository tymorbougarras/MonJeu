import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import {
  ATOM_LEVELS,
  DEFENSE_POST_LOSS_MULT,
} from "@sovnation/engine-lib/game/Balance";
import { BRIDGE_SPAN } from "@sovnation/engine-lib/game/BridgeRules";
import { EMP_OFF_TICKS, EMP_RANGE } from "@sovnation/engine-lib/game/EmpRules";
import {
  inArea,
  isResourceType,
  resourceRegionTiles,
  RESOURCES,
  type ResourceType,
} from "@sovnation/engine-lib/game/Resources";
import { BOMBER_RANGE } from "@sovnation/engine-lib/game/StrikeRules";
import { renderDuration, translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";
import { samRefusal, siloWait, truceSecondsLeft } from "./Refusal";

/**
 * SovNation: what one more of a unit brings, in a line with its number
 * ("+25K soldats max"), for the build list. The figures come from the rules
 * themselves, so a balance change shows here at once.
 */
export function buildFact(
  game: GameView,
  me: PlayerView | null,
  type: UnitType,
  key: string,
): string {
  const config = game.config();
  const say = (params: Record<string, string | number> = {}) =>
    translateText(`build_fact.${key}`, params);
  if (isResourceType(type)) {
    return translateText("build_fact.resource", {
      gold: roundNumber(RESOURCES[type].goldPerTick * 600),
      where: translateText(`build_fact.where.${key}`),
    });
  }
  switch (type) {
    case UnitType.City:
      return say({ troops: roundNumber(config.cityTroopIncrease() / 10) });
    case UnitType.Farm:
      return say({ percent: farmPercent(game, me) });
    case UnitType.DefensePost:
      return say({
        times: DEFENSE_POST_LOSS_MULT.toLocaleString(
          document.documentElement.lang || "en",
        ),
        range: config.defensePostRange(),
      });
    case UnitType.SAMLauncher:
      if (me !== null && samRefusal(game, me) !== null) {
        return translateText("build_fact.sam_launcher_full", {
          count: me.units(type).length,
        });
      }
      return say({ range: config.samRange(1) });
    case UnitType.Bomber:
      return say({ range: BOMBER_RANGE });
    case UnitType.MilitaryBridge:
      return say({ range: BRIDGE_SPAN });
    case UnitType.MissileSilo:
      return say({ seconds: config.SiloCooldown() / 10 });
    case UnitType.AtomBomb:
    case UnitType.HydrogenBomb:
    case UnitType.MIRV: {
      const wait = me === null ? null : siloWait(game, me);
      if (wait !== null && wait > 0) {
        return translateText("build_fact.silo_wait", { seconds: wait });
      }
      // The MIRV's own blast is not what it is bought for.
      if (type === UnitType.MIRV) return say();
      return say({
        radius: config.nukeMagnitudes(type).outer,
        levels: ATOM_LEVELS,
      });
    }
    case UnitType.EmpMissile: {
      const truce = truceSecondsLeft(game);
      if (truce > 0) {
        return translateText("build_fact.emp_truce", {
          time: renderDuration(truce),
        });
      }
      return say({ seconds: EMP_OFF_TICKS / 10, range: EMP_RANGE });
    }
    default:
      return say();
  }
}

/** "15K", not "15.0K": these figures are round. */
export function roundNumber(n: number): string {
  return renderNumber(n).replace(/\.0+(?=\D|$)/, "");
}

/** Points of recruitment speed the next farm levels add. */
export function farmPercent(
  game: GameView,
  me: PlayerView | null,
  more = 1,
): number {
  const config = game.config();
  const levels = (me?.units(UnitType.Farm) ?? []).reduce(
    (sum, farm) => sum + (farm.isUnderConstruction() ? 0 : farm.level()),
    0,
  );
  const gain =
    config.farmRegenBonus(levels + more) - config.farmRegenBonus(levels);
  return Math.max(1, Math.round(gain * 100));
}

/** Tiles between two samples when looking for my land in a region. */
const SAMPLE_STEP = 6;

/** Whether I own land in one of the regions where `type` can be built. */
export function ownsRegionFor(
  game: GameView,
  me: PlayerView,
  type: ResourceType,
): boolean {
  const mine = me.smallID();
  const w = game.width();
  const h = game.height();
  for (const region of RESOURCES[type].regions) {
    const [x0, y0, x1, y1] = resourceRegionTiles(game, region);
    const xs = region.area.map((p) => p[0]);
    const ys = region.area.map((p) => p[1]);
    const ax0 = Math.min(...xs);
    const ay0 = Math.min(...ys);
    const sx = (Math.max(...xs) - ax0) / Math.max(1, x1 - x0);
    const sy = (Math.max(...ys) - ay0) / Math.max(1, y1 - y0);
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y += SAMPLE_STEP) {
      for (let x = Math.max(0, x0); x < Math.min(w, x1); x += SAMPLE_STEP) {
        if (game.ownerID(game.ref(x, y)) !== mine) continue;
        if (inArea(region.area, ax0 + (x - x0) * sx, ay0 + (y - y0) * sy)) {
          return true;
        }
      }
    }
  }
  return false;
}
