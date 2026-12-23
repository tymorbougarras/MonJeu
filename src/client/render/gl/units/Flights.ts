/**
 * Where every plane is DRAWN: in the air, as planes go.
 *
 * In the game a plane hops along a straight line from tile to tile, at full
 * speed from the first tick on, and is gone the moment it is there. Here it
 * rolls down the runway one sees (places/Estate.ts), takes off, turns onto its
 * way in a wide curve, comes round again to land along the other runway, and
 * rolls out. It leans into its turns, climbs and comes down. It gets there
 * when the game says it does: what the take-off costs it makes up for on the
 * way, a little faster than the others.
 *
 * Bombers go the same way to what they bomb and back, and those that drop
 * soldiers to where they drop them. Fighters twist and turn after whatever
 * they hunt: they are drawn close behind where the game has them, with all
 * angles taken out.
 */

import { unitsOfType } from "../../frame/UnitStates";
import {
  UT_AIRCRAFT_CARRIER,
  UT_AIRPORT,
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_FIGHTER_JET,
  UT_TRANSPORT_PLANE,
  type UnitState,
} from "../../types";
import { Bearing, type Course, shortWay, span } from "./Courses";
import { ahead, bendAt, type Curve, curveTo, type Pose, poseAt } from "./Curve";
import { Fade, type Handover, Slide } from "./Glide";
import { Scope } from "./Scope";

