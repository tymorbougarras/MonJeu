/**
 * Called — weather called up by hand, on top of the game's own: the gallery of
 * the solo test panel. Only a picture and a sound, as all weather is. It lives
 * by the clock of the screen, so that it also passes over a paused game.
 */

import { Dice } from "../places/Dice";
import type { Aurora } from "./Auroras";
import type { Sky } from "./Climate";
import { SHAPES } from "./CloudShapes";
import type { Shower } from "./Weather";

export type CalledSky = Sky | "aurora";

/** Seconds one lasts, those it takes to come and to go. */
const LASTS = 40;
const COMES = 2.5;
const GOES = 8;
/** Half its width, tiles. */
const WIDTHS: Readonly<Record<CalledSky, number>> = {
  rain: 70,
  storm: 62,
  snow: 78,
  aurora: 100,
};
/** Tiles a second, eastward. */
const DRIFT = 1;
/** At once: the first one gives way to the next. */
const MOST = 5;

interface Call {
  readonly kind: CalledSky;
  readonly x: number;
  readonly y: number;
  readonly since: number;
  readonly number: number;
}

export class CalledWeather {
  private calls: Call[] = [];
  private number = 0;

  /** `now`: seconds, of any clock that keeps going. */
  call(kind: CalledSky, x: number, y: number, now: number): void {
    this.number++;
    this.calls.push({ kind, x, y, since: now, number: this.number });
    if (this.calls.length > MOST) this.calls.shift();
  }

  /** Whether any is still up. */
  any(now: number): boolean {
    if (this.calls.length === 0) return false;
    this.calls = this.calls.filter((c) => now - c.since < LASTS);
    return this.calls.length > 0;
  }

  showers(now: number): Shower[] {
    return this.calls.flatMap((c) => {
      if (c.kind === "aurora") return [];
      const d = new Dice(c.number, 921);
      const wide = WIDTHS[c.kind];
      return [
        {
          // Below those of the game's own weather, from 0 on.
          key: -c.number,
          kind: c.kind,
          x: c.x + DRIFT * (now - c.since),
          y: c.y,
          wide,
          tall: wide * (2 / 3),
          shape: d.whole(0, SHAPES - 1),
          mirrored: d.next() < 0.5,
          strength: strengthAt(now - c.since),
        },
      ];
    });
  }

  /** By day as well: whoever calls one wants to see it. */
  auroras(now: number): Aurora[] {
    return this.calls
      .filter((c) => c.kind === "aurora")
      .map((c) => ({
        x: c.x,
        y: c.y,
        wide: WIDTHS.aurora,
        folds: new Dice(c.number, 922).next() * 100,
        strength: strengthAt(now - c.since),
      }));
  }
}

function strengthAt(age: number): number {
  return Math.max(0, Math.min(1, age / COMES, (LASTS - age) / GOES));
}
