/**
 * What happens on a military bridge, for the eye: it is built, opens, is
 * crossed, fought over, taken, shut, mended, pulled down or broken. Once a
 * tick it is told what the game knows; as often as it is drawn it says what
 * stands and who is on it. No WebGL here.
 *
 * An army on a bridge is the army of the map: grains in the dark shade of its
 * country, that flow. Each comes from its own bank; where two meet, they push
 * each other along the deck, the stronger ahead.
 */

import {
  BARRIER,
  BARRIERS_FALL,
  BARRIERS_RISE,
  DRAWN_BACK,
  PLANK_EVERY,
  PLANKS,
  SAGS,
  SINKS,
  SNAPS,
  UNPLANK_EVERY,
  WRECK,
} from "../effects/bridgeTimes";
import {
  type BridgeLook,
  type BridgePicture,
  bridgePicture,
  type BridgeRoom,
  bridgeRoom,
  DECK,
  dice,
  LANE,
  ONE,
  OTHER,
  OWN,
  piersOf,
  RAMP,
  wayUp,
  wholeBridge,
} from "./BridgeModel";
import { material } from "./Paints";

/** What the game says of a bridge at a tick. */
export interface BridgeFacts {
  tick: number;
  /** Who holds its own bank and the other: small ids, 0 nobody. */
  near: number;
  far: number;
  /** Ticks it is built from and until, null once done. */
  building: { start: number; end: number } | null;
  /** Ticks it is shut from and until; `struck`: by a blow, it has holes. */
  shut: { start: number; end: number; struck: boolean } | null;
}

/** What it asks about those on either side of it. */
export interface BridgeSense {
  /** Troops `a` throws at `b`. */
  attack(a: number, b: number): number;
  /** Whether what `a` threw at `b` comes home. */
  retreats(a: number, b: number): boolean;
  /** Troops `a` has at home. */
  home(a: number): number;
  /** Whether peace or an alliance bars the way between them. */
  barred(a: number, b: number): boolean;
  /** How dark (0..255) `a`'s army is behind the near bank and the far one. */
  army(a: number): readonly [number, number];
}

/** One stream of troops, from one bank toward the other. */
interface Stream {
  who: number;
  /** From its own bank: how far its first and its last are, pixels. */
  head: number;
  tail: number;
  /** How crowded, 0..1. */
  crowd: number;
  /** What it is told to do. */
  want: "none" | "go" | "home";
  /** As much as it is told to have. */
  full: number;
  /** They hold their bank, they don't go over: done, they step back. */
  holds: boolean;
  /** How fast they go until they meet someone, pixels a second. */
  pace: number;
  /** How far they have walked in all, for the grains to walk with them. */
  gone: number;
}

/** Atlas pixels a second: troops that cross, that charge until they meet
 *  someone, and that run back. */
const MARCH = 34;
const CHARGE = 72;
const FLEE = 52;
/** The line between two that fight moves so fast at most, and once those on
 *  one side have lost their bank. */
const PUSH = 13;
const ROUT = 34;
/** It sways so far while neither gives way, pixels. */
const SWAY = 3;
/** Between two rows of grains, and the columns they walk in. */
const ROW = 4.5;
const COLUMNS = [-4, 0, 4] as const;
/** The least and the most a stream has of them. */
const PATROL = 0.35;
const QUIET = 0.65;
/** Ticks after land last changed hands near by that its war is still there. */
const LIVELY = 60;
/** Ticks an attack that has just begun is taken to come over the bridge, and
 *  since land last changed hands elsewhere, when that is likely. */
const FRESH = 100;
const ELSEWHERE = 100;
/** Ticks those who hold a bank fight on once it has fallen. */
const STUBBORN = 20;
/** Share of the troops at home that weighs in on a bridge. */
const AT_HAND = 0.3;
/** My army walks over when its shade shifts so much from one bank to the
 *  other in a tick: from a few to a crowd. */
const TRICKLE = 3;
const CROWD = 26;
/** Pictures a second of what moves. */
export const STEPS = 12;
const LONG_AGO = -1000;
/** The barriers stand so far along the bridge, pixels. */
const GATE = 6;

const M = {
  red: material("red"),
  white: material("white"),
  steel: material("steel"),
  lamp: material("window"),
  dark: material("black"),
};

/** What of a stream is seen, along the bridge from its own bank: from, to. */
export type Reach = readonly [number, number] | null;

