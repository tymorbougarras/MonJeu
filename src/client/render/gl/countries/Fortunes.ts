/**
 * Fortunes — how each country is doing, for its lights to tell it at night:
 * a rich one shines, one at war saves its lamps, one that has just lost its
 * land has few left, and near a front the towns black out. Never quite: a
 * town that is wholly dark has been switched off (EMP missile, cyberattack).
 *
 * Read from what everyone sees of the countries and from the ground the wars
 * have torn (WarScars.ts). Drawing only: no rule reads it.
 */

import { CELL } from "../effects/FrontLines";
import type { Scar } from "../traces/WarScars";

/** What is read of a country. */
export interface Country {
  readonly smallID: number;
  readonly isAlive: boolean;
  readonly tilesOwned: number;
  /** All it has earned since the beginning. */
  readonly goldEarned: number;
}

/** Ticks between two looks at the world. */
const EVERY = 50;
/** An income is the mean of about so many looks. */
const LOOKS = 12;
/** Times the usual income a country is rich from, and as rich as it gets. */
const RICH = 2;
const RICHEST = 9;
/** Share of a country's land that the largest it has been shrinks by at each
 *  look: a loss is forgotten in five minutes or so. */
const FORGETS = 0.012;

/** The lights of the richest, and the least of them that is ever left. */
export const BRIGHTEST = 1.3;
export const DIMMEST = 0.2;
/** How much of them a whole country at war, and one that is ruined, put out;
 *  and a town right behind a front. */
const AT_WAR = 0.3;
const RUINED = 0.5;
const AT_THE_FRONT = 0.75;
/** Squares around a torn one where towns black out: 12 tiles or so. */
const NEAR = 1;

interface Known {
  earned: number;
  /** Gold a look, smoothed. */
  income: number;
  /** The most land it has had, slowly forgotten. */
  most: number;
  rich: number;
}

const share = (x: number, from: number, to: number) =>
  Math.max(0, Math.min(1, (x - from) / (to - from)));

export class Fortunes {
  /** How bright the lights are, a byte for `BRIGHTEST` at most: a row for each
   *  row of squares of the map, then the countries by their number. */
  readonly lights: Uint8Array;
  readonly wide: number;
  /** Where the countries begin. */
  readonly rows: number;
  readonly tall: number;
  /** It has changed since it was last taken. */
  changed = true;
  private readonly known = new Map<number, Known>();
  private last = -Infinity;
  private dark: number[] = [];

  constructor(mapW: number, mapH: number, countries: number) {
    this.wide = Math.ceil(mapW / CELL);
    this.rows = Math.ceil(mapH / CELL);
    this.tall = this.rows + Math.ceil(countries / this.wide);
    this.lights = new Uint8Array(this.wide * this.tall);
    this.clear();
  }

  clear(): void {
    this.known.clear();
    this.dark.length = 0;
    this.last = -Infinity;
    this.lights.fill(255, 0, this.rows * this.wide);
    this.lights.fill(this.byte(1), this.rows * this.wide);
    this.changed = true;
  }

  private byte(light: number): number {
    const kept = Math.max(DIMMEST, Math.min(BRIGHTEST, light));
    return Math.round((kept / BRIGHTEST) * 255);
  }

  /** How bright `owner`'s lights are on that tile, 1 the usual. */
  at(x: number, y: number, owner: number): number {
    const here =
      this.lights[Math.floor(y / CELL) * this.wide + Math.floor(x / CELL)];
    const whole = this.lights[this.rows * this.wide + owner];
    return Math.max(DIMMEST, ((here * whole) / (255 * 255)) * BRIGHTEST);
  }

  /** 0..1: how much richer than the others it is. */
  rich(owner: number): number {
    return this.known.get(owner)?.rich ?? 0;
  }

  /** Once a tick. */
  tick(now: number, countries: Iterable<Country>, scars: Iterable<Scar>) {
    // A game begun again, or gone back in a replay.
    if (now < this.last) this.clear();
    if (now - this.last < EVERY) return;
    this.last = now;
    const alive: [Country, Known][] = [];
    for (const c of countries) {
      if (!c.isAlive || c.tilesOwned === 0) {
        this.known.delete(c.smallID);
        continue;
      }
      alive.push([c, this.look(c, now)]);
    }
    if (alive.length === 0) return;
    const incomes = alive.map(([, k]) => k.income).sort((a, b) => a - b);
    const usual = Math.max(1, incomes[incomes.length >> 1]);
    const worn = this.blackOut(scars);
    for (const [c, k] of alive) {
      k.rich = share(
        Math.log2(Math.max(1, k.income / usual)),
        Math.log2(RICH),
        Math.log2(RICHEST),
      );
      // A country as long as it is wide has a front of some of its squares.
      const side = Math.sqrt(c.tilesOwned) / CELL;
      const war = share((worn.get(c.smallID) ?? 0) / (side + 2), 0.1, 1);
      const ruin = share(1 - c.tilesOwned / k.most, 0.2, 0.6);
      this.set(
        this.rows * this.wide + c.smallID,
        (1 + (BRIGHTEST - 1) * k.rich) *
          (1 - AT_WAR * war) *
          (1 - RUINED * ruin),
      );
    }
  }

  private look(c: Country, now: number): Known {
    let k = this.known.get(c.smallID);
    if (k === undefined) {
      // A game taken up again: what it has made since the beginning.
      const income = c.goldEarned / Math.max(1, now / EVERY);
      k = { earned: c.goldEarned, income, most: c.tilesOwned, rich: 0 };
      this.known.set(c.smallID, k);
    }
    k.income += (c.goldEarned - k.earned - k.income) / LOOKS;
    k.earned = c.goldEarned;
    k.most = Math.max(c.tilesOwned, k.most * (1 - FORGETS));
    return k;
  }

  private set(i: number, light: number, most = BRIGHTEST): void {
    const b = Math.round((Math.max(0, Math.min(most, light)) / most) * 255);
    if (this.lights[i] === b) return;
    this.lights[i] = b;
    this.changed = true;
  }

  /** Puts the lights out around the torn ground; how much of it each country
   *  has, both sides of a front counting for their own. */
  private blackOut(scars: Iterable<Scar>): Map<number, number> {
    const { wide, rows, dark } = this;
    const deep = new Map<number, number>();
    const worn = new Map<number, number>();
    for (const s of scars) {
      for (const owner of s.sides) {
        worn.set(owner, (worn.get(owner) ?? 0) + s.worn);
      }
      const cx = s.x / CELL;
      const cy = s.y / CELL;
      for (let y = Math.max(0, cy - NEAR); y <= cy + NEAR; y++) {
        if (y >= rows) break;
        for (let x = Math.max(0, cx - NEAR); x <= cx + NEAR; x++) {
          if (x >= wide) break;
          const i = y * wide + x;
          if (s.worn > (deep.get(i) ?? 0)) deep.set(i, s.worn);
        }
      }
    }
    for (const i of dark) if (!deep.has(i)) this.set(i, 1, 1);
    dark.length = 0;
    for (const [i, w] of deep) {
      dark.push(i);
      this.set(i, 1 - AT_THE_FRONT * share(w, 0.15, 0.6), 1);
    }
    return worn;
  }
}
