/**
 * Ravages — what war, and the burning woods, have done to what people live in,
 * all over the world. Each
 * square of the map adds up what it has been through: the land that changed
 * hands by force, the time a front stood on it, the bombs. Its houses show it
 * one by one, for each has its own luck, and a third of them come through
 * anything. Once one country has held the square in peace for long, it mends:
 * the least hurt first, a few at a time, each behind its scaffolding for a
 * while. The drawing's own count: no rule of the game reads it.
 *
 * It is counted whether anybody looks or not, so that a town that comes into
 * view shows the wars it has been through; what its houses look like is only
 * worked out when they are looked at.
 */

import { CELL } from "../effects/FrontLines";
import type { Scar } from "../traces/WarScars";
import { Harm, type Land } from "./Plan";

/** What a square that is overrun once takes; the third time is the worst. */
const OVERRUN = 0.45;
/** ...and one a bomb empties: half of its land is enough. */
const BURNT = 2;
/** A square by the sea has as much to lose, but not an islet: tiles. */
const LEAST_LAND = CELL * 2;
/** What a front of the worst kind does a second, and how far it may go: a
 *  small war breaks some tiles, never a whole street. */
const WEARS = 0.0035;
const reach = (worn: number) => 0.3 + 0.7 * worn;
/** Ticks between two looks at the fronts, and how fresh one has to be. */
const EVERY = 20;
const STILL = 30;
/** Seconds one country has to hold it in peace before anybody rebuilds, and
 *  those it takes from the worst to the last house. */
export const PEACE = 240;
export const MENDS = 600;
/** The share of that a house stands in its scaffolding: about a minute. */
const AT_WORK = 0.12;
/** ...and the seconds of it for one that is built anew on burnt land. */
const WORKS = 75;
/** Where nothing is left, they come back one by one over that share of it. */
const RETURNS = 0.6;

/** What each ember of a burning wood adds, and the most a fire does: houses
 *  are charred, never in ruins (ruinFrom). */
const SINGES = 0.05;
const CHARRED = 0.4;

/** The harm from which a house is hurt, or in ruins: from the least lucky one
 *  (0) to the luckiest (1), who never is. */
const hurtFrom = (luck: number) => 0.08 + 1.4 * luck;
const ruinFrom = (luck: number) => 0.45 + 1.9 * luck;
/** A tall house of steel and concrete stands more than a cottage. */
const TALL = 18;
const SOLID = 0.25;
/** Before that many seconds of the game, nobody has any land to lose. */
const FIRST = 30;

/** Seconds after the last shot that it still is a battlefield. */
const FOUGHT = 5;

/** What the player may be told of a house. */
export interface Told {
  harm: Harm;
  last: number | null;
  back: number | null;
  /** What it waits for: the front to go, the peace to last, or the works. */
  why: "front" | "fresh" | "works" | null;
}

/** A house put up where war had been: it only answers for what came after. */
interface Built {
  /** The tile it stands on, and the second of the game it was built. */
  tile: number;
  at: number;
  /** All that its square had been through by then. */
  borne: number;
}

const VERSION = 2;
const HEAD = 13;
const RECORD = 8;
/** The bit of a record's age that says a bomb emptied the square. */
const EMPTIED = 0x8000;

export class Ravages {
  private readonly wide: number;
  /** By square: its harm when war was last there, 0..1, and the worst of what
   *  still stands broken. */
  private readonly harm: Float32Array;
  private readonly worst: Float32Array;
  /** The seconds of the game when it last changed hands or was hurt: peace
   *  begins there; and when it was last hurt. */
  private readonly last: Float32Array;
  private readonly blow: Float32Array;
  /** All the harm ever done to it, and whether a bomb left it to nobody. */
  private readonly through: Float32Array;
  private readonly emptied: Uint8Array;
  /** ...and how much land it has, once that was asked. */
  private readonly acres: Uint8Array;
  /** The houses built there since, by square. */
  private readonly built = new Map<number, Built[]>();
  private clock = 0;
  /** The furthest the game has come: a replay may go back tick by tick. */
  private newest = 0;
  private looked = -EVERY;

