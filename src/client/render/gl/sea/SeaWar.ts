/**
 * SeaWar — what the war does to the life of the seas, and how it comes back:
 * a bomb bleaches the reef and tears the meadows, fish flee, nets and farms
 * are gone; a ship that went down leaves its wreck, its oil and what floated.
 * The drawing's own memory: no rule of the game reads it.
 *
 * Times are seconds of the game.
 */

import {
  type DeadUnitFx,
  NUKE_MAGNITUDES,
  UT_AIRCRAFT_CARRIER,
  UT_SUBMARINE,
  UT_TRADE_SHIP,
  UT_TRANSPORT,
  UT_WARSHIP,
} from "../../types";
import type { Bounds } from "../places/PlaceMap";
import { seaPicture } from "./SeaAtlas";
import { Kin, lying, type SeaThing, Way } from "./SeaThing";
import type { SeaWaters } from "./SeaWaters";

/** A reef is white at once, dead after this long, whole again after that. */
const DIES = 45;
const REEF_HEALS = 600;
const PLANTS_GROW = 300;
/** Nets, pots and farms are put back. */
const WORKS_BACK = 240;
/** Beasts come back one after the other from then on. */
const BEASTS_BACK = 90;
const BEASTS_LAST = 70;
/** How far beyond the blast they are afraid, times its radius, and how far
 *  from a ship that goes down, tiles. */
const AFRAID = 1.3;
const SCARED = 11;
/** Blasts remembered, wrecks and slicks seen, at most. */
const MOST_BLASTS = 400;
const MOST_SUNK = 60;
/** What heals is drawn again this often. */
const BEAT = 2;
/** A second bomb this near an older one, times its radius, only makes it
 *  worse. */
const SAME = 0.35;

/** What a ship leaves: its wreck, how long its oil is there, how many things
 *  float. */
const LEAVES: Readonly<
  Record<string, { wreck: string; oil: number; afloat: number }>
> = {
  [UT_TRADE_SHIP]: { wreck: "wreck-trade", oil: 60, afloat: 4 },
  [UT_WARSHIP]: { wreck: "wreck-war", oil: 80, afloat: 2 },
  [UT_AIRCRAFT_CARRIER]: { wreck: "wreck-carrier", oil: 110, afloat: 5 },
  [UT_SUBMARINE]: { wreck: "wreck-sub", oil: 50, afloat: 0 },
  [UT_TRANSPORT]: { wreck: "wreck-boat", oil: 0, afloat: 3 },
};
const FLOATS = ["planks", "crate", "barrel"];
/** A wreck breaks up and is buried in the sand in that time. */
const WRECK_LASTS = 240;
const FLOATS_LAST = 100;
const SILT_LASTS = 42;

interface Blast {
  x: number;
  y: number;
  /** Tiles; 0 when nothing but beasts minds it. */
  burns: number;
  scares: number;
  at: number;
}

interface Sunk {
  x: number;
  y: number;
  until: number;
  things: { thing: SeaThing; from: number; to: number }[];
}

/** What is left of a thing. */
export interface Harm {
  /** 0 whole, 1 white, or all torn away, 2 dead. */
  readonly hurt: number;
  /** It was hit a moment ago: it only gets worse. */
  readonly dying: boolean;
  /** When it fled, or under 0 when it came back; 0: it is there. */
  readonly fled: number;
  /** Where to, radians. */
  readonly turn: number;
}

const WHOLE: Harm = { hurt: 0, dying: false, fled: 0, turn: 0 };

export class SeaWar {
  private blasts: Blast[] = [];
  private sunk: Sunk[] = [];
  /** Counts what happened. */
  private news = 0;
  private beat = -1;
  /** Those in view (state). */
  private blastsHere: Blast[] = [];
  private sunkHere: Sunk[] = [];

  constructor(
    private readonly waters: SeaWaters,
    private readonly mapW: number,
  ) {}