/** A runway, or a deck: from one end to the other, tiles. */
export interface Strip {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A plane, for the tick that begins. */
export interface Flying {
  id: number;
  type: string;
  owner: number;
  x: number;
  y: number;
  heading: number;
  /** Tiles and radians a tick. */
  vx: number;
  vy: number;
  turn: number;
  /** It was put there: a runway nobody had seen has just been laid out. */
  jumps: boolean;
  /** 0 on the ground, 1 at its height. */
  height: Slide;
  /** -1..1: how far it leans, to starboard when more than 0. */
  bank: Slide;
  /** How much of it there is at the end of the tick, 0..1. */
  there: number;
  /** The same, as it is drawn. */
  shows: Fade;
}

/** Wheels that touch the ground, during the tick that begins. */
export interface Touch extends Pose {
  type: string;
}

/** Tiles a tick (AirRules.ts, StrikeRules.ts), and how it turns. */
const CRAFT: Readonly<Record<string, { speed: number; radius: number }>> = {
  [UT_CARGO_PLANE]: { speed: 2, radius: 12 },
  [UT_TRANSPORT_PLANE]: { speed: 1.5, radius: 11 },
  [UT_BOMBER]: { speed: 2, radius: 11 },
};
const PLANES = [...Object.keys(CRAFT), UT_FIGHTER_JET];
const AIR_BASES = [UT_AIRPORT, UT_AIRCRAFT_CARRIER];
/** Shares of a runway: where the wheels leave it and where they touch it,
 *  from the end one comes from, and how much is left at the far end. */
const STARTS = 0.06;
const LIFTS = 0.74;
const TOUCHES = 0.14;
const STOPS = 0.94;
/** Tiles it flies straight on after it, and before it. */
const CLIMBS_OUT = 3;
const FINAL = 7;
/** A runway nobody has drawn yet. */
const USUAL = 13;
/** Speed, share of its own: how much slower or faster than the game it may
 *  fly to be on time, and how it touches the ground. */
const SLOWEST = 0.8;
const FASTEST = 1.45;
const LANDS = 0.6;
/** Tiles a tick: as it starts to roll, and as it leaves the runway. */
const ROLLS = 0.22;
const LEAVES = 0.2;
/** How much its speed changes in a tick, in the air. */
const PULLS = 0.14;
/** Tiles over which it slows down, and comes down, before it lands. */
const SLOWS = 16;
const SINKS = 22;
/** What it climbs in a tick, share of its height. */
const CLIMBS = 0.075;
/** Share of the way to its new lean a plane goes in a tick. */
const LEANS = 0.45;
/** Tiles: a plane this close to its base has just left it, or is there. */
const AT_BASE = 3.5;
const ARRIVED = 5;
/** A new runway is not worth going round again, this close to landing; but
 *  nobody lands where there was never one. */
const COMMITTED = 40;
const LATEST = 10;
/** Ticks: runways are looked for again, and what is called off fades. */
const LOOKS_AGAIN = 8;
const FADES = 8;
/** A deck that has gone this far, or turned by so much, is not where it was to
 *  land. Little by little: one bend is better than ten corrections. */
const DRIFTS = 0.3;
const VEERS = 0.02;
/** After more ticks than that at once, nothing goes on from where it was. */
const TOO_LONG = 20;

/** Share of what a tick tells of when it is to be there that is believed: the
 *  game's tiles are rough. */
const BELIEVES = 0.1;
/** The most it brakes by in a tick on the runway, share of its speed. */
const BRAKES = 0.12;

/** A fighter flies to where its quarry is about to be: so many ticks ahead. */
const AIMS = 4;
/** How many of its tiles tell where it goes. */
const TELL = 6;
/** How fast it takes up a turn, and the most it turns by in a tick; it leans
 *  all the way when it turns by this much. */
const TWISTS = 0.55;
const TIGHTEST = 0.55;
const FULL_LEAN = 0.26;
/** How much faster it flies for every tile it is behind, and at most; and how
 *  much slower at least, shares of its speed. */
const CATCHES_UP = 0.25;
const HURRIES = 1.9;
const IDLES = 0.6;
/** Its speed when the game has it stand still in the air, tiles a tick. */
const STALLS = 1.1;
/** Tiles around the scope in which planes are drawn too: the threads they
 *  leave are as long. */
const THREADS = 50;
/** Tiles: further than that from where the game has it, it is put there. */
const LOSES_IT = 30;

const within = (v: number, least: number, most: number) =>
  Math.min(most, Math.max(least, v));
const smooth = (t: number) => {
  const k = within(t, 0, 1);
  return k * k * (3 - 2 * k);
};

const longOf = (s: Strip) => span(s.x1 - s.x0, s.y1 - s.y0);
const flipped = (s: Strip): Strip => ({
  x0: s.x1,
  y0: s.y1,
  x1: s.x0,
  y1: s.y0,
});
const onto = (s: Strip, share: number): Pose => ({
  x: s.x0 + (s.x1 - s.x0) * share,
  y: s.y0 + (s.y1 - s.y0) * share,
  heading: Math.atan2(s.y1 - s.y0, s.x1 - s.x0),
});

/** All of a way: a run on the ground, the air, a roll on the ground. */
interface Plan {
  start: Pose;
  /** Tiles from the start: off the ground, onto the curve, back on the ground
   *  (or over its target), and at the end. */
  lifts: number;
  curve: Curve;
  joins: number;
  touches: number;
  ends: number;
  /** What it lands on, if it does; `guessed` as no runway was known. */
  strip: Strip | null;
  guessed: boolean;
  /** What it takes off from, as long as its runway is a guess too. */
  home: UnitState | null;
}

interface Goal {
  /** Its number, that of a unit or of a tile; -1: not that. */
  unit: number;
  tile: number;
  x: number;
  y: number;
  base: UnitState | null;
}

/** Everything the planes have to know of the ground. */
export interface Ground {
  /** The runways one sees at an airport: none while nobody has looked. */
  runways(airport: number): readonly Strip[];
  /** Where a carrier is drawn. */
  courseOf(carrier: number): Course | undefined;
  /** From end to end, tiles. */
  deck: number;
}

/** A carrier's deck at the end of the tick that comes. */
interface Deck extends Pose {
  /** Tiles a tick. */
  vx: number;
  vy: number;
}

class Flight implements Flying {
  s = 0;
  v = 0;
  /** Tiles a tick it would have to fly now to be on time. */
  pace = 0;
  heading = 0;
  /** Radians a tick; `turn`, `vx` and `vy`: for as many as are gone by. */
  bends = 0;
  turn = 0;
  vx = 0;
  vy = 0;
  there = 1;
  readonly shows = new Fade();
  leans = 0;
  high = 1;
  readonly bank = new Slide(0);
  readonly height = new Slide(1);
  /** The tick it was last among the units. */
  seen = -1;
  /** The tick it was last listed for. */
  listed = -1;
  /** The tick it is due at its goal. */
  due = -1;
  jumps = false;
  x = 0;
  y = 0;
  /** Where the game had it last. */
  gameX = 0;
  gameY = 0;
  plan: Plan | null = null;
  goal: Goal | null = null;
  /** The deck it lands on: where its plan has it, and where it is, or was when
   *  it was last drawn. */
  deck: Pose | null = null;
  deckNow: Deck | null = null;
  /** What the deck adds to its speed. */
  carriedX = 0;
  carriedY = 0;
  touched = false;
  /** The game is done with it: since when, and whether it was there. */
  gone = -1;
  arrived = false;
  /** A fighter's last places. */
  readonly bearing = new Bearing(TELL);