export class BridgeLife {
  readonly room: BridgeRoom;
  /** Whoever comes from each bank. */
  readonly out: Stream;
  readonly back: Stream;
  near = 0;
  far = 0;
  /** Where they fight, pixels from its own bank; null: they don't. */
  line: number | null = null;
  /** The two at odds over it: who came from each bank. */
  private one = 0;
  private other = 0;
  private livelyAt = -Infinity;
  private elsewhereAt = -Infinity;
  private freshAt = -Infinity;
  private fought = false;
  /** When each bank was last taken from whoever came from there. */
  private readonly fellAt = [-Infinity, -Infinity];
  private shade: readonly [number, number] | null = null;
  private shadeOf = 0;
  private walk = 0;

  private facts: BridgeFacts | null = null;
  private barred = false;
  /** Seconds (of the screen) it opened, shut, opened again, came to its end. */
  private openAt = LONG_AGO;
  private shutAt = LONG_AGO;
  private freeAt = LONG_AGO;
  private endAt = Infinity;
  private end: "broken" | "pulled" = "broken";
  private fallen: BridgeLook | null = null;
  private lastStep = -1;

  private seen = { now: 0, game: 0, look: wholeBridge(0, 0) };
  private base: BridgePicture | null = null;
  private baseKey = "";
  private frameKey = "";
  private readonly data: Uint8Array;

  constructor(
    private readonly dx: number,
    private readonly dy: number,
  ) {
    this.room = bridgeRoom(dx, dy);
    this.data = new Uint8Array(this.room.w * this.room.h * 2);
    const none = () =>
      ({
        who: 0,
        head: 0,
        tail: 0,
        crowd: 0,
        want: "none",
        full: 0,
        holds: false,
        pace: MARCH,
        gone: 0,
      }) as Stream;
    this.out = none();
    this.back = none();
  }

  // ------------------------------------------------------------ what is told

  /** Land changed hands between these two, near by or somewhere else. */
  landTaken(tick: number, a: number, b: number, near = true): void {
    const ours =
      (a === this.one && b === this.other) ||
      (a === this.other && b === this.one) ||
      (a === this.near && b === this.far) ||
      (a === this.far && b === this.near);
    if (!ours) return;
    if (near) this.livelyAt = tick;
    else this.elsewhereAt = tick;
  }

  tell(facts: BridgeFacts, now: number, sense: BridgeSense): void {
    const was = this.facts;
    this.facts = facts;
    if (was !== null) {
      if (was.building !== null && facts.building === null) this.openAt = now;
      if (was.shut === null && facts.shut !== null) this.shutAt = now;
      if (was.shut !== null && facts.shut === null) this.freeAt = now;
    }
    const { near, far } = facts;
    if (this.near === this.one && near === this.other) {
      this.fellAt[0] = facts.tick;
    }
    if (this.far === this.other && far === this.one) {
      this.fellAt[1] = facts.tick;
    }
    this.near = near;
    this.far = far;
    if (near !== far && near !== 0) {
      this.one = near;
      this.other = far;
    } else if (near !== this.one && near !== this.other) {
      this.one = near;
      this.other = 0;
    }
    const barred = near !== far && far !== 0 && sense.barred(near, far);
    if (was !== null && barred !== this.barred) {
      if (barred) this.shutAt = now;
      else this.freeAt = now;
    }
    this.barred = barred;
    this.orders(facts, sense);
  }

  /** It is gone: a bomb or the water took it, or its owner pulled it down. */
  finish(how: "broken" | "pulled", now: number): void {
    if (this.endAt !== Infinity) return;
    this.fallen = this.look(now);
    this.endAt = now;
    this.end = how;
    for (const s of [this.out, this.back]) if (s.want === "go") s.want = "home";
  }

  /** The two at odds over it: who came from its own bank, and the other. */
  get parties(): readonly [number, number] {
    return [this.one, this.other];
  }

  /** How far it is with what it does (seconds): its steel or its fall. */
  get sinceEnd(): number {
    return this.seen.now - this.endAt;
  }

  get standsNow(): BridgeLook {
    return this.seen.look;
  }

  get broke(): boolean {
    return this.endAt !== Infinity && this.end === "broken";
  }

  /** Whether nobody may cross. */
  get closed(): boolean {
    return this.barred || (this.facts?.shut ?? null) !== null;
  }

