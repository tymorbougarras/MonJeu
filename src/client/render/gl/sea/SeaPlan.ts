/**
 * SeaPlan — what there is in the waters of the map: square by square, always
 * the same for the same place, worked out only where somebody looks from close
 * enough. Nothing of it exists for the game: it is scenery.
 */

import { Dice, dice, smooth } from "../places/Dice";
import { PX } from "../places/PlaceAtlas";
import { type Waters, watersOf, WATERS_SCALE } from "../utils/Waters";
import { type SeaPicture, seaPicture, seaPictures } from "./SeaAtlas";
import {
  ATOLLS,
  BARRIERS,
  BIRDS,
  GULFWEEDS,
  KELPS,
  KNOWN_WRECKS,
  LILIES,
  MEADOWS,
  mostOf,
  realmAt,
  SKERRIES,
  SPECIES,
  type Species,
  type Where,
  within,
  WORKS,
} from "./SeaRegions";

/** Tiles to the side of a square of the plan. */
export const SEA_CELL = 32;
/** From this many screen pixels a tile there may be something to see. */
export const SEA_FROM_ZOOM = 2.2;
/** Of a square, a side is this many places for something that lies there. */
const SLOTS = 4;
const SLOT = SEA_CELL / SLOTS;

/** How a thing moves (sea.vert.glsl). */
export enum Way {
  /** It lies there, */
  Still = 0,
  /** goes round its home, */
  Roams = 1,
  /** and jumps out now and then, */
  Leaps = 2,
  /** or comes up to breathe and goes down again. */
  Dives = 3,
  /** Shows once in a while where its parent then was, */
  Marks = 4,
  /** or with it. */
  Follows = 5,
  /** Over the water, its shadow far below. */
  Flies = 6,
  /** One picture of several, for good. */
  Aged = 7,
  /** Spreads and goes pixel by pixel. */
  Spreads = 8,
  /** Lies on the ice, there only when the sea is frozen. */
  OnIce = 9,
}

/** What a bomb does to it. */
export enum Kin {
  /** Bleaches, then grows back. */
  Reef,
  /** Is torn away, then grows back. */
  Plant,
  /** Flees, then comes back. */
  Beast,
  /** Is destroyed, then put back. */
  Work,
  /** Nothing. */
  Thing,
}

export interface SeaThing {
  readonly picture: SeaPicture;
  readonly kin: Kin;
  /** The middle of it, or of its rounds, tiles. */
  readonly x: number;
  readonly y: number;
  /** Colours: a realm of SeaColors. */
  readonly realm: number;
  readonly near: number;
  readonly way: Way;
  /** Its rounds: half their width and height, tiles; radians a second; where
   *  it starts, radians. */
  readonly rx: number;
  readonly ry: number;
  readonly pace: number;
  readonly phase: number;
  /** How far to the right of the way it keeps, tiles. */
  readonly side: number;
  /** 0..1: the shape of its rounds, shared by a herd. */
  readonly luck: number;
  /** Seconds between two times it does what it does, and when. For what is
   *  `Aged`, which picture. */
  readonly every: number;
  readonly start: number;
  /** What to call it, for the player: a key of `sea` in en.json. */
  readonly name: string;
}

export interface SeaCell {
  /** What lies on the bottom, then what swims, then what floats and flies. */
  readonly things: readonly SeaThing[];
}

const NOTHING: SeaCell = { things: [] };

/** The rounds of a beast: x and y at this angle, for this luck. The same is
 *  in sea.vert.glsl. */
export function roundsAt(
  rx: number,
  ry: number,
  luck: number,
  a: number,
): [number, number] {
  return [
    rx * (Math.cos(a) + 0.34 * Math.cos(2 * a + luck * 6.2832)),
    ry * (Math.sin(a) + 0.34 * Math.sin(2 * a + luck * 11.7)),
  ];
}

