/**
 * Beasts — the days of the animals that live on the open land: they eat,
 * drink, wander one after the other, lie down, sleep at night, push each other
 * or run after each other. War drives them away, or kills some; they come
 * back once it is over. Drawing only: the game knows nothing of them, and what
 * grows or is built never has to make room for them. They look for another
 * place.
 *
 * The map is cut in pastures, one small herd to each at most. What an animal
 * does is a scene: from here to there, then something to do until a moment.
 * The shader plays it from the time alone (beasts.vert.glsl); it is only when
 * a scene ends that the next one is thought of, and only in view.
 *
 * Lengths are atlas pixels, PX to a tile, unless they say tiles. Times are
 * seconds of the pass's clock.
 */

import { Laid } from "../seasons/Soil";
import { Dice, dice } from "./Dice";
import {
  FAUNA,
  Home,
  type Looks,
  Play,
  type Species,
  species,
  type SpeciesName,
} from "./Fauna";
import { PX } from "./PlaceAtlas";
import {
  type Claims,
  Ground,
  grown,
  Held,
  type Land,
  type Patch,
  type Rect,
  solid,
} from "./Plan";
import { STYLES } from "./Styles";

/** Side of a pasture, tiles. */
export const PASTURE = 44;
/** Seconds between two looks at what is in view. */
export const LOOK = 0.25;
/** Seconds an animal takes to come out of nothing, or to go. */
export const FADES = 1.4;
/** Seconds it takes to fall. */
export const FALLS = 0.45;
/** How long one that died lies there. */
const LIES = 6;

/** From which zoom on a herd shows. The land is cut in squares of so many
 *  pastures, one herd in each; the smaller squares keep those of the larger
 *  ones. A screen of 1920 x 1080 holds two at most at zoom 5, one at 4. */
const RANKS: readonly (readonly [side: number, zoom: number])[] = [
  [16, 4.2],
  [8, 5.1],
  [4, 6],
  [2, 7],
  [1, 8],
];
/** They keep so far from what people build, tiles. */
const SHY = 12;
/** ...and so far from a border. */
const BORDER = 5;
/** They flee a front that comes this near, tiles; one that nears by itself. */
const FEAR = 13;
/** ...and it can kill them here. */
const REACHED = 3.5;
/** They only live where no front has been this near lately. */
const CALM = 22;
/** How far they run before they are out of sight, tiles. */
const RUNS = [17, 10];
/** Peace lasts this long before they come back, and as long again by chance. */
const PEACE = 55;
/** How long nobody lives where a bomb fell. */
const BURNT = 100;
/** Bombs that far from the edge of their crater still frighten, tiles. */
const HEARD = 9;
/** No room for them: looked at again after this. */
const CROWDED = 6;
/** Herds nobody has seen for so long are forgotten. */
const FORGOTTEN = 150;
/** A herd that has only just come, and finds a village growing there, goes as
 *  it came: nobody walks off as soon as one looks. */
const NEWCOMERS = 12;
/** Below this light they sleep. */
const DUSK = 0.35;
/** Fresh water is looked for this far, tiles. */
const THIRST = 11;
/** What the hunters run after, what they would rather have first. */
const PREY: readonly SpeciesName[] = [
  ...(["gazelle", "hare", "deer", "ibex", "oryx", "monkey"] as const),
  ...(["pig", "goat"] as const),
];
/** Seconds the towns and the woods in view have to be laid out first. */
const SETTLED = 0.8;
/** Where each stands in the herd, in lengths of the animal and in rows: none
 *  hides another. The young one keeps to the first, its mother. */
const PLACES: readonly (readonly [col: number, row: number])[] = [
  [-0.25, 0.1],
  [0.95, -0.75],
  [-0.95, -1.05],
  [0.3, 1.35],
  [-1.1, 1.2],
];
const CALF = [0.75, 0.3] as const;
const ROW = 8;
/** A round can end after so many parts of it. */
export const EIGHTHS = 8;
/** How far the herd wanders from the middle of its home. */
const ROOM = [14, 6];
/** Tiles between those who hunt and those who graze. */
const APART = 30;
/** Between two of them: that much of a body along, or that many pixels up. */
const CLEAR = 2 / 3;
const TALL = 8;
/** Ways to play that are tried out to find one where nobody runs through
 *  another. */
const TRIES = 10;
/** What they can live around, atlas pixels: a bush, a rock, a few trees. */
const BUSH = 4 * PX * 3 * PX;
/** Places looked at in one go for a herd, and goes before it is put off. */
const PLACES_TRIED = 6;
const TURNS = 4;
/** A herd not looked after for so long may have lost its place. */
const UNSEEN = 2;
/** How often the ground they live on is looked at again. */
const GROUND_EVERY = 1.5;
/** No nearer than this to a fire, or its ashes, tiles. */
const SINGED = 6;
/** So many bombs are remembered. */
const BLOWS = 80;
/** Herds put up in one look at most: each one searches the land. */
const SETTLERS = 4;

/** What it does once it is there. The numbers are beasts.vert.glsl's. */
export const enum Act {
  Stand = 0,
  Graze = 1,
  Drink = 2,
  Lie = 3,
  Sleep = 4,
  Push = 5,
  /** Runs round and round, and ends where it began. */
  Loop = 6,
  Fall = 7,
}

export interface Beast {
  species: Species;
  young: boolean;
  /** Row of its coat. */
  coat: number;
  seed: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** When it sets off, and how fast; it runs, or it walks. */
  start: number;
  pace: number;
  runs: boolean;
  /** What it does there, between these moments. */
  act: Act;
  begin: number;
  until: number;
  /** Looks left, once there. */
  left: boolean;
  /** Half the width of its rounds, less than zero the other way round, their
   *  depth, and how many. */
  rx: number;
  ry: number;
  turns: number;
  born: number;
  /** When it begins to fade, 0 while it lives here. */
  gone: number;
}

/** Where a herd lives. */
interface Spot {
  x: number;
  y: number;
  /** Half its size. */
  rx: number;
  ry: number;
  /** Where to stand to drink. */
  banks: Bank[];
}
interface Bank {
  x: number;
  y: number;
  left: boolean;
}

const enum Mood {
  Graze = 0,
  Stroll = 1,
  Rest = 2,
  Drink = 3,
  Play = 4,
  Sleep = 5,
}

export interface Herd {
  key: number;
  species: Species;
  beasts: Beast[];
  spot: Spot;
  /** The zoom from which it shows. */
  least: number;
  mood: Mood;
  /** When that is over. */
  till: number;
  /** Nobody else sets off before then: one moves at a time. */
  free: number;
  /** Where its middle is. */
  x: number;
  y: number;
  /** Fled: nobody of it is left in a moment. */
  away: boolean;
  /** ...because it had just come where there was no room after all. */
  astray: boolean;
  since: number;
  /** When its ground was last looked at. */
  looked: number;
  /** The way it fled, radians. */
  way: number;
  roll: Dice;
}

