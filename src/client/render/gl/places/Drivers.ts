/**
 * Drivers — the cars of a road that has a level crossing. Anywhere else cars
 * are only in the shader (road.frag.glsl): what drives past a place follows
 * from the clock. These are the very same cars, but they can wait: they brake
 * before a crossing that is shut, stand in a queue, and then drive a little
 * faster until they are where they would have been.
 *
 * Lengths are pixels along the road, times seconds of the game.
 */

import { Grade, type Road } from "./Plan";

/** What they are for those that nothing holds up: as in road.frag.glsl. */
const SPEED = { [Grade.Track]: 4, [Grade.Road]: 9, [Grade.Highway]: 15 };
const APART = { [Grade.Track]: 44, [Grade.Road]: 44, [Grade.Highway]: 30 };
/** A lorry is longer than a car. */
const LORRY = 6;
const CAR = 3;
/** Between one that waits and the next. */
const GAP = 3.2;
/** How hard they pull away and brake, against their speed. */
const PULLS = 1.4;
const BRAKES = 2;
/** How much faster they drive when they are late. */
const HURRY = 0.7;
/** The light of a car is seen before the car is. */
const AHEAD = 8;
/** The longest step. */
const STEP = 0.1;
/** Longer than this without a look, seconds: they start anew. */
const FORGETS = 3;

/** Cars of a queue as the shader reads them: never two in one cell. */
export const CELL = 6;
/** Cells of one side of the road, behind the place of its first. */
export const CELLS = 256;
/** Cells before that of the road's first pixel. */
export const LEAD_IN = 3;

/** Where cars may have to stop, as far along as their way counts. */
export interface Stop {
  at: number;
  shut: boolean;
}

interface CarOn {
  n: number;
  kind: number;
  size: number;
  /** Its front, and how fast it goes. */
  x: number;
  v: number;
}