  /** What was lost this tick. */
  deaths(dead: readonly DeadUnitFx[], now: number): void {
    for (const d of dead) {
      const x = (d.pos % this.mapW) + 0.5;
      const y = Math.floor(d.pos / this.mapW) + 0.5;
      const at = Math.max(0.1, now - (d.tickAge ?? 0) / 10);
      const reach = NUKE_MAGNITUDES[d.unitType]?.outer;
      if (reach !== undefined) {
        if (d.reachedTarget) this.bomb(x, y, reach, at);
      } else if (d.fell === true && LEAVES[d.unitType] !== undefined) {
        this.sink(x, y, d.unitType, at);
      }
    }
  }

  bomb(x: number, y: number, reach: number, at: number): void {
    const same = this.blasts.find(
      (b) => b.burns >= reach && Math.hypot(b.x - x, b.y - y) < b.burns * SAME,
    );
    if (same !== undefined) {
      // Beasts that were away stay away longer.
      same.at = at;
      this.news++;
      return;
    }
    this.scare({ x, y, burns: reach, scares: reach * AFRAID, at });
    // The bottom goes up in a cloud, where it isn't too deep for that.
    const lifted: Sunk["things"] = [];
    const clouds = Math.min(5, Math.round(reach / 7));
    for (let k = 0; k < clouds; k++) {
      const a = k * 2.4 + x;
      const d = k === 0 ? 0 : reach * 0.42;
      const [px, py] = [x + Math.cos(a) * d, y + Math.sin(a) * d];
      if (this.waters.off(px, py) < 0) continue;
      if (this.waters.shallow(px, py) < 0.3) continue;
      lifted.push(
        this.spreads("mud", px, py, "silt", at + k * 0.5, SILT_LASTS),
      );
    }
    if (lifted.length > 0) this.keep(x, y, at + SILT_LASTS + 3, lifted);
  }

  sink(x: number, y: number, type: string, at: number): void {
    const leaves = LEAVES[type];
    if (leaves === undefined || this.waters.off(x, y) < 0) return;
    this.scare({ x, y, burns: 0, scares: SCARED, at });
    const things: Sunk["things"] = [];
    const { wreck, oil, afloat } = leaves;
    const picture = seaPicture(wreck);
    // In a river, or in the deep, there is nothing to see of it.
    const { waters } = this;
    if (
      waters.fits(x, y, picture.w * 0.6, picture.h * 0.6, 0) &&
      waters.shallow(x, y) > 0.12
    ) {
      const name = wreck.replace("-", ".");
      const thing: SeaThing = {
        ...lying(picture, x, y, 0, name, Kin.Thing, 3, 0),
        way: Way.Sinks,
        every: WRECK_LASTS,
        start: at,
      };
      things.push({ thing, from: at, to: at + WRECK_LASTS });
    }
    if (oil > 0) things.push(this.spreads("slick", x, y, "oil", at + 1.5, oil));
    for (let k = 0; k < afloat; k++) {
      const a = k * 2.4 + y;
      const d = 1.2 + k * 0.7;
      const [px, py] = [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7];
      if (waters.off(px, py) < 0) continue;
      const what = seaPicture(FLOATS[(k + Math.floor(x)) % FLOATS.length]);
      const thing: SeaThing = {
        ...lying(what, px, py, 0, "flotsam", Kin.Thing, 4, (k * 0.37) % 1),
        way: Way.Roams,
        rx: 0.8,
        ry: 0.5,
        pace: 0.16,
        phase: a,
      };
      // One after the other they are soaked and go down.
      const to = at + FLOATS_LAST * (0.5 + (0.5 * (k + 1)) / afloat);
      things.push({ thing, from: at + 3, to });
    }
    this.keep(x, y, at + WRECK_LASTS, things);
  }

  private spreads(
    picture: string,
    x: number,
    y: number,
    name: string,
    start: number,
    every: number,
  ): Sunk["things"][number] {
    const thing: SeaThing = {
      ...lying(seaPicture(picture), x, y, 0, name, Kin.Thing, 2.6, 0),
      way: Way.Spreads,
      every,
      start,
    };
    return { thing, from: start - 1, to: start + every };
  }

