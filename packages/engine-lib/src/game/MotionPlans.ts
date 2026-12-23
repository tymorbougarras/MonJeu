import { TileRef } from "@sovnation/engine-api/game/GameMap";

export enum PackedMotionPlanKind {
  GridPathSet = 1,
  TrainRailPathSet = 2,
  TrainHoldsSet = 3,
}

export interface GridPathPlan {
  kind: "grid";
  unitId: number;
  planId: number;
  startTick: number;
  ticksPerStep: number;
  /**
   * TileRef path where `path[0]` is the unit tile at `startTick`.
   */
  path: readonly TileRef[] | Uint32Array;
}

export interface TrainRailPathPlan {
  kind: "train";
  engineUnitId: number;
  /**
   * TrainExecution `cars[]` order (tail engine + carriages).
   */
  carUnitIds: readonly number[] | Uint32Array;
  planId: number;
  startTick: number;
  speed: number;
  spacing: number;
  /**
   * Concatenated rail tile path across all segments, without de-duplicating at stations.
   */
  path: readonly TileRef[] | Uint32Array;
  /**
   * Where in the path each segment but the first begins, then the length of
   * the path: the train is at its next station once it has gone that far.
   */
  stops: readonly number[] | Uint32Array;
  /** See TrainHoldsPlan; none when left out. */
  holds?: readonly number[] | Uint32Array;
}

/** A train that has to wait on its way, or longer than it was told. */
export interface TrainHoldsPlan {
  kind: "holds";
  engineUnitId: number;
  planId: number;
  /**
   * All of its waits, three numbers each: where in the path, the tick at
   * which it was told, and until which tick. A train never goes past that
   * place before that tick, whoever told it.
   */
  holds: readonly number[] | Uint32Array;
}

/** Numbers a wait takes in TrainHoldsPlan.holds. */
export const HOLD_NUMBERS = 3;

/**
 * How many tiles of its path a train that is `gone` tiles along it may go in
 * the tick that ends at `tick`: `speed`, or fewer before a wait. The engine
 * and the screens move it by this very rule.
 */
export function trainRoom(
  holds: ArrayLike<number>,
  gone: number,
  speed: number,
  tick: number,
): number {
  let room = speed;
  for (let i = 0; i < holds.length; i += HOLD_NUMBERS) {
    const at = holds[i];
    if (at < gone || tick > holds[i + 2]) continue;
    room = Math.min(room, at - gone);
  }
  return room;
}

export type MotionPlanRecord =
  | GridPathPlan
  | TrainRailPathPlan
  | TrainHoldsPlan;

export function packMotionPlans(
  records: readonly MotionPlanRecord[],
): Uint32Array {
  let totalWords = 1;
  for (const record of records) {
    switch (record.kind) {
      case "grid": {
        const pathLen = (record.path.length >>> 0) as number;
        totalWords += 2 + 5 + pathLen;
        break;
      }
      case "train": {
        const carCount = (record.carUnitIds.length >>> 0) as number;
        const pathLen = (record.path.length >>> 0) as number;
        const holdCount = record.holds?.length ?? 0;
        totalWords +=
          2 + 9 + carCount + pathLen + record.stops.length + holdCount;
        break;
      }
      case "holds":
        totalWords += 2 + 2 + record.holds.length;
        break;
    }
  }

  const out = new Uint32Array(totalWords);
  out[0] = records.length >>> 0;

  let offset = 1;
  for (const record of records) {
    switch (record.kind) {
      case "grid": {
        const path = record.path as ArrayLike<number>;
        const pathLen = path.length >>> 0;
        const wordCount = 2 + 5 + pathLen;

        out[offset++] = PackedMotionPlanKind.GridPathSet;
        out[offset++] = wordCount >>> 0;
        out[offset++] = record.unitId >>> 0;
        out[offset++] = record.planId >>> 0;
        out[offset++] = record.startTick >>> 0;
        out[offset++] = record.ticksPerStep >>> 0;
        out[offset++] = pathLen >>> 0;

        for (let i = 0; i < pathLen; i++) {
          out[offset++] = path[i] >>> 0;
        }
        break;
      }
      case "train": {
        const carUnitIds = record.carUnitIds as ArrayLike<number>;
        const carCount = carUnitIds.length >>> 0;

        const path = record.path as ArrayLike<number>;
        const pathLen = path.length >>> 0;

        const stops = record.stops as ArrayLike<number>;
        const stopCount = stops.length >>> 0;

        const holds: ArrayLike<number> = record.holds ?? [];
        const holdCount = holds.length >>> 0;

        const wordCount = 2 + 9 + carCount + pathLen + stopCount + holdCount;
        out[offset++] = PackedMotionPlanKind.TrainRailPathSet;
        out[offset++] = wordCount >>> 0;
        out[offset++] = record.engineUnitId >>> 0;
        out[offset++] = record.planId >>> 0;
        out[offset++] = record.startTick >>> 0;
        out[offset++] = record.speed >>> 0;
        out[offset++] = record.spacing >>> 0;
        out[offset++] = carCount >>> 0;
        out[offset++] = pathLen >>> 0;
        out[offset++] = stopCount >>> 0;
        out[offset++] = holdCount >>> 0;

        for (let i = 0; i < carCount; i++) {
          out[offset++] = carUnitIds[i] >>> 0;
        }
        for (let i = 0; i < pathLen; i++) {
          out[offset++] = path[i] >>> 0;
        }
        for (let i = 0; i < stopCount; i++) {
          out[offset++] = stops[i] >>> 0;
        }
        for (let i = 0; i < holdCount; i++) {
          out[offset++] = holds[i] >>> 0;
        }
        break;
      }
      case "holds": {
        const { holds } = record;
        out[offset++] = PackedMotionPlanKind.TrainHoldsSet;
        out[offset++] = 2 + 2 + holds.length;
        out[offset++] = record.engineUnitId >>> 0;
        out[offset++] = record.planId >>> 0;
        for (const n of holds) out[offset++] = n >>> 0;
        break;
      }
    }
  }

  if (offset !== out.length) {
    throw new Error(
      `packMotionPlans size mismatch: wrote ${offset}, expected ${out.length}`,
    );
  }
  return out;
}

