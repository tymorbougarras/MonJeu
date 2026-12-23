/**
 * What lies and grows on the bottom of the seas, and what people put over it,
 * for the plan (SeaPlan.ts). Never a sprinkle of tufts: a reef is a barrier
 * along the edge of the deep, a meadow is one meadow, and most of the sea is
 * bare.
 */

import { type Dice, dice, smooth } from "../places/Dice";
import { PX } from "../places/PlaceAtlas";
import { type SeaPicture, seaPicture, seaPictures } from "./SeaAtlas";
import {
  ATOLLS,
  BARRIER_LINES,
  BARRIERS,
  FRINGES,
  GULFWEEDS,
  KELPS,
  MEADOWS,
  mostIn,
  mostOf,
  realmAt,
  SKERRIES,
  type Spot,
  WORKS,
} from "./SeaRegions";
import { Kin, lying, SEA_CELL, type SeaThing, Way } from "./SeaThing";
import { type SeaWaters, STRAIT } from "./SeaWaters";

/** Of a square, a side is this many places for something that lies there. */
const SLOTS = 4;
const SLOT = SEA_CELL / SLOTS;

/** People do put things in an inlet, if it is wider than that, tiles. */
const INLET = 7;

/** Screen pixels a tile from which the small things in between are there. */
export const CLOSE = 6.4;

/** What of it stands on the bottom. */
const UNDER: ReadonlySet<string> = new Set(["oysters", "charfia"]);

/** What the reefs of each realm are mostly made of. */
const REEFS: readonly (readonly string[])[] = [
  ["reef-brain", "reef-brain", "reef-mixed", "reef-stag"],
  ["reef-soft", "reef-soft", "reef-mixed", "reef-table"],
  ["reef-table", "reef-table", "reef-mixed", "reef-brain"],
  ["reef-stag", "reef-stag", "reef-table", "reef-mixed"],
  ["reef-mixed", "reef-mixed", "reef-soft", "reef-table", "reef-stag"],
  ["reef-mixed", "reef-brain", "reef-stag"],
];

/** One square of it being laid. */
export class SeaBeds {
  readonly beds: SeaThing[] = [];
  readonly above: SeaThing[] = [];
  private readonly lon: number;
  private readonly lat: number;
  private readonly box: Spot;
  private readonly realm: number;

  constructor(
    private readonly waters: SeaWaters,
    private readonly cx: number,
    private readonly cy: number,
    private readonly chance: Dice,
  ) {
    this.lon = waters.lon((cx + 0.5) * SEA_CELL);
    this.lat = waters.lat((cy + 0.5) * SEA_CELL);
    this.box = waters.boxOf(cx, cy);
    this.realm = realmAt(this.lon, this.lat);
  }

  lay(): void {
    if (!this.atoll()) {
      this.reef();
      this.patches();
    }
    this.meadow();
    this.kelp();
    this.skerries();
    this.gulfweed();
    this.works();
  }

  /** What fills the gaps for who looks from close: tufts, heads of coral, a
   *  rock, a log. */
  small(): void {
    const { waters, chance } = this;
    for (let k = 0; k < SLOTS * SLOTS; k++) {
      const x = (this.cx + ((k % SLOTS) + chance.next()) / SLOTS) * SEA_CELL;
      const y =
        (this.cy + (Math.floor(k / SLOTS) + chance.next()) / SLOTS) * SEA_CELL;
      const luck = chance.next();
      const off = waters.off(x, y);
      if (off < 2) continue;
      const lon = waters.lon(x);
      const lat = waters.lat(y);
      if (Math.abs(lat) > 58 && off > 3 && luck > 0.93) this.airhole(x, y);
      const shallow = waters.shallow(x, y);
      const good = shallow > 0.3 ? waters.coral(x, y) : 0;
      const how = { gap: 4.6 };
      if (good > 0.2 && luck < 0.3 * good) {
        const kind = luck < 0.13 * good ? "bommie" : "reef-small";
        this.put(kind, x, y, "reef", Kin.Reef, CLOSE, how);
        continue;
      }
      // In drifts, with sand between them.
      const patchy = smooth(x / 19, y / 19, 12);
      const grass = mostOf(MEADOWS, lon, lat);
      const kelp = mostOf(KELPS, lon, lat);
      if (off <= 11 && patchy > 0.46) {
        if (luck < grass * 0.75) {
          this.put("meadow", x, y, "meadow", Kin.Plant, CLOSE, how);
        } else if (luck < kelp * 0.5) {
          this.put("kelp", x, y, "kelp", Kin.Plant, CLOSE, how);
        } else if (luck < 0.34 * shallow && Math.abs(lat) < 58) {
          this.put("meadow3", x, y, "meadow", Kin.Plant, CLOSE, how);
        }
        continue;
      }
      if (off <= 7 && luck < mostOf(SKERRIES, lon, lat) * 0.12) {
        const wet = { spare: 2, gap: 5 };
        this.put("skerry", x, y, "skerry", Kin.Thing, CLOSE, wet);
        continue;
      }
      if (off > 12 && luck < mostOf(GULFWEEDS, lon, lat) * 0.07) {
        this.afloat("gulfweed", x, y, "gulfweed", Kin.Plant);
      } else if (off > 4 && luck > 0.988 && Math.abs(lat) < 62) {
        this.afloat("log", x, y, "driftwood", Kin.Thing);
      }
    }
  }

