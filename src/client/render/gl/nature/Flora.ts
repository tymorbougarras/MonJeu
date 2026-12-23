/**
 * Flora — which plant stands on each plot of the Earth, tree by tree. What
 * would grow there never changes: the land it is in (Biomes.ts), how thick its
 * woods are, and chance. What stands there now depends on what people and war
 * did to it: a building, a street or a rail takes the ground, a bomb burns a
 * wood and throws its trees down, a front breaks them one by one; then stumps,
 * willowherb, young trees, and an old wood again after twenty minutes.
 *
 * It is worked out a chunk at a time, for what is in view first, and again
 * only where something changed. Drawing only: no rule of the game reads it.
 */

import { dice, smooth } from "../places/Dice";
import { PX } from "../places/PlaceAtlas";
import type { Claims, Land, Rect } from "../places/Plan";
import type { Ravages } from "../places/Ravages";
import { BIOMES, type Mix } from "./Biomes";
import { type Burn, Harms } from "./Harms";
import { CHUNK_H, CHUNK_W, footOf, PLOTS } from "./Lattice";
import {
  type Plant,
  type PlantName,
  pictureOf,
  plant,
  plantOf,
  Years,
} from "./NatureAtlas";

/** nature-world.png: land, woods, lone plants, 255; and the lands' names. */
export interface NatureWorld {
  wide: number;
  tall: number;
  data: Uint8Array | Uint8ClampedArray;
  lands: readonly string[];
}

/** What the plants need of the map. */
export interface Soil {
  readonly land: Pick<Land, "isLand" | "taken">;
  readonly claims: Pick<Claims, "hits">;
  readonly ravages: Pick<Ravages, "quiet" | "wound" | "rest">;
}

interface Chosen {
  plant: Plant;
  years: Years;
  /** Its own luck, 0..1: which picture, and who dies first. */
  luck: number;
  /** In a wood, not alone. */
  wood: boolean;
}

type Rolls = readonly (readonly [upTo: number, plant: Plant | null])[];
interface Grown {
  wood: Rolls;
  edge: Rolls;
  open: Rolls;
  shore: Rolls;
  banks: number;
  giants: Rolls;
  lone: Rolls;
}

/** Stones, sand and termites: fire does nothing to them. */
const STONES = new Set<PlantName>([
  "rock",
  "limestone",
  "redrock",
  "basalt",
  "dune",
  "termites",
]);
/** What is gone in one flame and back in some minutes. */
const HERBS = new Set<PlantName>([
  "grass",
  "tallgrass",
  "reeds",
  "papyrus",
  "fern",
  "heather",
  "cushion",
  "flowers",
  "tumble",
  "log",
  "agave",
  "maquis",
  "thorn",
]);

const rolls = (mix: Mix | undefined): Rolls => {
  const all = Object.entries(mix ?? {}) as [PlantName | "", number][];
  const sum = all.reduce((n, [, share]) => n + share, 0);
  let at = 0;
  return all.map(([name, share]) => {
    at += share / sum;
    return [at, name === "" ? null : plant(name)] as const;
  });
};
const GROWN = new Map<string, Grown>(
  Object.entries(BIOMES).map(([name, b]) => [
    name,
    {
      wood: rolls(b.wood),
      edge: rolls(b.edge),
      open: rolls(b.open),
      shore: rolls(b.shore),
      banks: b.banks ?? 0,
      giants: rolls(b.giants),
      lone: rolls(b.lone),
    },
  ]),
);
/** Lands whose woods are more trees than anything else. */
const WOODY = new Set(
  Object.entries(BIOMES)
    .filter(([, { wood }]) => {
      const all = Object.entries(wood) as [PlantName | "", number][];
      const trees = all.filter(
        ([name]) => name !== "" && !HERBS.has(name) && !STONES.has(name),
      );
      const sum = (of: typeof all) => of.reduce((n, [, share]) => n + share, 0);
      return sum(trees) > sum(all) * 0.4;
    })
    .map(([name]) => name),
);
const NOTHING: Grown = GROWN.get("ice")!;

/** Where `woodedAt` is under this, a tenth of the land more is wood each. */
const QUANTILES = [
  0, 0.327, 0.382, 0.425, 0.463, 0.5, 0.537, 0.575, 0.618, 0.673, 1,
];
/** How far around a wood its edge goes, in the same measure. */
const EDGE = 0.04;
/** Plots with a plant at the edge, and at most in the open. */
const AT_EDGE = 0.6;
const ALONE = 0.55;