  constructor(
    readonly id: number,
    readonly type: string,
    public owner: number,
  ) {}
}

export class Flights {
  private readonly flights = new Map<number, Flight>();
  private units: ReadonlyMap<number, UnitState> = new Map();
  private tick = -1;
  private touches: Touch[] = [];

  constructor(
    private readonly mapW: number,
    private readonly ground: Ground,
  ) {}

  /** Whether this unit is drawn from here. */
  drives(unitID: number): boolean {
    return this.flights.has(unitID);
  }

  /** Where wheels touch the ground this tick. */
  get touching(): readonly Touch[] {
    return this.touches;
  }

  /** None of them is drawn from here for a while. */
  clear(): void {
    this.flights.clear();
    this.touches = [];
    this.tick = -Infinity;
  }

  /** Every plane in `scope` at a tick; glide() before they are drawn. Those
   *  that were not in it yet, when it is asked again for the same tick. */
  step(
    units: ReadonlyMap<number, UnitState>,
    tick: number,
    scope = new Scope(),
  ): Flying[] {
    this.units = units;
    const again = tick === this.tick;
    let ticks = again ? 1 : tick - this.tick;
    if (ticks < 1 || ticks > TOO_LONG) {
      this.flights.clear();
      ticks = 1;
    }
    this.tick = tick;
    if (!again) this.touches = [];
    for (const type of PLANES) {
      for (const u of unitsOfType(units, type)) {
        if (!u.isActive || u.waitTicks > 0) continue;
        // In its hangar.
        if (type === UT_BOMBER && !u.targetable) continue;
        let f = this.flights.get(u.id);
        if (f?.seen === tick) continue;
        const x = u.pos % this.mapW;
        if (!scope.has(x, (u.pos - x) / this.mapW, THREADS)) {
          this.flights.delete(u.id);
          continue;
        }
        const isNew = f === undefined || f.gone >= 0;
        if (f === undefined || isNew) {
          f = new Flight(u.id, type, u.ownerID);
          this.flights.set(u.id, f);
        }
        f.seen = tick;
        f.owner = u.ownerID;
        f.jumps = isNew;
        if (type === UT_FIGHTER_JET) this.follow(f, u, isNew);
        else this.steer(f, u, isNew);
        if (isNew) f.height.last = f.height.to = f.high;
      }
    }
    const out: Flight[] = [];
    for (const [id, f] of this.flights) {
      if (f.listed === tick) continue;
      f.listed = tick;
      if (f.seen !== tick && !this.leaves(f, tick)) {
        this.flights.delete(id);
        continue;
      }
      if (f.seen !== tick) f.jumps = false;
      this.settle(f);
      if (f.plan !== null) {
        for (let k = ticks; k > 0; k--) this.fly(f);
      }
      f.there =
        f.gone < 0
          ? 1
          : f.arrived
            ? within((f.plan!.ends - f.s) / 1.5, 0, 1)
            : 1 - (tick - f.gone) / FADES;
      if (f.there <= 0) {
        this.flights.delete(id);
        continue;
      }
      const v = f.v * ticks;
      f.vx = Math.cos(f.heading) * v + f.carriedX * ticks;
      f.vy = Math.sin(f.heading) * v + f.carriedY * ticks;
      f.turn = f.bends * ticks;
      out.push(f);
    }
    return out;
  }

  /** They lean, climb and fade on from how they show as the tick comes. */
  glide(flying: readonly Flying[], over: Handover): void {
    for (const f of flying as readonly Flight[]) {
      f.bank.aim(f.leans, over);
      f.height.aim(f.high, over);
      f.shows.aim(f.there, over.part);
    }
  }

  /** The game is done with this plane; false when nothing more of it shows. */
  private leaves(f: Flight, tick: number): boolean {
    // One that goes down with its carrier is the effects' to show.
    if (f.gone >= 0) {
      return f.type !== UT_BOMBER || this.units.get(f.id)?.isActive === true;
    }
    const { goal, plan } = f;
    // Its soldiers jumped, or it was shot down: the effects show the rest.
    if (plan === null || goal === null || f.type === UT_TRANSPORT_PLANE) {
      return false;
    }
    if (f.type === UT_BOMBER) {
      f.arrived = this.units.get(f.id)?.isActive === true;
      if (!f.arrived) return false;
    } else {
      f.arrived = span(goal.x - f.gameX, goal.y - f.gameY) < ARRIVED;
    }
    f.arrived &&= plan.strip !== null;
    f.gone = tick;
    f.pace = CRAFT[f.type].speed * FASTEST;
    return true;
  }

