/**
 * FrontLines — where countries fight, how hard, and in what way.
 *
 * The map is cut into squares of CELL tiles. A square where land changes
 * hands is a stretch of front. How fierce its war is comes from the troops
 * that strike each other (warHeat.ts); each tick a stretch has its share of
 * that, by who really stands there and how fast the line moves. That gives a
 * kind of fighting, a strength, and one hottest place per war. The size
 * allowed to its effects comes from the room: a long front may show off, an
 * islet may not.
 *
 * No WebGL, no drawing: battle.ts has the looks.
 */

import { Concern, concernOf, Grade, gradeShown, warHeat } from "./warHeat";

/** Side of a stretch of front, tiles: the living army's own cells. */
export const CELL = 8;

export enum FrontKind {
  /** Nobody stands in the way: the line just walks. */
  Advance,
  /** A few shots here and there. */
  Skirmish,
  /** Two armies facing each other: volleys, mortars. */
  Battle,
  /** The line gives way: a spearhead rushing through. */
  Breakthrough,
  /** Against a fort, a coastal battery or a city's walls. */
  Siege,
  /** Both sides attack with all they have: the ground burns. */
  Furnace,
}

/** What the map knows about a place. */
export interface FrontSense {
  /** smallID of the tile's owner, 0 for nobody's. */
  ownerAt(x: number, y: number): number;
  /** Troops a tile that `owner` has around there. */
  troopsAt(owner: number, x: number, y: number): number;
  /** Troops of `a`'s attack on `b` under way, 0 without one. */
  attack(a: number, b: number): number;
  /** Troops a tile, on average, over the whole world. */
  usual(): number;
  /** Troops a country has at home, and with those under way. */
  home(owner: number): number;
  army(owner: number): number;
  /** A great army of the day (warHeat.ts). */
  great(): number;
  /** smallID of the player, 0 when nobody plays. */
  me(): number;
  tilesOf(owner: number): number;
}

export interface Stretch {
  readonly key: number;
  /** Who takes, and from whom (0: nobody's land). */
  taker: number;
  loser: number;
  /** The last place taken. */
  x: number;
  y: number;
  /** Way the line moves, tiles, smoothed. */
  dx: number;
  dy: number;
  /** Tiles taken a tick, and taken back, smoothed. */
  pace: number;
  back: number;
  /** Ticks since a tile last changed hands. */
  still: number;
  /** 0..1: how hard they fight, smoothed. */
  heat: number;
  kind: FrontKind;
  /** Share of the strength on the taker's side, 0..1. */
  balance: number;
  /** The hottest place of its war, when that war has one. */
  hottest: boolean;
  /** Whose war it is. */
  concern: Concern;
  /** Largest burst its war has room for, tiles. */
  room: number;
}

/** A square forgets its moves by this much a tick. */
const FORGETS = 0.86;
/** Ticks without a change after which a stretch is over: no attack goes on
 *  there, or one does but the line may just be holding. */
const OVER = 14;
const HELD = 160;
/** How fast the heat follows what happens: a blow has to last some seconds
 *  before the ground burns, and the fire dies down sooner than it caught. */
const WARMS = 0.05;
const COOLS = 0.12;
/** A front that nobody looks at is judged once in so many ticks, and changes
 *  by as much as in all of them. */
const UNSEEN_EVERY = 4;
const FORGETS_UNSEEN = FORGETS ** UNSEEN_EVERY;
/** Armies stand evenly along a border, battles don't: the fight gathers in
 *  places this far apart, tiles, that shift within this many ticks. */
const GATHERS = 30;
const SHIFTS = 260;
/** A war shorter than this many squares has no "hottest place". */
const LONG_ENOUGH = 3;
/** The heat a war has a hottest place from: the player's, and the others'. */
const HEARTH = 0.6;
const HEARTH_OF_OTHERS = 0.9;
/** A furnace is a place, not a whole line: this share of it, so many at most. */
const BURNS = 0.2;
const MOST_BURN = 5;

function dice(x: number, y: number, z: number): number {
  const h =
    Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ (z * 1274126177);
  const m = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((m ^ (m >>> 16)) >>> 0) / 4294967296;
}

