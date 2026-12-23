/**
 * SeaPlan — what there is in the waters of the map: square by square, always
 * the same for the same place, worked out only where somebody looks from close
 * enough. Nothing of it exists for the game: it is scenery.
 */

import { Dice, dice } from "../places/Dice";
import { PX } from "../places/PlaceAtlas";
import { seaPicture } from "./SeaAtlas";
import { CLOSE, SeaBeds } from "./SeaBeds";
import {
  BIRDS,
  FLYING_FISH,
  KNOWN_WRECKS,
  mostIn,
  mostOf,
  realmAt,
  SPECIES,
  type Species,
  type Spot,
  type Where,
} from "./SeaRegions";
import { layRivers } from "./SeaRivers";
import {
  Kin,
  LEAP,
  lying,
  roundsAt,
  SEA_CELL,
  type SeaCell,
  type SeaThing,
  Way,
} from "./SeaThing";
import { SeaWaters } from "./SeaWaters";

/** So much faster than the real ones: seen from so high they would seem
 *  asleep. */
const LIVELY = 1.4;

/** From this many screen pixels a tile there may be something to see. */
export const SEA_FROM_ZOOM = 2.2;

const NOTHING: SeaCell = { things: [] };

interface Home {
  x: number;
  y: number;
  where: Where;
}

export class SeaPlan {
  readonly waters: SeaWaters;
  private readonly cells = new Map<number, SeaCell>();
  private readonly wide: number;

  constructor(
    mapW: number,
    mapH: number,
    /** The map's own byte for a tile (SeaWaters). */
    terrainAt: (x: number, y: number) => number,
  ) {
    this.wide = Math.ceil(mapW / SEA_CELL);
    this.waters = new SeaWaters(mapW, mapH, terrainAt);
  }

  /** The picture of the Earth's sea floor: `lum`, a byte a pixel. */
  setFloor(lum: Uint8Array, w: number, h: number): void {
    this.waters.setFloor(lum, w, h);
    this.cells.clear();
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
    // Most squares are all land, or far from everything.
    let water = 0;
    const banks: [number, number][] = [];
    for (let y = cy * SEA_CELL; y < (cy + 1) * SEA_CELL; y++) {
      for (let x = cx * SEA_CELL; x < (cx + 1) * SEA_CELL; x++) {
        const off = this.waters.off(x, y);
        if (off < 0) continue;
        water++;
        if (off < 2) banks.push([x, y]);
      }
    }
    if (water === 0) return NOTHING;
    const chance = new Dice(cx * 131 + 7, cy * 197 + 11);
    const life: SeaThing[] = [];
    const sea = new SeaBeds(this.waters, cx, cy, chance);
    // More than a river runs through it.
    if (water > banks.length * 1.5) sea.lay();
    if (banks.length > 0) layRivers(this.waters, banks, chance, sea.above);
    this.settle(cx, cy, chance, sea.beds, life, sea.above);
    if (water > banks.length * 1.5) {
      sea.small();
      this.throng(cx, cy, chance, sea.beds, life, sea.above);
    }
    this.wrecks(cx, cy, sea.beds);
    return { things: [...sea.beds, ...life, ...sea.above] };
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
    const coast =
      this.waters.off((cx + 0.5) * SEA_CELL, (cy + 0.5) * SEA_CELL) < 40;
    // Where some beast is known for being, it is there.
    const box = this.waters.boxOf(cx, cy);
    const known = SPECIES.filter((s) => mostIn(s.spots ?? [], box) > 0.3);
    const meets = Math.max(
      reefs.length > 1 ? 0.4 : coast ? 0.15 : 0.05,
      known.length > 0 ? 0.42 : 0,
    );
    if (dice(cx, cy, 91) < meets) {
      const spots = known.flatMap((s) => s.spots ?? []);
      const at = this.home(cx, cy, chance, reefs, spots);
      if (at !== null) {
        const herd = this.herd(SPECIES, at, chance, life);
        const fishy = herd === "fish" || herd === "tuna" || herd === "bonito";
        // Where there is a school, there are birds.
        if (fishy && chance.next() < 0.45) {
          this.herd(BIRDS, at, chance, above);
        }
      }
    }
    if (dice(cx, cy, 92) < (coast ? 0.11 : 0.04)) {
      const at = this.home(cx, cy, chance, []);
      if (at !== null) this.herd(BIRDS, at, chance, above);
    }
    // Over a reef there is always something small.
    if (reefs.length > 2 && dice(cx, cy, 93) < 0.4) {
      const r = chance.pick(reefs);
      const little = SPECIES.filter((s) => s.name === "reeffish");
      this.herd(little, { x: r.x, y: r.y, where: "reef" }, chance, life);
    }
  }

