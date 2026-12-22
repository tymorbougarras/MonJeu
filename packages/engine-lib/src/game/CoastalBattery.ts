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
/**
 * What a shell takes off a ship's hull (a warship has 1000): it comes through
 * a strait or up a guarded river alive, and dies if it lingers there.
 */
export const COASTAL_BATTERY_DAMAGE = 150;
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

/** The tiles around a shore tile its guns reach: dx, dy, ring, dx, dy... */
const REACH: Int32Array = (() => {
  const out: number[] = [];
  const w = COASTAL_STRIP_WIDTH;
  for (let dy = -w; dy <= w; dy++) {
    for (let dx = -w; dx <= w; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > 0 && d2 <= w * w) out.push(dx, dy, Math.ceil(Math.sqrt(d2)));
    }
  }
  return Int32Array.from(out);
})();

/** The shore around a battery, whoever holds it. */
export interface CoastSurvey {
  /** In growing order. */
  readonly tiles: Int32Array;
  /** The box that holds every strip along that shore. */
  readonly minX: number;
  readonly minY: number;
  readonly w: number;
  readonly h: number;
  /** Which tiles of that box are water (x first). */
  readonly water: Uint8Array;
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
    const none = new Uint8Array(0);
    return {
      tiles: new Int32Array(0),
      minX: cx,
      minY: cy,
      w: 0,
      h: 0,
      water: none,
    };
  }
  const out = COASTAL_STRIP_WIDTH;
  minX = Math.max(0, minX - out);
  minY = Math.max(0, minY - out);
  maxX = Math.min(map.width() - 1, maxX + out);
  maxY = Math.min(map.height() - 1, maxY + out);
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const water = new Uint8Array(w * h);
  for (let ly = 0; ly < h; ly++) {
    for (let lx = 0; lx < w; lx++) {
      if (map.isWater(map.ref(minX + lx, minY + ly))) water[ly * w + lx] = 1;
    }
  }
  return { tiles: Int32Array.from(tiles), minX, minY, w, h, water };
}

/**
 * The water under a battery's guns: the strip along the shore of `survey`
 * that `owner` holds, as it was when the strip was made. Never changes: when
 * a stretch of that shore changes hands (isUpToDate), another one is made.
 */
export class CoastalStrip {
  /** Which tiles of the survey the owner held. */
  private readonly held: Uint8Array;
  /** Where those are: x, y, x, y... */
  private readonly coast: Int32Array;
  private ringsMemo: Uint8Array | null = null;

  constructor(
    map: GameMap,
    readonly survey: CoastSurvey,
    readonly owner: number,
  ) {
    const { tiles } = survey;
    this.held = new Uint8Array(tiles.length);
    let n = 0;
    for (let i = 0; i < tiles.length; i++) {
      if (map.ownerID(tiles[i]) !== owner) continue;
      this.held[i] = 1;
      n++;
    }
    this.coast = new Int32Array(2 * n);
    for (let i = 0, at = 0; i < tiles.length; i++) {
      if (this.held[i] === 0) continue;
      this.coast[at++] = map.x(tiles[i]);
      this.coast[at++] = map.y(tiles[i]);
    }
  }

  /**
   * For each tile of the box (x first), 0 out of the strip, else how far the
   * defended shore is: 1 along it, COASTAL_STRIP_WIDTH at the outer edge.
   * Worked out for the first ship that comes near: on a front, the shore
   * changes hands far more often than ships pass.
   */
  get rings(): Uint8Array {
    return (this.ringsMemo ??= this.drawRings());
  }

  private drawRings(): Uint8Array {
    const { coast } = this;
    const { minX, minY, w, h, water } = this.survey;
    const rings = new Uint8Array(w * h);
    for (let i = 0; i < coast.length; i += 2) {
      const x = coast[i];
      const y = coast[i + 1];
      for (let k = 0; k < REACH.length; k += 3) {
        const lx = x + REACH[k] - minX;
        const ly = y + REACH[k + 1] - minY;
        if (lx < 0 || ly < 0 || lx >= w || ly >= h) continue;
        const at = ly * w + lx;
        const known = rings[at];
        const ring = REACH[k + 2];
        if (water[at] === 1 && (known === 0 || ring < known)) rings[at] = ring;
      }
    }
    return rings;
  }

  /**
   * Whether the owner still holds the same stretches of the shore. With
   * `turned`, the tiles that changed hands since it was last asked, only
   * those are looked at.
   */
  isUpToDate(map: GameMap, turned?: ArrayLike<TileRef>): boolean {
    const { tiles, minX, minY, w, h } = this.survey;
    const { held, owner } = this;
    if (turned === undefined) {
      for (let i = 0; i < tiles.length; i++) {
        if ((map.ownerID(tiles[i]) === owner) !== (held[i] === 1)) return false;
      }
      return true;
    }
    for (let k = 0; k < turned.length; k++) {
      const tile = turned[k];
      const lx = map.x(tile) - minX;
      const ly = map.y(tile) - minY;
      if (lx < 0 || ly < 0 || lx >= w || ly >= h) continue;
      const i = indexIn(tiles, tile);
      if (i < 0) continue;
      if ((map.ownerID(tile) === owner) !== (held[i] === 1)) return false;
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

/** Where `value` is in a growing list, or -1. */
function indexIn(list: Int32Array, value: number): number {
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid] === value) return mid;
    if (list[mid] < value) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}
