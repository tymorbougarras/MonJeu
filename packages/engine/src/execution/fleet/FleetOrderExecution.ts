import {
  FLEET_ORDERS,
  type FleetCount,
} from "@sovnation/engine-api/game/Fleets";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  zInt,
  zNum,
  zPlayerRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { shipsOf } from "../../game/Fleet";
import type { Execution, Game, Player, Unit } from "../../game/Game";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { isFit } from "./Crew";
import {
  changeMission,
  type FleetRequest,
  orderFleet,
  tellRefusal,
} from "./FleetOrders";

const CountSchema = z.tuple([zInt(), zInt(), zInt()]);

/** SovNation: `owner` gives its fleet an order (FleetOrders.ts). */
export class FleetOrderExecution implements Execution {
  constructor(
    private owner: Player,
    private request: Omit<FleetRequest, "prey">,
  ) {}

  init(mg: Game, _ticks: number): void {
    const { tile } = this.request;
    if (!mg.isValidRef(tile)) {
      console.warn(`FleetOrderExecution: tile ${tile} not valid`);
      return;
    }
    const done = orderFleet(mg, this.owner, this.request);
    if (typeof done === "string") tellRefusal(mg, this.owner, done, tile);
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    const { order, tile, ships, share } = this.request;
    return FleetOrderSnapshot.write({
      owner: w.player(this.owner),
      order,
      tile,
      ships: [...ships],
      ...(share === undefined ? {} : { share }),
    });
  }

  restoreSnapshot(s: FleetOrderState, r: SnapshotReader): void {
    const { owner, ...request } = s;
    this.owner = r.player(owner);
    this.request = request;
  }
}

// What a person sent, looked at in init: any number.
const FleetOrderStateSchema = z.object({
  owner: zPlayerRef(),
  order: z.enum(FLEET_ORDERS),
  tile: zNum(),
  ships: CountSchema,
  share: zNum().optional(),
});
type FleetOrderState = z.infer<typeof FleetOrderStateSchema>;

export const FleetOrderSnapshot = execSnapshotType({
  name: "FleetOrder",
  version: 1,
  schema: FleetOrderStateSchema,
  cls: () => FleetOrderExecution,
});

/** SovNation: how many ships one of `owner`'s missions has from now on. */
export class FleetChangeExecution implements Execution {
  constructor(
    private owner: Player,
    private id: number,
    private ships: FleetCount,
  ) {}

  init(mg: Game, _ticks: number): void {
    changeMission(mg, this.owner, this.id, this.ships);
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return FleetChangeSnapshot.write({
      owner: w.player(this.owner),
      id: this.id,
      ships: [...this.ships],
    });
  }

  restoreSnapshot(s: FleetChangeState, r: SnapshotReader): void {
    this.owner = r.player(s.owner);
    this.id = s.id;
    this.ships = s.ships;
  }
}

const FleetChangeStateSchema = z.object({
  owner: zPlayerRef(),
  id: zInt(),
  ships: CountSchema,
});
type FleetChangeState = z.infer<typeof FleetChangeStateSchema>;

export const FleetChangeSnapshot = execSnapshotType({
  name: "FleetChange",
  version: 1,
  schema: FleetChangeStateSchema,
  cls: () => FleetChangeExecution,
});

/** Enemy ships this close to the prey are its escort (tiles). */
const ESCORT_RANGE = 60;
/** Ships sent after one, at the least and at the most. */
const HUNTERS_MIN = 2;
const HUNTERS_MAX = 5;

/** How many warships of `owner` it takes to sink that one. */
export function huntersFor(mg: Game, owner: Player, prey: Unit): number {
  let escort = 0;
  for (const { unit } of mg.nearbyUnits(prey.tile(), ESCORT_RANGE, [
    UnitType.Warship,
    UnitType.AircraftCarrier,
  ])) {
    if (unit.owner() === prey.owner() && isFit(unit)) escort++;
  }
  const free = shipsOf(owner).filter(
    (s) => s.type() === UnitType.Warship && s.missionId() === null,
  ).length;
  const wanted = Math.min(HUNTERS_MAX, Math.max(HUNTERS_MIN, escort + 1));
  // Some of those on a mission when none is free.
  return Math.max(1, Math.min(wanted, free));
}

/** SovNation: `owner`'s nearest free ships go and sink that one. */
export class SinkShipExecution implements Execution {
  constructor(
    private owner: Player,
    private unitID: number,
  ) {}

  init(mg: Game, ticks: number): void {
    const { owner } = this;
    const prey = mg.unit(this.unitID);
    if (
      prey === undefined ||
      !prey.isActive() ||
      !owner.canAttackPlayer(prey.owner(), true)
    ) {
      return;
    }
    const done = orderFleet(mg, owner, {
      order: "hunt",
      tile: prey.tile(),
      ships: [huntersFor(mg, owner, prey), 0, 0],
      prey,
    });
    if (typeof done === "string") {
      tellRefusal(mg, owner, done, prey.tile());
      return;
    }
    mg.wars().hostile(owner, prey.owner(), ticks);
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return SinkShipSnapshot.write({
      owner: w.player(this.owner),
      unitID: this.unitID,
    });
  }

  restoreSnapshot(s: SinkShipState, r: SnapshotReader): void {
    this.owner = r.player(s.owner);
    this.unitID = s.unitID;
  }
}

const SinkShipStateSchema = z.object({ owner: zPlayerRef(), unitID: zNum() });
type SinkShipState = z.infer<typeof SinkShipStateSchema>;

export const SinkShipSnapshot = execSnapshotType({
  name: "SinkShip",
  version: 1,
  schema: SinkShipStateSchema,
  cls: () => SinkShipExecution,
});