/** Seconds between two looks at a chunk in view where war was, or fire is; and
 *  the part of that when flames are about to reach it. */
const LOOK = 4;
const SOON = 0.12;
/** Frames in which every quiet chunk in view is asked after once, and between
 *  two that are worked out again: more of them from afar, where one of the many
 *  hardly shows. */
const ROUND = 90;
const REST = [4, 12];
const MANY = 600;
/** Chunks around the view asked after at once. */
const AT_ONCE = 40;
/** Seconds after the last shot before anything grows again, and what it takes
 *  a plant to be grown. */
const TRUCE = 150;
const HEALS = 700;

const NONE = 0;
const DONE = 1;
const STALE = 2;

/** What there is to say of a plant or a piece of land (NatureAt.ts). */
export interface Found {
  plant: Plant;
  /** What it was before war or fire came. */
  was: Plant;
  years: Years;
  /** The age it has when it is left in peace. */
  due: Years;
  wood: boolean;
}

type View = { minX: number; minY: number; maxX: number; maxY: number };
type Chunks = { x0: number; y0: number; x1: number; y1: number };
const within = (v: Chunks, i: number, j: number, by = 0): boolean =>
  i >= v.x0 - by && i <= v.x1 + by && j >= v.y0 - by && j <= v.y1 + by;

export class Flora {
  readonly wide: number;
  readonly tall: number;
  /** Plots across, and down for the small ones; the wide ones lie below. */
  readonly cols: number;
  readonly rows: number;
  /** Rows of both. */
  readonly height: number;
  /** A picture's number + 1, or 0 where nothing stands. */
  readonly plots: Uint16Array;
  readonly harms: Harms;
  /** Something stands in it. */
  readonly full: Uint8Array;
  /** Something burns in it; and in how many of them. */
  readonly hot: Uint8Array;
  fires = 0;
  private readonly state: Uint8Array;
  /** Not looked at again before then, seconds of the game. */
  private readonly due: Float32Array;
  /** Plots whose ground somebody took, and when it was given back (-1: not
   *  yet), seconds of the game. */
  private readonly lost = new Map<number, number>();
  private readonly grown: readonly Grown[];
  /** Seconds of the game. */
  private clock = 0;
  private turn = 0;
  /** Counts what `full` went through, of what is in view. */
  version = 0;

  constructor(
    private readonly soil: Soil,
    private readonly world: NatureWorld,
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.wide = Math.ceil(mapW / CHUNK_W);
    this.tall = Math.ceil(mapH / CHUNK_H);
    this.cols = this.wide * PLOTS[0];
    this.rows = this.tall * PLOTS[0];
    this.height = this.rows + this.tall * PLOTS[1];
    this.plots = new Uint16Array(this.cols * this.height);
    this.full = new Uint8Array(this.wide * this.tall);
    this.hot = new Uint8Array(this.wide * this.tall);
    this.state = new Uint8Array(this.wide * this.tall);
    this.due = new Float32Array(this.wide * this.tall);
    this.harms = new Harms(mapW, mapH, (x, y, w, h) =>
      this.changed({ x: x * PX, y: y * PX, w: w * PX, h: h * PX }),
    );
    this.grown = world.lands.map((name) => GROWN.get(name) ?? NOTHING);
  }

  /** The game goes on; seconds of it. */
  tick(clock: number): void {
    // Begun again, or gone back in a replay.
    if (clock < this.clock - 1) {
      this.harms.clear();
      this.lost.clear();
      this.state.fill(NONE);
      this.seen = "";
      this.soon.clear();
      this.swept = clock;
    }
    this.clock = clock;
    if (clock > this.swept + 60) {
      this.swept = clock;
      this.harms.sweep(clock);
    }
    if (this.scars === null) return;
    const { ravages } = this.soil;
    this.harms.restore(this.scars, clock, (x, y) =>
      ravages.wound(x, y) > 0 ? ravages.rest(x, y) : Infinity,
    );
    this.scars = null;
  }

  get now(): number {
    return this.clock;
  }