  /** Whether its lamps are lit. */
  get lit(): boolean {
    const { facts } = this;
    if (facts === null || this.endAt !== Infinity) return false;
    return facts.building === null && facts.shut === null;
  }

  /** Whether nothing of it is left to be seen. */
  over(now: number): boolean {
    return now >= this.goneAt;
  }

  private get goneAt(): number {
    const pulled = PLANKS * UNPLANK_EVERY + DRAWN_BACK;
    return this.endAt + (this.end === "pulled" ? pulled : WRECK);
  }

  /** How much of it still shows, 0..1: what is left goes at last. */
  shows(now: number): number {
    const last = this.end === "pulled" ? 0.4 : 1.5;
    return Math.min(1, Math.max(0, (this.goneAt - now) / last));
  }

  // ---------------------------------------------------------------- who goes

  private orders(facts: BridgeFacts, sense: BridgeSense): void {
    const { out, back, one, other } = this;
    this.settle();
    const sent = sense.attack(one, other);
    const reply = sense.attack(other, one);
    const fights = one !== 0 && sent + reply > 0;
    if (fights && !this.fought) this.freshAt = facts.tick;
    this.fought = fights;
    if (facts.building !== null || facts.shut !== null || this.barred) return;
    if (this.endAt !== Infinity) return;
    const { tick } = facts;
    const there =
      tick - this.livelyAt < LIVELY ||
      (tick - this.freshAt < FRESH && tick - this.elsewhereAt > ELSEWHERE);
    if (there && one !== 0) {
      this.send(out, one, other, sense);
      if (other !== 0) this.send(back, other, one, sense);
      if (out.want === "go") this.hold(back, other, 1, tick, sense);
      if (back.want === "go") this.hold(out, one, 0, tick, sense);
    }
    // Nobody walks on into land that isn't theirs.
    const { near, far } = facts;
    for (const [s, bank] of [
      [out, far],
      [back, near],
    ] as const) {
      if (s.head === 0) continue;
      const theirs = bank !== 0 && bank !== s.who;
      if (s.want === "none" && (s.holds || theirs)) s.want = "home";
    }
    if (out.want === "none" && back.want === "none") {
      this.stroll(facts, sense);
    } else {
      this.walk = 0;
      this.shade = null;
    }
    if (sent + reply === 0) this.balance = 0.5;
    else if (sent > 0 && reply > 0) this.balance = sent / (sent + reply);
    else if (sent > 0) {
      this.balance = sent / (sent + AT_HAND * sense.home(other) + 1);
    } else this.balance = 1 - reply / (reply + AT_HAND * sense.home(one) + 1);
  }

  /** How the two at odds weigh, 1: all with those from its own bank. */
  balance = 0.5;
  /** A war of others: fewer of them are seen. */
  quiet = false;

  private settle(): void {
    this.out.want = "none";
    this.back.want = "none";
  }

  private send(s: Stream, by: number, foe: number, sense: BridgeSense): void {
    const sent = sense.attack(by, foe);
    if (sent > 0) {
      s.want = "go";
      s.holds = false;
      s.pace = CHARGE;
      s.who = by;
      const all = Math.max(1, sent + sense.home(by));
      s.full = this.much(Math.sqrt(sent / all));
    } else if (sense.retreats(by, foe) && s.who === by) s.want = "home";
  }

  /** Those of the bank the others come for go out to meet them, as many as
   *  their army is dark there. */
  private hold(
    s: Stream,
    by: number,
    bank: 0 | 1,
    tick: number,
    sense: BridgeSense,
  ): void {
    if (s.want === "go" || by === 0) return;
    const theirs = (bank === 0 ? this.near : this.far) === by;
    if (!theirs && !(s.holds && tick - this.fellAt[bank] < STUBBORN)) return;
    s.want = "go";
    s.pace = CHARGE * 0.8;
    s.who = by;
    if (theirs) s.full = this.much(Math.sqrt(sense.army(by)[bank] / 255));
    s.holds = true;
  }

  private much(share: number): number {
    const much = PATROL + (1 - PATROL) * Math.min(1, share);
    return this.quiet ? much * QUIET : much;
  }

