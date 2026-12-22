/**
 * InfluenceEffects — when the influences throw something on the map, and how
 * much: once as they start, a little while they last, once as they end. Less
 * of it when it isn't done to the player, and nothing out of view.
 */

import { CYBER_TARGETS } from "@sovnation/engine-lib/game/InfluenceRules";
import type { UnitState } from "../../types";
import { STRUCTURE_TYPES, UT_CITY, UT_PORT } from "../../types";
import { boomAt, LAID_IN, TAKEN_UP_IN } from "../influence/boom";
import {
  CUT_WAVE,
  isClose,
  isConcern,
  type Shown,
} from "../influence/InfluenceBoard";
import {
  type Ground,
  HOME_IN,
  POURS_IN,
  type Way,
  waysOut,
} from "../influence/levy";
import {
  ambush,
  callsToArms,
  drumDrops,
  gridFalls,
  landPays,
  platoon,
  purseOpens,
  townRelights,
  transformerBlows,
  wireJumps,
} from "./influence";
import type { Kitchen, Rgb } from "./recipes";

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
/** Chance a tick that a guerrilla in view opens fire: the player's, others'. */
const AMBUSHED = [0.17, 0.07] as const;
/** Towns that send soldiers at once, ticks between two platoons of a town, and
 *  their rows: the player's, others'. */
const LEVIED_AT_ONCE = [16, 8] as const;
const PLATOON_EVERY = 17;
const PLATOON_ROWS = [4, 2] as const;
/** Seconds from the first town that is called up to the last. */
const CALLED_IN = 1.6;
/** Ticks after which the way out of a town is looked for again: the border
 *  moves. */
const WAYS_LAST = 25;
/** What a cyberattack switches off. */
const POWERED: ReadonlySet<string> = new Set(CYBER_TARGETS);
/** Land remembered between two ticks. */
const PAID_KEPT = 60;

interface Place {
  x: number;
  y: number;
}

interface Building extends Place {
  id: number;
  town: boolean;
  powered: boolean;
}

/** What it asks the director. */
interface Watch {
  mapW: number;
  me(): number;
  colorOf(country: number): Rgb;
  sees(x: number, y: number, margin?: number): boolean;
  /** 1 by day, 0 by night. */
  dayAt(x: number, y: number): number;
  /** Gold is no use to them: hired soldiers, tribes. */
  isUnpaid(country: number): boolean;
}

export class InfluenceEffects {
  private list: readonly Shown[] = [];
  private ground: Ground = { isLand: () => true, ownerAt: () => 0 };
  private readonly started = new Set<number>();
  private readonly ended = new Set<number>();
  /** Prices on heads, by whose head it is. */
  private bounties = new Map<number, Shown>();
  /** Land taken from them since the last tick: where, from whom, by whom. */
  private paid: (Place & { from: number; to: number })[] = [];
  /** The buildings of the countries that are under something. */
  private places = new Map<number, Building[]>();
  /** Land that has paid already, by bounty: it pays once. */
  private readonly spent = new Map<number, Set<number>>();
  /** Which way the soldiers of a town go, by town, and since when. */
  private readonly ways = new Map<number, { all: Way[]; at: number }>();
  private listedAt = -Infinity;
  private seconds = 0;

  constructor(private readonly watch: Watch) {}