  /** What bombs had burnt before the game was taken up again. */
  restore(mask: Uint8Array): void {
    // Not before the game says what time it is.
    this.scars = mask;
  }
  private scars: Uint8Array | null = null;
  private swept = 0;
  /** The chunks in view, "" until all of them are known; those around it. */
  private seen = "";
  private around = "";
  private view: Chunks = { x0: 0, y0: 0, x1: -1, y1: -1 };
  /** Chunks in view that somebody touched, and those where fire is. */
  private readonly stale = new Set<number>();
  private readonly soon = new Set<number>();
  private round = 0;
  private frame = 0;

  /** Something was built or taken down there (atlas pixels). */
  changed({ x, y, w, h }: Rect): void {
    // Trees reach up over what is north of them.
    const x1 = this.column((x + w) / PX + 2);
    const y1 = this.row((y + h) / PX + 3);
    for (let j = this.row(y / PX - 1); j <= y1; j++) {
      for (let i = this.column(x / PX - 2); i <= x1; i++) {
        const key = j * this.wide + i;
        if (this.state[key] !== DONE) continue;
        this.state[key] = STALE;
        if (within(this.view, i, j)) this.stale.add(key);
      }
    }
  }

  private column(x: number): number {
    return Math.min(this.wide - 1, Math.max(0, Math.floor(x / CHUNK_W)));
  }
  private row(y: number): number {
    return Math.min(this.tall - 1, Math.max(0, Math.floor(y / CHUNK_H)));
  }

  /**
   * Works out what is in view (tiles), until `until` (performance.now()); the
   * chunks that are not the same any more. Once all of it is known a frame
   * costs next to nothing: what was built or hit is seen at once, fire by its
   * own clock, and the old wounds of the land one after the other.
   */
  work(view: View, until: number): number[] {
    const out: number[] = [];
    const v = this.chunksIn(view);
    const late = () => performance.now() > until;
    const look = (key: number): boolean => {
      const i = key % this.wide;
      if (this.fill(i, (key - i) / this.wide)) out.push(key);
      return late();
    };
    const here = `${v.x0} ${v.y0} ${v.x1} ${v.y1}`;
    if (here !== this.seen || until === Infinity) {
      this.seen = "";
      this.view = v;
      for (let j = v.y0; j <= v.y1; j++) {
        for (let i = v.x0; i <= v.x1; i++) {
          const key = j * this.wide + i;
          const known = this.state[key] === DONE;
          if (known && (until < Infinity || !this.isDue(key))) continue;
          if (look(key)) return out;
        }
      }
      this.stale.clear();
      this.seen = here;
      this.round = 0;
    }
    for (const set of [this.stale, this.soon]) {
      for (const key of set) {
        if (!within(v, key % this.wide, Math.floor(key / this.wide))) {
          set.delete(key);
        } else if (set === this.stale || this.due[key] <= this.clock) {
          set.delete(key);
          if (look(key)) return out;
        }
      }
    }
    // The old wounds: a few are asked after, and one is looked at at most.
    this.frame++;
    const [w, h] = [v.x1 - v.x0 + 1, v.y1 - v.y0 + 1];
    for (let n = Math.ceil((w * h) / ROUND); n > 0; n--) {
      const k = this.round % (w * h);
      const key = (v.y0 + Math.floor(k / w)) * this.wide + v.x0 + (k % w);
      if (this.isDue(key)) {
        if (this.frame % REST[w * h > MANY ? 1 : 0] !== 0) break;
        this.round++;
        look(key);
        break;
      }
      this.round++;
    }
    return out;
  }

  /** What lies around the view, for when it moves there: a chunk now and
   *  then, until all of it is known. */
  ahead(view: View): number[] {
    const { x0, y0, x1, y1 } = this.chunksIn(view);
    const here = `${x0} ${y0} ${x1} ${y1}`;
    if (here !== this.around) {
      this.around = here;
      this.turn = 0;
    }
    const w = x1 - x0 + 1;
    const all = w * (y1 - y0 + 1);
    for (let n = 0; n < AT_ONCE && this.turn < all; n++, this.turn++) {
      const [i, j] = [x0 + (this.turn % w), y0 + Math.floor(this.turn / w)];
      const key = j * this.wide + i;
      if (this.state[key] !== NONE) continue;
      this.turn++;
      return this.fill(i, j) ? [key] : [];
    }
    return [];
  }

  private chunksIn({ minX, minY, maxX, maxY }: View): Chunks {
    return {
      x0: this.column(minX),
      x1: this.column(maxX),
      y0: this.row(minY),
      y1: this.row(maxY + 3),
    };
  }