  constructor(
    private readonly mapW: number,
    mapH: number,
  ) {
    this.wide = Math.ceil(mapW / CELL);
    const n = this.wide * Math.ceil(mapH / CELL);
    this.harm = new Float32Array(n);
    this.worst = new Float32Array(n);
    this.last = new Float32Array(n);
    this.blow = new Float32Array(n);
    this.through = new Float32Array(n);
    this.emptied = new Uint8Array(n);
    this.acres = new Uint8Array(n);
  }

  clear(): void {
    const { harm, worst, last, blow, through, emptied } = this;
    for (const all of [harm, worst, last, blow, through, emptied]) all.fill(0);
    this.built.clear();
    this.clock = 0;
    this.newest = 0;
    this.looked = -EVERY;
  }

  private keyAt(x: number, y: number): number {
    return Math.floor(y / CELL) * this.wide + Math.floor(x / CELL);
  }

  // ----------------------------------------------------------------- the war

  /** The game goes on, with the ground that is fought over. */
  tick(tick: number, torn: Iterable<Scar>): void {
    // A game begun again, or gone back in a replay.
    if (tick / 10 < this.newest - 1) this.clear();
    this.clock = tick / 10;
    this.newest = Math.max(this.newest, this.clock);
    const ticks = tick - this.looked;
    if (ticks < EVERY) return;
    this.looked = tick;
    const seconds = Math.min(5, ticks / 10);
    for (const { x, y, worn, fought, passed } of torn) {
      if (passed || tick - fought > STILL) continue;
      this.hit(this.keyAt(x, y), worn * WEARS * seconds, reach(worn));
    }
  }

  /** A tile changed hands: 0 is nobody. */
  taken(x: number, y: number, from: number, to: number, land: Land): void {
    if (this.clock < FIRST || from === to) return;
    const key = this.keyAt(x, y);
    if (to === 0) {
      this.hit(key, BURNT / this.landIn(key, land));
      this.emptied[key] = 1;
    } else if (from !== 0) this.hit(key, OVERRUN / this.landIn(key, land));
    // Whoever settles on burnt land begins from there.
    else if (this.harm[key] > 0) this.hit(key, 0);
  }

  private landIn(key: number, land: Land): number {
    if (this.acres[key] === 0) {
      const x0 = (key % this.wide) * CELL;
      const y0 = Math.floor(key / this.wide) * CELL;
      let n = 0;
      for (let y = y0; y < y0 + CELL; y++) {
        for (let x = x0; x < x0 + CELL; x++) if (land.isLand(x, y)) n++;
      }
      this.acres[key] = Math.max(LEAST_LAND, n);
    }
    return this.acres[key];
  }

  /** Something blew up there, felt as far as that (tiles). */
  struck(x: number, y: number, far: number): void {
    const step = Math.max(far, CELL / 2);
    const end = this.harm.length / this.wide - 1;
    const x1 = Math.min(this.wide - 1, Math.floor((x + step) / CELL));
    const y1 = Math.min(end, Math.floor((y + step) / CELL));
    for (let j = Math.max(0, Math.floor((y - step) / CELL)); j <= y1; j++) {
      for (let i = Math.max(0, Math.floor((x - step) / CELL)); i <= x1; i++) {
        const dx = Math.max(0, Math.abs((i + 0.5) * CELL - x) - CELL / 2);
        const dy = Math.max(0, Math.abs((j + 0.5) * CELL - y) - CELL / 2);
        const near = 1 - Math.hypot(dx, dy) / step;
        if (near > 0) this.hit(j * this.wide + i, near * 0.6);
      }
    }
  }

  /** The woods burn there. */
  singed(x: number, y: number): void {
    this.hit(this.keyAt(x, y), SINGES, CHARRED);
  }

  private hit(key: number, more: number, most = 1): void {
    const { harm, worst, last, through, clock } = this;
    const left = this.leftOf(key);
    if (left === 0) {
      this.built.delete(key);
      this.emptied[key] = 0;
    }
    if (left < harm[key]) {
      // So have the houses built since, by as much.
      for (const one of this.built.get(key) ?? []) {
        const own = Math.min(harm[key], through[key] - one.borne);
        one.borne = through[key] - (own * left) / harm[key];
      }
      // What was put up again since is no ruin any more; the rest still is.
      harm[key] = left;
      const luck = (left - hurtFrom(0)) / (hurtFrom(1) - hurtFrom(0));
      worst[key] = Math.max(0, Math.min(worst[key], ruinFrom(luck)));
    }
    if (left < most) harm[key] = Math.min(most, left + more);
    if (left < most || most === 1) through[key] += more;
    worst[key] = Math.max(worst[key], harm[key]);
    last[key] = clock;
    if (more > 0) this.blow[key] = clock;
  }