/** 0..1, smooth over the map: where the armies throw their weight now. */
export function gathering(x: number, y: number, tick: number): number {
  const gx = x / GATHERS;
  const gy = y / GATHERS;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const fx = ease(gx - x0);
  const fy = ease(gy - y0);
  const at = (z: number) =>
    (dice(x0, y0, z) * (1 - fx) + dice(x0 + 1, y0, z) * fx) * (1 - fy) +
    (dice(x0, y0 + 1, z) * (1 - fx) + dice(x0 + 1, y0 + 1, z) * fx) * fy;
  const t = tick / SHIFTS;
  const z = Math.floor(t);
  const f = ease(t - z);
  return at(z) * (1 - f) + at(z + 1) * f;
}

const KINDS: Readonly<Record<Grade, FrontKind>> = {
  [Grade.Advance]: FrontKind.Advance,
  [Grade.Skirmish]: FrontKind.Skirmish,
  [Grade.Battle]: FrontKind.Battle,
  [Grade.Furnace]: FrontKind.Furnace,
};

export class FrontLines {
  readonly stretches = new Map<number, Stretch>();
  private ticks = 0;

  constructor(private readonly sense: FrontSense) {}

  clear(): void {
    this.stretches.clear();
  }

  /** One tile changed hands. */
  taken(x: number, y: number, from: number, to: number): void {
    if (from === to || to === 0) return;
    const key = ((y / CELL) | 0) * 8192 + ((x / CELL) | 0);
    const s = this.stretches.get(key);
    if (s === undefined) {
      this.stretches.set(key, {
        key,
        taker: to,
        loser: from,
        x,
        y,
        dx: 0,
        dy: 0,
        pace: 1,
        back: 0,
        still: 0,
        heat: this.nextDoor(key, from, to),
        kind: FrontKind.Advance,
        balance: 1,
        hottest: false,
        concern: concernOf(this.sense.me(), from, to),
        room: 1.6,
      });
      return;
    }
    s.still = 0;
    if (to === s.loser && from === s.taker) {
      // Taken back: the other side has its say.
      s.back++;
      if (s.back > s.pace) {
        s.taker = to;
        s.loser = from;
        const was = s.back;
        s.back = s.pace;
        s.pace = was;
        s.dx = -s.dx;
        s.dy = -s.dy;
      }
    } else {
      if (from !== 0 || s.loser === 0) s.loser = from;
      s.taker = to;
      s.pace++;
    }
    s.dx = s.dx * 0.8 + (x - s.x) * 0.2;
    s.dy = s.dy * 0.8 + (y - s.y) * 0.2;
    s.x = x;
    s.y = y;
  }

  /** A line that moves on into this square brings its fight with it. */
  private nextDoor(key: number, from: number, to: number): number {
    let heat = 0;
    for (const row of [-8192, 0, 8192]) {
      for (const col of [-1, 0, 1]) {
        const s = this.stretches.get(key + row + col);
        if (s?.taker === to && s.loser === from) heat = Math.max(heat, s.heat);
      }
    }
    return heat;
  }

  /** Once a tick: who fights how hard, where. `seen`: what is in view. */
  tick(seen: (x: number, y: number) => boolean = () => true): void {
    this.ticks++;
    const wars = new Map<number, Stretch[]>();
    for (const [key, s] of this.stretches) {
      s.still++;
      s.hottest = false;
      const near = seen(s.x, s.y);
      if (near || (this.ticks + key) % UNSEEN_EVERY === 0) {
        s.pace *= near ? FORGETS : FORGETS_UNSEEN;
        s.back *= near ? FORGETS : FORGETS_UNSEEN;
        // The line may have moved on without this square.
        const check = s.still > 10 && (this.ticks + key) % 6 < (near ? 1 : 2);
        const over = s.still > (this.fought(s) ? HELD : OVER);
        if (over || (check && !this.settle(s))) {
          this.stretches.delete(key);
          continue;
        }
        this.judge(s, near ? 1 : UNSEEN_EVERY);
      }
      if (s.loser === 0) continue;
      const war =
        Math.min(s.taker, s.loser) * 65536 + Math.max(s.taker, s.loser);
      const list = wars.get(war);
      if (list === undefined) wars.set(war, [s]);
      else list.push(s);
    }
    for (const list of wars.values()) this.measure(list);
  }

  private fought(s: Stretch): boolean {
    return (
      s.loser !== 0 &&
      (this.sense.attack(s.taker, s.loser) > 0 ||
        this.sense.attack(s.loser, s.taker) > 0)
    );
  }