  /** Where the sea freezes, seals keep a hole open to breathe. */
  private airhole(x: number, y: number): void {
    const luck = this.chance.next();
    const { above } = this;
    const lies = (picture: string, kin: Kin, dy: number) =>
      above.push({
        ...lying(seaPicture(picture), x, y + dy, 0, "seal", kin, 5, luck),
        way: Way.OnIce,
      });
    lies("breathinghole", Kin.Thing, 0);
    if (luck < 0.6) lies("sealhead", Kin.Beast, -0.2);
  }

  /** It drifts there. */
  private afloat(kind: string, x: number, y: number, name: string, kin: Kin) {
    const { chance, realm } = this;
    const picture = chance.pick(seaPictures(kind));
    this.above.push({
      ...lying(picture, x, y, realm, name, kin, CLOSE, chance.next()),
      way: Way.Roams,
      rx: 0.9,
      ry: 0.5,
      pace: 0.09,
      phase: chance.next() * 6.2832,
    });
  }

  /** Puts one of those there if it fits, clear of the others by `gap`. */
  private put(
    kind: string,
    x: number,
    y: number,
    name: string,
    kin: Kin,
    near: number,
    { spare = 1, gap = 0, wide = STRAIT } = {},
  ): boolean {
    const { waters, chance } = this;
    const picture = chance.pick(seaPictures(kind));
    if (!waters.fits(x, y, picture.w, picture.h, spare)) return false;
    if (gap > 0 && this.beds.some((b) => Math.hypot(b.x - x, b.y - y) < gap)) {
      return false;
    }
    if (waters.narrow(x, y, wide)) return false;
    this.beds.push(
      lying(picture, x, y, this.realm, name, kin, near, chance.next()),
    );
    return true;
  }

  /** Somewhere in the square at that distance from the coast, or null. */
  private seek(
    from: number,
    to: number,
    tries = 14,
    spots?: readonly Spot[],
  ): [number, number] | null {
    for (let k = 0; k < tries; k++) {
      const x = (this.cx + this.chance.next()) * SEA_CELL;
      const y = (this.cy + this.chance.next()) * SEA_CELL;
      const off = this.waters.off(x, y);
      if (off < from || off > to) continue;
      if (!spots) return [x, y];
      const { waters } = this;
      if (mostOf(spots, waters.lon(x), waters.lat(y)) > 0.3) return [x, y];
    }
    return null;
  }

  /** A ring now and then, where the sea is made of them. */
  private atoll(): boolean {
    const { cx, cy, chance } = this;
    const share = mostOf(ATOLLS, this.lon, this.lat);
    if (dice(cx, cy, 90) >= share * 0.32) return false;
    const x = (cx + 0.3 + 0.4 * chance.next()) * SEA_CELL;
    const y = (cy + 0.3 + 0.4 * chance.next()) * SEA_CELL;
    return this.put("atoll", x, y, "atoll", Kin.Reef, 2.3, { spare: 2 });
  }

  /** The great barriers where they really run, a few passes through them. */
  private barrier(): void {
    const { waters, chance, cx, cy } = this;
    if (mostIn(BARRIERS, this.box) === 0) return;
    for (const line of BARRIER_LINES) {
      let left = 0;
      for (let k = 1; k < line.length; k++) {
        const [ax, ay] = [
          waters.xOf(line[k - 1][0]),
          waters.yOf(line[k - 1][1]),
        ];
        const [ux, uy] = [
          waters.xOf(line[k][0]) - ax,
          waters.yOf(line[k][1]) - ay,
        ];
        const long = Math.hypot(ux, uy);
        for (; left < long; left += 5.6) {
          const [px, py] = [ax + (ux * left) / long, ay + (uy * left) / long];
          const x = px + (smooth(px / 15, py / 15, 9) - 0.5) * 9;
          const y = py + (smooth(px / 15, py / 15, 10) - 0.5) * 9;
          if (Math.floor(x / SEA_CELL) !== cx) continue;
          if (Math.floor(y / SEA_CELL) !== cy) continue;
          if (smooth(px / 9, py / 9, 8) < 0.27) continue;
          this.put(chance.pick(REEFS[this.realm]), x, y, "reef", Kin.Reef, 2.5);
        }
        left -= long;
      }
    }
  }