  /** And those only seen from close by, so that there is always something
   *  that moves. */
  private throng(
    cx: number,
    cy: number,
    chance: Dice,
    beds: readonly SeaThing[],
    life: SeaThing[],
    above: SeaThing[],
  ): void {
    const { waters } = this;
    const off = waters.off((cx + 0.5) * SEA_CELL, (cy + 0.5) * SEA_CELL);
    const coast = off < 40;
    const reefs = beds.filter((b) => b.kin === Kin.Reef);
    const box = waters.boxOf(cx, cy);
    const known = SPECIES.filter((s) => mostIn(s.spots ?? [], box) > 0.3);
    const spots = known.flatMap((s) => s.spots ?? []);
    const settles = (seed: number, share: number, of: readonly Species[]) => {
      if (dice(cx, cy, seed) >= share) return;
      const at = this.home(cx, cy, chance, reefs, spots);
      if (at === null) return;
      const into = of === BIRDS ? above : life;
      // A whale alone is enough, and what makes a place known is rare even
      // there.
      const rare = chance.next() < 0.3;
      const small = of.filter(
        (s) => s.way !== "dives" && (rare || s.from !== undefined),
      );
      this.herd(small, at, chance, into, CLOSE);
    };
    settles(194, coast ? 0.62 : 0.3, SPECIES);
    settles(195, coast ? 0.36 : 0.1, SPECIES);
    settles(196, coast ? 0.3 : 0.1, BIRDS);
    settles(197, coast ? 0.12 : 0.24, FLYING_FISH);
  }

  private home(
    cx: number,
    cy: number,
    chance: Dice,
    reefs: readonly SeaThing[],
    spots: readonly Spot[] = [],
  ): Home | null {
    if (reefs.length > 1 && chance.next() < 0.7) {
      const r = chance.pick(reefs);
      return { x: r.x, y: r.y, where: "reef" };
    }
    for (let k = 0; k < 14; k++) {
      const x = (cx + chance.next()) * SEA_CELL;
      const y = (cy + chance.next()) * SEA_CELL;
      const off = this.waters.off(x, y);
      if (off < 2) continue;
      if (this.waters.fresh(x, y)) return { x, y, where: "fresh" };
      if (this.waters.narrow(x, y)) continue;
      // First of all where the beasts it is known for are.
      const [lon, lat] = [this.waters.lon(x), this.waters.lat(y)];
      if (k < 9 && spots.length > 0 && mostOf(spots, lon, lat) < 0.3) continue;
      const where =
        off < 14 ? "coast" : this.waters.shallow(x, y) > 0.4 ? "shelf" : "open";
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
    /** Not to be seen from farther. */
    close = 0,
  ): string | null {
    const lon = this.waters.lon(x);
    const lat = this.waters.lat(y);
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
    const count = chance.whole(s.herd[0], s.herd[1]);
    const apart = s.apart ?? 0;
    // Schools are longer than they are wide, thick in the middle.
    const rows = Math.max(1, Math.round(Math.sqrt(count * 0.5)));
    // Its rounds never touch the land; birds may cross it.
    const half = s.way === "drifts" ? 0 : ((rows - 1) / 2 + 0.35) * apart;
    const spare = flies ? -2 : Math.max(1 + picture.w / PX / 2, half + 1);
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
    const pace = ((s.pace * LIVELY) / mean) * (chance.next() < 0.5 ? -1 : 1);
    const phase = chance.next() * 6.2832;
    const realm = realmAt(lon, lat);
    const name = s.name;
    const roams = {
      kin: Kin.Beast,
      x,
      y,
      realm,
      near: Math.max(s.near, close),
      rx,
      ry,
      pace,
      name,
    };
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
        if (this.waters.off(px, py) < 5) continue;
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
      if (s.way === "skims") {
        // They come out together, one a little after the other.
        const every = 7 + luck * 5;
        const start = (luck * 5 + chance.next() * 0.9) % every;
        into.push({ ...own, way: Way.Marks, every, start });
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
        const every = 34 + 10 * chance.next();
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
    for (let k = 0; k < 16; k++) {
      const [dx, dy] = roundsAt(rx, ry, luck, (k / 16) * 6.2832);
      const off = this.waters.off(x + dx, y + dy);
      // Off the map there is nothing to fly to.
      if (
        spare < 0 ? y + dy < 4 || y + dy > this.waters.mapH - 4 : off < spare
      ) {
        return false;
      }
    }
    return true;
  }

  private wrecks(cx: number, cy: number, beds: SeaThing[]): void {
    for (const w of KNOWN_WRECKS) {
      const x = this.waters.xOf(w.lon);
      const y = this.waters.yOf(w.lat);
      if (Math.floor(x / SEA_CELL) !== cx || Math.floor(y / SEA_CELL) !== cy) {
        continue;
      }
      const picture = seaPicture(w.picture);
      if (!this.waters.fits(x, y, picture.w, picture.h, 0)) continue;
      beds.push({
        ...lying(picture, x, y, 0, `wreck.${w.name}`, Kin.Thing, 3, 0),
        way: Way.Aged,
        every: picture.frames - 1,
      });
    }
  }
}