  // ------------------------------------------------------------ from A to B

  private steer(f: Flight, u: UnitState, isNew: boolean): void {
    const x = u.pos % this.mapW;
    const y = (u.pos - x) / this.mapW;
    const { speed } = CRAFT[u.unitType];
    f.gameX = x;
    f.gameY = y;
    if (isNew) {
      const goal = this.goalOf(u);
      const from = this.homeOf(u);
      if (from !== null && goal !== null && from.id !== goal.unit) {
        this.takeOff(f, from, goal);
      } else {
        // Seen on its way.
        const lastX = u.lastPos % this.mapW;
        const lastY = (u.lastPos - lastX) / this.mapW;
        const moved = u.lastPos !== u.pos;
        const heading = goal
          ? Math.atan2(goal.y - y, goal.x - x)
          : moved
            ? Math.atan2(y - lastY, x - lastX)
            : 0;
        Object.assign(f, { x, y, heading, v: speed, pace: speed });
        if (goal !== null) this.head(f, goal);
      }
    } else if (!this.goesTo(f.goal, u)) {
      // Over its target first, if it is all but there.
      const left = f.plan === null ? 0 : f.plan.touches - f.s;
      if (f.plan?.strip !== null || left < 1 || left > SLOWS) {
        const goal = this.goalOf(u);
        if (goal !== null) this.head(f, goal);
      }
    } else if (f.plan !== null) this.lookAgain(f, u);
    if (f.plan === null || f.goal === null) return;
    // On time: the rest of its way in the ticks the game takes for its own.
    const { goal: to, plan } = f;
    // A carrier sails on.
    const base = to.base === null ? undefined : this.units.get(to.unit);
    if (base !== undefined) {
      to.x = base.pos % this.mapW;
      to.y = (base.pos - to.x) / this.mapW;
    }
    const due = this.tick + span(to.x - x, to.y - y) / speed;
    f.due = f.due < 0 ? due : f.due + (due - f.due) * BELIEVES;
    const ticks = f.due - this.tick;
    const left = plan.touches - f.s;
    f.pace =
      ticks < 0.5
        ? speed * FASTEST
        : within(left / ticks, speed * SLOWEST, speed * FASTEST);
  }

  /** Whether that is where this plane still goes. */
  private goesTo(goal: Goal | null, u: UnitState): boolean {
    return u.targetTile !== null
      ? goal?.tile === u.targetTile
      : u.targetUnitId !== null && goal?.unit === u.targetUnitId;
  }

  private goalOf(u: UnitState): Goal | null {
    const at = (tile: number) => {
      const x = tile % this.mapW;
      return { x, y: (tile - x) / this.mapW };
    };
    // A bomber's base is known all along: first what it is to bomb.
    if (u.targetTile !== null) {
      return { unit: -1, tile: u.targetTile, ...at(u.targetTile), base: null };
    }
    const base =
      u.targetUnitId === null ? undefined : this.units.get(u.targetUnitId);
    if (base === undefined) return null;
    return { unit: base.id, tile: -1, ...at(base.pos), base };
  }

  /** The base it has just left, if any. */
  private homeOf(u: UnitState): UnitState | null {
    const x = u.lastPos % this.mapW;
    const y = (u.lastPos - x) / this.mapW;
    let best: UnitState | null = null;
    let least = AT_BASE;
    for (const type of AIR_BASES) {
      for (const b of unitsOfType(this.units, type)) {
        const bx = b.pos % this.mapW;
        const far = span(bx - x, (b.pos - bx) / this.mapW - y);
        if (far < least) [best, least] = [b, far];
      }
    }
    return best;
  }

