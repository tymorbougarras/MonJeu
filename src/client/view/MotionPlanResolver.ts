/**
 * Moves units along motion plans (transport and trade ships, nukes,
 * trains).
 *
 * The core doesn't send a UnitUpdate for every step of a planned move. It
 * sends the plan once and the client works out each tick's position from
 * it. GameView uses this for the live game, and the replay encoder uses it
 * to store real per-tick positions.
 */

import {
  type MotionPlanRecord,
  trainRoom,
} from "@sovnation/engine-lib/game/MotionPlans";
import type { TrainWay } from "../render/frame/TrainWay";

export interface GridMotionPlan {
  planId: number;
  startTick: number;
  ticksPerStep: number;
  path: Uint32Array;
}

/** A train's way, as what draws it needs it (units/Rails.ts). */
export interface TrainRun {
  readonly startTick: number;
  /** Tiles of the path a tick. */
  readonly speed: number;
  /** From tile to tile, as the game has it. */
  readonly path: ArrayLike<number>;
  /** Back to front, behind the engine; 0: lost. */
  readonly carUnitIds: ArrayLike<number>;
  /** Where in the path each railroad but the first begins, then its length. */
  readonly stops: ArrayLike<number>;
  /** The waits it was told of: TrainHoldsPlan.holds. */
  readonly holds?: ArrayLike<number>;
  /** Worked out when it is first asked for: most trains go by unseen. */
  readonly line: TrainWay;
}

/** The ways that are known from the start, by unit: of trains, by their
 *  engine, and of ships and bombs. What draws them looks ahead on them. */
export interface KnownWays {
  readonly trains: ReadonlyMap<number, TrainRun>;
  readonly plans: ReadonlyMap<number, GridMotionPlan>;
}
export const NO_WAYS: KnownWays = { trains: new Map(), plans: new Map() };

interface TrainMotionPlan extends TrainRun {
  planId: number;
  spacing: number;
  carUnitIds: Uint32Array;
  path: Uint32Array;
  stops: Uint32Array;
  holds: Uint32Array;
  cursor: number;
  usedTilesBuf: Uint32Array;
  usedHead: number;
  usedLen: number;
  lastAdvancedTick: number;
}

/** How the resolver reads and moves the units it drives. */
export interface PlannedUnits {
  /** The unit's tile, or undefined if it's gone or no longer active. */
  tileOf(id: number): number | undefined;
  /** The unit moved to `tile` this tick. */
  move(id: number, tile: number): void;
  /** The unit stayed where it was this tick. */
  rest(id: number): void;
}

const NO_LINE: TrainWay = {
  xs: new Float32Array(0),
  ys: new Float32Array(0),
  at: new Float32Array(0),
  stands: new Float32Array(0),
  doors: [],
};

/** The same train, that has to wait on its way. */
const withHolds = (
  plan: TrainMotionPlan,
  planId: number,
  holds: Uint32Array,
): TrainMotionPlan =>
  // Its line is not worked out for this.
  Object.create(Object.getPrototypeOf(plan), {
    ...Object.getOwnPropertyDescriptors(plan),
    planId: { value: planId, writable: true, enumerable: true },
    holds: { value: holds, writable: true, enumerable: true },
  });

const asUint32 = (a: ArrayLike<number>): Uint32Array =>
  a instanceof Uint32Array ? a : Uint32Array.from(a);

export class MotionPlanResolver {
  private readonly grid = new Map<number, GridMotionPlan>();
  private readonly trains = new Map<number, TrainMotionPlan>();
  private readonly trainUnitToEngine = new Map<number, number>();
  private readonly idsCache: number[] = [];
  private idsDirty = true;

  /** `lineOf`: the line a train takes along its path (RailroadCache). */
  constructor(
    private readonly lineOf: (
      path: Uint32Array,
      stops: Uint32Array,
    ) => TrainWay = () => NO_LINE,
  ) {}

  /** All of them, for what draws the units. */
  ways(): KnownWays {
    return { trains: this.trains, plans: this.grid };
  }

