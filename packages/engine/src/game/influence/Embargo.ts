import {
  hasWorkingOilWell,
  INFLUENCE_TICKS,
  influencePrice,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Game, Player } from "../Game";
import { InfluenceRules, say, tell } from "./Influence";

/**
 * SovNation "Embargo": for a while the whole world stops trading with a
 * country. No ship, plane or foreign train trades with it any more, and
 * those on their way turn round. Without fuel its warships and carriers go
 * back to port and its planes stay on the ground; an oil well in service is
 * enough to keep them going.
 *
 * It is no "embargo" one country declares on another (EmbargoExecution),
 * which says who and has no end: PlayerImpl.canTrade asks both.
 */

/** How often it looks at the wells (ticks). */
const WELL_TICKS = 10;

export const embargoKind: InfluenceRules<"embargo"> = {
  aim({ mg, target, factor }) {
    const running = mg.influences().find(target.smallID(), "embargo");
    return {
      block: running === null ? null : "running",
      until: running?.until,
      price: influencePrice("embargo", target, factor),
      tile: null,
      size: 0,
    };
  },

  begin({ mg, author, target }, _aimed, paid) {
    const now = mg.ticks();
    const grounded = !hasWorkingOilWell(target);
    const embargo = {
      kind: "embargo" as const,
      id: mg.influences().newID(),
      author: author.smallID(),
      target: target.smallID(),
      since: now,
      until: now + INFLUENCE_TICKS.embargo,
      paid,
      grounded,
    };
    mg.influences().add(embargo);
    tell(mg, embargo, "began");
    say(mg, target, grounded ? "embargo_on_you" : "embargo_on_you_oil", {
      seconds: INFLUENCE_TICKS.embargo / 10,
    });
  },

  tick(mg, embargo) {
    if (mg.ticks() % WELL_TICKS !== 0) return;
    const target = mg.playerBySmallID(embargo.target) as Player;
    const grounded = !hasWorkingOilWell(target);
    if (grounded === embargo.grounded) return;
    embargo.grounded = grounded;
    mg.influences().changed(embargo);
    say(mg, target, grounded ? "embargo_well_lost" : "embargo_well_works");
  },

  finish(mg, embargo) {
    say(mg, mg.playerBySmallID(embargo.target) as Player, "embargo_over");
  },
};

/** Whether the world stopped trading with `player`. */
export function isCutOff(mg: Game, player: Player): boolean {
  return mg.influences().find(player.smallID(), "embargo") !== null;
}

/** Whether `player`'s warships, carriers and planes have to stay home. */
export function isGrounded(mg: Game, player: Player): boolean {
  return mg.influences().find(player.smallID(), "embargo")?.grounded ?? false;
}