  /** What a plane rolls on there; `toward`: where it comes from or goes to. */
  private stripOf(
    base: UnitState,
    id: number,
    toward: { x: number; y: number },
  ): Strip {
    if (base.unitType === UT_AIRCRAFT_CARRIER) {
      const c = this.deckOf(base.id);
      if (c !== null) {
        const half = this.ground.deck / 2;
        const p = ahead(c, -half);
        const q = ahead(c, half);
        return { x0: p.x, y0: p.y, x1: q.x, y1: q.y };
      }
    }
    const laid = this.ground.runways(base.id);
    if (laid.length > 0) return laid[id % laid.length];
    const x = base.pos % this.mapW;
    const y = (base.pos - x) / this.mapW;
    const heading = Math.atan2(toward.y - y, toward.x - x);
    const p = ahead({ x, y, heading }, -USUAL / 2);
    const q = ahead({ x, y, heading }, USUAL / 2);
    return { x0: p.x, y0: p.y, x1: q.x, y1: q.y };
  }

  /** An airport nobody has looked at yet has no runway, nor is a carrier
   *  drawn that has just come into view. */
  private isUnseen(base: UnitState): boolean {
    return base.unitType === UT_AIRCRAFT_CARRIER
      ? this.deckOf(base.id) === null
      : this.ground.runways(base.id).length === 0;
  }

  private deckOf(carrier: number): Deck | null {
    const c = this.ground.courseOf(carrier);
    if (c === undefined) return null;
    const { x, y, vx, vy, heading, turn } = c;
    return { ...{ x: x + vx, y: y + vy, vx, vy }, heading: heading + turn };
  }

  /** Somebody looks at last: what is on the ground there, or all but, is put
   *  on the runway that has just been laid out. */
  private settle(f: Flight): void {
    const { plan, goal } = f;
    if (plan === null || goal === null) return;
    if (plan.home !== null && f.s < plan.lifts) {
      if (this.isUnseen(plan.home)) return;
      const share = f.s / plan.lifts;
      const { v } = f;
      this.takeOff(f, plan.home, goal);
      f.s = share * f.plan!.lifts;
      f.v = v;
      f.jumps = true;
    } else if (plan.guessed && plan.touches - f.s < LATEST) {
      if (goal.base === null || this.isUnseen(goal.base)) return;
      const left = plan.ends - f.s;
      const down = onto(this.waysOn(goal.base, f.id, goal)[0], TOUCHES);
      f.plan = this.planFrom(f, ahead(down, -LATEST - FINAL), 0, 0, goal);
      f.s = Math.max(0, f.plan.ends - left);
      f.jumps = true;
    }
  }

  /** Both ways along a runway; a deck only has one. */
  private waysOn(base: UnitState, id: number, toward: Pose | Goal): Strip[] {
    const strip = this.stripOf(base, id, toward);
    return base.unitType === UT_AIRCRAFT_CARRIER
      ? [strip]
      : [strip, flipped(strip)];
  }

  private takeOff(f: Flight, from: UnitState, goal: Goal): void {
    let best: Plan | null = null;
    for (const strip of this.waysOn(from, f.id, goal)) {
      const start = onto(strip, STARTS);
      const lifts = longOf(strip) * (LIFTS - STARTS);
      const plan = this.planFrom(f, start, lifts, lifts + CLIMBS_OUT, goal);
      if (best === null || plan.touches < best.touches) best = plan;
    }
    const plan = best!;
    if (this.isUnseen(from)) plan.home = from;
    this.aimAt(f, goal);
    f.plan = plan;
    f.high = 0;
    f.touched = false;
    // With too little time to make up for it, it is already rolling.
    const { speed } = CRAFT[f.type];
    const x = from.pos % this.mapW;
    const y = (from.pos - x) / this.mapW;
    const ticks = span(goal.x - x, goal.y - y) / speed;
    const spare = plan.touches - ticks * speed * (FASTEST - 0.1);
    f.s = within(spare, 0, plan.lifts * 0.8);
    f.v = ROLLS;
    this.put(f);
  }

  private aimAt(f: Flight, goal: Goal): void {
    const same = f.goal?.unit === goal.unit && f.goal.tile === goal.tile;
    if (!same) f.due = -1;
    f.goal = goal;
  }

  /** From where it is now to its goal. */
  private head(f: Flight, goal: Goal): void {
    this.aimAt(f, goal);
    f.touched = false;
    const { x, y, heading } = f;
    f.plan = this.planFrom(f, { x, y, heading }, 0, 0, goal);
    f.s = 0;
  }