  /** War is there, or was and it heals. */
  private isDue(key: number): boolean {
    if (this.due[key] > this.clock) return false;
    if (this.due[key] > 0) return true;
    const x = (key % this.wide) * CHUNK_W;
    const y = Math.floor(key / this.wide) * CHUNK_H;
    const { ravages } = this.soil;
    return !ravages.quiet(x - 4, y - 4, x + CHUNK_W + 3, y + CHUNK_H + 3);
  }

  /** Something of it, or of the chunks its neighbours' crowns reach into. */
  shows(i: number, j: number): boolean {
    for (let y = Math.max(0, j - 1); y <= Math.min(this.tall - 1, j + 1); y++) {
      for (
        let x = Math.max(0, i - 1);
        x <= Math.min(this.wide - 1, i + 1);
        x++
      ) {
        if (this.full[y * this.wide + x] !== 0) return true;
      }
    }
    return false;
  }

  // ----------------------------------------------------------- what stands now

  /** Works a chunk out; whether anything in it is not what it was. */
  private fill(ci: number, cj: number): boolean {
    const { soil, wide, cols, plots, clock } = this;
    const { land, claims, ravages } = soil;
    const key = cj * wide + ci;
    const [tx, ty] = [ci * CHUNK_W, cj * CHUNK_H];
    this.state[key] = DONE;
    // Whoever holds ground there. Crowns reach 2 tiles up from their foot.
    const area = {
      x: tx * PX - 12,
      y: ty * PX - 26,
      w: CHUNK_W * PX + 24,
      h: CHUNK_H * PX + 28,
    };
    const held = claims.hits(area);
    const calm =
      this.harms.empty &&
      ravages.quiet(tx - 4, ty - 4, tx + CHUNK_W + 3, ty + CHUNK_H + 3);
    let same = true;
    let some = false;
    this.next = Infinity;
    this.fires -= this.hot[key];
    this.hot[key] = 0;
    this.filling = key;
    for (const w of [0, 1] as const) {
      const n = PLOTS[w];
      const down = w === 0 ? 0 : this.rows;
      for (let j = cj * n; j < cj * n + n; j++) {
        for (let i = ci * n; i < ci * n + n; i++) {
          const at = (down + j) * cols + i;
          const [fx, fy] = footOf(i, j, w);
          let show = 0;
          const it = this.chosen(i, j, w, fx, fy, land);
          if (it !== null) {
            if (taken(held, land, fx, fy, w)) this.lost.set(at, -1);
            else show = this.shown(it, at, fx, fy, w, calm, ravages);
          }
          if (show !== 0) some = true;
          if (plots[at] !== show) {
            plots[at] = show;
            same = false;
          }
        }
      }
    }
    this.fires += this.hot[key];
    this.due[key] =
      this.next < Infinity
        ? clock + this.next * LOOK * (0.7 + 0.6 * dice(key, 6))
        : calm
          ? 0
          : clock + LOOK * 3;
    if (this.next < 1) this.soon.add(key);
    if (this.full[key] !== (some ? 1 : 0)) {
      this.full[key] = some ? 1 : 0;
      // Trees reach over the next ones too.
      if (within(this.view, ci, cj, 1)) this.version++;
    }
    return !same;
  }
  /** Under Infinity when a plant of the chunk will not stay as it is; under 1
   *  when that is soon. */
  private next = Infinity;
  private filling = 0;

  /** The picture of a plant whose ground is free, + 1. */
  private shown(
    it: Chosen,
    at: number,
    fx: number,
    fy: number,
    wide: 0 | 1,
    calm: boolean,
    ravages: Soil["ravages"],
  ): number {
    const { clock } = this;
    const back = this.lost.get(at);
    if (back !== undefined) {
      // At the start, the ground was only waiting to be looked at.
      if (back === -1) this.lost.set(at, clock);
      const since = back === -1 ? 0 : clock - back;
      const now = this.growing(it, since);
      if (now !== null) return now;
      this.lost.delete(at);
    }
    if (calm || STONES.has(it.plant.name)) return this.whole(it);
    const x = Math.floor(fx / PX);
    const y = Math.floor(fy / PX);
    const burn = this.harms.at(x, y);
    if (burn !== undefined) {
      const now = this.burnt(it, burn, wide);
      if (now !== null) return now;
    }
    // Off its place by some tiles: the squares war is counted by never show.
    const px = Math.floor(x + (dice(at, 21) - 0.5) * 9);
    const py = Math.floor(y + (dice(at, 22) - 0.5) * 9);
    if (px < 0 || py < 0 || px >= this.mapW || py >= this.mapH) {
      return this.whole(it);
    }
    const harm = ravages.wound(px, py);
    // The first to fall need little; a sixth of them outlive any war.
    const from = 0.06 + dice(at, 23) * 1.12;
    if (harm < from || HERBS.has(it.plant.name)) return this.whole(it);
    const rest = ravages.rest(px, py);
    const heals = TRUCE + (harm - from) * HEALS;
    if (rest < heals) {
      this.next = Math.min(this.next, 1);
      return this.broken(it, at, rest);
    }
    return this.growing(it, rest - heals) ?? this.whole(it);
  }