export function unpackMotionPlans(packed: Uint32Array): MotionPlanRecord[] {
  if (packed.length < 1) {
    return [];
  }

  const recordCount = packed[0] >>> 0;
  const records: MotionPlanRecord[] = [];
  let offset = 1;

  for (let i = 0; i < recordCount && offset + 1 < packed.length; i++) {
    const kind = packed[offset] >>> 0;
    const wordCount = packed[offset + 1] >>> 0;

    if (wordCount < 2 || offset + wordCount > packed.length) {
      break;
    }

    switch (kind) {
      case PackedMotionPlanKind.GridPathSet: {
        if (wordCount < 2 + 5) {
          break;
        }
        const unitId = packed[offset + 2] >>> 0;
        const planId = packed[offset + 3] >>> 0;
        const startTick = packed[offset + 4] >>> 0;
        const ticksPerStep = packed[offset + 5] >>> 0;
        const pathLen = packed[offset + 6] >>> 0;

        const expectedWordCount = 2 + 5 + pathLen;
        if (expectedWordCount !== wordCount) {
          break;
        }

        const pathStart = offset + 7;
        const pathEnd = pathStart + pathLen;
        const path = packed.slice(pathStart, pathEnd);

        records.push({
          kind: "grid",
          unitId,
          planId,
          startTick,
          ticksPerStep,
          path,
        });
        break;
      }
      case PackedMotionPlanKind.TrainRailPathSet: {
        if (wordCount < 2 + 9) {
          break;
        }
        const engineUnitId = packed[offset + 2] >>> 0;
        const planId = packed[offset + 3] >>> 0;
        const startTick = packed[offset + 4] >>> 0;
        const speed = packed[offset + 5] >>> 0;
        const spacing = packed[offset + 6] >>> 0;
        const carCount = packed[offset + 7] >>> 0;
        const pathLen = packed[offset + 8] >>> 0;

        const stopCount = packed[offset + 9] >>> 0;
        const holdCount = packed[offset + 10] >>> 0;

        const expectedWordCount =
          2 + 9 + carCount + pathLen + stopCount + holdCount;
        if (expectedWordCount !== wordCount) {
          break;
        }

        const carStart = offset + 11;
        const carEnd = carStart + carCount;
        const pathStart = carEnd;
        const pathEnd = pathStart + pathLen;
        const carUnitIds = packed.slice(carStart, carEnd);
        const path = packed.slice(pathStart, pathEnd);
        const stopEnd = pathEnd + stopCount;
        const stops = packed.slice(pathEnd, stopEnd);
        const holds = packed.slice(stopEnd, stopEnd + holdCount);

        records.push({
          kind: "train",
          engineUnitId,
          carUnitIds,
          planId,
          startTick,
          speed,
          spacing,
          path,
          stops,
          holds,
        });
        break;
      }
      case PackedMotionPlanKind.TrainHoldsSet: {
        if (wordCount < 2 + 2) {
          break;
        }
        records.push({
          kind: "holds",
          engineUnitId: packed[offset + 2] >>> 0,
          planId: packed[offset + 3] >>> 0,
          holds: packed.slice(offset + 4, offset + wordCount),
        });
        break;
      }
      default:
        // Unknown kind: skip.
        break;
    }

    offset += wordCount;
  }

  return records;
}