/** road.frag.glsl's, to the bit. */
export function diceOf(x: number, y: number): number {
  const qx = (Math.floor(x * 4) + 65536) >>> 0;
  const qy = (Math.floor(y * 4) + 65536) >>> 0;
  let h = (Math.imul(qx, 0x9e3779b1) + Math.imul(qy, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return ((h ^ (h >>> 12)) >>> 8) / 16777216;
}

/** Those who drive one way: the way of the road (1), or against it. */
class Side {
  /** The first one ahead, that is farthest along. */
  readonly cars: CarOn[] = [];
  /** The next one that comes. */
  private next = 0;
  /** From where to where the road goes, as they count. */
  readonly from: number;
  readonly to: number;

  constructor(
    private readonly road: Road,
    private readonly way: 1 | -1,
  ) {
    const { spans } = road;
    const last = spans[spans.length - 1];
    const long = Math.hypot(last.bx - last.ax, last.by - last.ay);
    const ends = [spans[0].along, last.along + long];
    this.from = way > 0 ? ends[0] : -ends[1];
    this.to = way > 0 ? ends[1] : -ends[0];
  }

  /** Where car `n` is at `now` if nothing ever held it up. */
  private free(n: number, now: number): number {
    const { grade, seed } = this.road.spans[0];
    const apart = APART[grade as keyof typeof APART];
    const front = apart - 9 * diceOf(n, 5) - 7;
    return n * apart + front + now * SPEED[grade as keyof typeof SPEED] - seed;
  }

  /** Whether there is a car `n`, and which. */
  private carOf(n: number, x: number): CarOn | null {
    const { grade, seed, busy } = this.road.spans[0];
    const full =
      grade === Grade.Highway ? 0.3 + 0.05 * busy : 0.16 + 0.07 * busy;
    if (diceOf(n, seed + this.way * 3) > full) return null;
    const kind = diceOf(n + 17, seed);
    const size = kind < 0.16 && grade !== Grade.Track ? LORRY : CAR;
    return { n, kind, size, x, v: SPEED[grade as keyof typeof SPEED] };
  }

  start(now: number): void {
    const { grade, seed } = this.road.spans[0];
    const apart = APART[grade as keyof typeof APART];
    const speed = SPEED[grade as keyof typeof SPEED];
    this.cars.length = 0;
    let n = Math.ceil((this.to + LORRY + seed - now * speed) / apart);
    for (; ; n--) {
      const x = this.free(n, now);
      if (x < this.from - AHEAD) break;
      const car = this.carOf(n, x);
      if (car !== null && x - car.size <= this.to) this.cars.push(car);
    }
    this.next = n;
  }

  step(now: number, dt: number, stops: readonly Stop[]): void {
    const { cars, from, to } = this;
    const { grade } = this.road.spans[0];
    const speed = SPEED[grade as keyof typeof SPEED];
    const brakes = 2 * BRAKES * speed;
    let ahead: CarOn | null = null;
    for (const car of cars) {
      const free = this.free(car.n, now);
      const late = free - car.x - speed * dt;
      const want = speed * (1 + HURRY * Math.min(1, Math.max(0, late / 6)));
      // How far it may go until it has to stand.
      let room = Infinity;
      if (ahead !== null) {
        const behind = ahead.x - ahead.size - GAP - car.x;
        room = Math.max(0, behind) + (ahead.v * ahead.v) / brakes;
      }
      for (const { at, shut } of stops) {
        // Too late to brake: it is over the tracks before the train is.
        const left = at - car.x;
        if (!shut || !(left > -0.01)) continue;
        if ((car.v * car.v) / brakes > left + 0.7) continue;
        room = Math.min(room, Math.max(0, left));
      }
      const most = Math.sqrt(brakes * room);
      car.v = Math.min(want, car.v + PULLS * speed * dt, most);
      let x = Math.min(free, car.x + Math.min(car.v * dt, room));
      if (ahead !== null) x = Math.min(x, ahead.x - ahead.size - GAP);
      car.x = Math.max(car.x, x);
      if (free - car.x < 0.01 && car.v >= speed * 0.98) {
        car.x = free;
        car.v = speed;
      }
      ahead = car;
    }
    while (cars.length > 0 && cars[0].x - cars[0].size > to) cars.shift();
    // Those that come; where there is no room for one, it went another way.
    for (; ; this.next--) {
      const x = this.free(this.next, now);
      if (x < from - AHEAD) break;
      const car = this.carOf(this.next, x);
      if (car === null) continue;
      const last = cars[cars.length - 1];
      const room = last === undefined || last.x - last.size - GAP - AHEAD > x;
      const over = stops.some(({ at, shut }) => shut && !(at > x + AHEAD));
      if (room && !over) cars.push(car);
    }
  }
}

export class Drivers {
  private readonly sides: readonly [Side, Side];
  private now = -Infinity;

  constructor(private readonly road: Road) {
    this.sides = [new Side(road, 1), new Side(road, -1)];
  }

  /** Whether anyone drives here at all, and the shader has room for them. */
  get any(): boolean {
    const { grade, busy } = this.road.spans[0];
    const { from, to } = this.sides[0];
    const few = busy === 0 || (grade === Grade.Track && busy < 2);
    return !few && to - from < (CELLS - 8) * CELL;
  }

  /** To second `now`. `there`, `back`: where those stop who drive along the
   *  road, and those who come the other way. */
  step(now: number, there: readonly Stop[], back: readonly Stop[]): void {
    const all = now - this.now;
    if (all < 0 || all > FORGETS) {
      for (const side of this.sides) side.start(now);
    } else {
      const n = Math.ceil(all / STEP);
      for (let i = 1; i <= n; i++) {
        const t = this.now + (all * i) / n;
        this.sides[0].step(t, all / n, there);
        this.sides[1].step(t, all / n, back);
      }
    }
    this.now = now;
  }

  /** Where they are: how far along their way each front is, for tests. */
  fronts(way: 1 | -1): number[] {
    return this.sides[way > 0 ? 0 : 1].cars.map((c) => c.x);
  }

  /** Two times CELLS numbers for the shader, from `at` on: for either side
   *  where its cells begin, then for each cell 0 or the car whose front is in
   *  it: 1, how far into the cell, and 8 times which one it is. */
  write(out: Float32Array, at: number): void {
    out.fill(0, at, at + 2 * CELLS);
    this.sides.forEach(({ from, cars }, i) => {
      const base = at + i * CELLS;
      out[base] = from;
      for (const { x, kind } of cars) {
        const cell = Math.floor((x - from) / CELL);
        const k = LEAD_IN + cell;
        if (k < 1 || k >= CELLS) continue;
        out[base + k] =
          1 + (x - from - cell * CELL) + 8 * Math.floor(kind * 1000);
      }
    });
  }
}