/** Great lakes: fresh water as wide as a sea. */
const LAKES = [
  [-87.4, 47.6, 5, 1.4],
  [-87, 43.8, 1.4, 2.6],
  [-82.6, 44.8, 2.2, 1.8],
  [-80.4, 42.6, 3, 1],
  [-77.8, 43.6, 2.2, 0.7],
  [-98, 52.6, 2.4, 2.8],
  [-120.6, 65.8, 4.6, 1.8],
  [-113.8, 61.8, 5, 1.6],
  [-85.4, 11.6, 1, 0.8],
  [-69.4, -15.8, 1.4, 1],
  [33, -1, 2, 2],
  [29.8, -6, 1.2, 3.4],
  [34.5, -12, 1.1, 2.8],
  [14.2, 13.2, 1.4, 1],
  [36.1, 3.6, 0.8, 1.4],
  [31.4, 60.8, 1.8, 1.2],
  [35.4, 61.8, 1.6, 1.2],
  [107.6, 53.4, 4.4, 2.8],
  [75, 46.4, 3.6, 0.8],
  [104.2, 12.9, 1, 0.8],
] as const;

export class SeaPlan {
  private readonly cells = new Map<number, SeaCell>();
  private readonly wide: number;
  private readonly waters: Waters;
  /** The sea floor: the darker the deeper (setFloor). */
  private floor: Uint8Array | null = null;
  private floorW = 1;
  private floorH = 1;

  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
    /** The map's own byte for a tile: bit 7 land, bits 0-4 half of the way to
     *  the coast. */
    private readonly terrainAt: (x: number, y: number) => number,
  ) {
    this.wide = Math.ceil(mapW / SEA_CELL);
    this.waters = watersOf(mapW, mapH);
  }

  /** The picture of the Earth's sea floor: `lum`, a byte a pixel. */
  setFloor(lum: Uint8Array, w: number, h: number): void {
    this.floor = lum;
    this.floorW = w;
    this.floorH = h;
    this.cells.clear();
  }

  lon(x: number): number {
    return (x / this.mapW) * 362.7 - 169.6;
  }
  lat(y: number): number {
    return 90.3 - (y / this.mapH) * 175.5;
  }
  private xOf(lon: number): number {
    return ((lon + 169.6) / 362.7) * this.mapW;
  }
  private yOf(lat: number): number {
    return ((90.3 - lat) / 175.5) * this.mapH;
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
    if (this.floor === null) return Math.max(0, 1 - this.off(x, y) / 24);
    const i = Math.min(
      this.floorW - 1,
      Math.max(0, Math.floor((x / this.mapW) * this.floorW)),
    );
    const j = Math.min(
      this.floorH - 1,
      Math.max(0, Math.floor((y / this.mapH) * this.floorH)),
    );
    const l = this.floor[j * this.floorW + i] / 255;
    return Math.max(0, Math.min(1, (l - 0.33) / 0.12));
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
    for (const l of LAKES) if (within(l, lon, lat) > 0.4) return true;
    if (this.off(x, y) > 2) return false;
    for (const [dx, dy] of [
      [6, 0],
      [-6, 0],
      [0, 6],
      [0, -6],
      [4, 4],
      [-4, 4],
      [4, -4],
      [-4, -4],
    ]) {
      if (this.off(x + dx, y + dy) > 3) return false;
    }
    return true;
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

  /** The square, worked out if need be. */
  at(cx: number, cy: number): SeaCell {
    const key = cy * this.wide + cx;
    let cell = this.cells.get(key);
    if (cell === undefined) {
      // A long game that saw the whole world does not keep it all.
      if (this.cells.size > 6000) this.cells.clear();
      cell = this.make(cx, cy);
      this.cells.set(key, cell);
    }
    return cell;
  }

  known(cx: number, cy: number): SeaCell | undefined {
    return this.cells.get(cy * this.wide + cx);
  }

  private make(cx: number, cy: number): SeaCell {
    // Nine looks: most squares are all land, or far from everything.
    let water = 0;
    for (let k = 0; k < 9; k++) {
      const x = (cx + ((k % 3) + 0.5) / 3) * SEA_CELL;
      const y = (cy + (Math.floor(k / 3) + 0.5) / 3) * SEA_CELL;
      if (this.off(x, y) >= 0) water++;
    }
    if (water === 0) return NOTHING;
    const chance = new Dice(cx * 131 + 7, cy * 197 + 11);
    const beds: SeaThing[] = [];
    const life: SeaThing[] = [];
    const above: SeaThing[] = [];
    this.lay(cx, cy, chance, beds, above);
    this.settle(cx, cy, chance, beds, life, above);
    this.wrecks(cx, cy, beds);
    return { things: [...beds, ...life, ...above] };
  }

  /** What lies and grows. */
  private lay(
    cx: number,
    cy: number,
    chance: Dice,
    beds: SeaThing[],
    above: SeaThing[],
  ): void {
    const lon = this.lon((cx + 0.5) * SEA_CELL);
    const lat = this.lat((cy + 0.5) * SEA_CELL);
    const realm = realmAt(lon, lat);
    const meadow = mostOf(MEADOWS, lon, lat);
    const kelp = mostOf(KELPS, lon, lat);
    const rocks = mostOf(SKERRIES, lon, lat);
    const weed = mostOf(GULFWEEDS, lon, lat);
    const barrier = mostOf(BARRIERS, lon, lat);
    const still = (
      kind: string,
      x: number,
      y: number,
      name: string,
      kin: Kin,
      near: number,
      spare = 1,
    ): boolean => {
      const picture = chance.pick(seaPictures(kind));
      if (!this.fits(x, y, picture.w, picture.h, spare)) return false;
      beds.push(lying(picture, x, y, realm, name, kin, near, chance.next()));
      return true;
    };
    // An atoll now and then, where the sea is made of them.
    const ring = mostOf(ATOLLS, lon, lat);
    if (dice(cx, cy, 90) < ring * 0.55) {
      const x = (cx + 0.3 + 0.4 * chance.next()) * SEA_CELL;
      const y = (cy + 0.3 + 0.4 * chance.next()) * SEA_CELL;
      if (still("atoll", x, y, "atoll", Kin.Reef, 2.3, 2)) return;
    }
    for (let k = 0; k < SLOTS * SLOTS; k++) {
      const x =
        cx * SEA_CELL + ((k % SLOTS) + 0.2 + 0.6 * chance.next()) * SLOT;
      const y =
        cy * SEA_CELL +
        (Math.floor(k / SLOTS) + 0.2 + 0.6 * chance.next()) * SLOT;
      const off = this.off(x, y);
      if (off < 1) continue;
      const shallow = this.shallow(x, y);
      // In fields, with nothing between them.
      const patchy = smooth(x / 19, y / 19, 5);
      const luck = chance.next();
      const reef = this.coral(x, y) * Math.min(1, shallow * 1.4);
      if (
        reef > 0.08 &&
        luck < reef * (patchy > 0.47 - barrier * 0.22 ? 0.8 : 0.05)
      ) {
        const kind = chance.pick(REEFS[realm]);
        if (still(kind, x, y, "reef", Kin.Reef, 2.5)) continue;
        if (still("bommie", x, y, "reef", Kin.Reef, 3)) continue;
      }
      if (off <= 12 && luck < meadow * (patchy > 0.36 ? 0.8 : 0.1)) {
        if (still("meadow", x, y, "meadow", Kin.Plant, 3)) continue;
      }
      if (off <= 9 && luck < kelp * (patchy > 0.34 ? 0.95 : 0.3)) {
        if (still("kelp", x, y, "kelp", Kin.Plant, 2.8)) continue;
      }
      if (off >= 2 && off <= 7 && luck < rocks * 0.16) {
        if (still("skerry", x, y, "skerry", Kin.Thing, 2.8, 2)) continue;
      }
      if (off > 12 && luck < weed * (patchy > 0.55 ? 0.34 : 0.03)) {
        // In lines, as the wind lays them.
        const rows = chance.whole(1, 3);
        for (let r = 0; r < rows; r++) {
          const picture = chance.pick(seaPictures("gulfweed"));
          above.push({
            ...lying(
              picture,
              x + r * 4.6 - 4,
              y + r * 1.3,
              realm,
              "gulfweed",
              Kin.Plant,
              2.8,
              chance.next(),
            ),
            way: Way.Roams,
            rx: 1.4,
            ry: 0.8,
            pace: 0.05,
            phase: chance.next() * 6.28,
          });
        }
      }
      this.plants(x, y, off, lon, lat, realm, chance, above);
      this.works(x, y, off, lon, lat, chance, beds, above);
    }
  }

  /** Lilies and their kind, along the banks of lakes and slow rivers. */
  private plants(
    x: number,
    y: number,
    off: number,
    lon: number,
    lat: number,
    realm: number,
    chance: Dice,
    above: SeaThing[],
  ): void {
    if (off > 3 || Math.abs(lat) > 62 || chance.next() > 0.5) return;
    if (!this.fresh(x, y)) return;
    let kind = "lily";
    for (const { of, spots } of LILIES) {
      if (chance.next() < mostOf(spots, lon, lat) * 0.6) kind = of;
    }
    const picture = chance.pick(seaPictures(kind));
    const small = chance.pick(seaPictures("lilybit"));
    const tiny = chance.pick(seaPictures("lilytiny"));
    for (const p of [picture, small, tiny]) {
      if (!this.fits(x, y, p.w, p.h, 0)) continue;
      above.push(lying(p, x, y, realm, kind, Kin.Plant, 3.4, chance.next()));
      return;
    }
  }

  /** What people put there. */
  private works(
    x: number,
    y: number,
    off: number,
    lon: number,
    lat: number,
    chance: Dice,
    beds: SeaThing[],
    above: SeaThing[],
  ): void {
    if (off > 10) return;
    for (const w of WORKS) {
      if (off < w.off[0] || off > w.off[1]) continue;
      if (chance.next() > w.share * mostOf(w.spots, lon, lat)) continue;
      const picture = seaPicture(chance.pick(w.pictures));
      const lean = chance.next() - 0.5;
      const seed = chance.next();
      const fits = ([px, py]: readonly [number, number]) =>
        this.fits(px, py, picture.w, picture.h, Math.min(1, w.off[0]));
      // All its rows, or as many of them as there is room for.
      const [cols, rows, apart] = w.rows ?? [1, 1, 0];
      const at: [number, number][] = [];
      for (let k = 0; k < cols * rows; k++) {
        const u = ((k % cols) - (cols - 1) / 2) * apart;
        const v = (Math.floor(k / cols) - (rows - 1) / 2) * apart;
        at.push([x + u - v * lean, y + v + u * lean]);
      }
      const placed = at.filter(fits);
      if (placed.length === 0) continue;
      const under = picture.name === "oysters" || picture.name === "charfia";
      placed.forEach(([px, py], i) =>
        (under ? beds : above).push(
          lying(
            picture,
            px,
            py,
            0,
            w.name,
            Kin.Work,
            w.near,
            (seed + i * 0.37) % 1,
          ),
        ),
      );
      return;
    }
  }

  /** Beasts and birds. */
  private settle(
    cx: number,
    cy: number,
    chance: Dice,
    beds: readonly SeaThing[],
    life: SeaThing[],
    above: SeaThing[],
  ): void {
    const reefs = beds.filter((b) => b.kin === Kin.Reef);
    // Few of them, far fewer still far from everything.
    const coast = this.off((cx + 0.5) * SEA_CELL, (cy + 0.5) * SEA_CELL) < 40;
    const [lon, lat] = [
      this.lon((cx + 0.5) * SEA_CELL),
      this.lat((cy + 0.5) * SEA_CELL),
    ];
    // Where some beast is known for being, it is there.
    let home = 0;
    for (const s of SPECIES) {
      if (s.spots) home = Math.max(home, mostOf(s.spots, lon, lat));
    }
    const meets = Math.max(
      reefs.length > 1 ? 0.55 : coast ? 0.24 : 0.13,
      home * 0.75,
    );
    if (dice(cx, cy, 91) < meets) {
      const at = this.home(cx, cy, chance, reefs);
      if (at !== null) {
        const herd = this.herd(SPECIES, at, chance, life);
        const fishy = herd === "fish" || herd === "tuna" || herd === "bonito";
        // Where there is a school, there are birds.
        if (fishy && chance.next() < 0.45) {
          this.herd(BIRDS, at, chance, above);
        }
      }
    }
    if (dice(cx, cy, 92) < (coast ? 0.17 : 0.05)) {
      const at = this.home(cx, cy, chance, []);
      if (at !== null) this.herd(BIRDS, at, chance, above);
    }
    // Over a reef there is always something small.
    if (reefs.length > 2 && dice(cx, cy, 93) < 0.7) {
      const r = chance.pick(reefs);
      const little = SPECIES.filter((s) => s.name === "reeffish");
      this.herd(little, { x: r.x, y: r.y, where: "reef" }, chance, life);
    }
  }

  private home(
    cx: number,
    cy: number,
    chance: Dice,
    reefs: readonly SeaThing[],
  ): Home | null {
    if (reefs.length > 1 && chance.next() < 0.7) {
      const r = chance.pick(reefs);
      return { x: r.x, y: r.y, where: "reef" };
    }
    for (let k = 0; k < 5; k++) {
      const x = (cx + chance.next()) * SEA_CELL;
      const y = (cy + chance.next()) * SEA_CELL;
      const off = this.off(x, y);
      if (off < 2) continue;
      if (this.fresh(x, y)) return { x, y, where: "fresh" };
      const where =
        off < 14 ? "coast" : this.shallow(x, y) > 0.4 ? "shelf" : "open";
      return { x, y, where };
    }
    return null;
  }

  /** A herd of one of them around there; which, or null. */
  private herd(
    of: readonly Species[],
    { x, y, where }: Home,
    chance: Dice,
    into: SeaThing[],
  ): string | null {
    const lon = this.lon(x);
    const lat = this.lat(y);
    const shares = of.map((s) => {
      if (!s.where.includes(where)) return 0;
      const band =
        s.from !== undefined && lat > s.from && lat < (s.to ?? 90) ? 1 : 0;
      return s.often * Math.max(band, 3 * mostOf(s.spots ?? [], lon, lat));
    });
    let draw = chance.next() * shares.reduce((a, b) => a + b, 0);
    const i = shares.findIndex((s) => s > 0 && (draw -= s) <= 0);
    if (i < 0) return null;
    const s = of[i];
    const picture = seaPicture(s.name);
    const luck = chance.next();
    const flies = s.way === "flies";
    let rx = s.roam[0] + (s.roam[1] - s.roam[0]) * chance.next();
    let ry = rx * (0.45 + 0.35 * chance.next());
    // Its rounds never touch the land; birds may cross it.
    const spare = flies ? -2 : 1 + picture.w / PX / 2;
    let free = false;
    for (let k = 0; k < 4 && !free; k++) {
      free = this.clear(x, y, rx, ry, luck, spare);
      if (!free) {
        rx *= 0.66;
        ry *= 0.66;
      }
    }
    if (!free) return null;
    const mean = (rx + ry) / 2;
    const pace = (s.pace / mean) * (chance.next() < 0.5 ? -1 : 1);
    const count = chance.whole(s.herd[0], s.herd[1]);
    const phase = chance.next() * 6.2832;
    const apart = s.apart ?? 0;
    const realm = realmAt(lon, lat);
    const name = s.name;
    const roams = {
      kin: Kin.Beast,
      x,
      y,
      realm,
      near: s.near,
      rx,
      ry,
      pace,
      name,
    };
    // Schools are longer than they are wide, thick in the middle.
    const rows = Math.max(1, Math.round(Math.sqrt(count * 0.5)));
    for (let k = 0; k < count; k++) {
      const row = (k % rows) - (rows - 1) / 2;
      const back = Math.floor(k / rows);
      const side = (row + (chance.next() - 0.5) * 0.7) * apart;
      const lag =
        ((back + (chance.next() - 0.5) * 0.7 + Math.abs(row) * 0.35) * apart) /
        mean;
      const own = {
        ...roams,
        picture,
        side: s.way === "drifts" ? 0 : side,
        phase: phase - lag * Math.sign(pace),
        luck,
      };
      if (s.way === "drifts") {
        // Each on its own, scattered.
        const a = chance.next() * 6.2832;
        const d = Math.sqrt(chance.next()) * apart * Math.sqrt(count) * 0.6;
        const [px, py] = [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7];
        if (this.off(px, py) < 5) continue;
        into.push({
          ...own,
          x: px,
          y: py,
          phase: a,
          luck: chance.next(),
          way: Way.Roams,
          every: 0,
          start: 0,
        });
        continue;
      }
      if (s.way === "leaps") {
        const every = 9 + 5 * chance.next();
        const start = chance.next() * every;
        into.push({ ...own, way: Way.Leaps, every, start });
        into.push({
          ...own,
          picture: seaPicture("splash"),
          way: Way.Marks,
          every,
          start: start + LEAP,
        });
        continue;
      }
      if (s.way === "dives") {
        const every = 46 + 12 * chance.next();
        const start = k * 2.4 + 3;
        into.push({ ...own, way: Way.Dives, every, start });
        const spout = seaPicture("spout");
        const [up, down] = [seaPicture(s.back ?? "whaleback"), "fluke"];
        for (let b = 0; b < 3; b++) {
          const when = start + b * 6;
          into.push({
            ...own,
            picture: up,
            way: Way.Follows,
            every,
            start: when,
          });
          into.push({
            ...own,
            picture: spout,
            way: Way.Marks,
            every,
            start: when,
          });
        }
        if (s.tail) {
          into.push({
            ...own,
            picture: seaPicture(down),
            way: Way.Marks,
            every,
            start: start + 18,
          });
          into.push({
            ...own,
            picture: seaPicture("swirl"),
            way: Way.Marks,
            every,
            start: start + 19.4,
          });
        }
        continue;
      }
      into.push({
        ...own,
        way: flies ? Way.Flies : Way.Roams,
        every: 0,
        start: chance.next(),
      });
    }
    return name;
  }

  private clear(
    x: number,
    y: number,
    rx: number,
    ry: number,
    luck: number,
    spare: number,
  ): boolean {
    for (let k = 0; k < 12; k++) {
      const [dx, dy] = roundsAt(rx, ry, luck, (k / 12) * 6.2832);
      const off = this.off(x + dx, y + dy);
      // Off the map there is nothing to fly to.
      if (spare < 0 ? y + dy < 4 || y + dy > this.mapH - 4 : off < spare) {
        return false;
      }
    }
    return true;
  }

  private wrecks(cx: number, cy: number, beds: SeaThing[]): void {
    for (const w of KNOWN_WRECKS) {
      const x = this.xOf(w.lon);
      const y = this.yOf(w.lat);
      if (Math.floor(x / SEA_CELL) !== cx || Math.floor(y / SEA_CELL) !== cy) {
        continue;
      }
      const picture = seaPicture(w.picture);
      if (!this.fits(x, y, picture.w, picture.h, 0)) continue;
      beds.push({
        ...lying(picture, x, y, 0, `wreck.${w.name}`, Kin.Thing, 3, 0),
        way: Way.Aged,
        every: picture.frames - 1,
      });
    }
  }
}

