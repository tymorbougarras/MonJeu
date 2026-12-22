import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { wouldNukeBreakAlliance } from "@sovnation/engine-lib/execution/NukeAlliance";
import type { Game, Player } from "./Game";

/**
 * Takes out of the sky the nukes `a` and `b` have in flight at each other,
 * once they are allies or at peace. Returns how many each had launched (a
 * MIRV that already split counts as one). EMP missiles go too, without a word:
 * they are no nukes.
 */
export function cancelNukesBetween(
  game: Game,
  a: Player,
  b: Player,
): Map<Player, number> {
  const neutralized = new Map<Player, number>();
  const cancelledWarheadLaunchers = new Set<Player>();

  for (const launcher of [a, b]) {
    const other = launcher === a ? b : a;

    for (const unit of launcher.units([
      UnitType.AtomBomb,
      UnitType.HydrogenBomb,
      UnitType.MIRV,
      UnitType.MIRVWarhead,
    ])) {
      if (!unit.isActive() || unit.reachedTarget()) continue;

      const targetTile = unit.targetTile();

      if (unit.type() === UnitType.MIRV) {
        // Compare against the captured target player at launch rather than
        // the tile's current owner, so tile ownership changes mid-flight
        // (e.g. from third-party conquest or fallout) don't skip cancellation
        // while the MIRV continues seeking the newly allied player's tiles.
        const target =
          unit.targetPlayer() ?? (targetTile ? game.owner(targetTile) : null);
        if (target !== other) continue;
      } else if (unit.type() === UnitType.MIRVWarhead) {
        if (!targetTile || game.owner(targetTile) !== other) continue;
      } else {
        if (!targetTile) continue;
        if (!nukeHits(game, other, unit.type(), targetTile)) continue;
      }

      unit.delete(false);
      if (unit.type() === UnitType.MIRVWarhead) {
        cancelledWarheadLaunchers.add(launcher);
      } else {
        neutralized.set(launcher, (neutralized.get(launcher) ?? 0) + 1);
      }
    }
  }

  for (const [launcher, other] of [
    [a, b],
    [b, a],
  ]) {
    for (const missile of launcher.units(UnitType.EmpMissile)) {
      if (missile.isActive() && missile.targetUnit()?.owner() === other) {
        missile.delete(false);
      }
    }
  }

  for (const launcher of cancelledWarheadLaunchers) {
    neutralized.set(launcher, (neutralized.get(launcher) ?? 0) + 1);
  }
  return neutralized;
}

/** Whether a nuke on `tile` would do `victim` real harm: the rule that breaks alliances. */
export function nukeHits(
  game: Game,
  victim: Player,
  type: UnitType,
  tile: number,
): boolean {
  return wouldNukeBreakAlliance({
    game,
    targetTile: tile,
    magnitude: game.config().nukeMagnitudes(type),
    allySmallIds: new Set([victim.smallID()]),
    threshold: game.config().nukeAllianceBreakThreshold(type),
  });
}