interface Pasture {
  key: number;
  herd: Herd | null;
  /** Nobody ever lives there. */
  empty: boolean;
  /** Not looked at before then. */
  due: number;
  seen: number;
  /** When its herd was last looked after. */
  lived: number;
  /** From which zoom on its herd shows. */
  least: number;
  tries: number;
  /** Who fled from there and will come back. */
  back: { species: Species; n: number; way: number; spot: Spot } | null;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** What Beasts asks about the world, tiles. */
export interface Countryside {
  readonly land: Land;
  readonly claims: Claims;
  /** Trees stand close together there: nobody would see a beast. */
  wooded(x: number, y: number): boolean;
  /** 1 by day, 0 by night. */
  lightAt(x: number, y: number): number;
  /** What the season has laid there, tiles: a flood, a fire, a dry river. */
  laid?(x: number, y: number): Laid;
}
interface Point {
  readonly x: number;
  readonly y: number;
}
interface Blow extends Point {
  /** Its crater, tiles; 0 for what only frightens. */
  r: number;
  heard: number;
  at: number;
  felt: boolean;
}

/** Whether that pasture is the one of its square of `side` that has a herd
 *  when only one has. */
function chosen(side: number, x: number, y: number): boolean {
  if (side === 1) return true;
  const half = side / 2;
  const col = Math.floor(x / half);
  const row = Math.floor(y / half);
  // In the large squares always the same corner: two of them never meet.
  const one =
    side > 4
      ? 0
      : Math.floor(dice((row >> 1) * 4096 + (col >> 1), 302, side) * 4);
  return (row & 1) * 2 + (col & 1) === one && chosen(half, x, y);
}

/** What one of them does, in a word. */
export type Doing =
  | "eat"
  | "drink"
  | "walk"
  | "play"
  | "rest"
  | "flee"
  | "dead";
/** One of them, for whoever points at it. */
export interface Sighting {
  /** Its species' name. */
  kind: string;
  does: Doing;
  /** How many of its kind are there. */
  n: number;
  /** The middle of its body, tiles. */
  x: number;
  y: number;
}

/** Pixels of its walk from one picture to the next. */
export const stepOf = ({ hops }: Species) => (hops === 0 ? 1 : hops / 4);

/** Where an animal is at that moment: the shader's sum. */
export function whereIs(b: Beast, t: number): { x: number; y: number } {
  const dx = b.toX - b.fromX;
  const dy = b.toY - b.fromY;
  const far = Math.hypot(dx, dy);
  let gone = Math.max(0, t - b.start) * b.pace;
  const { hops } = b.species;
  if (hops > 0 && !b.runs && gone < far) {
    // Up and down again, then it gathers itself.
    const jump = gone / hops;
    const part = Math.min(1, (jump % 1) / 0.75);
    gone = Math.min(far, (Math.floor(jump) + part) * hops);
  }
  if (gone < far) {
    return { x: b.fromX + (dx * gone) / far, y: b.fromY + (dy * gone) / far };
  }
  if (b.act !== Act.Loop || t <= b.begin) return { x: b.toX, y: b.toY };
  const part = Math.min(1, (t - b.begin) / (b.until - b.begin));
  const a = 2 * Math.PI * b.turns * part;
  return {
    x: b.toX + b.rx * Math.sin(a),
    y: b.toY + b.ry * (1 - Math.cos(a)),
  };
}

const DOES: Readonly<Record<Act, Doing>> = {
  [Act.Stand]: "rest",
  [Act.Graze]: "eat",
  [Act.Drink]: "drink",
  [Act.Lie]: "rest",
  [Act.Sleep]: "rest",
  [Act.Push]: "play",
  [Act.Loop]: "play",
  [Act.Fall]: "dead",
};
function doingOf({ away }: Herd, b: Beast, t: number): Doing {
  if (b.act === Act.Fall) return "dead";
  if (away || b.runs) return b.act === Act.Loop ? "play" : "flee";
  if (t > b.start && t < b.begin) return "walk";
  return t < b.start || t > b.until ? "rest" : DOES[b.act];
}

const looksOf = (b: Beast): Looks => b.species[b.young ? "young" : "grown"];

export class Beasts {
  private readonly pastures = new Map<number, Pasture>();
  private readonly wide: number;
  private readonly tall: number;
  private fronts: Point[] = [];
  private torn: Point[] = [];
  private blows: Blow[] = [];
  private lookAt = -Infinity;
  /** Counts the changes: the pass reads it to see what is new. */
  version = 0;
  /** Motion is not wanted: they stay as they are, and only change places. */
  still = false;

  constructor(
    private readonly at: Countryside,
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.wide = Math.ceil(mapW / PASTURE);
    this.tall = Math.ceil(mapH / PASTURE);
  }

  // ----------------------------------------------------------------- the war

  /** Where they fight at present, and the ground they have torn; tiles. */
  war(fronts: readonly Point[], torn: readonly Point[]): void {
    this.fronts = fronts as Point[];
    this.torn = torn as Point[];
  }

  /** Something falls there at that moment: `r` tiles of it kill, 0 for a mere
   *  shadow. */
  blow(x: number, y: number, r: number, at: number): void {
    this.blows.push({ x, y, r, heard: r * 1.5 + HEARD, at, felt: false });
  }

  /** A great bomb fell there, whoever was looking: the ground stays empty for
   *  as long as after any other, with no late panic. */
  burnt(x: number, y: number, r: number, now: number): void {
    // The warheads of one missile fall side by side: a few stand for all.
    const known = this.blows.some(
      (b) => b.r >= r && b.at > now - 5 && Math.hypot(b.x - x, b.y - y) < r / 2,
    );
    if (known) return;
    this.blows.push({ x, y, r, heard: 0, at: now, felt: true });
    if (this.blows.length > BLOWS) this.forgetBlows(now);
  }

  private forgetBlows(now: number): void {
    this.blows = this.blows.filter((b) => now < b.at + (b.r > 3 ? BURNT : 1));
    if (this.blows.length > BLOWS) {
      this.blows.splice(0, this.blows.length - BLOWS);
    }
  }

  /** Tiles to the nearest front, and where that is. */
  private nearest(x: number, y: number): [far: number, front: Point | null] {
    let least = Infinity;
    let front: Point | null = null;
    for (const f of this.fronts) {
      const d = (f.x - x) ** 2 + (f.y - y) ** 2;
      if (d >= least) continue;
      least = d;
      front = f;
    }
    return [Math.sqrt(least), front];
  }

  private calm(x: number, y: number, now: number): boolean {
    if (this.nearest(x, y)[0] < CALM) return false;
    const near = (p: Point, r: number) => Math.hypot(p.x - x, p.y - y) < r;
    if (this.torn.some((p) => near(p, 8))) return false;
    return !this.blows.some((b) => b.r > 0 && b.at < now && near(b, b.r + 6));
  }

  // ---------------------------------------------------------------- the view

  /** The herds one sees at that zoom live on, until `until`
   *  (performance.now()). */
  work(view: Bounds, now: number, until: number, zoom = Infinity): void {
    if (now < this.lookAt) return;
    this.lookAt = now + LOOK;
    this.feel(view, now);
    let settlers = SETTLERS;
    for (const p of this.inView(view, now)) {
      p.seen = now;
      if (p.least * 0.9 > zoom) continue;
      const unseen = now - p.lived > UNSEEN;
      p.lived = now;
      if (p.herd !== null && unseen && !p.herd.away) {
        const { species: kind, spot } = p.herd;
        if (!this.fits(kind, spot, now, true)) {
          // Something came to pass there while nobody looked.
          p.herd = null;
          p.due = now;
          this.version++;
        }
      }
      if (p.herd !== null) {
        this.tend(p, p.herd, now);
        continue;
      }
      if (p.empty || p.due > now || settlers === 0) continue;
      if (performance.now() > until) continue;
      settlers--;
      this.settle(p, now);
    }
    if (this.pastures.size > 400) this.forget(now);
  }

  private forget(now: number): void {
    for (const [key, p] of this.pastures) {
      if (now - p.seen > FORGOTTEN) this.pastures.delete(key);
    }
  }

  private *inView(view: Bounds, now = 0): Generator<Pasture> {
    const cell = (v: number, end: number) =>
      Math.min(end - 1, Math.max(0, Math.floor(v / PASTURE)));
    const x1 = cell(view.maxX, this.wide);
    const y1 = cell(view.maxY, this.tall);
    for (let y = cell(view.minY, this.tall); y <= y1; y++) {
      for (let x = cell(view.minX, this.wide); x <= x1; x++) {
        const key = y * this.wide + x;
        yield this.pastures.get(key) ?? this.found(key, now);
      }
    }
  }