  private planFrom(
    f: Flight,
    start: Pose,
    lifts: number,
    joins: number,
    goal: Goal,
  ): Plan {
    const from = ahead(start, joins);
    const far = span(goal.x - from.x, goal.y - from.y);
    const radius = within(far / 5, 5, CRAFT[f.type].radius);
    if (goal.base === null) {
      const heading = Math.atan2(goal.y - from.y, goal.x - from.x);
      const curve = curveTo(from, { x: goal.x, y: goal.y, heading }, radius);
      const touches = joins + curve.long;
      return {
        ...{ start, lifts, curve, joins, touches },
        ends: touches,
        strip: null,
        guessed: false,
        home: null,
      };
    }
    const guessed = this.isUnseen(goal.base);
    let best: Plan | null = null;
    for (const strip of this.waysOn(goal.base, f.id, start)) {
      const down = onto(strip, TOUCHES);
      const final = Math.min(FINAL, far / 6);
      const curve = curveTo(from, ahead(down, -final), radius);
      const touches = joins + curve.long + final;
      if (best !== null && best.touches <= touches) continue;
      const ends = touches + longOf(strip) * (STOPS - TOUCHES);
      best = {
        ...{ start, lifts, curve, joins, touches, ends },
        ...{ strip, guessed, home: null },
      };
    }
    const isDeck = goal.base.unitType === UT_AIRCRAFT_CARRIER;
    f.deck = f.deckNow = isDeck ? this.deckOf(goal.base.id) : null;
    return best!;
  }

  /** The runway has been drawn meanwhile, or the carrier has moved on. */
  private lookAgain(f: Flight, u: UnitState): void {
    const { plan } = f;
    const base = f.goal?.base;
    if (!base || !plan?.strip || f.s < plan.lifts) return;
    const left = plan.touches - f.s;
    if (left < LATEST) return;
    if (base.unitType === UT_AIRCRAFT_CARRIER) {
      const { deck } = f;
      if (deck !== null && left < COMMITTED) return;
      const c = this.deckOf(base.id);
      if (c === null) return;
      if (
        deck !== null &&
        span(c.x - deck.x, c.y - deck.y) <= DRIFTS &&
        Math.abs(shortWay(c.heading - deck.heading)) <= VEERS
      ) {
        return;
      }
    } else {
      // Not laid out until somebody looks: then at once.
      const { guessed, strip: known } = plan;
      if (!guessed && left < COMMITTED) return;
      if (!guessed && (this.tick + f.id) % LOOKS_AGAIN !== 0) return;
      const laid = this.ground.runways(base.id);
      if (laid.length === 0) return;
      const s = laid[f.id % laid.length];
      const isAt = (x: number, y: number) =>
        Math.abs(known.x0 - x) + Math.abs(known.y0 - y) < 0.1;
      if (isAt(s.x0, s.y0) || isAt(s.x1, s.y1)) return;
    }
    const goal = this.goalOf(u);
    if (goal !== null) this.head(f, goal);
  }

  /** One tick further along its plan. */
  private fly(f: Flight): void {
    const plan = f.plan!;
    const { speed } = CRAFT[f.type];
    const { s } = f;
    if (s < plan.lifts) {
      // Full power from standing to flying speed.
      const k = Math.min(1, (s + ROLLS) / plan.lifts);
      f.v = Math.sqrt(ROLLS * ROLLS + (speed * speed - ROLLS * ROLLS) * k);
    } else if (plan.strip !== null && s >= plan.touches) {
      const left = (plan.ends - s) / (plan.ends - plan.touches);
      f.v = Math.max(
        ...[LEAVES, f.v - BRAKES * speed],
        speed * LANDS * Math.sqrt(Math.max(0, left)),
      );
    } else {
      let want = f.pace;
      if (plan.strip !== null) {
        const near = (plan.touches - s) / SLOWS;
        if (near < 1) want = Math.min(want, speed * (LANDS + near));
      }
      f.v += within(want - f.v, -PULLS * speed, PULLS * speed);
    }
    f.s += f.v;
    const { heading: was } = f;
    this.put(f);
    f.bends = f.v * bendAt(plan.curve, f.s - plan.joins);
    const aloft = f.s >= plan.lifts;
    if (aloft) f.high = Math.min(1, f.high + CLIMBS);
    if (plan.strip !== null) {
      f.high = Math.min(f.high, smooth((plan.touches - f.s) / SINKS));
      if (!f.touched && f.s >= plan.touches) {
        f.touched = true;
        const { x, y, heading, type } = f;
        this.touches.push({ x, y, heading, type });
      }
      this.withDeck(f, was);
    }
    this.leanTo(f, (f.bends * plan.curve.radius) / (f.v * 0.9));
  }