  /** One long reef where the bank falls into the deep. */
  private reef(): void {
    const { waters, chance, cx, cy } = this;
    this.barrier();
    if (this.beds.length > 0) return;
    for (let k = 0; k < SLOTS * SLOTS; k++) {
      const x = cx * SEA_CELL + ((k % SLOTS) + 0.5) * SLOT;
      const y = cy * SEA_CELL + (Math.floor(k / SLOTS) + 0.5) * SLOT;
      if (waters.off(x, y) < 0 || waters.coral(x, y) < 0.2) continue;
      // Long stretches of it, then long stretches of none.
      if (smooth(x / 58, y / 58, 5) < 0.56) continue;
      const edge = waters.brink(x, y, SLOT * 0.72);
      if (edge === null) continue;
      const [ex, ey] = edge;
      if (Math.max(Math.abs(ex - x), Math.abs(ey - y)) > SLOT / 2) continue;
      const kind = chance.pick(REEFS[this.realm]);
      const how = { gap: 5.6 };
      if (this.put(kind, ex, ey, "reef", Kin.Reef, 2.5, how)) continue;
      this.put("reef-small", ex, ey, "reef", Kin.Reef, 2.8, how);
    }
    if (this.beds.length > 0) return;
    // Along a desert coast it begins at the beach.
    const share = mostOf(FRINGES, this.lon, this.lat);
    if (dice(cx, cy, 98) >= share * 0.8) return;
    const at = this.seek(3, 5, 30);
    if (at === null) return;
    this.along("reef-small", at, chance.whole(5, 9), 4, "reef", 2.6, [2, 8], {
      kin: Kin.Reef,
      wide: 9,
    });
  }

  /** And a few heads of coral of their own on the bank. */
  private patches(): void {
    const { waters, chance, cx, cy, beds } = this;
    if (beds.length > 1) return;
    const at = this.seek(3, 40, 4);
    if (at === null) return;
    const [x, y] = at;
    const good = waters.coral(x, y) * (waters.shallow(x, y) > 0.3 ? 1 : 0);
    if (dice(cx, cy, 94) >= good * 0.11) return;
    const how = { gap: 3 };
    const kind = chance.pick(REEFS[this.realm]);
    if (!this.put(kind, x, y, "reef", Kin.Reef, 2.5, how)) return;
    const a = chance.next() * 6.2832;
    for (const [turn, kin, d] of [
      [0, "reef-small", 6.4],
      [2.4, "bommie", 5.6],
    ] as const) {
      const px = x + Math.cos(a + turn) * d;
      const py = y + Math.sin(a + turn) * d * 0.8;
      this.put(kin, px, py, "reef", Kin.Reef, 3, how);
    }
  }

  /** Up to so many places along the coast from there, as it bends. */
  private follow(
    [x, y]: readonly [number, number],
    count: number,
    apart: number,
    [from, to]: readonly [number, number],
  ): [number, number][] {
    const { waters } = this;
    const all: [number, number][] = [[x, y]];
    let side = waters.seaward(x, y, 4) + Math.PI / 2;
    for (let k = 1; k < count; k++) {
      const [px, py] = all[k - 1];
      const off = waters.off(px, py);
      let best: number | null = null;
      let least = Infinity;
      for (let t = -3; t <= 3; t++) {
        const a = side + t * 0.36;
        const o = waters.off(
          px + Math.cos(a) * apart,
          py + Math.sin(a) * apart,
        );
        if (o < from || o > to) continue;
        const cost = Math.abs(o - off) + Math.abs(t) * 0.5;
        if (cost >= least) continue;
        least = cost;
        best = a;
      }
      if (best === null) break;
      side = best;
      all.push([px + Math.cos(side) * apart, py + Math.sin(side) * apart]);
    }
    return all;
  }