/** Seconds a dolphin is out of the water. */
export const LEAP = 0.9;

interface Home {
  x: number;
  y: number;
  where: Where;
}

/** What the reefs of each realm are mostly made of. */
const REEFS: readonly (readonly string[])[] = [
  ["reef-brain", "reef-brain", "reef-mixed", "reef-stag", "reef-small"],
  ["reef-soft", "reef-soft", "reef-mixed", "reef-table", "reef-small"],
  ["reef-table", "reef-table", "reef-mixed", "reef-small", "bommie"],
  ["reef-stag", "reef-stag", "reef-table", "reef-mixed", "reef-small"],
  ["reef-mixed", "reef-mixed", "reef-soft", "reef-table", "reef-stag"],
  ["reef-mixed", "reef-brain", "reef-small", "bommie", "reef-stag"],
];

function lying(
  picture: SeaPicture,
  x: number,
  y: number,
  realm: number,
  name: string,
  kin: Kin,
  near: number,
  luck: number,
): SeaThing {
  return {
    picture,
    kin,
    // On whole pixels of the drawing.
    x: Math.round(x * PX) / PX,
    y: Math.round(y * PX) / PX,
    realm,
    near,
    way: Way.Still,
    rx: 0,
    ry: 0,
    pace: 0,
    phase: 0,
    side: 0,
    luck,
    every: 0,
    start: 0,
    name,
  };
}
