import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  zFinite,
  zPlayerRef,
  zRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../../game/Game";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { CARGO_GOLD_SHARE, CARGO_PLANE_SPEED, Flight } from "./AirRules";

/**
 * A cargo plane: the trade ship of the air. It flies straight from one
 * airport to another, over land and sea, and on landing both airports'
 * owners earn gold like a trade ship would for that distance (times
 * CARGO_GOLD_SHARE, since planes are faster). Warships can't touch it;
 * only the fighters of a hostile carrier it flies near shoot it down.
 */
export class CargoPlaneExecution implements Execution {
  private active = true;
  private mg: Game;
  private plane: Unit | null = null;
  private flight = new Flight(0, 0);
  private distance = 0;

  constructor(
    private owner_: Player,
    private src: Unit,
    private dst: Unit,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    const spawn = this.owner_.canBuild(UnitType.CargoPlane, this.src.tile());
    if (spawn === false) {
      this.active = false;
      return;
    }
    this.plane = this.owner_.buildUnit(UnitType.CargoPlane, spawn, {
      targetUnit: this.dst,
    });
    this.flight = Flight.from(mg, spawn);
    this.distance = Math.floor(
      Math.sqrt(mg.euclideanDistSquared(this.src.tile(), this.dst.tile())),
    );
  }

  tick(_ticks: number): void {
    const plane = this.plane;
    if (plane === null || !plane.isActive()) {
      this.active = false;
      return;
    }
    if (
      !this.dst.isActive() ||
      this.dst.owner() === plane.owner() ||
      !plane.owner().canTrade(this.dst.owner())
    ) {
      plane.delete(false);
      this.active = false;
      return;
    }
    const t = this.dst.tile();
    const arrived = this.flight.stepToward(
      this.mg.x(t),
      this.mg.y(t),
      CARGO_PLANE_SPEED,
    );
    const tile = this.flight.tile(this.mg);
    if (tile !== plane.tile()) plane.move(tile);
    if (arrived) this.land(plane);
  }

  private land(plane: Unit) {
    plane.delete(false);
    this.active = false;
    const config = this.mg.config();
    const goldFor = (p: Player) =>
      BigInt(
        Math.floor(
          Number(config.tradeShipGold(this.distance, p)) * CARGO_GOLD_SHARE,
        ),
      );
    const from = plane.owner();
    const to = this.dst.owner();
    const fromGold = goldFor(from);
    const toGold = goldFor(to);
    from.addGold(fromGold, this.src.isActive() ? this.src.tile() : undefined);
    to.addGold(toGold, this.dst.tile());
    from.addTradeGold(fromGold);
    to.addTradeGold(toGold);
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return CargoPlaneSnapshot.write({
      active: this.active,
      owner: w.player(this.owner_),
      src: w.unit(this.src),
      dst: w.unit(this.dst),
      init:
        this.mg === undefined
          ? null
          : {
              plane: this.plane === null ? null : w.unit(this.plane),
              x: this.flight.x,
              y: this.flight.y,
              distance: this.distance,
            },
    });
  }

  restoreSnapshot(s: CargoPlaneState, r: SnapshotReader): void {
    this.active = s.active;
    this.owner_ = r.player(s.owner);
    this.src = r.unit(s.src);
    this.dst = r.unit(s.dst);
    if (s.init !== null) {
      this.mg = r.game;
      this.plane = s.init.plane === null ? null : r.unit(s.init.plane);
      this.flight = new Flight(s.init.x, s.init.y);
      this.distance = s.init.distance;
    }
  }
}

const CargoPlaneStateSchema = z.object({
  active: z.boolean(),
  owner: zPlayerRef(),
  src: zRef(),
  dst: zRef(),
  init: z
    .object({
      plane: zRef().nullable(),
      x: zFinite(),
      y: zFinite(),
      distance: zFinite(),
    })
    .nullable(),
});
type CargoPlaneState = z.infer<typeof CargoPlaneStateSchema>;

export const CargoPlaneSnapshot = execSnapshotType({
  name: "CargoPlane",
  version: 1,
  schema: CargoPlaneStateSchema,
  cls: () => CargoPlaneExecution,
});