  /** Puts a quiet stretch back on the line; false when it isn't there. */
  private settle(s: Stretch): boolean {
    const { sense } = this;
    for (let r = 0; r <= 5; r++) {
      for (let i = 0; i < Math.max(1, r * 4); i++) {
        const a = (i / Math.max(1, r * 4)) * Math.PI * 2;
        const x = Math.round(s.x + Math.cos(a) * r);
        const y = Math.round(s.y + Math.sin(a) * r);
        if (sense.ownerAt(x, y) !== s.taker) continue;
        for (const [ox, oy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          if (sense.ownerAt(x + ox, y + oy) !== s.loser) continue;
          s.x = x;
          s.y = y;
          s.dx = ox * 0.5;
          s.dy = oy * 0.5;
          return true;
        }
      }
    }
    return false;
  }

  /** `ticks`: how many have passed since it was last judged. */
  private judge(s: Stretch, ticks: number): void {
    const { sense } = this;
    s.concern = concernOf(sense.me(), s.taker, s.loser);
    if (s.loser === 0) {
      s.heat *= (1 - COOLS) ** ticks;
      s.kind = FrontKind.Advance;
      s.balance = 1;
      return;
    }
    const usual = Math.max(1e-6, sense.usual());
    // What stands on each side of the line there.
    const long = Math.hypot(s.dx, s.dy) || 1;
    const ax = (s.dx / long) * 4;
    const ay = (s.dy / long) * 4;
    const taker = sense.troopsAt(s.taker, s.x - ax, s.y - ay) / usual;
    const loser = sense.troopsAt(s.loser, s.x + ax, s.y + ay) / usual;
    s.balance = taker / Math.max(1e-6, taker + loser);
    // It takes two to fight: an army nobody faces makes no noise.
    const clash = Math.min(1, taker, loser * 1.6);
    let want = this.war(s) * Math.sqrt(clash);
    want *= 0.6 + 0.6 * gathering(s.x, s.y, this.ticks);
    // Holding a line that nobody pushes any more.
    if (s.still > 25) want *= 0.75;
    const follows = 1 - (1 - (want > s.heat ? WARMS : COOLS)) ** ticks;
    s.heat += (Math.min(1, want) - s.heat) * follows;

    const grade = gradeShown(s.heat, s.concern);
    const gives =
      s.concern !== Concern.Others && s.pace > 9 && s.pace > s.back * 4;
    s.kind =
      gives && grade === Grade.Battle ? FrontKind.Breakthrough : KINDS[grade];
  }

  /** How fierce the war is that this stretch belongs to, whoever began it. */
  private war({ taker, loser, concern }: Stretch): number {
    const { sense } = this;
    const mine = concern === Concern.Mine ? sense.army(sense.me()) : 0;
    const great = sense.great();
    const blow = (from: number, to: number) =>
      warHeat({
        sent: sense.attack(from, to),
        answer: sense.attack(to, from),
        home: sense.home(to),
        great,
        mine,
      });
    return Math.max(blow(taker, loser), blow(loser, taker));
  }

  /** A whole war: its hottest place, and the room it has. */
  private measure(list: Stretch[]): void {
    const { sense } = this;
    let top = list[0];
    for (const s of list) if (s.heat > top.heat) top = s;
    const from = top.concern === Concern.Mine ? HEARTH : HEARTH_OF_OTHERS;
    if (list.length >= LONG_ENOUGH && top.heat > from) top.hottest = true;
    this.gatherFire(list);
    // As much as the line is long, and as the smaller country is wide.
    const land = Math.min(
      sense.tilesOf(list[0].taker),
      sense.tilesOf(list[0].loser),
    );
    const room = Math.min(
      1.1 + Math.sqrt(list.length) * 0.95,
      1.1 + Math.sqrt(land) * 0.045,
    );
    for (const s of list) {
      // Many troops on a small front still make themselves heard.
      s.room = Math.min(7, room * (0.8 + 0.5 * s.heat));
    }
  }
  /** Only its hottest places burn: the rest of the line is a battle. */
  private gatherFire(list: Stretch[]): void {
    const burning = list.filter((s) => s.kind === FrontKind.Furnace);
    const most = Math.min(MOST_BURN, Math.ceil(list.length * BURNS));
    if (burning.length <= most) return;
    burning.sort((a, b) => b.heat - a.heat);
    for (const s of burning.slice(most)) s.kind = FrontKind.Battle;
  }
}