  /** Both banks are theirs: their own army goes over, as its shade does. */
  private stroll({ near, far }: BridgeFacts, sense: BridgeSense): void {
    if (near === 0 || near !== far) {
      this.shade = null;
      this.walk = 0;
      return;
    }
    const now = sense.army(near);
    if (this.shade !== null && this.shadeOf === near) {
      const gone = this.shade[0] - now[0];
      const come = now[1] - this.shade[1];
      this.walk = this.walk * 0.9 + (gone + come) / 2;
    } else this.walk = 0;
    this.shade = now;
    this.shadeOf = near;
    const much = Math.abs(this.walk);
    if (much < TRICKLE) return;
    const s = this.walk > 0 ? this.out : this.back;
    s.want = "go";
    s.holds = false;
    s.pace = MARCH;
    s.who = near;
    s.full = PATROL + (1 - PATROL) * Math.min(1, much / CROWD);
  }

  // ----------------------------------------------------------------- moving

  /** Moves everyone on by `dt` seconds of the game. */
  private move(dt: number, planks: number, game: number): void {
    const { long } = this.room;
    const way = long + 2 * RAMP;
    const { out, back } = this;
    const open = planks >= PLANKS ? way : RAMP + (planks / PLANKS) * long;
    const met = this.foes && out.head + back.head >= way - ROW;
    if (met && out.want !== "home" && back.want !== "home") {
      const [goal, pace] = this.goal(way, game);
      this.line ??= Math.min(out.head, way);
      const step = pace * dt;
      this.line += Math.max(-step, Math.min(step, goal - this.line));
    } else this.line = null;
    // Whoever chases those who run back stays behind them.
    const room = (s: Stream) =>
      way - (s.want === "home" && this.foes ? s.head : 0);
    this.walkOn(out, dt, Math.min(open, this.line ?? room(back)));
    this.walkOn(back, dt, this.line === null ? room(out) : way - this.line);
  }

  /** Whether enemies come from both banks. */
  private get foes(): boolean {
    const { out, back } = this;
    return out.head > 0 && back.head > 0 && out.who !== back.who;
  }

  /** Where the line would settle, pixels, and how fast it may go there:
   *  whoever has lost their bank is thrown off the bridge. */
  private goal(way: number, game: number): readonly [number, number] {
    const { balance, near, far, one, other } = this;
    if (near === one && far === one) return [way + ROW, ROUT];
    if (near === other && far === other) return [-ROW, ROUT];
    const sway = Math.sin(game * 2.1) + Math.sin(game * 3.7 + 1);
    return [way * (0.12 + 0.76 * balance) + SWAY * sway, PUSH];
  }

  private walkOn(s: Stream, dt: number, end: number): void {
    const ease = Math.min(1, dt * 2.5);
    if (s.want === "go") {
      s.crowd += (s.full - s.crowd) * (s.head === 0 ? 1 : ease);
      // Those behind go as fast as there is room in front of them.
      const pace =
        this.line !== null ? MARCH / 2 : s.head < end ? s.pace : MARCH;
      s.gone += pace * dt;
      // Those who follow the last ones close up with them.
      s.tail = Math.max(0, s.tail - MARCH * dt);
      s.head = Math.min(end, s.head + s.pace * dt);
      if (end > 0) return;
    } else if (s.want === "home") {
      s.head -= FLEE * dt;
      s.gone -= FLEE * dt;
    } else {
      s.head = Math.min(end, s.head + MARCH * dt);
      s.tail += MARCH * dt;
      s.gone += MARCH * dt;
    }
    if (s.tail < s.head) return;
    s.head = 0;
    s.tail = 0;
    s.crowd = 0;
    s.holds = false;
  }

  /** What of each stream is seen, along the bridge. */
  reach(s: Stream): Reach {
    if (s.head <= s.tail) return null;
    const { long } = this.room;
    return s === this.out
      ? [s.tail - RAMP, s.head - RAMP]
      : [long + RAMP - s.head, long + RAMP - s.tail];
  }

  /** The place where they fight, along it, null while they don't. */
  front(): number | null {
    if (this.line !== null) return this.line - RAMP;
    const { long } = this.room;
    const { out, back } = this;
    if (this.foes) {
      const apart = long + 2 * RAMP - out.head - back.head;
      if (apart < 2 * ROW) return out.head - RAMP;
    }
    // Those who land meet whoever still holds the bank.
    if (this.out.want === "go" && this.far === this.other && this.far !== 0) {
      return this.out.head > long ? long : null;
    }
    if (this.back.want === "go" && this.near === this.one) {
      return this.back.head > long ? 0 : null;
    }
    return null;
  }

  // ---------------------------------------------------------------- drawing