  /** The animals of the pastures in view, the northernmost first. */
  shown(view: Bounds, zoom: number): [Herd, Beast][] {
    const out: [Herd, Beast][] = [];
    for (const { herd } of this.inView(view)) {
      if (herd === null || herd.least * 0.9 > zoom) continue;
      for (const b of herd.beasts) out.push([herd, b]);
    }
    return out.sort(([, a], [, b]) => a.toY - b.toY);
  }

  /** The one drawn nearest to there (tiles), at most `within` from it. */
  near(
    view: Bounds,
    zoom: number,
    { x, y }: Point,
    within: number,
    now: number,
  ): Sighting | null {
    let found: [Herd, Beast, Point] | null = null;
    let least = within;
    for (const [herd, b] of this.shown(view, zoom)) {
      // Half shown at least.
      if (herd.least * 0.99 > zoom || now < b.born + FADES / 2) continue;
      if (b.gone !== 0 && now > b.gone + FADES / 2) continue;
      const at = whereIs(b, now);
      const looks = looksOf(b);
      const half = looks.long / 2 / PX;
      const tall = (looks.foot[1] * 0.8) / 2 / PX;
      const mid = { x: at.x / PX, y: at.y / PX - tall };
      const far = Math.hypot(
        Math.max(0, Math.abs(x - mid.x) - half),
        Math.max(0, Math.abs(y - mid.y) - tall),
      );
      if (far > least || (far === least && found !== null)) continue;
      least = far;
      found = [herd, b, mid];
    }
    if (found === null) return null;
    const [herd, b, mid] = found;
    return {
      kind: b.species.name,
      does: doingOf(herd, b, now),
      n: herd.beasts.filter((o) => o.species === b.species).length,
      ...mid,
    };
  }

  /** Which pastures are in view, and from which size on their herds show, in
   *  one number: what is shown changes with it and with `version`. */
  framing({ minX, minY, maxX, maxY }: Bounds, zoom: number): number {
    const cell = (v: number) =>
      Math.min(255, Math.max(0, Math.floor(v / PASTURE)));
    let all = 0;
    for (const [, least] of RANKS) if (least * 0.9 <= zoom) all++;
    all = all * 256 + cell(minX);
    all = all * 256 + cell(minY);
    all = all * 256 + cell(maxX);
    return all * 256 + cell(maxY);
  }

  private found(key: number, now: number): Pasture {
    const p: Pasture = {
      key,
      herd: null,
      empty: false,
      // Towns and villages first: what is in view has just been laid out.
      due: now + SETTLED,
      seen: 0,
      lived: now,
      least: this.leastOf(key),
      tries: 0,
      back: null,
    };
    const { x, y } = this.middle(key);
    const { life } = FAUNA[STYLES[this.at.land.styleAt(x, y)].name];
    // The first ones to be seen from afar are always there.
    p.empty = p.least > 6 && dice(key, 301) > life;
    this.pastures.set(key, p);
    return p;
  }

  private middle(key: number): Point {
    const x = ((key % this.wide) + 0.5) * PASTURE;
    const y = (Math.floor(key / this.wide) + 0.5) * PASTURE;
    return {
      x: Math.min(this.mapW - 1, Math.floor(x)),
      y: Math.min(this.mapH - 1, Math.floor(y)),
    };
  }

  /** From which zoom on its herd shows. */
  private leastOf(key: number): number {
    const x = key % this.wide;
    const y = Math.floor(key / this.wide);
    let least = Infinity;
    for (let i = RANKS.length - 1; i >= 0; i--) {
      const [side, zoom] = RANKS[i];
      if (!chosen(side, x, y)) break;
      least = zoom;
    }
    return least;
  }

  // -------------------------------------------------------------- the ground

  /** A herd for a pasture that has none, or its own that comes back. */
  private settle(p: Pasture, now: number): void {
    const turn = p.tries++;
    const roll = new Dice(p.key, 310 + turn);
    const { back } = p;
    if (back !== null) {
      const { spot } = back;
      if (this.fits(back.species, spot, now)) {
        p.herd = this.herdOf(p.key, back.species, spot, back.n, roll);
        p.back = null;
        this.comeBack(p.herd, back.way, now);
        return;
      }
      p.due = now + CROWDED * 2;
      // Something stands there by now.
      if (this.calm(spot.x / PX, spot.y / PX, now)) p.back = null;
      return;
    }
    const x0 = (p.key % this.wide) * PASTURE;
    const y0 = Math.floor(p.key / this.wide) * PASTURE;
    // Near water first, if there is any: they come there to drink.
    const wells = turn % TURNS === 0 ? this.wells(x0, y0, roll) : [];
    for (let i = 0; i < PLACES_TRIED; i++) {
      const well = wells[i % Math.max(1, wells.length)];
      const side = roll.next() < 0.5 ? -1 : 1;
      const x = well
        ? Math.floor(well.x) + side * roll.whole(5, 9)
        : x0 + roll.whole(5, PASTURE - 6);
      const y = well
        ? Math.floor(well.y) + roll.whole(-1, 1)
        : y0 + roll.whole(5, PASTURE - 6);
      if (x < 0 || y < 0) continue;
      if (x >= this.mapW || y >= this.mapH) continue;
      if (!this.at.land.isLand(x, y)) continue;
      const kind = this.kindAt(p.key, x, y, roll);
      const spot = kind && this.spotFor(kind, x, y, now);
      if (kind === null || spot === null) continue;
      if (!this.apart(p.key, kind, spot)) continue;
      const n = roll.whole(kind.least, kind.most);
      p.herd = this.herdOf(p.key, kind, spot, n, roll);
      for (const b of p.herd.beasts) {
        const slot = this.slot(p.herd, b);
        Object.assign(b, { fromX: slot.x, fromY: slot.y });
        Object.assign(b, { toX: slot.x, toY: slot.y });
        b.born = now + 0.2 + roll.next() * 1.2;
        b.act = roll.next() < 0.6 ? Act.Graze : Act.Stand;
        b.until = now + 2 + roll.next() * 6;
      }
      // Everyone is somewhere in their day.
      p.herd.till = now + 2 + roll.next() * 14;
      p.herd.since = now;
      this.version++;
      return;
    }
    if (turn % TURNS < TURNS - 1) return;
    // Woods, a town, the sea: nothing will change soon.
    const round = (turn + 1) / TURNS;
    p.due = now + CROWDED * Math.min(40, round * round);
  }

