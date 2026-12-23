/**
 * What the waters of the map are like at a place: how far from the land, how
 * deep, how warm, a river or a strait. For the plan of what lives in them.
 */

import { PX } from "../places/PlaceAtlas";
import { type Waters, watersOf, WATERS_SCALE } from "../utils/Waters";
import { FJORDS, LAKES, mostOf } from "./SeaRegions";
import { SEA_CELL } from "./SeaThing";

/** The eight ways out of a tile, one tile long. */
const AROUND = Array.from({ length: 8 }, (_, k) => {
  const a = (k / 8) * Math.PI * 2;
  return [Math.cos(a), Math.sin(a)] as const;
});

/** Ships pass one another here: a strait at most this wide, tiles. */
export const STRAIT = 17;
export class SeaWaters {
  private readonly waters: Waters;
  /** The sea floor: the darker the deeper (setFloor). */
  private floor: Uint8Array | null = null;
  private floorW = 1;
  private floorH = 1;

  constructor(
    readonly mapW: number,
    readonly mapH: number,
    /** The map's own byte for a tile: bit 7 land, bits 0-4 half of the way to
     *  the coast, or how high the land is. */
    private readonly terrainAt: (x: number, y: number) => number,
  ) {
    this.waters = watersOf(mapW, mapH);
  }

  /** The picture of the Earth's sea floor: `lum`, a byte a pixel. */
  setFloor(lum: Uint8Array, w: number, h: number): void {
    this.floor = lum;
    this.floorW = w;
    this.floorH = h;
  }

  lon(x: number): number {
    return (x / this.mapW) * 362.7 - 169.6;
  }
  lat(y: number): number {
    return 90.3 - (y / this.mapH) * 175.5;
  }
  xOf(lon: number): number {
    return ((lon + 169.6) / 362.7) * this.mapW;
  }
  yOf(lat: number): number {
    return ((90.3 - lat) / 175.5) * this.mapH;
  }

  /** A square of the plan: west, east, south, north. */
  boxOf(cx: number, cy: number): readonly [number, number, number, number] {
    return [
      this.lon(cx * SEA_CELL),
      this.lon((cx + 1) * SEA_CELL),
      this.lat((cy + 1) * SEA_CELL),
      this.lat(cy * SEA_CELL),
    ];
  }

  /** Tiles from the coast, 62 at most; -1 on land and beyond the map. */
  off(x: number, y: number): number {
    const i = Math.floor(x);
    const j = Math.floor(y);
    if (i < 0 || j < 0 || i >= this.mapW || j >= this.mapH) return -1;
    const b = this.terrainAt(i, j);
    return b & 128 ? -1 : (b & 31) * 2;
  }

  /** How shallow the sea is there: 0 the abyss, 1 a bank. */
  shallow(x: number, y: number): number {
    return Math.max(0, Math.min(1, this.rise(x, y)));
  }

  /** The same, going on past the abyss and the banks. */
  private rise(x: number, y: number): number {
    const { floor, floorW: w, floorH: h } = this;
    if (floor === null) return 1 - this.off(x, y) / 24;
    const u = (x / this.mapW) * w - 0.5;
    const v = (y / this.mapH) * h - 0.5;
    const i = Math.max(0, Math.min(w - 2, Math.floor(u)));
    const j = Math.max(0, Math.min(h - 2, Math.floor(v)));
    const a = Math.max(0, Math.min(1, u - i));
    const b = Math.max(0, Math.min(1, v - j));
    const at = j * w + i;
    const l =
      (floor[at] * (1 - a) + floor[at + 1] * a) * (1 - b) +
      (floor[at + w] * (1 - a) + floor[at + w + 1] * a) * b;
    return (l / 255 - 0.33) / 0.12;
  }

