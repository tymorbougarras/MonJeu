import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation coastal battery rules, shared by the engine and the renderer.
 *
 * A battery defends the coast its owner holds within coastalBatteryRange of
 * it: landings there lose COASTAL_WALL_LANDING_LOSS of their troops, and the
 * water along it, COASTAL_STRIP_WIDTH tiles wide, is under its guns. That
 * strip is all it reaches: a ship that keeps off the coast sails by in peace.
 * It is there to deter, not to close a sea.
 */

/** Coast (tiles, each way from the battery) a level-1 battery defends. */
export const COASTAL_BATTERY_BASE_RANGE = 40;
/** Extra coast each way per level above 1. */
export const COASTAL_BATTERY_RANGE_PER_LEVEL = 8;
/** How far out to sea its guns reach, from the shore they defend. */
export const COASTAL_STRIP_WIDTH = 5;
/** Ticks between two shells. */
export const COASTAL_BATTERY_RELOAD_TICKS = 25;
/** What a shell takes off a ship's hull (a warship has 1000). */
export const COASTAL_BATTERY_DAMAGE = 200;
/** Share of its troops a boat loses to a shell: it bleeds, and sails on. */
export const COASTAL_BATTERY_BOAT_LOSS = 0.2;
/** Share of a landing's troops the wall kills. */
export const COASTAL_WALL_LANDING_LOSS = 0.5;

export function coastalBatteryRange(level: number): number {
  return (
    COASTAL_BATTERY_BASE_RANGE +
    COASTAL_BATTERY_RANGE_PER_LEVEL * Math.max(0, level - 1)
  );
}

/** The tiles around a shore tile its guns reach: dx, dy and the ring. */
const REACH: readonly (readonly [number, number, number])[] = (() => {
  const out: [number, number, number][] = [];
  const w = COASTAL_STRIP_WIDTH;
  for (let dy = -w; dy <= w; dy++) {
    for (let dx = -w; dx <= w; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > 0 && d2 <= w * w) out.push([dx, dy, Math.ceil(Math.sqrt(d2))]);
    }
  }
  return out;
})();

/** The shore around a battery, whoever holds it. */
export interface CoastSurvey {
  readonly tiles: Int32Array;
  /** The box that holds every strip along that shore. */
  readonly minX: number;
  readonly minY: number;
  readonly w: number;
  readonly h: number;
}

/** Every shore tile a battery at `at` could defend. Depends on terrain only. */
export function surveyCoast(
  map: GameMap,
  at: TileRef,
  range: number,
): CoastSurvey {
  const cx = map.x(at);
  const cy = map.y(at);
  const tiles: TileRef[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let dy = -range; dy <= range; dy++) {
    for (let dx = -range; dx <= range; dx++) {
      if (dx * dx + dy * dy > range * range) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (!map.isValidCoord(x, y)) continue;
      const tile = map.ref(x, y);
      if (!map.isShore(tile)) continue;
      tiles.push(tile);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (tiles.length === 0) {
    return { tiles: new Int32Array(0), minX: cx, minY: cy, w: 0, h: 0 };
  }
  const out = COASTAL_STRIP_WIDTH;
  minX = Math.max(0, minX - out);
  minY = Math.max(0, minY - out);
  maxX = Math.min(map.width() - 1, maxX + out);
  maxY = Math.min(map.height() - 1, maxY + out);
  return {
    tiles: Int32Array.from(tiles),
    minX,
    minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
  };
}

/**
 * The water under a battery's guns: the strip along the shore of `survey`
 * that `owner` holds, as it was when the strip was made. Never changes: when
 * a stretch of that shore changes hands (isUpToDate), another one is made.
 */
export class CoastalStrip {
  /**
   * For each tile of the box (x first), 0 out of the strip, else how far the
   * defended shore is: 1 along it, COASTAL_STRIP_WIDTH at the outer edge.
   */
  readonly rings: Uint8Array;
  /** Which tiles of the survey the owner held. */
  private readonly held: Uint8Array;
  /** Where those are: x, y, x, y... */
  private readonly coast: Int32Array;

  constructor(
    map: GameMap,
    readonly survey: CoastSurvey,
    private readonly owner: number,
  ) {
    const { tiles, minX, minY, w, h } = survey;
    this.rings = new Uint8Array(w * h);
    this.held = new Uint8Array(tiles.length);
    const coast: number[] = [];
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (map.ownerID(tile) !== owner) continue;
      this.held[i] = 1;
      const x = map.x(tile);
      const y = map.y(tile);
      coast.push(x, y);
      for (const [dx, dy, ring] of REACH) {
        const lx = x + dx - minX;
        const ly = y + dy - minY;
        if (lx < 0 || ly < 0 || lx >= w || ly >= h) continue;
        const at = ly * w + lx;
        const known = this.rings[at];
        if (known !== 0 && known <= ring) continue;
        if (known === 0 && !map.isWater(map.ref(x + dx, y + dy))) continue;
        this.rings[at] = ring;
      }
    }
    this.coast = Int32Array.from(coast);
  }

  /** Whether the owner still holds the same stretches of the shore. */
  isUpToDate(map: GameMap): boolean {
    const { tiles } = this.survey;
    const { held, owner } = this;
    for (let i = 0; i < tiles.length; i++) {
      if ((map.ownerID(tiles[i]) === owner) !== (held[i] === 1)) return false;
    }
    return true;
  }

  /** The ring at (x, y), 0 out of the strip. */
  ringAt(x: number, y: number): number {
    const { minX, minY, w, h } = this.survey;
    const lx = x - minX;
    const ly = y - minY;
    if (lx < 0 || ly < 0 || lx >= w || ly >= h) return 0;
    return this.rings[ly * w + lx];
  }

  /** Whether (x, y) lies in the strip, or within `margin` tiles of it. */
  isNear(x: number, y: number, margin: number): boolean {
    if (margin <= 0) return this.ringAt(x, y) !== 0;
    const { minX, minY, w, h } = this.survey;
    if (
      x < minX - margin ||
      y < minY - margin ||
      x >= minX + w + margin ||
      y >= minY + h + margin
    ) {
      return false;
    }
    const reach = (COASTAL_STRIP_WIDTH + margin) ** 2;
    const { coast } = this;
    for (let i = 0; i < coast.length; i += 2) {
      const dx = coast[i] - x;
      const dy = coast[i + 1] - y;
      if (dx * dx + dy * dy <= reach) return true;
    }
    return false;
  }

  /** Whether it defends no shore at all. */
  isEmpty(): boolean {
    return this.coast.length === 0;
  }

  /** Runs `visit` on every tile of shore it defends. */
  forEachShore(visit: (x: number, y: number) => void): void {
    for (let i = 0; i < this.coast.length; i += 2) {
      visit(this.coast[i], this.coast[i + 1]);
    }
  }
}