  /** What stands of it at `now` (seconds of the screen). */
  private look(now: number, tick = this.facts?.tick ?? 0): BridgeLook {
    const whole = wholeBridge(this.dx, this.dy);
    if (this.endAt !== Infinity) return this.ending(now);
    const facts = this.facts;
    if (facts === null) return whole;
    if (facts.building !== null) {
      const { start, end } = facts.building;
      return this.built(Math.min(1, (tick - start) / Math.max(1, end - start)));
    }
    if (now - this.openAt < PLANKS * PLANK_EVERY) {
      whole.planks = Math.floor((now - this.openAt) / PLANK_EVERY) + 1;
    }
    if (facts.shut?.struck === true) {
      const { start, end } = facts.shut;
      const mended = (tick - start) / Math.max(1, end - start);
      whole.holes = Math.max(1, 3 - Math.floor(mended * 3));
    }
    return whole;
  }

  /** `p` of the way through its building: piers, then the steel over them. */
  private built(p: number): BridgeLook {
    const { long } = this.room;
    const piers = piersOf(long).length;
    const raise = Math.max(0, (p - 0.08) / 0.4) * piers;
    return {
      dx: this.dx,
      dy: this.dy,
      piers: Math.min(piers, Math.floor(raise * 6) / 6),
      steel: Math.floor((Math.max(0, p - 0.25) / 0.7) * (long / 3)) * 3,
      planks: 0,
      holes: 0,
      broken: 0,
      across: p > 0.9,
    };
  }

  private ending(now: number): BridgeLook {
    const was = this.fallen ?? wholeBridge(this.dx, this.dy);
    const t = now - this.endAt;
    if (this.end === "broken") {
      const broken = t < SNAPS ? 0 : t < SAGS ? 1 : t < SINKS ? 2 : 3;
      return { ...was, broken: Math.max(was.broken, broken) };
    }
    const planks = Math.max(
      0,
      Math.min(was.planks, PLANKS - 1 - Math.floor(t / UNPLANK_EVERY)),
    );
    const drawn = (t - PLANKS * UNPLANK_EVERY) / DRAWN_BACK;
    if (drawn <= 0) return { ...was, planks };
    const { long } = this.room;
    const piers = piersOf(long).length;
    return {
      ...was,
      planks: 0,
      across: drawn < 0.3,
      steel: Math.floor(((1 - drawn * 1.3) * long) / 3) * 3,
      piers: Math.max(0, Math.round(piers * 6 * (1.6 - drawn * 1.6)) / 6),
    };
  }

  /** How far each barrier is down, 0..1, in quarters. */
  private barriers(now: number): readonly [number, number] {
    const shut = this.barred || (this.facts?.shut ?? null) !== null;
    const down = (at: number) => {
      const t = shut
        ? (now - this.shutAt - at) / BARRIER
        : 1 - (now - this.freeAt) / BARRIERS_RISE;
      return Math.round(4 * Math.min(1, Math.max(0, t))) / 4;
    };
    return [down(BARRIERS_FALL[0]), down(BARRIERS_FALL[1])];
  }

  /**
   * Moves everyone on to `now` (seconds of the screen) and `game` (seconds of
   * the game, still while it is paused).
   */
  advance(now: number, game: number): void {
    this.seen = { now, game, look: this.look(now, game * 10) };
    const step = Math.floor(game * STEPS);
    const dt = this.lastStep < 0 ? 0 : (step - this.lastStep) / STEPS;
    this.lastStep = step;
    // Out of view for a while: whoever was on their way has arrived.
    if (dt > 0) this.move(Math.min(dt, 5), this.seen.look.planks, game);
  }

