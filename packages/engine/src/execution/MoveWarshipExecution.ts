import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { zNum, zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { isGrounded } from "../game/influence/Embargo";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { formationSpacing, formationTile } from "./utils/NavalFormation";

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
    // Deduplicate ids so each warship is only moved once. SovNation: a
    // group fans out in formation around the spot (the first ship takes the
    // spot itself) instead of piling onto one tile.
    let slot = 0;
    let elsewhere = false;
    // Submarines sail without oil.
    let burnsOil = false;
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
      const patrolTile = formationTile(
        mg,
        this.position,
        slot++,
        formationSpacing(warship.type()),
      );
      burnsOil ||= warship.type() !== UnitType.Submarine;
      warship.updateWarshipState({ patrolTile });
      warship.setTargetTile(undefined);
    }
    // SovNation: the order stands, for when there is fuel again.
    if (burnsOil && isGrounded(mg, this.owner)) {
      mg.displayMessage(
        "events_display.grounded_fleet",
        MessageType.ATTACK_FAILED,
        this.owner.id(),
      );
    }
    // A lake, a closed sea: nobody leaves, so say why.
    if (slot === 0 && elsewhere) {
      mg.displayMessage(
        "events_display.ships_no_way",
        MessageType.ATTACK_FAILED,
        this.owner.id(),
        undefined,
        undefined,
        undefined,
        undefined,
        this.position,
      );
    }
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