  private whole(it: Chosen): number {
    return pictureOf(it.plant, it.years, it.luck) + 1;
  }

  /** What shells leave of a tree. */
  private broken(it: Chosen, at: number, rest: number): number {
    const how = dice(at, 24);
    const name: PlantName =
      how < 0.46
        ? "broken"
        : how < 0.7
          ? "felled"
          : how < 0.86
            ? "stump"
            : rest < 240
              ? "crater"
              : "pioneers";
    return pictureOf(plant(name), Years.Grown, it.luck) + 1;
  }

  /** A plant that began again so many seconds ago; null once it is grown. */
  private growing(it: Chosen, since: number): number | null {
    const { luck } = it;
    const t = since * (1.25 - 0.5 * luck);
    if (HERBS.has(it.plant.name)) {
      if (t > 90) return null;
      this.next = Math.min(this.next, 1);
      return t < 45 ? 0 : pictureOf(plant("sprout"), Years.Grown, luck) + 1;
    }
    if (t > 560) return null;
    this.next = Math.min(this.next, 1);
    if (t < 40) return 0;
    if (t < 110) {
      const first: PlantName = luck < 0.5 ? "sprout" : "pioneers";
      return pictureOf(plant(first), Years.Grown, luck) + 1;
    }
    const years = t < 280 ? Years.Sapling : Years.Young;
    return pictureOf(it.plant, Math.min(years, it.years), luck) + 1;
  }

  /** What fire and blasts leave; null when it was spared, or has healed. */
  private burnt(it: Chosen, { at, hard, thrown }: Burn, wide: 0 | 1) {
    const { luck, years } = it;
    // A blast takes them all at once, a fire one after the other.
    const t = this.clock - at - luck * (thrown >= 0 ? 1.2 : 7);
    if (t < 0) {
      this.next = Math.min(this.next, SOON);
      return null;
    }
    const spared = (luck * 7.31) % 1;
    if (spared > hard) return null;
    const show = (name: PlantName, age = Years.Grown, by = luck) =>
      pictureOf(plant(name), age, by) + 1;
    if (HERBS.has(it.plant.name)) {
      if (t > 150) return this.growing(it, (t - 150) * 0.6);
      this.next = Math.min(this.next, 1);
      return hard > 1.2 || luck < 0.5 ? 0 : show("burntstump");
    }
    // Once the ash is cold, everything begins again.
    const cold = 420 + 160 * luck;
    if (t > cold) return this.growing(it, (t - cold) * 0.75);
    this.next = Math.min(this.next, 1);
    if (hard > 1.2) return luck < 0.45 ? 0 : show("burntstump");
    if (t < 20 + 16 * luck) {
      this.next = Math.min(this.next, 0.5);
      this.hot[this.filling] = 1;
      return show("burning", wide === 1 ? Years.Grown : Math.min(2, years));
    }
    // By eighths: which way it was thrown.
    if (thrown >= 0 && spared < 0.72 && t < cold - 90) {
      return show("felled", Years.Grown, (thrown + 0.5) / 8);
    }
    if (t < cold - 150 * luck) return show("snag", Math.min(2, years));
    return show(luck < 0.5 ? "burntstump" : "stump");
  }

  // ------------------------------------------------------- what would grow there

