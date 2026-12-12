import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { marchCost } from "@sovnation/engine-lib/game/Climate";
import { worldEventArmySpeed } from "@sovnation/engine-lib/game/WorldEvents";
import {
  zFinite,
  zInt,
  zPlayerRef,
  zRef,
  zTile,
  zTiles,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../game/Game";
import { worldEvents } from "../game/WorldEventState";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { AttackExecution } from "./AttackExecution";

/**
 * SovNation armies: troops are no longer everywhere at once.
 *
 * "Direct the army" (key G) takes a share of the national pool, musters it
 * at the heart of the country and marches it over its own land, tile by
 * tile, to where the player pointed:
 *  - inside the country, it stations there: a visible concentration that
 *    makes the land around it much harder to take (see AttackExecution),
 *    joining any army already stationed close by;
 *  - at a border (an enemy or the wilderness), it attacks from that side
 *    only, along that stretch of border (a single-front attack).
 * An army whose tile is overrun falls back to the nearest land its owner
 * still holds (within ARMY_FALLBACK_RADIUS), losing ARMY_FALLBACK_LOSS of
 * its troops; cut off from any such land, it loses half and the rest
 * return to the national pool.
 */
export const ARMY_TILES_PER_TICK = 0.5;
/** Armies this close (tiles) to each other when one arrives become one. */
export const ARMY_MERGE_RADIUS = 10;
/** The land within this range of a stationed army is defended by it. */
export const ARMY_DEFENSE_RANGE = 20;
/** The most tiles the march path search visits (bounds its cost). */
const MAX_PATH_SEARCH = 250_000;
/** How far (tiles) an overrun army looks for friendly land to fall back to. */
export const ARMY_FALLBACK_RADIUS = 12;
/** Share of its troops an army loses each time it is pushed back. */
export const ARMY_FALLBACK_LOSS = 0.06;

export class ArmyExecution implements Execution {
  private active = true;
  private mg: Game;
  private army: Unit | null = null;
  /** Remaining march, next tile first. */
  private path: TileRef[] = [];
  private pathIndex = 0;
  /** Fractional progress toward the next tile. */
  private progress = 0;

  constructor(
    private owner_: Player,
    private targetTile: TileRef,
    private troops: number,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    if (
      !this.owner_.isAlive() ||
      !mg.isValidRef(this.targetTile) ||
      !(this.troops > 0)
    ) {
      this.active = false;
      return;
    }
    const start = this.heartTile();
    if (start === null) {
      this.active = false;
      return;
    }
    // buildUnit takes the troops out of the pool (once): they now march.
    const taken = Math.floor(Math.min(this.troops, this.owner_.troops()));
    if (taken < 1) {
      this.active = false;
      return;
    }
    this.troops = taken;
    this.army = this.owner_.buildUnit(UnitType.Army, start, {
      troops: taken,
      targetTile: this.targetTile,
    });
    this.planPath(start);
  }

  tick(ticks: number): void {
    const army = this.army;
    if (army === null || !army.isActive()) {
      this.active = false;
      return;
    }
    if (!this.owner_.isAlive()) {
      army.delete(false);
      this.active = false;
      return;
    }
    // Overrun: the land under the army was taken.
    if (this.mg.owner(army.tile()) !== this.owner_) {
      const fallback = this.nearestOwnedTile(army.tile(), ARMY_FALLBACK_RADIUS);
      if (fallback === null) {
        this.owner_.addTroops(Math.floor(army.troops() / 2));
        army.delete(false);
        this.active = false;
        return;
      }
      army.move(fallback);
      army.setTroops(army.troops() * (1 - ARMY_FALLBACK_LOSS));
      if (this.path.length > 0) {
        this.planPath(fallback);
        this.pathIndex = this.path[0] === fallback ? 1 : 0;
        this.progress = 0;
      }
    }
    if (army.troops() < 1) {
      army.delete(false);
      this.active = false;
      return;
    }
    if (this.pathIndex >= this.path.length) {
      if (this.path.length > 0) this.arrive();
      return; // stationed
    }
    this.progress += ARMY_TILES_PER_TICK;
    while (this.pathIndex < this.path.length) {
      const next = this.path[this.pathIndex];
      // Mountains and frozen land take several plains-tiles of marching.
      // Floods, great cold and sandstorms slow the march further.
      const cost =
        marchCost(this.mg, next, this.mg.config().polarClimate()) /
        worldEventArmySpeed(
          this.mg,
          worldEvents(this.mg),
          next,
          this.mg.ticks(),
        );
      if (this.progress < cost) break;
      if (this.mg.owner(next) !== this.owner_) {
        // The way was cut: find another one from here.
        this.planPath(army.tile());
        if (this.path.length === 0) this.path = [army.tile()];
        this.pathIndex = this.path[0] === army.tile() ? 1 : 0;
        this.progress = 0;
        return;
      }
      army.move(next);
      this.pathIndex++;
      this.progress -= cost;
    }
    if (this.pathIndex >= this.path.length) this.arrive();
  }

  /** The owned land tile nearest `from` within `radius` (Chebyshev rings). */
  private nearestOwnedTile(from: TileRef, radius: number): TileRef | null {
    const fx = this.mg.x(from);
    const fy = this.mg.y(from);
    for (let r = 1; r <= radius; r++) {
      let best: TileRef | null = null;
      let bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = fx + dx;
          const y = fy + dy;
          if (!this.mg.isValidCoord(x, y)) continue;
          const t = this.mg.ref(x, y);
          if (this.mg.owner(t) !== this.owner_ || !this.mg.isLand(t)) continue;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = t;
          }
        }
      }
      if (best !== null) return best;
    }
    return null;
  }

  /** At the end of the march: attack on that side, or station. */
  private arrive() {
    const army = this.army;
    if (army === null) return;
    this.path = [];
    this.pathIndex = 0;
    const here = army.tile();
    const target = this.mg.owner(this.targetTile);
    const attackable =
      target !== this.owner_ &&
      this.mg.isLand(this.targetTile) &&
      (!target.isPlayer() ||
        (!this.owner_.isFriendly(target as Player) &&
          this.owner_.canAttackPlayer(target as Player)));
    if (attackable) {
      const troops = army.troops();
      army.delete(false);
      this.active = false;
      this.owner_.addTroops(troops);
      this.mg.addExecution(
        new AttackExecution(troops, this.owner_, target.id(), null, true, here),
      );
      return;
    }
    // Station, joining an army already stationed nearby.
    for (const { unit } of this.mg.nearbyUnits(
      here,
      ARMY_MERGE_RADIUS,
      UnitType.Army,
    )) {
      if (unit === army || unit.owner() !== this.owner_) continue;
      if (unit.targetTile() !== undefined && !isStationed(unit)) continue;
      unit.setTroops(unit.troops() + army.troops());
      army.delete(false);
      this.active = false;
      return;
    }
    army.setTargetTile(undefined);
  }

  /**
   * Where the troops muster: they grow in the cities and farms (and at the
   * capital), so an army leaves from the one of those nearest its target.
   * A country with none of them musters at its centre.
   */
  private heartTile(): TileRef | null {
    const sources: TileRef[] = [];
    for (const u of this.owner_.units(UnitType.City, UnitType.Farm)) {
      if (u.isActive() && !u.isUnderConstruction()) sources.push(u.tile());
    }
    const capital = this.owner_.spawnTile();
    if (capital !== undefined) sources.push(capital);
    const tx = this.mg.x(this.targetTile);
    const ty = this.mg.y(this.targetTile);
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (const t of sources) {
      if (this.mg.owner(t) !== this.owner_ || !this.mg.isLand(t)) continue;
      const dx = this.mg.x(t) - tx;
      const dy = this.mg.y(t) - ty;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && best !== null && t < best)) {
        bestD = d;
        best = t;
      }
    }
    return best ?? this.centreTile();
  }

  /** The owned land tile nearest the country's centroid. */
  private centreTile(): TileRef | null {
    const tiles = this.owner_.tiles();
    if (tiles.size === 0) return null;
    let sx = 0;
    let sy = 0;
    tiles.forEach((t) => {
      sx += this.mg.x(t);
      sy += this.mg.y(t);
    });
    const cx = sx / tiles.size;
    const cy = sy / tiles.size;
    let best: TileRef | null = null;
    let bestD = Infinity;
    tiles.forEach((t) => {
      if (!this.mg.isLand(t)) return;
      const dx = this.mg.x(t) - cx;
      const dy = this.mg.y(t) - cy;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && best !== null && t < best)) {
        bestD = d;
        best = t;
      }
    });
    return best;
  }

  /**
   * Breadth-first march over the owner's own land, to the target tile if it
   * is the owner's, else to the owned tile closest to it (at a border, the
   * tile facing it). Ties break by visiting order, which is deterministic.
   */
  private planPath(from: TileRef) {
    const tx = this.mg.x(this.targetTile);
    const ty = this.mg.y(this.targetTile);
    const dist = (t: TileRef) =>
      Math.abs(this.mg.x(t) - tx) + Math.abs(this.mg.y(t) - ty);
    const parent = new Map<TileRef, TileRef>([[from, from]]);
    const queue: TileRef[] = [from];
    let best = from;
    let bestD = dist(from);
    for (let qi = 0; qi < queue.length && qi < MAX_PATH_SEARCH; qi++) {
      const t = queue[qi];
      const d = dist(t);
      if (d < bestD) {
        best = t;
        bestD = d;
        if (d === 0) break;
      }
      for (const n of this.mg.neighbors(t)) {
        if (
          parent.has(n) ||
          !this.mg.isLand(n) ||
          this.mg.owner(n) !== this.owner_
        )
          continue;
        parent.set(n, t);
        queue.push(n);
      }
    }
    const path: TileRef[] = [];
    for (let t = best; t !== from; t = parent.get(t)!) path.push(t);
    path.reverse();
    this.path = path;
    this.pathIndex = 0;
    if (path.length === 0) {
      // Already there: arrive on the next tick.
      this.path = [from];
      this.pathIndex = 1;
    }
  }

  owner(): Player {
    return this.owner_;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return ArmyExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      owner: w.player(this.owner_),
      targetTile: this.targetTile,
      troops: this.troops,
      army: this.army === null ? null : w.unit(this.army),
      path: w.tiles(this.path),
      pathIndex: this.pathIndex,
      progress: this.progress,
    });
  }

  restoreSnapshot(s: ArmyState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.owner_ = r.player(s.owner);
    this.targetTile = s.targetTile;
    this.troops = s.troops;
    this.army = s.army === null ? null : r.unit(s.army);
    this.path = Array.from(s.path);
    this.pathIndex = s.pathIndex;
    this.progress = s.progress;
  }
}

/** A stationed army has no march target left. */
export function isStationed(army: Unit): boolean {
  return army.targetTile() === undefined;
}

const ArmyStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  owner: zPlayerRef(),
  targetTile: zTile(),
  troops: zFinite(),
  army: zRef().nullable(),
  path: zTiles(),
  pathIndex: zInt(),
  progress: zFinite(),
});
type ArmyState = z.infer<typeof ArmyStateSchema>;

export const ArmyExecutionSnapshot = execSnapshotType({
  name: "Army",
  version: 1,
  schema: ArmyStateSchema,
  cls: () => ArmyExecution,
});