  /** No lion lives next to the zebras, nor a bear next to the sheep. */
  private apart(key: number, kind: Species, spot: Spot): boolean {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const other = this.pastures.get(key + dy * this.wide + dx)?.herd;
        if (!other || other.species.fierce === kind.fierce) continue;
        const far = Math.hypot(other.spot.x - spot.x, other.spot.y - spot.y);
        if (far < APART * PX) return false;
      }
    }
    return true;
  }

  /** The ponds of a pasture and a few places of its rivers, tiles. */
  private wells(x0: number, y0: number, roll: Dice): Point[] {
    const all = { x: x0 * PX, y: y0 * PX, w: PASTURE * PX, h: PASTURE * PX };
    const out: Point[] = [];
    for (const { bundle } of this.at.claims.hits(all)) {
      if (!bundle.standing) continue;
      for (const p of bundle.patches) {
        if (p.kind !== Ground.Pond) continue;
        const at = { x: (p.x + p.w / 2) / PX, y: (p.y + p.h / 2) / PX };
        if (!out.some((o) => o.x === at.x && o.y === at.y)) out.push(at);
      }
    }
    for (let i = 0; i < 20 && out.length < 3; i++) {
      const x = x0 + roll.whole(0, PASTURE - 1);
      const y = y0 + roll.whole(0, PASTURE - 1);
      if (x >= this.mapW || y >= this.mapH || this.at.land.isLand(x, y)) {
        continue;
      }
      if (!this.nearSea(x, y)) out.push({ x, y });
    }
    return out;
  }

  /** Its neighbours are of other kinds: three of them in any small country. */
  private kindAt(
    key: number,
    x: number,
    y: number,
    roll: Dice,
  ): Species | null {
    const { land } = this.at;
    const { of } = FAUNA[STYLES[land.styleAt(x, y)].name];
    const col = key % this.wide;
    const row = Math.floor(key / this.wide);
    const kind = species(of[(col + 2 * row + roll.whole(0, 1)) % of.length]);
    const height = land.heightAt(x, y);
    if (height >= (kind.home === Home.Heights ? 27 : 21)) return null;
    return kind;
  }

  private spotFor(
    kind: Species,
    tx: number,
    ty: number,
    now: number,
  ): Spot | null {
    const x = (tx + 0.5) * PX;
    const y = (ty + 0.5) * PX;
    const { home, gap, grown: looks } = kind;
    let spot: Spot;
    if (home === Home.Shore) {
      if (!this.nearSea(tx, ty)) return null;
      spot = { x, y, rx: 16, ry: 8, banks: [] };
    } else if (home === Home.Water) {
      // They live at the water's edge.
      const banks = this.banks(tx, ty, looks.mouth);
      if (banks.length === 0) return null;
      const [bank] = banks;
      const rx = 13 + gap;
      const side = bank.left ? 1 : -1;
      spot = { x: bank.x + side * (rx - 4), y: bank.y, rx, ry: 9, banks };
    } else {
      const rx = ROOM[0] + gap * 1.1;
      spot = { x, y, rx, ry: ROOM[1] + ROW * 1.35, banks: [] };
    }
    if (!this.fits(kind, spot, now)) return null;
    // Water is only looked for where they can live: it takes longest.
    if (home !== Home.Shore && home !== Home.Water) {
      spot.banks = this.banks(tx, ty, looks.mouth);
    }
    return spot;
  }

  /** The ground a herd needs, its heads included. */
  private groundOf(kind: Species, { x, y, rx, ry }: Spot): Rect {
    const [, , w, h] = kind.grown.at;
    return {
      x: x - rx - w * 0.3,
      y: y - ry - h * 0.8,
      w: 2 * rx + w * 0.6,
      h: 2 * ry + h * 0.8 + 2,
    };
  }

  /** Open land, in peace, and nobody's works anywhere near. */
  private fits(kind: Species, spot: Spot, now: number, home = false): boolean {
    const ground = this.groundOf(kind, spot);
    if (!solid(this.at.land, ground)) return false;
    if (!this.inland(ground)) return false;
    if (!this.calm(spot.x / PX, spot.y / PX, now)) return false;
    if (this.perilAt(kind, ground) !== null) return false;
    return this.quiet(ground, kind, home);
  }

  /** The flood or the fire they can't stay with, tiles; null without one. */
  private perilAt(kind: Species, ground: Rect): Point | null {
    const { laid } = this.at;
    if (laid === undefined) return null;
    const wades = kind.home === Home.Water || kind.home === Home.Shore;
    const look = ({ x, y, w, h }: Rect, what: Laid): Point | null => {
      for (let i = 0; i < 9; i++) {
        const px = Math.floor((x + (w * (i % 3)) / 2) / PX);
        const py = Math.floor((y + (h * Math.floor(i / 3)) / 2) / PX);
        if (px < 0 || py < 0 || px >= this.mapW || py >= this.mapH) continue;
        if (laid(px, py) === what) return { x: px, y: py };
      }
      return null;
    };
    return (
      (wades ? null : look(ground, Laid.Flood)) ??
      look(grown(ground, SINGED * PX), Laid.Fire)
    );
  }

  /** Whether the river they drink from still runs. */
  private runs({ species, spot }: Herd): boolean {
    const { laid } = this.at;
    if (spot.banks.length === 0 || laid === undefined) {
      return spot.banks.length > 0;
    }
    const [{ x, y, left }] = spot.banks;
    const past = species.grown.mouth + PX / 2;
    const wx = Math.floor((x + (left ? -past : past)) / PX);
    const wy = Math.min(this.mapH - 1, Math.floor(y / PX));
    if (wx < 0 || wx >= this.mapW) return true;
    return laid(wx, wy) !== Laid.Dry;
  }

  /** One country's, and no border close by. */
  private inland(ground: Rect): boolean {
    const { x, y, w, h } = grown(ground, BORDER * PX);
    const { land } = this.at;
    const at = (i: number, j: number) => {
      const tx = Math.floor((x + (w * i) / 4) / PX);
      const ty = Math.floor((y + (h * j) / 3) / PX);
      if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) return -1;
      return land.isLand(tx, ty) ? land.ownerAt(tx, ty) : -1;
    };
    const owner = at(2, 1);
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 3; j++) {
        const other = at(i, j);
        // The sea is nobody's.
        if (other !== -1 && other !== owner) return false;
      }
    }
    return true;
  }

  /** Nobody's works there or near, and nothing that stands or lies in the
   *  way; a bush that shows up once they live there (`home`) is no reason to
   *  leave. */
  private quiet(ground: Rect, kind: Species, home = false): boolean {
    for (let i = 0; i <= 4 && !home; i++) {
      // The middle and the four corners.
      const x = ground.x + ground.w * (i === 4 ? 0.5 : i % 2);
      const y = ground.y + ground.h * (i === 4 ? 0.5 : i >> 1);
      if (this.at.wooded(x / PX, y / PX)) return false;
    }
    // Who lives by a pond stands in its bundle.
    const water = kind.home === Home.Water;
    for (const claim of this.at.claims.hits(grown(ground, 3))) {
      const { held, bundle } = claim;
      if (home && held === Held.Wild && claim.w * claim.h <= BUSH) continue;
      if (!water || held !== Held.Wild) return false;
      if (!bundle.patches.some((p) => p.kind === Ground.Pond)) return false;
    }
    const far = grown(ground, SHY * PX);
    return this.at.claims.hits(far).every((c) => c.held !== Held.Core);
  }

  private nearSea(x: number, y: number): boolean {
    const { land } = this.at;
    let salt = false;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const wx = Math.round(x + Math.cos(a) * 5);
      const wy = Math.round(y + Math.sin(a) * 5);
      if (wx < 0 || wy < 0 || wx >= this.mapW || wy >= this.mapH) continue;
      // A river is no sea.
      salt ||= !land.isLand(wx, wy) && land.heightAt(wx, wy) > 0;
    }
    return salt;
  }

  /** Where fresh water can be reached from there: a river's edge, a pond's. */
  private banks(tx: number, ty: number, mouth: number): Bank[] {
    const { land, claims } = this.at;
    const x = (tx + 0.5) * PX;
    const y = (ty + 0.5) * PX;
    const found: Bank[] = [];
    const reach = THIRST * PX;
    const ponds = new Set<Patch>();
    const all = { x: x - reach, y: y - reach / 2, w: 2 * reach, h: reach };
    for (const { bundle } of claims.hits(all)) {
      if (!bundle.standing) continue;
      for (const p of bundle.patches) if (p.kind === Ground.Pond) ponds.add(p);
    }
    for (const p of ponds) {
      const left = x > p.x + p.w / 2;
      // Two abreast, no more: they don't stand in each other.
      for (const dy of p.h > 14 ? [-4.5, 5] : [0]) {
        const at = p.y + p.h / 2 + dy;
        const edge = edgeOf(p, at, left);
        found.push({ x: edge + (left ? mouth : -mouth), y: at + 1, left });
      }
      if (found.length > 0) return found;
    }
    for (const dy of [0, -2, 2, -1, 1, -3, 3]) {
      for (const way of [1, -1]) {
        // Side by side, not in each other.
        const mid = (ty + dy + 0.5) * PX + 2;
        const near = (b: Bank) => Math.abs(b.y - mid) < 9;
        if (found.some((b) => b.left === way < 0 && near(b))) continue;
        const row = ty + dy;
        for (let i = 1; i <= THIRST; i++) {
          const col = tx + i * way;
          if (col < 0 || row < 0 || col >= this.mapW || row >= this.mapH) break;
          if (land.taken(col, row)) break;
          if (land.isLand(col, row)) continue;
          if (!this.nearSea(col, row)) {
            const edge = (way > 0 ? col : col + 1) * PX;
            const at = edge - way * (mouth - 1);
            found.push({ x: at, y: mid, left: way < 0 });
          }
          break;
        }
      }
      if (found.length >= 3) break;
    }
    return found;
  }

  // ---------------------------------------------------------------- the herd

  private herdOf(
    key: number,
    kind: Species,
    spot: Spot,
    n: number,
    roll: Dice,
  ): Herd {
    const herd: Herd = {
      key,
      species: kind,
      beasts: [],
      spot,
      least: this.leastOf(key),
      mood: Mood.Graze,
      till: 0,
      free: 0,
      x: spot.x,
      y: spot.y,
      away: false,
      astray: false,
      since: 0,
      looked: 0,
      way: 0,
      roll,
    };
    const small = n >= 2 && roll.next() < 0.35 + 0.15 * n ? 1 : 0;
    for (let i = 0; i < n; i++) {
      // The mother is the first, her young the last.
      herd.beasts.push(this.beastOf(herd, i >= n - small, i));
    }
    return herd;
  }

  private beastOf({ species: kind, roll }: Herd, young: boolean, i: number) {
    const b: Beast = {
      species: kind,
      young,
      // One male with its horns or its mane, the others as they come.
      coat: kind.coat + (i === 0 ? 0 : roll.whole(0, kind.coats - 1)),
      seed: roll.whole(0, 255),
      ...{ fromX: 0, fromY: 0, toX: 0, toY: 0 },
      ...{ start: 0, pace: kind.walk, runs: false },
      ...{ act: Act.Stand, begin: 0, until: 0 },
      left: roll.next() < 0.5,
      ...{ rx: 0, ry: 0, turns: 0 },
      ...{ born: 0, gone: 0 },
    };
    return b;
  }

  /** Where one of them stands in the herd: never in another's place. */
  private slot(h: Herd, b: Beast): { x: number; y: number } {
    const i = h.beasts.indexOf(b);
    const { gap } = h.species;
    const [col, row] = b.young && i > 0 ? CALF : PLACES[i % PLACES.length];
    // Another shape for each herd, and nobody quite in line.
    const flipX = h.key & 1 ? -1 : 1;
    const flipY = h.key & 2 ? -1 : 1;
    return this.inside(
      h,
      h.x + col * gap * flipX + ((b.seed & 3) - 1.5),
      h.y + row * ROW * flipY,
    );
  }

  private inside({ spot }: Herd, x: number, y: number) {
    const { rx, ry } = spot;
    return {
      x: Math.round(Math.min(spot.x + rx, Math.max(spot.x - rx, x))),
      y: Math.round(Math.min(spot.y + ry, Math.max(spot.y - ry, y))),
    };
  }

  /** Off to there, `wait` seconds from now, to do that for so long. */
  private go(
    b: Beast,
    now: number,
    x: number,
    y: number,
    act: Act,
    secs: number,
    wait = 0,
  ): void {
    const from = whereIs(b, now);
    b.fromX = from.x;
    b.fromY = from.y;
    b.toX = this.still ? from.x : x;
    b.toY = this.still ? from.y : y;
    b.start = now + wait;
    b.runs = false;
    b.pace = b.species.walk;
    const dx = b.toX - b.fromX;
    if (Math.abs(dx) >= 1) b.left = dx < 0;
    b.act = act;
    b.begin = b.start + Math.hypot(dx, b.toY - b.fromY) / b.pace;
    b.until = b.begin + secs;
    b.turns = b.rx = b.ry = 0;
    this.version++;
  }

  private stay(b: Beast, now: number, act: Act, secs: number, wait = 0): void {
    const { x, y } = whereIs(b, now);
    this.go(b, now, x, y, act, secs, wait);
  }

  // ----------------------------------------------------------- how they live

  private tend(p: Pasture, h: Herd, now: number): void {
    const n = h.beasts.length;
    h.beasts = h.beasts.filter((b) => b.gone === 0 || now < b.gone + FADES);
    if (h.beasts.length < n) this.version++;
    if (h.beasts.length === 0) {
      this.leave(p, h, now);
      return;
    }
    if (this.chased(h, now)) return;
    if (h.away) return;
    // Something is being built, or has grown, where they are.
    const fresh = now - h.since < NEWCOMERS;
    if (fresh || now > h.looked + GROUND_EVERY) {
      h.looked = now;
      const ground = this.groundOf(h.species, h.spot);
      if (
        !solid(this.at.land, ground) ||
        !this.quiet(ground, h.species, true)
      ) {
        if (fresh) this.vanish(h, now);
        else this.flee(h, h.x / PX, h.y / PX, now, false);
        return;
      }
      const peril = this.perilAt(h.species, ground);
      if (peril !== null) {
        if (fresh) this.vanish(h, now);
        else this.flee(h, peril.x, peril.y, now, true);
        return;
      }
    }
    const alive = h.beasts.filter((b) => b.gone === 0);
    if (alive.length === 0) return;
    if (this.still) return;
    if (now >= h.till) {
      // Nobody is cut short in a run; who eats or lies there can go on.
      const busy = (b: Beast) =>
        now < (b.act === Act.Loop || b.act === Act.Push ? b.until : b.begin);
      if (alive.some(busy)) return;
      this.next(h, alive, now);
    }
    if (h.mood !== Mood.Graze && h.mood !== Mood.Sleep) return;
    for (const b of alive) {
      if (now >= b.until) this.alone(h, b, now);
    }
  }

  /** What the whole herd does next. */
  private next(h: Herd, alive: Beast[], now: number): void {
    const { roll } = h;
    const dark = this.at.lightAt(h.x / PX, h.y / PX) < DUSK;
    if (dark) {
      h.mood = Mood.Sleep;
      h.till = now + 12;
      return;
    }
    if (h.mood !== Mood.Graze) {
      h.mood = Mood.Graze;
      h.till = now + 10 + roll.next() * 15;
      return;
    }
    const wet = this.runs(h);
    const die = roll.next() * (wet ? 11 : 8.5);
    if (die < 3.5) this.play(h, alive, now);
    else if (die < 6.5) this.stroll(h, alive, now);
    else if (die < 8.5) this.rest(h, alive, now);
    else this.drink(h, alive, now);
  }

  /** What one of them does while the herd grazes, or sleeps. */
  private alone(h: Herd, b: Beast, now: number): void {
    const { roll } = h;
    const die = roll.next();
    if (h.mood === Mood.Sleep) {
      // One keeps an eye open.
      const guard = h.beasts[0] === b && h.beasts.length > 2;
      if (guard) this.stay(b, now, Act.Stand, 9 + roll.next() * 9);
      else if (b.act === Act.Lie || b.act === Act.Sleep) {
        this.stay(b, now, Act.Sleep, 15 + roll.next() * 15);
      } else this.stay(b, now, Act.Lie, 3 + roll.next() * 3, roll.next() * 6);
      return;
    }
    const { roams, hops } = h.species;
    if (this.crowded(h, b, whereIs(b, now))) {
      // Back to its own place, when it is its turn.
      const home = this.slot(h, b);
      if (now < h.free) this.stay(b, now, Act.Stand, 1 + roll.next());
      {
        this.go(b, now, home.x, home.y, Act.Graze, 5 + roll.next() * 7);
        h.free = b.begin;
      }
      return;
    }
    if (b.young && die < 0.2 && now >= h.free) {
      this.best(h, now, () => {
        const wide = 8 + roll.next() * 5;
        this.round(h, b, now, wide, 1 + roll.whole(0, 1));
      });
      h.free = b.until + 2;
      return;
    }
    if (now >= h.free && die < 0.62) {
      const step = roams ? 8 + roll.next() * 9 : hops || 5 + roll.next() * 6;
      const way = (b.left ? -1 : 1) * (roll.next() < 0.8 ? 1 : -1);
      const home = this.slot(h, b);
      const from = whereIs(b, now);
      // Never far from its own place: that keeps them apart.
      let x = from.x + way * step;
      const room = roams || hops > 0 ? 9 : 7;
      if (Math.abs(x - home.x) > room) x = home.x;
      const y = home.y + (roll.next() - 0.5) * 3;
      let to = this.inside(h, x, y);
      if (this.crowded(h, b, to)) to = home;
      const secs = 5 + roll.next() * 7;
      const up = roams || (hops > 0 && roll.next() < 0.6);
      this.go(b, now, to.x, to.y, up ? Act.Stand : Act.Graze, secs);
      h.free = b.begin + 1 + roll.next() * 3;
      return;
    }
    if (die < 0.75) {
      this.stay(b, now, Act.Stand, 3 + roll.next() * 4);
      // It looks the other way.
      if (roll.next() < 0.5) b.left = !b.left;
    } else if (die < (roams ? 0.95 : 0.85)) {
      this.stay(b, now, Act.Lie, 10 + roll.next() * 9);
    } else this.stay(b, now, Act.Graze, 5 + roll.next() * 7);
  }

  /** Another of them is there, or on its way there. */
  private crowded(h: Herd, b: Beast, at: { x: number; y: number }): boolean {
    return h.beasts.some((o) => {
      if (o === b || o.gone !== 0) return false;
      const { x, y } = whereIs(o, o.until);
      const wide = (looksOf(b).long + looksOf(o).long) / 2;
      return Math.abs(x - at.x) < wide * CLEAR && Math.abs(y - at.y) < TALL;
    });
  }

  /** Off to another corner, one after the other. */
  private stroll(h: Herd, alive: Beast[], now: number): void {
    const { roll, spot, species: kind } = h;
    h.mood = Mood.Stroll;
    const side = h.x > spot.x ? -1 : 1;
    // No further than leaves each of them its place.
    const wide = Math.min(ROOM[0], Math.max(4, spot.rx - kind.gap * 1.1));
    const deep = Math.min(ROOM[1], Math.max(0, spot.ry - ROW * 1.35));
    const x = spot.x + side * wide * (0.5 + 0.5 * roll.next());
    const y = spot.y + (roll.next() * 2 - 1) * deep;
    h.x = x;
    h.y = y;
    // The one in front sets off first.
    const list = [...alive].sort((a, b) => (b.toX - a.toX) * side);
    let wait = 0;
    list.forEach((b) => {
      const to = this.slot(h, b);
      this.go(b, now, to.x, to.y, Act.Stand, 2 + roll.next() * 3, wait);
      // In a file they keep close, others wait and see.
      wait += kind.file ? 1.2 : (b.begin - b.start) * 0.6 + 0.4;
    });
    h.till = Math.max(...alive.map((b) => b.until));
  }

  private rest(h: Herd, alive: Beast[], now: number): void {
    const { roll } = h;
    h.mood = Mood.Rest;
    for (const [i, b] of alive.entries()) {
      const wait = i * 1.1 + roll.next();
      const watch = i === 0 && alive.length > 2 && roll.next() < 0.5;
      const secs = 13 + roll.next() * 8;
      this.stay(b, now, watch ? Act.Stand : Act.Lie, secs, wait);
    }
    h.till = Math.max(...alive.map((b) => b.until));
  }

  /** To the water by turns; the others wait. */
  private drink(h: Herd, alive: Beast[], now: number): void {
    const { roll } = h;
    const { banks } = h.spot;
    h.mood = Mood.Drink;
    let wait = 0;
    const [{ x: wx, y: wy }] = banks;
    const far = (b: Beast) => Math.hypot(b.toX - wx, b.toY - wy);
    // The nearest first: nobody walks through another.
    const list = [...alive].sort((a, b) => far(a) - far(b));
    for (const [i, b] of list.entries()) {
      if (i >= banks.length) {
        this.stay(b, now, Act.Graze, 8 + roll.next() * 6);
        continue;
      }
      const bank = banks[i];
      const nearer = h.species.grown.mouth - looksOf(b).mouth;
      const x = Math.round(bank.x + (bank.left ? -nearer : nearer));
      const secs = 7 + roll.next() * 5;
      this.go(b, now, x, Math.round(bank.y), Act.Drink, secs, wait);
      b.left = bank.left;
      wait += (b.begin - b.start) * 0.7 + 1;
    }
    h.till = Math.max(...alive.map((b) => b.until));
  }

  /** Tries it out a few times and keeps the time when they are least in each
   *  other: each scene is known to its end as soon as it is set. */
  private best(h: Herd, now: number, act: () => void): void {
    const kept = h.beasts.map((b) => ({ ...b }));
    const back = (to: Beast[]) =>
      h.beasts.forEach((b, i) => Object.assign(b, to[i]));
    let least = Infinity;
    let best = kept;
    for (let i = 0; i < TRIES && least > 0; i++) {
      back(kept);
      act();
      const bad = this.tangle(h, now);
      if (bad >= least) continue;
      least = bad;
      best = h.beasts.map((b) => ({ ...b }));
    }
    back(best);
  }

  /** How often two of them are in each other, or one out of its ground, until
   *  the last run is over. */
  private tangle(h: Herd, now: number): number {
    const { spot, beasts } = h;
    const runs = beasts.filter((b) => b.gone === 0 && b.runs);
    const end = Math.max(now, ...runs.map((b) => b.until));
    let bad = 0;
    for (let t = now + 0.2; t < end; t += 0.2) {
      for (const b of runs) {
        const { x, y } = whereIs(b, t);
        if (Math.abs(x - spot.x) > spot.rx + 5) bad++;
        if (Math.abs(y - spot.y) > spot.ry + 5) bad++;
        for (const o of beasts) {
          if (o === b || o.gone !== 0) continue;
          const at = whereIs(o, t);
          const wide = ((looksOf(b).long + looksOf(o).long) / 2) * CLEAR;
          if (Math.abs(at.x - x) < wide && Math.abs(at.y - y) < TALL) bad++;
        }
      }
    }
    return bad;
  }

  private play(h: Herd, alive: Beast[], now: number): void {
    const { species: kind, roll } = h;
    h.mood = Mood.Play;
    const grownUp = alive.filter((b) => !b.young);
    const small = alive[alive.length - 1];
    const duel = kind.play === Play.Duel ? grownUp.length > 1 : false;
    const die = roll.next();
    if (kind.hunts && die < 0.45 && this.hunt(h, grownUp[0], now)) {
      // The others watch it go.
    } else if (small.young && die > 0.7)
      this.suckle(alive[0], small, now, roll);
    else if (duel) this.duel(h, grownUp[0], grownUp[1], now);
    else if (alive.length > 1) {
      this.best(h, now, () => {
        // The young first.
        const b = small.young ? small : alive[roll.whole(0, alive.length - 1)];
        const others = alive.filter((o) => o !== b);
        this.chase(h, others[roll.whole(0, others.length - 1)], b, now);
      });
    } else {
      this.round(h, alive[0], now, 9 + roll.next() * 5, 1);
    }
    const till = Math.max(...alive.map((b) => b.until));
    for (const b of alive) {
      if (now < b.until) continue;
      // They look on.
      this.stay(b, now, Act.Stand, till - now);
      b.left = b.toX > h.x;
    }
    h.till = till;
  }

  /** The young one against its mother's flank. */
  private suckle(mother: Beast, small: Beast, now: number, roll: Dice): void {
    const secs = 8 + roll.next() * 5;
    const { x, y } = whereIs(mother, now);
    const way = mother.left ? -1 : 1;
    const wait = 0.4;
    // From behind, its head under her belly.
    const far = Math.round(looksOf(mother).long * CLEAR);
    this.go(small, now, x - way * far, y + 1, Act.Stand, secs, wait);
    this.stay(mother, now, Act.Stand, small.until - now);
    small.left = mother.left;
  }

  /** Something small runs past, and one of them after it. It never catches
   *  it: out of breath, it walks back. */
  private hunt(h: Herd, hunter: Beast, now: number): boolean {
    const { roll, spot } = h;
    const style = this.at.land.styleAt(
      Math.floor(spot.x / PX),
      Math.floor(spot.y / PX),
    );
    const { of } = FAUNA[STYLES[style].name];
    const prey = PREY.find((name) => of.includes(name));
    if (prey === undefined) return false;
    const right = roll.next() < 0.5;
    const way = right ? 0 : Math.PI;
    const far = 13;
    const at = whereIs(hunter, now);
    // Room to come from, and to run to.
    if (!this.free(at.x, at.y, way, far)) return false;
    if (!this.free(at.x, at.y, way + Math.PI, far)) return false;
    const side = right ? 1 : -1;
    const kind = species(prey);
    const run = { ...h, species: kind };
    const small = this.beastOf(run, false, 1);
    // In front of all of them.
    const y = Math.round(Math.max(...h.beasts.map((b) => b.toY)) + TALL + 1);
    small.fromX = small.toX = at.x - side * far * PX;
    small.fromY = small.toY = y;
    const pace = 30;
    this.go(small, now, at.x + side * far * PX, y, Act.Stand, 0.5, 0.2);
    Object.assign(small, { runs: true, pace, born: now });
    small.begin = small.start + (2 * far * PX) / pace;
    small.until = small.begin;
    small.gone = small.begin - FADES;
    // It sees it when it is past, and is a little slower.
    const wait = small.start + (far * PX + 16) / pace - now;
    const goal = at.x + side * far * PX * 0.68;
    this.go(hunter, now, goal, y - 1, Act.Stand, 3 + roll.next() * 2, wait);
    hunter.runs = true;
    hunter.pace = pace * 0.88;
    const long = Math.hypot(goal - at.x, y - 1 - at.y);
    const secs = hunter.until - hunter.begin;
    hunter.begin = hunter.start + long / hunter.pace;
    hunter.until = hunter.begin + secs;
    h.beasts.push(small);
    return true;
  }

  /** Head against head, until one has had enough. */
  private duel(h: Herd, a: Beast, b: Beast, now: number): void {
    const { roll } = h;
    const [l, r] = a.toX <= b.toX ? [a, b] : [b, a];
    // The heads touch, not more.
    const apart = Math.max(l.species.grown.long / 2 + 2, l.species.grown.mouth);
    // Beside those who look on, in front of them if there is room.
    const others = h.beasts.filter((o) => o !== a && o !== b && o.gone === 0);
    const inWay = ({ x, y }: { x: number; y: number }) =>
      others.filter((o) => {
        const at = whereIs(o, now);
        const wide = apart + looksOf(o).long / 2 + l.species.grown.long / 2;
        return Math.abs(at.x - x) < wide && Math.abs(at.y - y) < TALL;
      }).length;
    const x = (l.toX + r.toX) / 2;
    const y = (l.toY + r.toY) / 2;
    const [mid] = [0, 12, -12]
      .flatMap((dx) =>
        [8, 14, -8, 0, -14].map((dy) => this.inside(h, x + dx, y + dy)),
      )
      .sort((p, q) => inWay(p) - inWay(q));
    this.go(l, now, mid.x - apart, mid.y, Act.Push, 0);
    this.go(r, now, mid.x + apart, mid.y, Act.Push, 0, 0.8);
    const begin = Math.max(l.begin, r.begin) + 0.5;
    const secs = 7 + roll.next() * 4;
    for (const one of [l, r]) {
      one.begin = begin;
      one.until = begin + secs;
    }
    l.left = false;
    r.left = true;
  }

  /** `a` runs at `b`, which is off before it gets there: once or twice
   *  round, and `a` never closer behind it than that. */
  private chase(h: Herd, a: Beast, b: Beast, now: number): void {
    const { roll } = h;
    const from = whereIs(a, now);
    const at = whereIs(b, now);
    const far = Math.hypot(at.x - from.x, at.y - from.y);
    const apart = (looksOf(a).long + looksOf(b).long) * 0.8;
    const turns = roll.whole(1, 2);
    const wide = 14 + roll.next() * 6;
    this.round(h, b, now, wide, turns, roll.next() < 0.5 ? -1 : 1);
    b.ry = wide * (roll.next() < 0.5 ? -0.5 : 0.5);
    const { pace, rx, ry } = b;
    const wait = 0.3 + Math.max(0, apart - far) / pace;
    this.go(a, now, at.x, at.y, Act.Loop, 0, wait);
    a.begin = a.start + far / pace;
    this.shift(b, a.begin - apart / pace);
    const round = (b.until - b.begin) / turns;
    // It stops behind it, not on it.
    const behind = Math.ceil(((a.begin - b.begin) / round) * EIGHTHS);
    Object.assign(a, { rx, ry, pace, runs: true });
    a.turns = turns - behind / EIGHTHS;
    a.until = a.begin + a.turns * round;
  }

  /** A run in a ring, back to where it was. */
  private round(
    h: Herd,
    b: Beast,
    now: number,
    wide: number,
    turns: number,
    way = b.toX > h.spot.x ? -1 : 1,
  ): void {
    this.stay(b, now, Act.Loop, 0, 0.3);
    b.rx = way * wide;
    b.ry = (b.toY > h.spot.y ? -1 : 1) * wide * 0.4;
    b.turns = turns;
    b.left = way < 0;
    b.runs = true;
    b.pace = b.species.run * 0.6;
    const long = Math.PI * 2 * wide * 0.74;
    b.until = b.begin + (long * turns) / b.pace;
  }

  private shift(b: Beast, to: number): void {
    b.until += to - b.begin;
    b.begin = to;
  }

  // ------------------------------------------------- what war does to them

  /** Bombs that have fallen since the last look. */
  private feel(view: Bounds, now: number): void {
    if (this.blows.length === 0) return;
    this.forgetBlows(now);
    for (const blow of this.blows) {
      if (blow.felt || blow.at > now) continue;
      blow.felt = true;
      for (const { herd } of this.inView(view)) {
        if (herd !== null) this.struck(herd, blow, now);
      }
    }
  }

  private struck(h: Herd, { x, y, r, heard }: Blow, now: number): void {
    const far = Math.hypot(h.x / PX - x, h.y / PX - y);
    if (far > heard + 8) return;
    for (const b of h.beasts) {
      if (b.gone !== 0) continue;
      const at = whereIs(b, now);
      const d = Math.hypot(at.x / PX - x, at.y / PX - y);
      if (d < r * 0.6 || (d < r && h.roll.next() < 0.7)) this.fall(h, b, now);
    }
    this.flee(h, x, y, now, true);
  }

  private fall({ roll }: Herd, b: Beast, now: number): void {
    const { left } = b;
    this.stay(b, now, Act.Fall, Infinity, roll.next() * 0.2);
    b.left = left;
    b.gone = b.start + LIES + roll.next() * 2;
  }

  /** A front comes near: they run, and some may not make it. */
  private chased(h: Herd, now: number): boolean {
    const [far, front] = this.nearest(h.x / PX, h.y / PX);
    if (front === null || far > FEAR + 6) return false;
    if (h.away) {
      for (const b of h.beasts) {
        if (b.act === Act.Fall || now > b.gone) continue;
        const at = whereIs(b, now);
        const [near] = this.nearest(at.x / PX, at.y / PX);
        if (near < REACHED && h.roll.next() < 0.05) this.fall(h, b, now);
      }
      return true;
    }
    if (far > FEAR) return false;
    if (far < REACHED) {
      for (const b of h.beasts) {
        if (b.gone === 0 && h.roll.next() < 0.35) this.fall(h, b, now);
      }
    }
    this.flee(h, front.x, front.y, now, true);
    return true;
  }

  /** All together, away from there (tiles); they are gone before they stop. */
  private flee(
    h: Herd,
    fromX: number,
    fromY: number,
    now: number,
    war: boolean,
  ): void {
    const alive = h.beasts.filter((b) => b.gone === 0);
    if (alive.length === 0) return;
    const dx = h.x / PX - fromX;
    const dy = h.y / PX - fromY;
    const straight =
      dx === 0 && dy === 0 ? h.roll.next() * 2 * Math.PI : Math.atan2(dy, dx);
    const [way, tiles] = this.wayOut(h, straight);
    h.away = true;
    h.way = way;
    const { run, walk } = h.species;
    for (const b of alive) {
      const at = whereIs(b, now);
      const wait = h.roll.next() * (war ? 0.35 : 3);
      const far = tiles * PX * (0.9 + 0.2 * h.roll.next());
      const x = Math.round(at.x + Math.cos(way) * far);
      const y = Math.round(at.y + Math.sin(way) * far);
      if (this.still) {
        b.gone = now;
        this.version++;
        continue;
      }
      this.go(b, now, x, y, Act.Stand, 1, wait);
      b.runs = war;
      b.pace = war ? run * (0.9 + 0.2 * h.roll.next()) : walk * 1.7;
      b.begin = b.start + Math.hypot(x - at.x, y - at.y) / b.pace;
      b.until = b.begin + 1;
      // Out of sight before the end.
      b.gone = b.begin - FADES - (b.begin - b.start) * 0.15;
      b.gone = Math.max(b.gone, b.start + 0.4);
    }
  }

  /** The way nearest to straight away from it that stays on dry land. */
  private wayOut(h: Herd, straight: number): [way: number, tiles: number] {
    let wet: [way: number, tiles: number] | null = null;
    for (const tiles of RUNS) {
      for (const turn of [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35]) {
        const way = straight + turn;
        if (h.species.wings) return [way, tiles];
        if (!this.dry(h.x, h.y, way, tiles)) continue;
        if (this.free(h.x, h.y, way, tiles)) return [way, tiles];
        wet ??= [way, tiles];
      }
    }
    // Through somebody's garden, if need be.
    return wet ?? [straight, 3];
  }

  /** Dry all the way, and no pond, house or field in it. */
  private free(x: number, y: number, way: number, tiles: number): boolean {
    if (!this.dry(x, y, way, tiles)) return false;
    const to = [x + Math.cos(way) * tiles * PX, y + Math.sin(way) * tiles * PX];
    const box = {
      x: Math.min(x, to[0]) - 6,
      y: Math.min(y, to[1]) - 4,
      w: Math.abs(to[0] - x) + 12,
      h: Math.abs(to[1] - y) + 8,
    };
    if (this.at.wooded(to[0] / PX, to[1] / PX)) return false;
    const near = this.at.claims.hits(box);
    if (near.length === 0) return true;
    for (let i = 1; i <= tiles; i++) {
      const at = {
        x: x + Math.cos(way) * i * PX - 6,
        y: y + Math.sin(way) * i * PX - 4,
        ...{ w: 12, h: 8 },
      };
      if (this.at.claims.hits(at).length > 0) return false;
    }
    return true;
  }

  private dry(x: number, y: number, way: number, tiles: number): boolean {
    let wet = 0;
    for (let i = 1; i <= tiles + 1; i++) {
      const tx = Math.floor(x / PX + Math.cos(way) * i);
      const ty = Math.floor(y / PX + Math.sin(way) * i);
      if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) return false;
      wet = this.at.land.isLand(tx, ty) ? 0 : wet + 1;
      // They ford a river, not a strait.
      if (wet > 2) return false;
    }
    return wet === 0;
  }

  private vanish(h: Herd, now: number): void {
    h.away = h.astray = true;
    for (const b of h.beasts) if (b.gone === 0) b.gone = now;
    this.version++;
  }

  /** Nobody is left: some come back once it is over, with a young one. */
  private leave(p: Pasture, h: Herd, now: number): void {
    p.herd = null;
    this.version++;
    if (h.astray) {
      p.due = now + 1;
      return;
    }
    p.due = now + PEACE * (1 + h.roll.next());
    const { species: kind, spot, way } = h;
    const n = h.roll.whole(kind.least, Math.max(kind.least, kind.most - 1));
    p.back = { species: kind, spot, way, n };
  }

  private comeBack(h: Herd, way: number, now: number): void {
    const far = RUNS[1] * PX;
    const { x, y } = h.spot;
    const ok = this.dry(x, y, way, RUNS[1]);
    const from = ok ? { x: Math.cos(way) * far, y: Math.sin(way) * far } : null;
    let wait = 0.3;
    for (const b of h.beasts) {
      const to = this.slot(h, b);
      const near = from ?? { x: 0, y: 0 };
      Object.assign(b, { toX: to.x + near.x, toY: to.y + near.y });
      Object.assign(b, { fromX: b.toX, fromY: b.toY });
      this.go(b, now, to.x, to.y, Act.Stand, 3 + h.roll.next() * 3, wait);
      b.born = b.start;
      wait += 1 + h.roll.next();
    }
    h.mood = Mood.Stroll;
    h.till = Math.max(...h.beasts.map((b) => b.until));
  }
}