  /** The plant of a plot when nobody and nothing touches it. */
  private chosen(
    i: number,
    j: number,
    wide: 0 | 1,
    fx: number,
    fy: number,
    land: Soil["land"],
  ): Chosen | null {
    const { mapW, mapH, world } = this;
    const x = Math.floor(fx / PX);
    const y = Math.floor(fy / PX);
    if (x >= mapW || y >= mapH || !land.isLand(x, y)) return null;
    // A little off its place: two lands run into one another.
    const wx = ((x + (dice(i, j, 11) - 0.5) * 7) / mapW) * world.wide;
    const wy = ((y + (dice(i, j, 12) - 0.5) * 7) / mapH) * world.tall;
    const cx = Math.min(world.wide - 1, Math.max(0, Math.floor(wx)));
    const cy = Math.min(world.tall - 1, Math.max(0, Math.floor(wy)));
    const cell = (cy * world.wide + cx) * 4;
    const grown = this.grown[world.data[cell]] ?? NOTHING;
    const woods = world.data[cell + 1] / 255;
    const alone = world.data[cell + 2] / 255;
    const luck = dice(i, j, 31 + wide);
    const n = woodedAt(x, y);
    const up = quantile(woods);
    const wood = n < up;
    // Trees of a kind stand together.
    const roll =
      (dice(i, j, 33 + wide) * 0.62 + smooth(x / 12, y / 12, 84) * 1.3) % 1;
    const old = dice(i, j, 35 + wide);
    if (wide === 1) {
      const of = wood ? grown.giants : grown.lone;
      if (of.length === 0) return null;
      const p = picked(of, dice(i, j, 37));
      if (p === null) return null;
      const years = old < 0.06 ? 0 : old < 0.2 ? 1 : old < 0.82 ? 2 : 3;
      return { plant: p, years, luck, wood };
    }
    if (
      grown.banks > 0 &&
      dice(i, j, 38) < grown.banks &&
      // Only what lies on a stretch of the bank, not all along it.
      smooth(x / 7, y / 7, 86) < 0.35 + grown.banks * 0.45 &&
      wetNear(land, x, y)
    ) {
      const p = picked(grown.shore, dice(i, j, 39));
      return p && { plant: p, years: old < 0.3 ? 1 : 2, luck, wood: false };
    }
    if (wood) {
      const p = picked(grown.wood, roll);
      const years = old < 0.07 ? 0 : old < 0.27 ? 1 : old < 0.92 ? 2 : 3;
      return p && { plant: p, years, luck, wood };
    }
    if (n < up + EDGE && woods > 0.02) {
      if (dice(i, j, 40) > AT_EDGE) return null;
      const p = picked(grown.edge, roll);
      const years = old < 0.22 ? 0 : old < 0.6 ? 1 : 2;
      return p && { plant: p, years, luck, wood: false };
    }
    // In the open, by groups with nothing between them.
    const here =
      smooth(x / 8, y / 8, 87) * 0.6 + smooth(x / 23, y / 23, 88) * 0.4;
    if (dice(i, j, 41) > alone * ALONE * Math.max(0.06, (here - 0.5) * 4.2)) {
      return null;
    }
    const p = picked(grown.open, dice(i, j, 42) * 0.6 + roll * 0.4);
    const years = old < 0.1 ? 0 : old < 0.3 ? 1 : 2;
    return p && { plant: p, years, luck, wood: false };
  }

  // ------------------------------------------------------------- what is where

  /** Whether it is in a wood, whatever became of its trees. */
  wooded(x: number, y: number): boolean {
    const { world, mapW, mapH } = this;
    const cx = Math.floor((x / mapW) * world.wide);
    const cy = Math.floor((y / mapH) * world.tall);
    const woods = world.data[(cy * world.wide + cx) * 4 + 1] / 255;
    return woodedAt(x, y) < quantile(woods) - EDGE / 2;
  }

  /** The name of the land (Biomes.ts), "" at sea. */
  landAt(x: number, y: number): string {
    const { world, mapW, mapH } = this;
    if (!this.soil.land.isLand(Math.floor(x), Math.floor(y))) return "";
    const cx = Math.floor((x / mapW) * world.wide);
    const cy = Math.floor((y / mapH) * world.tall);
    return world.lands[world.data[(cy * world.wide + cx) * 4]] ?? "";
  }

  /** Trees stand close together in the woods of that land. */
  woody(land: string): boolean {
    return WOODY.has(land);
  }

