import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { zNum, zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { sendShips, tellRefusal } from "./fleet/FleetOrders";
import { fleetPosts } from "./utils/FleetPlaces";

export class MoveWarshipExecution implements Execution {
  constructor(
    private owner: Player,
    private unitIds: number[],
    private position: TileRef,
  ) {}

  init(mg: Game, _ticks: number): void {
    if (!mg.isValidRef(this.position)) {
      console.warn(`MoveWarshipExecution: position ${this.position} not valid`);
      return;
    }
    // Get water component of new TargetTile for connectivity check
    const newPatrolTileWaterComponent = mg.getWaterComponent(this.position);
    // Cache warship list and build a lookup map — avoids repeated iteration
    const warshipMap = new Map(
      this.owner
        .units(UnitType.Warship, UnitType.AircraftCarrier, UnitType.Submarine)
        .map((u) => [u.id(), u]),
    );
    // Deduplicate ids so each warship is only moved once.
    const fleet: Unit[] = [];
    let elsewhere = false;
    for (const unitId of new Set(this.unitIds)) {
      const warship = warshipMap.get(unitId);
      if (!warship) {
        console.warn(`MoveWarshipExecution: warship ${unitId} not found`);
        continue;
      }
      if (!warship.isActive()) {
        console.warn(`MoveWarshipExecution: warship ${unitId} is not active`);
        continue;
      }
      // Do not update the warship's patrolTile if it is in a different Water Component
      // (SovNation: unless only the ice parts them. It goes as far as it can,
      // and the rest of the way at the thaw.)
      if (
        !mg.hasWaterComponent(warship.tile(), newPatrolTileWaterComponent!) &&
        !mg.joinedInSummer(warship.tile(), this.position)
      ) {
        elsewhere = true;
        continue;
      }
      fleet.push(warship);
    }
    // SovNation: a person's stay there until told otherwise, a mission like
    // the others (execution/fleet).
    if (this.owner.type() === PlayerType.Human) {
      if (fleet.length > 0) sendShips(mg, this.owner, fleet, this.position);
      else if (elsewhere) tellRefusal(mg, this.owner, "no_way", this.position);
      return;
    }
    // A group takes post in line across its way, each ship clear of the
    // others, instead of piling onto one tile.
    const posts = fleetPosts(mg, this.owner, fleet, this.position);
    fleet.forEach((ship, i) => {
      ship.updateWarshipState({ patrolTile: posts[i] });
      ship.noteOrder();
      ship.setTargetTile(undefined);
    });
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return MoveWarshipExecutionSnapshot.write({
      owner: w.player(this.owner),
      unitIds: [...this.unitIds],
      position: this.position,
    });
  }

  restoreSnapshot(s: MoveWarshipState, r: SnapshotReader): void {
    this.owner = r.player(s.owner);
    this.unitIds = s.unitIds;
    this.position = s.position;
  }
}

// position is untrusted intent data (validated in init), so any number.
const MoveWarshipStateSchema = z.object({
  owner: zPlayerRef(),
  unitIds: z.array(zNum()),
  position: zNum(),
});
type MoveWarshipState = z.infer<typeof MoveWarshipStateSchema>;

export const MoveWarshipExecutionSnapshot = execSnapshotType({
  name: "MoveWarship",
  version: 1,
  schema: MoveWarshipStateSchema,
  cls: () => MoveWarshipExecution,
});