  /** Pictures side by side along the coast from there: one patch. */
  private along(
    kind: string,
    at: readonly [number, number],
    count: number,
    apart: number,
    name: string,
    near: number,
    range: readonly [number, number],
    { kin = Kin.Plant, wide = STRAIT } = {},
  ): void {
    for (const [x, y] of this.follow(at, count, apart, range)) {
      // Not in a row like buttons.
      const px = x + (this.chance.next() - 0.5) * apart * 0.4;
      const py = y + (this.chance.next() - 0.5) * apart * 0.4;
      this.put(kind, px, py, name, kin, near, { gap: apart * 0.6, wide });
    }
  }

  private meadow(): void {
    const { cx, cy, chance } = this;
    const share = mostOf(MEADOWS, this.lon, this.lat);
    if (dice(cx, cy, 95) >= share * 0.42) return;
    const at = this.seek(2, 7);
    if (at === null) return;
    const many = chance.whole(3, 5);
    this.along("meadow", at, many, 4.6, "meadow", 3, [2, 10]);
  }

  /** A belt of kelp along the coast. */
  private kelp(): void {
    const { cx, cy, chance } = this;
    const share = mostOf(KELPS, this.lon, this.lat);
    const patchy = smooth(cx * 0.7, cy * 0.7, 6);
    if (patchy < 1 - share * 0.62) return;
    const at = this.seek(2, 6);
    if (at === null) return;
    const many = chance.whole(4, 7);
    this.along("kelp", at, many, 4.2, "kelp", 2.8, [2, 9]);
  }

  private skerries(): void {
    const { cx, cy, chance } = this;
    const share = mostOf(SKERRIES, this.lon, this.lat);
    if (dice(cx, cy, 96) >= share * 0.4) return;
    const at = this.seek(2, 7);
    if (at === null) return;
    const how = { spare: 2, gap: 4 };
    this.put("skerry", ...at, "skerry", Kin.Thing, 2.8, how);
    if (chance.next() < 0.5) return;
    const [x, y] = [at[0] + 5.6, at[1] + 2.4];
    this.put("skerry", x, y, "skerry", Kin.Thing, 2.8, how);
  }

  /** A long line of it, as the wind lays it. */
  private gulfweed(): void {
    const { cx, cy, chance, waters } = this;
    const share = mostOf(GULFWEEDS, this.lon, this.lat);
    if (dice(cx, cy, 97) >= share * 0.075) return;
    const at = this.seek(14, 99, 3);
    if (at === null) return;
    const [x, y] = at;
    const lean = -0.3 + 0.3 * chance.next();
    const bend = chance.next() * 6.28;
    for (let k = -4; k <= 4; k++) {
      // Thick in the middle, torn at its ends.
      if (Math.abs(k) > 2 && chance.next() < 0.3) continue;
      const u = k * 4.4;
      const v = Math.sin(u * 0.16 + bend) * 1.8;
      const px = x + u - v * lean;
      const py = y + v + u * lean;
      if (waters.off(px, py) < 6) continue;
      const picture = chance.pick(seaPictures("gulfweed"));
      this.above.push({
        ...lying(
          picture,
          px,
          py,
          this.realm,
          "gulfweed",
          Kin.Plant,
          2.8,
          chance.next(),
        ),
        way: Way.Roams,
        rx: 0.7,
        ry: 0.4,
        pace: 0.05,
        phase: bend,
      });
    }
  }

  /** What people put there: a line of them against the coast. */
  private works(): void {
    const { cx, cy, chance } = this;
    for (const [i, w] of WORKS.entries()) {
      const share = w.share * mostIn(w.spots, this.box);
      if (dice(cx, cy, 100 + i) >= share) continue;
      const picture = seaPicture(chance.pick(w.pictures));
      const [least, most, apart] = w.row ?? [1, 1, 0];
      const range = [w.off[0], w.off[1] + 2] as const;
      const into = UNDER.has(picture.name) ? this.beds : this.above;
      const before = into.length;
      for (let k = 0; k < 6 && into.length === before; k++) {
        const at = this.seek(w.off[0], w.off[1], 20, w.spots);
        if (at === null) break;
        const count = chance.whole(least, most);
        for (const [x, y] of this.follow(at, count, apart, range)) {
          if (!this.free(x, y, picture)) continue;
          into.push(
            lying(picture, x, y, 0, w.name, Kin.Work, w.near, chance.next()),
          );
        }
      }
      if (into.length > before) return;
    }
  }

  private free(x: number, y: number, { w, h }: SeaPicture): boolean {
    const reach = w / PX / 2;
    return (
      this.waters.fits(x, y, w, h, 1) &&
      !this.waters.narrow(x, y, INLET) &&
      ![...this.beds, ...this.above].some(
        (b) => Math.hypot(b.x - x, b.y - y) < reach + b.picture.w / PX / 2.6,
      )
    );
  }
}
