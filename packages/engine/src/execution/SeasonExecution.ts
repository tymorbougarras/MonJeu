import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** How often it looks (ticks, 1 s). */
const LOOK_TICKS = 10;

/** Ships the ice catches, those that matter most first. */
const SHIPS: readonly UnitType[] = [
  UnitType.AircraftCarrier,
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.TransportShip,
  UnitType.TradeShip,
];

/**
 * What the seasons do by themselves, once per game with seasons: the ice and
 * the ground follow the calendar without it (Seasons.ts).
 *
 * People are told once when the ice catches ships of theirs, and once when
 * the last of them sails again.
 */
export class SeasonExecution implements Execution {
  private mg: Game | null = null;
  /** People who have ships in the ice and were told (small ids). */
  private caught = new Set<number>();

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    const mg = this.mg;
    if (mg === null) throw new Error("Not initialized");
    if (ticks % LOOK_TICKS !== 0) return;
    for (const player of mg.players()) {
      if (player.type() === PlayerType.Human) this.tellOfIce(mg, player);
    }
  }

  private tellOfIce(mg: Game, player: Player): void {
    const held = player
      .units(SHIPS)
      .filter((u) => u.isActive() && mg.isIcebound(u.tile()));
    const told = this.caught.has(player.smallID());
    if (held.length > 0 === told) return;
    if (told) {
      this.caught.delete(player.smallID());
      // Sunk or sold, nobody sails again.
      if (player.units(SHIPS).length === 0) return;
      mg.displayMessage(
        "events_display.ships_freed",
        MessageType.WORLD_EVENT,
        player.id(),
      );
      return;
    }
    this.caught.add(player.smallID());
    const first = SHIPS.map((type) => held.find((u) => u.type() === type)).find(
      (u) => u !== undefined,
    )!;
    mg.displayMessage(
      "events_display.ships_icebound",
      MessageType.WORLD_EVENT,
      player.id(),
      undefined,
      { count: held.length },
      first.id(),
    );
  }

  isActive(): boolean {
    return true;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(_w: SnapshotWriter): ExecRecord {
    return SeasonSnapshot.write({
      initialized: this.mg !== null,
      caught: [...this.caught],
    });
  }

  restoreSnapshot(s: SeasonState, r: SnapshotReader): void {
    this.mg = s.initialized ? r.game : null;
    this.caught = new Set(s.caught);
  }
}

const SeasonStateSchema = z.object({
  initialized: z.boolean(),
  caught: z.array(zInt()),
});
type SeasonState = z.infer<typeof SeasonStateSchema>;

export const SeasonSnapshot = execSnapshotType({
  name: "Season",
  version: 1,
  schema: SeasonStateSchema,
  cls: () => SeasonExecution,
});