  /** The nearest place where a bank falls into the deep, `reach` tiles away
   *  at most, or null. */
  brink(x: number, y: number, reach: number): [number, number] | null {
    let [px, py] = [x, y];
    for (let k = 0; k < 3; k++) {
      const over = this.rise(px, py) - 0.5;
      const gx = (this.rise(px + 4, py) - this.rise(px - 4, py)) / 8;
      const gy = (this.rise(px, py + 4) - this.rise(px, py - 4)) / 8;
      const steep = gx * gx + gy * gy;
      // A bank that goes down gently has no edge.
      if (steep < 0.0003) return null;
      px -= (over * gx) / steep;
      py -= (over * gy) / steep;
      if (Math.hypot(px - x, py - y) > reach) return null;
    }
    return [px, py];
  }

  /** One of the colours of the water (Waters.ts), 0..1. */
  private tint(x: number, y: number, channel: number): number {
    const { w, h, data } = this.waters;
    const i = Math.min(w - 1, Math.max(0, Math.floor(x / WATERS_SCALE)));
    const j = Math.min(h - 1, Math.max(0, Math.floor(y / WATERS_SCALE)));
    return data[(j * w + i) * 4 + channel] / 255;
  }

  /** How good the water is for corals, 0..1. */
  coral(x: number, y: number): number {
    const lat = this.lat(y);
    const lon = this.lon(x);
    const bermuda = lon > -67 && lon < -62 && lat > 0 && lat < 34;
    if (Math.abs(lat) > (lon > -7 && lon < 33 ? 29.9 : 31) && !bermuda)
      return 0;
    return Math.max(0, Math.min(1, (this.tint(x, y, 0) - 0.42) / 0.45));
  }

  /** A river, or a lake. */
  fresh(x: number, y: number): boolean {
    const lon = this.lon(x);
    const lat = this.lat(y);
    if (mostOf(LAKES, lon, lat) > 0.4) return true;
    if (this.off(x, y) > 2 || mostOf(FJORDS, lon, lat) > 0) return false;
    for (const [dx, dy] of AROUND) {
      if (this.off(x + dx * 6, y + dy * 6) > 3) return false;
      if (this.off(x + dx * 11, y + dy * 11) > 5) return false;
    }
    return true;
  }

  /** Between two shores of a strait or a bay: ships pass there. */
  narrow(x: number, y: number, wide = STRAIT): boolean {
    if (this.off(x, y) > wide / 2) return false;
    const far = AROUND.map(([dx, dy]) => {
      for (let d = 1; d < wide; d++) {
        if (this.off(x + dx * d, y + dy * d) < 0) return d;
      }
      return Infinity;
    });
    for (let k = 0; k < 4; k++) if (far[k] + far[k + 4] <= wide) return true;
    return false;
  }

  /** Which way the open sea is, radians. */
  seaward(x: number, y: number, reach = 8): number {
    let [sx, sy] = [0, 0];
    for (const [dx, dy] of AROUND) {
      const off = this.off(x + dx * reach, y + dy * reach);
      sx += dx * off;
      sy += dy * off;
    }
    return Math.atan2(sy, sx);
  }

  /** How high the land is around there, 0..31; 0 without any. */
  hills(x: number, y: number): number {
    let [sum, count] = [0, 0];
    for (const [dx, dy] of AROUND) {
      const i = Math.floor(x + dx * 3);
      const j = Math.floor(y + dy * 3);
      if (i < 0 || j < 0 || i >= this.mapW || j >= this.mapH) continue;
      const b = this.terrainAt(i, j);
      if (!(b & 128)) continue;
      sum += b & 31;
      count++;
    }
    return count > 0 ? sum / count : 0;
  }

  /** Whether something of that size fits there, `spare` tiles off the land. */
  fits(x: number, y: number, w: number, h: number, spare: number): boolean {
    const a = w / PX / 2;
    const b = h / PX / 2;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const k = i !== 0 && j !== 0 ? 0.76 : 1;
        if (this.off(x + i * a * k, y + j * b * k) < spare) return false;
      }
    }
    return true;
  }
}