  // --------------------------------------------------------------- the peace

  /** What a square has not got over yet. */
  private leftOf(key: number): number {
    const harm = this.harm[key];
    if (harm === 0) return 0;
    const peace = this.clock - this.last[key] - PEACE;
    return peace <= 0 ? harm : Math.max(0, harm - peace / MENDS);
  }

  /** Nothing is broken in any square of these tiles. */
  quiet(minX: number, minY: number, maxX: number, maxY: number): boolean {
    const end = this.harm.length / this.wide - 1;
    const x1 = Math.min(this.wide - 1, Math.floor(maxX / CELL));
    const y1 = Math.min(end, Math.floor(maxY / CELL));
    for (let y = Math.max(0, Math.floor(minY / CELL)); y <= y1; y++) {
      for (let x = Math.max(0, Math.floor(minX / CELL)); x <= x1; x++) {
        if (this.leftOf(y * this.wide + x) > 0) return false;
      }
    }
    return true;
  }

  /** Seconds since there was war there, Infinity when all is forgotten. */
  calm(x: number, y: number): number {
    const key = this.keyAt(x, y);
    return this.leftOf(key) > 0 ? this.clock - this.last[key] : Infinity;
  }

  /** The harm it had when war was last there, 0..1; 0 too where none was. The
   *  woods heal at their own pace (nature/Flora.ts). */
  wound(x: number, y: number): number {
    return this.harm[this.keyAt(x, y)];
  }

  /** ...and the seconds since. */
  rest(x: number, y: number): number {
    return this.clock - this.last[this.keyAt(x, y)];
  }

  /** Too soon for whoever lost everything there to come back and build. */
  unsafe(x: number, y: number, luck: number): boolean {
    return this.calm(x, y) < PEACE + luck * RETURNS * MENDS;
  }

  /** A bomb took what stood there, and nobody is back yet. */
  bereft(x: number, y: number, luck: number): boolean {
    return this.emptied[this.keyAt(x, y)] !== 0 && this.unsafe(x, y, luck);
  }

  // -------------------------------------------------------------- the houses

  /** A house was put up on that tile, at that second of the game. */
  builds(x: number, y: number, at: number): void {
    const key = this.keyAt(x, y);
    if (this.leftOf(key) === 0) return;
    this.falls(x, y);
    // Older than the war after all: it went through it.
    if (at < this.blow[key]) return;
    const one = { tile: y * this.mapW + x, at, borne: this.through[key] };
    const all = this.built.get(key);
    if (all === undefined) this.built.set(key, [one]);
    else all.push(one);
  }

  /** The one that stood there is gone. */
  falls(x: number, y: number): void {
    const all = this.built.get(this.keyAt(x, y));
    const at = all?.findIndex((b) => b.tile === y * this.mapW + x) ?? -1;
    if (at >= 0) all!.splice(at, 1);
  }

  /** It was put up since war was last there, or since a war before. */
  isNew(x: number, y: number): boolean {
    return this.noteOf(x, y) !== undefined;
  }

  private noteOf(x: number, y: number): Built | undefined {
    const tile = y * this.mapW + x;
    return this.built.get(this.keyAt(x, y))?.find((b) => b.tile === tile);
  }

  /** What a house on that tile has been through, before any of it mended. */
  private bearsOf(key: number, note: Built | undefined): number {
    if (note === undefined) return this.harm[key];
    return Math.min(this.harm[key], this.through[key] - note.borne);
  }

  /**
   * What a house on that tile looks like by now. `luck` is its own, 0..1;
   * `rise` how tall it is.
   */
  of(x: number, y: number, luck: number, rise = 0): Harm {
    const key = this.keyAt(x, y);
    const rest = this.leftOf(key);
    if (rest === 0) return Harm.None;
    const note = this.noteOf(x, y);
    const bears = this.bearsOf(key, note);
    const left = (bears * rest) / this.harm[key];
    const from = hurtFrom(luck);
    if (left <= from) {
      const fresh = note !== undefined && this.clock - note.at < WORKS;
      return fresh ? Harm.Site : Harm.None;
    }
    const mending = this.clock - this.last[key] > PEACE;
    if (mending && left <= from + AT_WORK) return Harm.Site;
    const falls = ruinFrom(luck) + (rise >= TALL ? SOLID : 0);
    const worst = note === undefined ? this.worst[key] : bears;
    return worst > falls ? Harm.Ruin : Harm.Hurt;
  }

