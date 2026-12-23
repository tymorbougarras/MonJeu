/**
 * convoy — how hired soldiers come, during the seconds between the warning
 * and their landing: in boats if the open sea is close, else in planes, from
 * the side where the land is not their target's. Boats and planes of nobody's
 * colours, that the game knows nothing of: they are drawn as all the others
 * are (UnitPass), and land as all the others do (EffectsDirector).
 */

import { MERCENARY_NOTICE_TICKS } from "@sovnation/engine-lib/game/InfluenceRules";
import {
  type DeadUnitFx,
  type InfluenceVisual,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
  type UnitState,
} from "../../types";
import { getPaletteSize } from "../utils/ColorUtils";

/** Whose they are, for the palette: a small id no player ever has. */
export const HIRED = getPaletteSize() - 1;

/** What it asks about the map. */
export interface Ground {
  isLand(x: number, y: number): boolean;
  ownerAt(x: number, y: number): number;
  /** Whether the water is ice at a point, as it is now. Asked once for each
   *  company. */
  iceNow?(): (x: number, y: number) => boolean;
}

type Ice = (x: number, y: number) => boolean;
const NO_ICE: Ice = () => false;

/** The way of one of them, in tiles; `lands`: ticks after the warning. */
export interface Way {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  lands: number;
}

export interface Convoy {
  by: "sea" | "air";
  ways: Way[];
}

/** One on its way: `there`, 0..1, how much of it has come into sight. */
export interface Guest {
  unit: UnitState;
  there: number;
}

const DIRECTIONS = 32;
/** Tiles from the landing at which the sea must begin, and how far out it
 *  must go on for boats to come over it. */
const SHORE = 7;
const OPEN_SEA = 26;
/** Tiles boats, and planes, come from. */
const BY_SEA = 44;
const BY_AIR = 100;
/** Tiles aside of the way each of them keeps, and when it lands, as a share
 *  of the warning. */
const BOATS = [
  [-1.6, 0.84],
  [3.4, 0.92],
  [-6.2, 0.95],
  [7.6, 1],
] as const;
const PLANES = [
  [0, 0.92],
  [-7, 0.99],
] as const;
/** Ticks one takes to come into sight. */
const APPEARS_IN = 14;

/** Even in every direction, or as good as. */
function smooth(values: readonly number[]): number[] {
  const n = values.length;
  return values.map(
    (v, i) =>
      v +
      0.6 * (values[(i + 1) % n] + values[(i + n - 1) % n]) +
      0.3 * (values[(i + 2) % n] + values[(i + n - 2) % n]),
  );
}

function best(values: readonly number[]): number {
  let at = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[at]) at = i;
  return at;
}

const angleOf = (i: number) => (i / DIRECTIONS) * Math.PI * 2;

/** Tiles of open water in this direction, its own shore put aside. */
function waterAlong(
  g: Ground,
  ice: Ice,
  x: number,
  y: number,
  angle: number,
): number {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  const at = (d: number) =>
    [Math.round(x + dx * d), Math.round(y + dy * d)] as const;
  const land = (d: number) => g.isLand(...at(d));
  let shore = 1;
  while (shore <= SHORE && land(shore)) shore++;
  if (shore > SHORE) return 0;
  let out = shore;
  while (out < BY_SEA && !land(out) && !ice(...at(out))) out++;
  return out - shore;
}

/** How hired soldiers reach (x, y), on the land of `target`. */
export function convoyTo(
  g: Ground,
  x: number,
  y: number,
  target: number,
): Convoy {
  const all = Array.from({ length: DIRECTIONS }, (_, i) => i);
  const ice = g.iceNow?.() ?? NO_ICE;
  const water = all.map((i) => waterAlong(g, ice, x, y, angleOf(i)));
  const sea = best(smooth(water).map((v, i) => (water[i] < OPEN_SEA ? 0 : v)));
  if (water[sea] >= OPEN_SEA) {
    const ways = BOATS.flatMap(([aside, share]) => {
      const way = lane(g, ice, x, y, angleOf(sea), aside, share);
      return way === null ? [] : [way];
    });
    if (ways.length > 0) return { by: "sea", ways };
  }
  // Away from the land of their target, or they would fly over all of it.
  const free = all.map((i) => {
    let n = 0;
    for (let d = 3; d < 60; d += 3) {
      const at = [Math.cos(angleOf(i)) * d + x, Math.sin(angleOf(i)) * d + y];
      if (g.ownerAt(Math.round(at[0]), Math.round(at[1])) !== target) n++;
    }
    return n;
  });
  const angle = angleOf(best(smooth(free)));
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  return {
    by: "air",
    ways: PLANES.map(([aside, share]) => ({
      fromX: x + dx * BY_AIR - dy * aside,
      fromY: y + dy * BY_AIR + dx * aside,
      toX: x - dy * aside * 0.55,
      toY: y + dx * aside * 0.55,
      lands: MERCENARY_NOTICE_TICKS * share,
    })),
  };
}

