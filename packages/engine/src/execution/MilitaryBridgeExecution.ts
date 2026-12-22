import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  bridgeDeck,
  bridgeLanes,
} from "@sovnation/engine-lib/game/BridgeRules";
import { zInt, zRef, zTile } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { armyField } from "../game/ArmyField";
import { bridgeAim, bridges, OpenBridge } from "../game/Bridges";
import { Execution, Game, Player, Unit } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** Starts the bridge a click at `click` calls for (canBuild said yes). */
export function throwBridge(mg: Game, player: Player, click: TileRef): Unit {
  const { near, far } = bridgeAim(mg, player, click);
  if (near === null || far === null) throw new Error("no bridge goes there");
  const bridge = player.buildUnit(UnitType.MilitaryBridge, near, {
    targetTile: far,
  });
  const across = mg.owner(far);
  if (across.isPlayer() && across !== player) {
    mg.displayMessage(
      "events_display.bridge_toward_you",
      MessageType.UNDER_ATTACK,
      across.id(),
      undefined,
      { name: player.displayName() },
      bridge.id(),
      player.id(),
      far,
    );
  }
  return bridge;
}

/**
 * SovNation: a military bridge that is built (rules: engine-lib's
 * BridgeRules). It opens and closes the crossing, and lets the army of
 * whoever holds both banks walk on it.
 */
export class MilitaryBridgeExecution implements Execution {
  private active = true;
  private mg: Game;
  /** The crossing while it is open, null while it is closed. */
  private crossing: OpenBridge | null = null;
  /** GameMap.waterVersion() when its lanes were last looked at. */
  private waterVersion = -1;

  constructor(private bridge: Unit) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    const bridge = this.bridge;
    if (bridge.isActive() && !this.standsOnLand()) bridge.delete();
    if (!bridge.isActive()) {
      this.change(null);
      this.active = false;
      return;
    }
    if (bridge.isUnderConstruction()) {
      this.change(null);
      return;
    }
    const near = bridge.tile();
    const far = bridge.targetTile()!;
    const map = this.mg.map();
    const holder = map.ownerID(near);
    const both = holder === map.ownerID(far) ? holder : 0;
    if (this.crossing === null || this.waterVersion !== map.waterVersion()) {
      this.waterVersion = map.waterVersion();
      this.change({
        near,
        far,
        lanes: bridgeLanes(map, near, far),
        cells: this.cellsUnder(near, far),
        holder: both,
        since: this.crossing?.since ?? ticks,
      });
    } else if (this.crossing.holder !== both) {
      this.change({ ...this.crossing, holder: both });
    }
  }

  private standsOnLand(): boolean {
    const far = this.bridge.targetTile();
    return (
      far !== undefined &&
      this.mg.isLand(this.bridge.tile()) &&
      this.mg.isLand(far)
    );
  }

  private change(next: OpenBridge | null): void {
    const before = this.crossing;
    if (before === null && next === null) return;
    this.crossing = next;
    bridges(this.mg).set(this.bridge.id(), next);
    const holder = next?.holder ?? 0;
    if ((before?.holder ?? 0) === holder) return;
    armyField(this.mg)?.changeDeck(
      (next ?? before!).cells,
      before?.holder ?? 0,
      holder,
    );
  }

  private cellsUnder(near: TileRef, far: TileRef): number[] {
    const field = armyField(this.mg);
    if (field === null) return [];
    return [
      ...new Set(
        bridgeDeck(this.mg.map(), near, far).map((t) => field.cellOf(t)),
      ),
    ];
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    const open = this.crossing;
    return MilitaryBridgeSnapshot.write({
      active: this.active,
      bridge: w.unit(this.bridge),
      crossing: open && {
        near: open.near,
        far: open.far,
        lanes: open.lanes.flat(),
        cells: [...open.cells],
        holder: open.holder,
        since: open.since,
      },
    });
  }

  restoreSnapshot(s: MilitaryBridgeState, r: SnapshotReader): void {
    this.active = s.active;
    this.bridge = r.unit(s.bridge);
    this.mg = r.game;
    this.waterVersion = -1;
    this.crossing = null;
    if (s.crossing === null) return;
    const { lanes, ...rest } = s.crossing;
    this.crossing = {
      ...rest,
      lanes: Array.from({ length: lanes.length / 2 }, (_, i) => [
        lanes[2 * i],
        lanes[2 * i + 1],
      ]),
    };
    // The army's land is counted anew after a restore, decks included.
    bridges(this.mg).set(this.bridge.id(), this.crossing);
  }
}

const MilitaryBridgeStateSchema = z.object({
  active: z.boolean(),
  bridge: zRef(),
  crossing: z
    .object({
      near: zTile(),
      far: zTile(),
      lanes: z.array(zTile()),
      cells: z.array(zInt()),
      holder: zInt(),
      since: zInt(),
    })
    .nullable(),
});
type MilitaryBridgeState = z.infer<typeof MilitaryBridgeStateSchema>;

export const MilitaryBridgeSnapshot = execSnapshotType({
  name: "MilitaryBridge",
  version: 1,
  schema: MilitaryBridgeStateSchema,
  cls: () => MilitaryBridgeExecution,
});