  private scare(blast: Blast): void {
    if (this.blasts.length >= MOST_BLASTS) this.blasts.shift();
    this.blasts.push(blast);
    this.news++;
  }

  private keep(
    x: number,
    y: number,
    until: number,
    things: Sunk["things"],
  ): void {
    if (this.sunk.length >= MOST_SUNK) this.sunk.shift();
    this.sunk.push({ x, y, until, things });
    this.news++;
  }

  /** Looks at what the war left in view, for harm() and things(). The answer
   *  changes whenever that has to be drawn again; it is empty when all there is
   *  as before the war. */
  state({ minX, minY, maxX, maxY }: Bounds, now: number): string {
    if (this.blasts.length === 0 && this.sunk.length === 0) return "";
    const beat = Math.floor(now / BEAT);
    if (beat !== this.beat) {
      this.beat = beat;
      this.blasts = this.blasts.filter((b) => now < last(b));
      this.sunk = this.sunk.filter((s) => now < s.until);
    }
    const inView = (x: number, y: number, by: number) =>
      x > minX - by && x < maxX + by && y > minY - by && y < maxY + by;
    this.blastsHere = this.blasts.filter((b) =>
      inView(b.x, b.y, b.scares + 60),
    );
    this.sunkHere = this.sunk.filter((s) => inView(s.x, s.y, 40));
    if (this.blastsHere.length === 0 && this.sunkHere.length === 0) return "";
    return `${this.news}/${beat}`;
  }

  /** What the war left of that thing, or null when nothing. */
  harm(t: SeaThing, now: number): Harm | null {
    if (this.blastsHere.length === 0 || t.kin === Kin.Thing) return WHOLE;
    let hurt = 0;
    let dying = false;
    let [fled, turn, latest] = [0, 0, -1];
    for (const b of this.blastsHere) {
      const since = now - b.at;
      const [dx, dy] = [t.x - b.x, t.y - b.y];
      const reach = t.kin === Kin.Beast ? b.scares + t.rx : b.burns;
      if (since < 0 || Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
      const far = Math.hypot(dx, dy) / reach;
      if (far >= 1) continue;
      if (t.kin === Kin.Beast) {
        if (b.at > latest) {
          latest = b.at;
          turn = Math.atan2(dy, dx) + (t.luck - 0.5) * 1.2;
        }
        continue;
      }
      // All of it to half way, less and less beyond.
      const force = Math.min(1, (1 - far) * 2);
      if (t.kin === Kin.Work) {
        if (since < WORKS_BACK * (0.7 + 0.3 * t.luck)) return null;
      } else if (t.kin === Kin.Plant) {
        hurt = Math.max(hurt, force * (1 - since / PLANTS_GROW));
      } else {
        const dead =
          since < DIES
            ? Math.min(1, since) * (1 + since / DIES)
            : 2 * (1 - (since - DIES) / REEF_HEALS);
        if (since < DIES) dying = true;
        hurt = Math.max(hurt, force * dead);
      }
    }
    if (latest >= 0) {
      const back = latest + BEASTS_BACK + BEASTS_LAST * t.luck;
      if (now < back) fled = latest;
      else if (now < back + 8) fled = -back;
    }
    return { hurt: Math.max(0, hurt), dying, fled, turn };
  }

  /** What it added in view. */
  things(now: number): SeaThing[] {
    const out: SeaThing[] = [];
    for (const s of this.sunkHere) {
      for (const { thing, from, to } of s.things) {
        if (now >= from && now < to) out.push(thing);
      }
    }
    return out;
  }
}

/** When nothing of it can be seen any more. */
function last({ at, burns }: Blast): number {
  return at + (burns > 0 ? DIES + REEF_HEALS : BEASTS_BACK + BEASTS_LAST + 9);
}