  /**
   * What there is to say about such a house, None included: when war was last
   * there (null: never, or all is forgotten), and how many seconds of peace it
   * takes until it is whole again (null: it is).
   */
  told(x: number, y: number, luck: number, rise = 0): Told {
    const harm = this.of(x, y, luck, rise);
    const key = this.keyAt(x, y);
    const calm = this.calm(x, y);
    const last = calm === Infinity ? null : this.blow[key];
    if (harm === Harm.None) return { harm, last, back: null, why: null };
    const note = this.noteOf(x, y);
    const bears = this.bearsOf(key, note);
    const from = hurtFrom(luck);
    if (
      note !== undefined &&
      (bears * this.leftOf(key)) / this.harm[key] <= from
    ) {
      const back = Math.max(0, WORKS - (this.clock - note.at));
      return { harm, last, back, why: "works" };
    }
    const why = calm < FOUGHT ? "front" : calm < PEACE ? "fresh" : "works";
    const mends = PEACE + this.harm[key] * (1 - from / bears) * MENDS;
    return { harm, last, back: Math.max(0, mends - calm), why };
  }

  // --------------------------------------------------------------- the saves

  /** All of it, for a save; null when the world is whole. */
  write(): Uint8Array | null {
    const keys: number[] = [];
    for (let key = 0; key < this.harm.length; key++) {
      if (this.leftOf(key) > 0) keys.push(key);
    }
    if (keys.length === 0) return null;
    const notes = keys.flatMap((key) =>
      (this.built.get(key) ?? []).map((one) => ({ key, one })),
    );
    const out = new Uint8Array(HEAD + (keys.length + notes.length) * RECORD);
    const view = new DataView(out.buffer);
    out[0] = VERSION;
    view.setUint32(1, this.harm.length, true);
    view.setUint32(5, Math.round(this.clock * 10), true);
    view.setUint32(9, keys.length, true);
    let at = HEAD;
    for (const key of keys) {
      const age = Math.min(EMPTIED - 1, this.clock - this.last[key]);
      view.setUint32(at, key, true);
      out[at + 4] = Math.round(this.harm[key] * 255);
      out[at + 5] = Math.round(this.worst[key] * 255);
      view.setUint16(at + 6, this.emptied[key] ? age | EMPTIED : age, true);
      at += RECORD;
    }
    for (const { key, one } of notes) {
      view.setUint32(at, one.tile, true);
      out[at + 4] = Math.round(this.bearsOf(key, one) * 255);
      view.setUint16(at + 6, Math.min(0xffff, this.clock - one.at), true);
      at += RECORD;
    }
    return out;
  }

  /** Takes it up where a save left it; one of another map says nothing. */
  read(bytes: Uint8Array): void {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (bytes.length < HEAD || bytes[0] !== VERSION) return;
    if (view.getUint32(1, true) !== this.harm.length) return;
    this.clear();
    this.clock = this.newest = view.getUint32(5, true) / 10;
    const notes = HEAD + view.getUint32(9, true) * RECORD;
    for (let at = HEAD; at + RECORD <= bytes.length; at += RECORD) {
      const first = view.getUint32(at, true);
      const age = view.getUint16(at + 6, true);
      if (at >= notes) {
        const [x, y] = [first % this.mapW, Math.floor(first / this.mapW)];
        const key = this.keyAt(x, y);
        if (!(this.harm[key] > 0)) continue;
        const borne = this.through[key] - bytes[at + 4] / 255;
        const one = { tile: first, at: this.clock - age, borne };
        const all = this.built.get(key);
        if (all === undefined) this.built.set(key, [one]);
        else all.push(one);
        continue;
      }
      if (first >= this.harm.length) continue;
      this.harm[first] = this.through[first] = bytes[at + 4] / 255;
      this.worst[first] = bytes[at + 5] / 255;
      this.emptied[first] = age & EMPTIED ? 1 : 0;
      this.last[first] = this.clock - (age & (EMPTIED - 1));
      this.blow[first] = this.last[first];
    }
  }
}