  /** `first`: they were under way before the map was watched. */
  set(list: readonly Shown[], ground: Ground): void {
    this.list = list;
    this.ground = ground;
    if (!list.some((s) => s.visual.kind === "mobilization")) this.ways.clear();
    this.bounties = new Map(
      list
        .filter(({ visual: v }) => v.kind === "bounty" && v.endedTick === null)
        .map((s) => [s.visual.target, s]),
    );
    const alive = new Set(list.map((s) => s.visual.id));
    for (const known of [this.started, this.ended]) {
      for (const id of known) if (!alive.has(id)) known.delete(id);
    }
    for (const id of this.spent.keys()) {
      if (!alive.has(id)) this.spent.delete(id);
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
    const bounty = this.bounties.get(from)?.visual;
    if (bounty === undefined || bounty.pot <= 0) return;
    if (this.watch.isUnpaid(to)) return;
    let spent = this.spent.get(bounty.id);
    if (spent === undefined) this.spent.set(bounty.id, (spent = new Set()));
    const tile = y * this.watch.mapW + x;
    if (spent.has(tile)) return;
    spent.add(tile);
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
      else if (s.visual.kind === "guerrilla") this.harass(k, s, mine);
      else if (s.visual.kind === "mobilization") this.levy(k, s, mine);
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
      for (const f of boomAt(this.ground, x, y)) {
        if (f.drum) drumDrops(k, f.x, f.y, 0.1 + f.late * lasts);
      }
    }
  }

  private placeOf({ pos }: UnitState): Place {
    const { mapW } = this.watch;
    return { x: (pos % mapW) + 0.5, y: Math.floor(pos / mapW) + 0.5 };
  }

  /** Shots here and there, out of any of its hideouts. */
  private harass(k: Kitchen, s: Shown, mine: boolean): void {
    if (s.rising === null || this.seconds < s.from + 1) return;
    if (this.seconds >= s.to) return;
    if (k.random() > AMBUSHED[mine ? 0 : 1] * Math.min(1, k.density * 2)) {
      return;
    }
    const hideouts = s.rising.hideouts.filter((h) => !h.lost);
    if (hideouts.length === 0) return;
    const at = hideouts[Math.floor(k.random() * hideouts.length)];
    if (this.watch.sees(at.x, at.y)) ambush(k, at.x + 0.5, at.y + 0.5);
  }

  /**
   * Out of each town in view a column of soldiers walks to the border while
   * the levy pours, and comes back at its end.
   */
  private levy(k: Kitchen, { visual, from, to }: Shown, mine: boolean): void {
    const { id, target } = visual;
    const age = this.seconds - from;
    const left = to - this.seconds;
    const called = this.once(this.started, id, from);
    const goes = age >= 0 && age < POURS_IN && left > 0;
    const comes = left > 0 && left < HOME_IN;
    if (!called && !goes && !comes) return;
    const towns = (this.places.get(target) ?? []).filter(
      (p) => p.town && this.watch.sees(p.x, p.y, 20),
    );
    const some = mine ? 0 : 1;
    const color = this.watch.colorOf(target);
    const share = Math.min(1, k.density);
    const tick = Math.round(this.seconds * TICKS_A_SECOND);
    const rows = Math.ceil(PLATOON_ROWS[some] * share);
    for (const p of towns.slice(0, Math.ceil(LEVIED_AT_ONCE[some] * share))) {
      const own = (p.id * 7) % PLATOON_EVERY;
      const first = (own / PLATOON_EVERY) * CALLED_IN;
      if (called) callsToArms(k, p.x, p.y, color, first);
      if ((tick + own) % PLATOON_EVERY !== 0 || (goes && age < first)) continue;
      const day = this.watch.dayAt(p.x, p.y);
      for (const way of this.waysOf(p, target, tick)) {
        platoon(k, p, way, { color, rows, day }, comes ? left : null);
      }
    }
  }

  private waysOf({ id, x, y }: Building, owner: number, tick: number): Way[] {
    const known = this.ways.get(id);
    if (known !== undefined && Math.abs(tick - known.at) < WAYS_LAST) {
      return known.all;
    }
    const all = waysOut(this.ground, owner, x, y);
    this.ways.set(id, { all, at: tick });
    return all;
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
    const places = (this.places.get(target) ?? []).filter((p) => p.powered);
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
      const town = u.unitType === UT_CITY && !u.underConstruction;
      const powered = POWERED.has(u.unitType);
      const at = { ...this.placeOf(u), id: u.id, town, powered };
      this.places.get(u.ownerID)?.push(at);
    }
  }
}