  private leanTo(f: Flight, lean: number): void {
    const to = f.high < 0.25 ? 0 : within(lean, -1, 1);
    f.leans += (to - f.leans) * LEANS;
  }

  private put(f: Flight): void {
    const { start, joins, curve } = f.plan!;
    const p = f.s < joins ? ahead(start, f.s) : poseAt(curve, f.s - joins);
    f.x = p.x;
    f.y = p.y;
    f.heading = p.heading;
  }

  /** A carrier takes what lands on it along, as it sails and as it turns: the
   *  nearer it is, the more it goes by where the deck is now. One that has
   *  been sunk is where it was. `headed`: the way it pointed a tick ago. */
  private withDeck(f: Flight, headed: number): void {
    const { deck: was, goal, plan } = f;
    if (!goal?.base || was === null) return;
    const seen = this.deckOf(goal.base.id);
    if (seen !== null) f.deckNow = seen;
    const now = f.deckNow!;
    const near = within(1 - (plan!.touches - f.s) / COMMITTED, 0, 1);
    const k = smooth(near);
    const turned = shortWay(now.heading - was.heading);
    const [cos, sin] = [Math.cos(turned), Math.sin(turned)];
    const [ax, ay] = [f.x - was.x, f.y - was.y];
    const offX = now.x + ax * cos - ay * sin - f.x;
    const offY = now.y + ax * sin + ay * cos - f.y;
    f.x += offX * k;
    f.y += offY * k;
    // It points the way it goes.
    const [ux, uy] = [Math.cos(f.heading), Math.sin(f.heading)];
    const comes = near < 1 ? (6 * near * (1 - near)) / COMMITTED : 0;
    // Not the way the deck sails: only the bend of its own way.
    const dx =
      ux + (ux * cos - uy * sin - ux) * k + (offX - now.x + was.x) * comes;
    const dy =
      uy + (ux * sin + uy * cos - uy) * k + (offY - now.y + was.y) * comes;
    f.heading = Math.atan2(dy, dx);
    f.bends = shortWay(f.heading - headed);
    f.carriedX = seen === null ? 0 : now.vx * k;
    f.carriedY = seen === null ? 0 : now.vy * k;
  }

  // --------------------------------------------------------------- fighters

  private follow(f: Flight, u: UnitState, isNew: boolean): void {
    const x = u.pos % this.mapW;
    const y = (u.pos - x) / this.mapW;
    const lastX = u.lastPos % this.mapW;
    const lastY = (u.lastPos - lastX) / this.mapW;
    if (isNew || span(x - f.x, y - f.y) > LOSES_IT) {
      const from = isNew ? this.homeOf(u) : null;
      const deck = from === null ? undefined : this.ground.courseOf(from.id);
      const heading =
        deck?.heading ??
        (u.pos === u.lastPos ? 0 : Math.atan2(y - lastY, x - lastX));
      f.bearing.clear();
      f.bearing.add(lastX, lastY);
      f.bearing.add(x, y);
      Object.assign(f, {
        ...{ x: deck?.x ?? x, y: deck?.y ?? y, heading },
        ...{ v: STALLS, bends: 0, jumps: true },
        high: from === null ? 1 : 0.1,
      });
      return;
    }
    const b = f.bearing;
    b.add(x, y);
    // It flies as planes do, the way it points, to where the game's will be.
    const [aimX, aimY] = [b.x + b.vx * AIMS - f.x, b.y + b.vy * AIMS - f.y];
    const off = shortWay(Math.atan2(aimY, aimX) - f.heading);
    f.bends += TWISTS * TWISTS * off - 2 * TWISTS * f.bends;
    f.bends = within(f.bends, -TIGHTEST, TIGHTEST);
    f.heading += f.bends;
    const speed = Math.max(STALLS, span(b.vx, b.vy));
    const behind =
      (b.x - f.x) * Math.cos(f.heading) + (b.y - f.y) * Math.sin(f.heading);
    const want = speed + (behind - f.v) * CATCHES_UP;
    const fair = within(want, speed * IDLES, speed * HURRIES);
    f.v += within(fair - f.v, -PULLS * speed, PULLS * speed);
    f.x += Math.cos(f.heading) * f.v;
    f.y += Math.sin(f.heading) * f.v;
    f.high = Math.min(1, f.high + CLIMBS * 1.6);
    this.leanTo(f, f.bends / FULL_LEAN);
  }
}