  /** How thick the wood is there: 0 none, 1 a deep one. Burnt ones are none. */
  burnable(x: number, y: number): number {
    const chunk = this.row(y) * this.wide + this.column(x);
    // Nobody has looked there yet.
    if (this.state[chunk] === NONE) return this.wooded(x, y) ? 0.8 : 0.1;
    const [i0, j0] = [Math.floor((x * PX) / 9), Math.floor((y * PX) / 8)];
    let trees = 0;
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      for (let i = i0 - 1; i <= i0 + 1; i++) {
        if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) continue;
        const n = this.plots[j * this.cols + i];
        if (n === 0) continue;
        const what = plantOf(n - 1)![0].name;
        if (STONES.has(what) || DEAD.has(what)) continue;
        trees += HERBS.has(what) ? 0.35 : 1;
      }
    }
    return trees / 9;
  }

  /** The plant drawn at that point (tiles, and parts of them), or null. */
  plantAt(x: number, y: number): Found | null {
    const px = x * PX;
    const py = y * PX;
    let best: Found | null = null;
    let front = -Infinity;
    for (const w of [0, 1] as const) {
      const [pw, ph] = w === 0 ? [9, 8] : [27, 24];
      const [half, high] = w === 0 ? [4.5, 12] : [8, 24];
      const down = w === 0 ? 0 : this.rows;
      const rows = w === 0 ? this.rows : this.height - this.rows;
      const j1 = Math.min(rows - 1, Math.floor((py + high) / ph));
      const i1 = Math.min(this.cols - 1, Math.floor((px + half) / pw));
      for (let j = Math.max(0, Math.floor((py - 2) / ph)); j <= j1; j++) {
        for (let i = Math.max(0, Math.floor((px - half) / pw)); i <= i1; i++) {
          const n = this.plots[(down + j) * this.cols + i];
          if (n === 0) continue;
          const [fx, fy] = footOf(i, j, w);
          if (Math.abs(fx - px) > half || fy < py - 2 || fy > py + high) {
            continue;
          }
          if (fy <= front) continue;
          const [is, years] = plantOf(n - 1)!;
          const was = this.chosen(i, j, w, fx, fy, this.soil.land);
          front = fy;
          best = {
            plant: is,
            was: was?.plant ?? is,
            years,
            due: was?.years ?? years,
            wood: was?.wood ?? false,
          };
        }
      }
    }
    return best;
  }
}

/** Pictures of what is no plant any more. */
const DEAD = new Set<PlantName>([
  "burning",
  "snag",
  "stump",
  "burntstump",
  "broken",
  "felled",
  "crater",
]);

function picked(of: Rolls, roll: number): Plant | null {
  for (const [upTo, p] of of) if (roll < upTo) return p;
  return of.length > 0 ? of[of.length - 1][1] : null;
}

/** 0..1, about the middle most often: woods are where it is low. */
export function woodedAt(x: number, y: number): number {
  return (
    smooth(x / 34, y / 34, 81) * 0.5 +
    smooth(x / 12, y / 12, 82) * 0.32 +
    smooth(x / 4.6, y / 4.6, 83) * 0.18
  );
}

/** Under this, `woods` of the land is wood. */
function quantile(woods: number): number {
  const at = Math.min(0.999, Math.max(0, woods)) * 10;
  const k = Math.floor(at);
  return QUANTILES[k] + (QUANTILES[k + 1] - QUANTILES[k]) * (at - k);
}

function wetNear(land: Soil["land"], x: number, y: number): boolean {
  return (
    !land.isLand(x + 1, y) ||
    !land.isLand(x - 1, y) ||
    !land.isLand(x, y + 1) ||
    !land.isLand(x, y - 1) ||
    !land.isLand(x + 2, y) ||
    !land.isLand(x - 2, y) ||
    !land.isLand(x, y + 2)
  );
}

/** Somebody has that ground, or what the crown would hide. */
function taken(
  held: readonly Rect[],
  land: Soil["land"],
  fx: number,
  fy: number,
  wide: 0 | 1,
): boolean {
  const side = wide === 1 ? 9 : 5;
  const crown = wide === 1 ? 23 : 11;
  for (const c of held) {
    if (
      fx > c.x - side &&
      fx < c.x + c.w + side &&
      fy > c.y - 2 &&
      fy < c.y + c.h + crown
    ) {
      return true;
    }
  }
  const x = Math.floor(fx / PX);
  const y = Math.floor(fy / PX);
  const far = wide === 1 ? 3 : 2;
  for (let j = 0; j <= far; j++) {
    for (let i = -1; i <= 1; i++) if (land.taken(x + i, y - j)) return true;
  }
  return false;
}
