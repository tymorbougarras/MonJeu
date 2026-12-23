/**
 * How what moves gets from one tick to the next: along a curve that starts at
 * the place AND at the speed it shows at when a tick comes, and ends where it
 * is to be at the end of it, at the speed it then goes. So nothing ever jumps,
 * nor starts, stops or turns at once, however the ticks come.
 *
 * That curve is the same mix of four numbers (from where, how fast, to where,
 * how fast) for all that moves: Glide is its weights at one moment. Worked out
 * once a picture, it goes to the shaders as it is (uGlide).
 */

/** Weights of: where from, its speed there, where to, its speed there. */
export type Glide = readonly [number, number, number, number];

/** What a tick that comes takes over from the last one (TickClock.ts). */
export interface Handover {
  /** How far into the tick that begins it is drawn from; mostly below 0. */
  from: number;
  /** Where things show, by the numbers of the last tick... */
  place: Glide;
  /** ...and how fast they go there, a tick that begins. */
  speed: Glide;
  /** How much of the last tick was drawn, 0..1. */
  part: number;
}

/** Nothing has moved yet. */
export const STILL: Handover = {
  ...{ from: 0, place: [0, 0, 1, 0], speed: [0, 0, 0, 1], part: 1 },
};

/** How much of a tick that is drawn from `from` on has been. */
export const partOf = (along: number, from: number) =>
  Math.min(1, Math.max(0, (along - from) / (1 - from)));

/** `along` a tick that is drawn from `from` on: TickClock.along(). */
export function glideAt(along: number, from: number): Glide {
  if (along >= 1) return [0, 0, 1, along - 1];
  const long = 1 - from;
  const t = Math.max(0, (along - from) / long);
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    2 * t3 - 3 * t2 + 1,
    (t3 - 2 * t2 + t) * long,
    3 * t2 - 2 * t3,
    (t3 - t2) * long,
  ];
}

/** Weights of the speed at that moment, a tick. */
export function speedAt(along: number, from: number): Glide {
  if (along >= 1) return [0, 0, 0, 1];
  const long = 1 - from;
  const t = Math.max(0, (along - from) / long);
  const t2 = t * t;
  return [
    (6 * t2 - 6 * t) / long,
    3 * t2 - 4 * t + 1,
    (6 * t - 6 * t2) / long,
    3 * t2 - 2 * t,
  ];
}

export const mixOf = (
  g: Glide,
  last: number,
  lastSpeed: number,
  to: number,
  speed: number,
) => g[0] * last + g[1] * lastSpeed + g[2] * to + g[3] * speed;

/** One number that glides: a height, a lean, how much of it there is. */
export class Slide {
  last: number;
  lastSpeed = 0;
  speed = 0;

  constructor(public to: number) {
    this.last = to;
  }

  /** What it is to be at the end of the tick that begins. */
  aim(to: number, { place, speed }: Handover): void {
    const at = this.at(place);
    const goes = this.at(speed);
    this.speed = to - this.to;
    this.last = at;
    this.lastSpeed = goes;
    this.to = to;
  }

  at(g: Glide): number {
    return mixOf(g, this.last, this.lastSpeed, this.to, this.speed);
  }
}

/** What is between 0 and 1, and goes there evenly all through a tick: how much
 *  of something there is. Below 0 there is none, for longer. */
export class Fade {
  /** What it shows at as the tick comes, and at the end of it. */
  from = 0;
  to = 0;
  private known = false;

  /** A tick begins; `part`: how much of the last one was drawn. What was not
   *  there before is whole at once, or comes from nothing. */
  aim(to: number, part: number): void {
    if (this.known) this.from += (this.to - this.from) * part;
    else this.from = to < 1 ? 0 : 1;
    this.known = true;
    this.to = to;
  }

  /** Whether something of it shows during this tick. */
  get any(): boolean {
    return this.from > 0 || this.to > 0;
  }

  /** It is not shown for a while. */
  forget(): void {
    this.known = false;
  }
}

/** The same for things that are only known by a number. */
export class Fades {
  private readonly known = new Map<
    number,
    { from: number; to: number; asked: boolean }
  >();

  /** A tick begins. */
  begin({ part }: Pick<Handover, "part">): void {
    for (const [id, f] of this.known) {
      if (!f.asked) this.known.delete(id);
      f.from += (f.to - f.from) * part;
      f.asked = false;
    }
  }

  /** What it shows at as the tick begins, `to` at the end of it; `first`: what
   *  it shows at when it was not there. */
  aim(id: number, to: number, first: number): number {
    const f = this.known.get(id);
    if (f === undefined) {
      this.known.set(id, { from: first, to, asked: true });
      return first;
    }
    f.to = to;
    f.asked = true;
    return f.from;
  }
}