  /** Grid plans by unit id (nuke telegraphs and the attack panel read them). */
  gridPlans(): ReadonlyMap<number, GridMotionPlan> {
    return this.grid;
  }

  /**
   * Whether a grid plan decides this unit's position. The plan's position
   * wins over a UnitUpdate's, which lags behind.
   */
  hasGridPlan(unitId: number): boolean {
    return this.grid.has(unitId);
  }

  /** Every unit a plan moves: grid units, train engines and their cars. */
  plannedUnitIds(): number[] {
    if (this.idsDirty) {
      this.idsDirty = false;
      const out = this.idsCache;
      out.length = 0;
      for (const unitId of this.grid.keys()) out.push(unitId);
      for (const [engineId, plan] of this.trains) {
        out.push(engineId);
        for (const carId of plan.carUnitIds) if (carId !== 0) out.push(carId);
      }
    }
    return this.idsCache;
  }

  applyRecords(records: readonly MotionPlanRecord[]): void {
    for (const record of records) {
      if (record.kind === "grid") {
        if (record.ticksPerStep < 1 || record.path.length < 1) continue;
        const existing = this.grid.get(record.unitId);
        if (existing && record.planId <= existing.planId) continue;
        this.grid.set(record.unitId, {
          planId: record.planId,
          startTick: record.startTick,
          ticksPerStep: record.ticksPerStep,
          path: asUint32(record.path),
        });
      } else if (record.kind === "holds") {
        const plan = this.trains.get(record.engineUnitId);
        if (plan === undefined || record.planId <= plan.planId) continue;
        const { planId } = record;
        const told = withHolds(plan, planId, asUint32(record.holds));
        this.trains.set(record.engineUnitId, told);
        continue;
      } else {
        if (record.speed < 1 || record.path.length < 1) continue;
        const existing = this.trains.get(record.engineUnitId);
        if (existing && record.planId <= existing.planId) continue;
        if (existing) this.clearTrainPlan(record.engineUnitId);
        const carUnitIds = asUint32(record.carUnitIds);
        const path = asUint32(record.path);
        const stops = asUint32(record.stops);
        const { lineOf } = this;
        let line: TrainWay | null = null;
        this.trains.set(record.engineUnitId, {
          planId: record.planId,
          startTick: record.startTick,
          stops,
          holds: asUint32(record.holds ?? []),
          get line() {
            return (line ??= lineOf(path, stops));
          },
          speed: record.speed,
          spacing: record.spacing,
          carUnitIds,
          path,
          cursor: 0,
          usedTilesBuf: new Uint32Array(
            Math.max(0, carUnitIds.length * record.spacing + 3),
          ),
          usedHead: 0,
          usedLen: 0,
          lastAdvancedTick: record.startTick,
        });
        this.trainUnitToEngine.set(record.engineUnitId, record.engineUnitId);
        for (const carId of carUnitIds) {
          if (carId !== 0)
            this.trainUnitToEngine.set(carId, record.engineUnitId);
        }
      }
      this.idsDirty = true;
    }
  }

  /** A unit went inactive: drop the plan it drives. A train that lost one of
   *  its cars goes on without it, as it does in the game. */
  unitRemoved(unitId: number): void {
    if (this.grid.delete(unitId)) this.idsDirty = true;
    const engineId = this.trainUnitToEngine.get(unitId);
    const plan = engineId === undefined ? undefined : this.trains.get(engineId);
    if (plan === undefined || engineId === unitId) {
      this.clearTrainPlan(unitId);
      return;
    }
    plan.carUnitIds[plan.carUnitIds.indexOf(unitId)] = 0;
    this.trainUnitToEngine.delete(unitId);
    this.idsDirty = true;
  }