  /**
   * Its picture since the last advance(): what each pixel is made of and the
   * light on it, a pair a pixel. Null when it looks as it did the last time,
   * or has to wait: `budget` is how many may still be worked out anew now,
   * a few milliseconds each.
   */
  picture(budget = { left: 1 }): Uint8Array | null {
    const { now, look } = this.seen;
    const standing = this.facts?.building === null && this.endAt === Infinity;
    const barriers = standing ? this.barriers(now) : ([0, 0] as const);
    const dark = this.facts?.shut !== null;
    const crowded =
      this.reach(this.out) !== null || this.reach(this.back) !== null;
    const lookKey = JSON.stringify(look);
    const step = crowded ? this.lastStep : "";
    const key = `${lookKey}|${barriers}|${standing}|${dark}|${step}`;
    if (key === this.frameKey) return null;
    const anew = lookKey !== this.baseKey;
    if (anew && this.base !== null && budget.left <= 0) return null;
    if (anew) budget.left--;
    this.frameKey = key;
    if (anew || this.base === null) {
      this.baseKey = lookKey;
      this.base = bridgePicture(look);
    }
    const { mat, lit } = this.base;
    for (let i = 0; i < mat.length; i++) {
      this.data[i * 2] = mat[i];
      this.data[i * 2 + 1] = lit[i] * 255;
    }
    if (crowded) {
      this.grains(this.out, look);
      this.grains(this.back, look);
    }
    if (standing) {
      this.barrier(GATE, barriers[0]);
      this.barrier(this.room.long - GATE, barriers[1]);
      this.lamps(dark);
    }
    return this.data;
  }

  /** One pixel `s` along, `t` across and `z` up, unless something hides it. */
  private dot(s: number, t: number, z: number, m: number, light: number): void {
    const { ux, uy, foot } = this.room;
    const x = s * ux - t * uy;
    const y = s * uy + t * ux;
    this.pixel(
      Math.floor(x + foot[0]),
      Math.floor(y - z + foot[1]),
      y,
      m,
      light,
    );
  }

  private pixel(
    col: number,
    row: number,
    south: number,
    m: number,
    light: number,
  ): void {
    const { w, h } = this.room;
    if (col < 0 || row < 0 || col >= w || row >= h) return;
    const i = row * w + col;
    if (south < this.base!.south[i] - 1.5) return;
    this.data[i * 2] = m;
    this.data[i * 2 + 1] = light * 255;
  }

  private grains(s: Stream, look: BridgeLook): void {
    if (s.head <= s.tail) return;
    const { long, ux, uy, foot } = this.room;
    const ours = s === this.out;
    const first = Math.floor(s.gone / ROW);
    const shift = s.gone - first * ROW;
    const m = OWN + (ours ? ONE : OTHER) * 4 + 1;
    const cut = look.broken === 0 ? 0 : look.broken === 3 ? long * 0.15 + 3 : 3;
    for (let k = Math.floor(s.tail / ROW) - 1; k * ROW <= s.head; k++) {
      for (let c = 0; c < COLUMNS.length; c++) {
        const d = dice(k - first, c + (ours ? 0 : 7));
        if (d > s.crowd) continue;
        const q = k * ROW + shift + (dice(k - first, c + 20) - 0.5) * 2.4;
        if (q < s.tail || q > s.head) continue;
        const along = ours ? q - RAMP : long + RAMP - q;
        if (cut > 0 && Math.abs(along - long / 2) < cut) continue;
        const across = COLUMNS[c] + (dice(k - first, c + 40) - 0.5) * 1.6;
        const x = along * ux - across * uy;
        const y = along * uy + across * ux;
        const col = Math.floor(x + foot[0]) - 1;
        const row = Math.floor(y - wayUp(along, long) + foot[1]) - 1;
        const light = 0.4 + 0.18 * dice(k - first, c + 60);
        for (let j = 0; j < 9; j++) {
          this.pixel(
            col + (j % 3),
            row + Math.floor(j / 3),
            y + LANE,
            m,
            light,
          );
        }
      }
    }
  }

  /** Two half arms, red and white, over the way at `s`. */
  private barrier(s: number, down: number): void {
    const turn = (1 - down) * (Math.PI / 2);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const t = side * (7.5 - i * Math.cos(turn));
        const z = DECK + 2 + i * Math.sin(turn);
        const m = (i >> 1) % 2 === 0 ? M.red : M.white;
        this.dot(s, t, z, m, 0.6);
        this.dot(s + 1, t, z, m, 0.6);
        // Down, its shadow lies on the planks.
        if (down === 1) this.dot(s + 2, t, DECK, M.dark, 0.3);
      }
    }
  }

  private lamps(dark: boolean): void {
    const { long } = this.room;
    for (const s of [2, long - 2]) {
      for (const t of [-10.5, 10.5]) {
        this.dot(s, t, DECK + 2, M.steel, 0.3);
        this.dot(s, t, DECK + 3, M.steel, 0.3);
        this.dot(s, t, DECK + 4, dark ? M.dark : M.lamp, dark ? 0.4 : 0.9);
      }
    }
  }
}
