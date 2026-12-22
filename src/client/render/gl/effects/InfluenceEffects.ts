/**
 * InfluenceEffects — when the influences throw something on the map, and how
 * much: once as they start, a little while they last, once as they end. Less
 * of it when it isn't done to the player, and nothing out of view.
 */

import type { UnitState } from "../../types";
import { STRUCTURE_TYPES, UT_PORT } from "../../types";
import { boomAt, type Coast, LAID_IN, TAKEN_UP_IN } from "../influence/boom";
import {
  CUT_WAVE,
  isClose,
  isConcern,
  type Shown,
} from "../influence/InfluenceBoard";
import {
  drumDrops,
  gridFalls,
  landPays,
  purseOpens,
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

/** Ticks between two pays, and pieces of land that pay in one, at most: the
 *  player's, the others'. A few coins that can be told apart, not a fire. */
const PAID_EVERY = 3;
const PAID_AT_ONCE = [3, 1] as const;
/** Ports whose boom is seen going down, at most. */
const BOOMS_AT_ONCE = 8;
/** Land remembered between two ticks. */
const PAID_KEPT = 60;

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
  private coast: Coast = { isLand: () => true };
  private readonly started = new Set<number>();
  private readonly ended = new Set<number>();
  /** Prices on heads, by whose head it is. */
  private bounties = new Map<number, Shown>();
  /** Land taken from them since the last tick: where, from whom, by whom. */
  private paid: (Place & { from: number; to: number })[] = [];
  /** The buildings of the countries that are under something. */
  private places = new Map<number, Place[]>();
  private listedAt = -Infinity;
  private seconds = 0;

  constructor(private readonly watch: Watch) {}

  /** `first`: they were under way before the map was watched. */
  set(list: readonly Shown[], coast: Coast): void {
    this.list = list;
    this.coast = coast;
    this.bounties = new Map(
      list
        .filter(({ visual: v }) => v.kind === "bounty" && v.endedTick === null)
        .map((s) => [s.visual.target, s]),
    );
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
        visual.kind === "cyberattack" &&
        visual.target === country &&
        this.seconds < to + CUT_WAVE + 1,
    );
  }

  /** A tile in view changed hands. */
  landTaken(x: number, y: number, from: number, to: number): void {
    if (this.bounties.size === 0 || !this.bounties.has(from)) return;
    const land = { x: x + 0.5, y: y + 0.5, from, to };
    if (this.paid.length < PAID_KEPT) this.paid.push(land);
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
      else if (s.visual.kind === "bounty") this.priced(share, s);
      else if (s.visual.kind === "embargo") this.barred(share, s, units);
    }
    if (gameTick % PAID_EVERY === 0) this.pay(k);
  }

  /** True once, when it has just happened. */
  private once(done: Set<number>, id: number, at: number): boolean {
    if (this.seconds < at || done.has(id)) return false;
    done.add(id);
    return this.seconds < at + 0.5;
  }

  /** Water thrown up where the drums of the booms go down, and come out. */
  private barred(
    k: Kitchen,
    { visual, from, to }: Shown,
    units: ReadonlyMap<number, UnitState>,
  ): void {
    const down = this.once(this.started, visual.id, from);
    if (!down && !this.once(this.ended, visual.id, to)) return;
    const ports: Place[] = [];
    for (const u of units.values()) {
      if (u.unitType !== UT_PORT || u.ownerID !== visual.target) continue;
      ports.push(this.placeOf(u));
    }
    const lasts = down ? LAID_IN : TAKEN_UP_IN;
    for (const { x, y } of this.some(k, ports).slice(0, BOOMS_AT_ONCE)) {
      for (const f of boomAt(this.coast, x, y)) {
        if (f.drum) drumDrops(k, f.x, f.y, 0.1 + f.late * lasts);
      }
    }
  }

  private placeOf({ pos }: UnitState): Place {
    const { mapW } = this.watch;
    return { x: (pos % mapW) + 0.5, y: Math.floor(pos / mapW) + 0.5 };
  }

  private priced(k: Kitchen, s: Shown): void {
    if (!this.once(this.started, s.visual.id, s.from)) return;
    // Far from the player's land, the line of the border says it all.
    if (!isClose(s, this.watch.me())) return;
    if (this.watch.sees(s.x, s.y)) purseOpens(k, s.x, s.y);
  }

  /** Coins out of some of the land that has just been taken. */
  private pay(k: Kitchen): void {
    const { paid } = this;
    if (paid.length === 0) return;
    const me = this.watch.me();
    const isMine = (p: { from: number; to: number }) =>
      me !== 0 && (p.from === me || p.to === me);
    for (const mine of [true, false]) {
      const some = paid.filter((p) => isMine(p) === mine);
      const most = PAID_AT_ONCE[mine ? 0 : 1] * Math.min(1, k.density * 2);
      for (let n = Math.min(most, some.length); n > 0; n--) {
        const at = some[Math.floor(k.random() * some.length)];
        landPays(k, at.x, at.y);
      }
    }
    this.paid = [];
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
      this.places.get(u.ownerID)?.push(this.placeOf(u));
    }
  }
}