// ---------------------------------------------------- the edge of a pond

/** ground.frag.glsl's dice and cloud: its ponds are never round. */
function speck(x: number, y: number): number {
  const u = Math.floor(x * 4) + 65536;
  const v = Math.floor(y * 4) + 65536;
  let h = (Math.imul(u, 0x9e3779b1) + Math.imul(v, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return ((h ^ (h >>> 12)) >>> 8) / 16777216;
}
function cloud(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const s = (x - i) ** 2 * (3 - 2 * (x - i));
  const t = (y - j) ** 2 * (3 - 2 * (y - j));
  const up = speck(i, j) * (1 - s) + speck(i + 1, j) * s;
  const down = speck(i, j + 1) * (1 - s) + speck(i + 1, j + 1) * s;
  return up * (1 - t) + down * t;
}
/** Where its water ends on that row, on its right side or on its left. */
export function edgeOf(p: Patch, y: number, right: boolean): number {
  const way = right ? 1 : -1;
  const mid = p.x + p.w / 2;
  for (let far = p.w * 0.6; far > 0; far--) {
    const x = Math.floor(mid + way * far) + 0.5;
    const q = Math.hypot(
      (x - mid) / (p.w / 2),
      (y - p.y - p.h / 2) / (p.h / 2),
    );
    const { seed } = p;
    const d = q + (cloud(x * 0.13 + seed, y * 0.13 + seed) - 0.5) * 0.55;
    if (d <= 0.8) return x;
  }
  return mid;
}