  /** Drop the plan of the train this engine pulls, if any. */
  private clearTrainPlan(engineId: number): void {
    const plan = this.trains.get(engineId);
    if (plan === undefined) return;
    this.trains.delete(engineId);
    this.idsDirty = true;
    this.trainUnitToEngine.delete(engineId);
    for (const carId of plan.carUnitIds) {
      if (carId !== 0) this.trainUnitToEngine.delete(carId);
    }
  }

  /** Advance every plan to `tick`. */
  advance(tick: number, units: PlannedUnits): void {
    this.advanceGrid(tick, units);
    this.advanceTrains(tick, units);
  }

  private advanceGrid(tick: number, units: PlannedUnits): void {
    for (const [unitId, plan] of this.grid) {
      const tile = units.tileOf(unitId);
      if (tile === undefined) {
        this.grid.delete(unitId);
        this.idsDirty = true;
        continue;
      }
      const dt = tick - plan.startTick;
      const stepIndex =
        dt <= 0 ? 0 : Math.floor(dt / Math.max(1, plan.ticksPerStep));
      const lastIndex = plan.path.length - 1;
      const newTile = plan.path[Math.max(0, Math.min(lastIndex, stepIndex))];
      if (newTile !== tile) {
        units.move(unitId, newTile);
        continue;
      }
      units.rest(unitId);
      // Past the last step the unit stays put, so the plan is done. Dropping
      // it stops marking a unit that doesn't move as updated every tick.
      if (dt > 0 && stepIndex >= lastIndex) {
        this.grid.delete(unitId);
        this.idsDirty = true;
      }
    }
  }

  private advanceTrains(tick: number, units: PlannedUnits): void {
    const stale: number[] = [];
    for (const [engineId, plan] of this.trains) {
      if (units.tileOf(engineId) === undefined) {
        stale.push(engineId);
        continue;
      }
      const steps = tick - plan.lastAdvancedTick;
      if (steps <= 0) continue;

      const { path } = plan;
      const lastIndex = path.length - 1;
      const cap = plan.usedTilesBuf.length;
      const pushUsed = (tile: number) => {
        if (cap === 0) return;
        if (plan.usedLen < cap) {
          plan.usedTilesBuf[(plan.usedHead + plan.usedLen) % cap] = tile;
          plan.usedLen++;
        } else {
          plan.usedTilesBuf[plan.usedHead] = tile;
          plan.usedHead = (plan.usedHead + 1) % cap;
        }
      };
      const usedGet = (index: number): number | null =>
        index < 0 || index >= plan.usedLen || cap === 0
          ? null
          : plan.usedTilesBuf[(plan.usedHead + index) % cap];

      let didMove = false;
      for (let step = 0; step < steps; step++) {
        const cursor = plan.cursor;
        if (cursor >= lastIndex) break;
        const at = plan.lastAdvancedTick + step + 1;
        const room = trainRoom(plan.holds, cursor, plan.speed, at);
        // It waits.
        if (room === 0) continue;
        for (let i = 0; i < room && cursor + i < path.length; i++) {
          pushUsed(path[cursor + i]);
        }
        plan.cursor = Math.min(lastIndex, cursor + room);

        for (let i = plan.carUnitIds.length - 1; i >= 0; --i) {
          const carId = plan.carUnitIds[i];
          if (carId === 0) continue;
          const carTile = units.tileOf(carId);
          if (carTile === undefined) continue;
          const tile = usedGet((i + 1) * plan.spacing + 2);
          if (tile !== null && tile !== carTile) {
            units.move(carId, tile);
            didMove = true;
          }
        }

        const newEngineTile = path[plan.cursor];
        if (newEngineTile !== units.tileOf(engineId)) {
          units.move(engineId, newEngineTile);
          didMove = true;
        }
      }
      plan.lastAdvancedTick = tick;
      // The plan stays for the tick the train stops (so it's redrawn there),
      // and goes once it no longer moves. Trains are normally removed with
      // their last Unit update first; this is a fallback.
      if (!didMove && plan.cursor >= lastIndex) stale.push(engineId);
    }
    for (const engineId of stale) this.clearTrainPlan(engineId);
  }
}
