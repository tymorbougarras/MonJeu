/**
 * InfluenceEffects — when the influences throw something on the map, and how
 * much: once as they start, a little while they last, once as they end. Less
 * of it when it isn't done to the player, and nothing out of view.
 */

import type { UnitState } from "../../types";
import { STRUCTURE_TYPES } from "../../types";
import {
  CUT_WAVE,
  isConcern,
  type Shown,
  TURNS_OFF,
} from "../influence/InfluenceBoard";
import {
  gridFalls,
  townRelights,
  transformerBlows,
  wireJumps,
} from "./influence";
import type { Kitchen } from "./recipes";

const TICKS_A_SECOND = 10;
/** Ticks between two looks at which buildings a country has. */
const LISTED_EVERY = 10;
/** Transformers that blow at once, and towns that light up again. */
const MOST_AT_ONCE = 26;
/** Share of all that when it is done to somebody else. */
const OTHERS = 0.33;

interface Place {
  x: number;
  y: number;
}

/** What it asks the director. */
interface Watch {
  mapW: number;
  me(): number;
  sees(x: number, y: number, margin?: number): boolean;
}

export class InfluenceEffects {
  private list: readonly Shown[] = [];
  private readonly started = new Set<number>();
  private readonly ended = new Set<number>();
  /** The buildings of the countries that are under something. */
  private places = new Map<number, Place[]>();
  private listedAt = -Infinity;
  private seconds = 0;

  constructor(private readonly watch: Watch) {}

  /** `first`: they were under way before the map was watched. */
  set(list: readonly Shown[]): void {
    this.list = list;
    const alive = new Set(list.map((s) => s.visual.id));
    for (const known of [this.started, this.ended]) {
      for (const id of known) if (!alive.has(id)) known.delete(id);
    }
    this.listedAt = -Infinity;
  }

  /** Its buildings are off with all the others: no fuss about each. */
  isCut(country: number): boolean {
    return this.list.some(
      ({ visual, to }) =>
        TURNS_OFF.has(visual.kind) &&
        visual.target === country &&
        this.seconds < to + CUT_WAVE + 1,
    );
  }

  tick(
    k: Kitchen,
    units: ReadonlyMap<number, UnitState>,
    gameTick: number,
  ): void {
    if (this.list.length === 0) return;
    this.seconds = gameTick / TICKS_A_SECOND;
    if (gameTick - this.listedAt >= LISTED_EVERY || gameTick < this.listedAt) {
      this.listedAt = gameTick;
      this.listPlaces(units);
    }
    for (const s of this.list) {
      const mine = isConcern(s.visual, this.watch.me());
      const share = mine ? k : { ...k, density: k.density * OTHERS };
      if (s.visual.kind === "cyberattack") this.cut(share, s, mine);
    }
  }

  /** True once, when it has just happened. */
  private once(done: Set<number>, id: number, at: number): boolean {
    if (this.seconds < at || done.has(id)) return false;
    done.add(id);
    return this.seconds < at + 0.5;
  }

  private cut(k: Kitchen, s: Shown, mine: boolean): void {
    const { id, target } = s.visual;
    const places = this.places.get(target) ?? [];
    const late = ({ x, y }: Place) =>
      Math.min(1, Math.hypot(x - s.x, y - s.y) / s.reach) * CUT_WAVE +
      0.3 * k.random();
    if (this.once(this.started, id, s.from)) {
      if (this.watch.sees(s.x, s.y)) gridFalls(k, s.x, s.y);
      for (const p of this.some(k, places)) {
        transformerBlows(k, p.x, p.y, late(p));
      }
    }
    if (this.once(this.ended, id, s.to)) {
      for (const p of this.some(k, places)) {
        townRelights(k, p.x, p.y, late(p) + 0.36);
      }
    }
    const dark = this.seconds > s.from + CUT_WAVE && this.seconds < s.to;
    if (!dark || places.length === 0) return;
    if (k.random() > (mine ? 0.22 : 0.1) * Math.min(1, k.density * 2)) return;
    const p = places[Math.floor(k.random() * places.length)];
    if (this.watch.sees(p.x, p.y)) wireJumps(k, p.x, p.y);
  }

  /** A few of those in view, any of them. */
  private some(k: Kitchen, places: readonly Place[]): Place[] {
    const seen = places.filter((p) => this.watch.sees(p.x, p.y));
    const most = Math.ceil(MOST_AT_ONCE * Math.min(1, k.density));
    for (let i = 0; i < Math.min(most, seen.length); i++) {
      const j = i + Math.floor(k.random() * (seen.length - i));
      [seen[i], seen[j]] = [seen[j], seen[i]];
    }
    return seen.slice(0, most);
  }

  private listPlaces(units: ReadonlyMap<number, UnitState>): void {
    this.places = new Map(this.list.map((s) => [s.visual.target, []]));
    for (const u of units.values()) {
      if (!u.isActive || !STRUCTURE_TYPES.has(u.unitType)) continue;
      const x = (u.pos % this.watch.mapW) + 0.5;
      const y = Math.floor(u.pos / this.watch.mapW) + 0.5;
      this.places.get(u.ownerID)?.push({ x, y });
    }
  }
}