/** The way of one boat, to the water's edge, or null: an island or the ice
 *  bars it. */
function lane(
  g: Ground,
  ice: Ice,
  x: number,
  y: number,
  angle: number,
  aside: number,
  share: number,
): Way | null {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  const at = (d: number): [number, number] => [
    x + dx * d - dy * aside,
    y + dy * d + dx * aside,
  ];
  const wet = (d: number) => {
    const [a, b] = at(d);
    return !g.isLand(Math.round(a), Math.round(b));
  };
  let d = -SHORE;
  while (d < SHORE * 2 && !wet(d)) d += 0.5;
  // The first water may be a pond: the way out must be free.
  let out = d;
  for (let e = d; e < BY_SEA; e++) {
    if (!wet(e)) out = e + 1;
    else if (ice(...at(e))) return null;
  }
  if (out > SHORE * 2) return null;
  const [fromX, fromY] = at(BY_SEA);
  const [toX, toY] = at(out);
  return { fromX, fromY, toX, toY, lands: MERCENARY_NOTICE_TICKS * share };
}

export class Convoys {
  private live: { visual: InfluenceVisual; convoy: Convoy }[] = [];
  private landed = new Set<number>();
  private tick = -Infinity;

  constructor(
    private readonly ground: Ground,
    private readonly mapW: number,
  ) {}

  /** The whole map changed hands: their ways are to be found again. */
  forget(): void {
    this.live = [];
  }

  /** Every influence under way. */
  set(list: readonly InfluenceVisual[]): void {
    const known = new Map(this.live.map((l) => [l.visual.id, l.convoy]));
    this.live = list
      .filter(
        (v) =>
          v.kind === "mercenaries" && v.tile !== null && v.endedTick === null,
      )
      .map((visual) => {
        const x = visual.tile! % this.mapW;
        const y = Math.floor(visual.tile! / this.mapW);
        const convoy =
          known.get(visual.id) ?? convoyTo(this.ground, x, y, visual.target);
        return { visual, convoy };
      });
    if (this.live.length === 0) this.landed.clear();
  }

  /** Those on their way at this tick, and those that land since the last. */
  at(tick: number): { guests: Guest[]; landed: DeadUnitFx[] } {
    const guests: Guest[] = [];
    const landed: DeadUnitFx[] = [];
    const before = this.tick;
    this.tick = tick;
    for (const { visual, convoy } of this.live) {
      const age = tick - visual.startTick;
      if (age < 0 || age > MERCENARY_NOTICE_TICKS + 5) continue;
      convoy.ways.forEach((way, i) => {
        const unit = this.unitOf(visual.id, i, convoy.by, way, age);
        if (age < way.lands) {
          guests.push({ unit, there: Math.min(1, (age + 1) / APPEARS_IN) });
          return;
        }
        if (this.landed.has(unit.id)) return;
        this.landed.add(unit.id);
        // Seen to arrive, not found there after a jump in time.
        if (tick - before > 5 || before > tick) return;
        landed.push({
          unitID: unit.id,
          unitType: unit.unitType,
          pos: unit.pos,
          reachedTarget: true,
          ownerSmallID: HIRED,
          heading: Math.atan2(way.toY - way.fromY, way.toX - way.fromX),
        });
      });
    }
    return { guests, landed };
  }

  private unitOf(
    id: number,
    i: number,
    by: Convoy["by"],
    way: Way,
    age: number,
  ): UnitState {
    const tileAt = (t: number) => {
      const s = Math.min(1, Math.max(0, t / way.lands));
      const x = Math.round(way.fromX + (way.toX - way.fromX) * s);
      const y = Math.round(way.fromY + (way.toY - way.fromY) * s);
      return Math.max(0, y) * this.mapW + Math.max(0, x);
    };
    return {
      // No unit of the game has a number under zero.
      id: -(id * 8 + i + 1),
      unitType: by === "sea" ? UT_TRANSPORT : UT_TRANSPORT_PLANE,
      ownerID: HIRED,
      lastOwnerID: null,
      pos: tileAt(age),
      lastPos: tileAt(age - 1),
      isActive: true,
      reachedTarget: false,
      retreating: false,
      targetable: true,
      waitTicks: 0,
      markedForDeletion: false,
      health: null,
      underConstruction: false,
      targetUnitId: null,
      targetTile: null,
      troops: 0,
      missileTimerQueue: [],
      level: 1,
      veterancy: 0,
      hasTrainStation: false,
      trainType: null,
      loaded: null,
      constructionStartTick: null,
      samUpgradeStartTick: null,
      samUpgradeStartRange: null,
      samUpgradeTargetLevel: null,
      samUpgradeDuration: null,
    };
  }
}
