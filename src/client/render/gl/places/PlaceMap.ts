/**
 * PlaceMap — everything that stands on the land of the world. Each building
 * of the game has its place (Town.ts, Estate.ts), laid out the first time it
 * comes into view and looked at again when it, or something near it, changed.
 * What stands stays; what is new goes up one after the other, what has to go
 * sinks. The land is cut in squares only to find what is in view.
 */

import type { MemorialVisual, WonderVisual } from "../../types";
import { EMP_DARK, EMP_RELIGHT, EMP_SPARK } from "../effects/empTimes";
import type { Shown } from "../influence/InfluenceBoard";
import type { Scar } from "../traces/WarScars";
import type { Strip } from "../units/Flights";
import { dice } from "./Dice";
import { Estate, STRIP_PAD } from "./Estate";
import { Influences } from "./Influences";
import { Landmarks } from "./Landmarks";
import { Memorials } from "./Memorials";
import { material } from "./Paints";
import { Pins } from "./Pins";
import { brokenOf, PX, picture } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  type Claim,
  Claims,
  CORE_H,
  Dress,
  Ground,
  grown,
  Harm,
  Held,
  isLandmark,
  type Land,
  type Patch,
  type Place,
  type Rank,
  type Rect,
  type Site,
  type Span,
  Spare,
  type Stage,
  type Standing,
  State,
  spotOf,
  type Thing,
} from "./Plan";
import { PowerLines } from "./PowerLines";
import { PEACE, Ravages } from "./Ravages";
import { middleOf, Roads, ROADS_FROM_ZOOM } from "./Roads";
import { STYLES } from "./Styles";
import { heartSeed, Town } from "./Town";
import { Wild, WILD_FROM_ZOOM, type Wilderness } from "./Wild";
import { WORKS } from "./Works";

/** Side of a square, tiles. */
export const SQUARE = 48;
/** Older than the game: not built before our eyes. */
export const LONG_AGO = -1000;
/** Seconds a picture takes to sink away. */
export const SINKS = 0.5;
/** A place reaches this far from its building, tiles. */
const REACH = 18;
/** Cities closer than this make each other greater, tiles. */
const NEIGHBOURS = 24;
/** One monument of a kind in this many tiles. */
const PRIDE = 70;
/** Burnt land is not built on again before this, seconds. */
const MOURNING = 35;
/** How long the ruins of a building stay. */
const RUINS = 45;
const AGAIN = 12;
/** How long what is left of houses stays where nobody builds, seconds, and
 *  half as long again by chance; and how many of them leave only dust. */
const REMAIN = 240;
const FLAT = 0.35;
/** Bundles of what is left belong to no building any more. */
const REMAINS = -1;
/** The houses in view are looked at again this often, seconds, from the zoom
 *  on that shows any. */
const WEATHER = 1;
const HOUSES_FROM_ZOOM = 1.3;
/** ...less often from afar, where there are many and little of each shows;
 *  and for so long at once, milliseconds. */
const NEAR_ENOUGH = 3;
const FROM_AFAR = 4;
const AT_ONCE = 0.5;
/** What was looked at so lately changes before our eyes. */
const SEEN = 5;
/** Threads of smoke over ruins: so many at once at most, only close by, and
 *  only so long after the last shot, seconds. */
const WISPS = 3;
const WISPS_FROM_ZOOM = 3;
const HOT = 12;
/** What the icons may take of the time to lay places out. */
const HANGS = 0.25;
/** Icons moved in a frame, at least, and in how many frames all of them are. */
const HANG_EACH_FRAME = 2;
const HANG_WITHIN = 30;
/** A view that stays still is looked over again after this, seconds. */
const LOOK_AGAIN = 0.25;
const CITY = "City";
const PORT = "Port";
/** What roads and power lines run between. */
const LINKED: ReadonlySet<string> = new Set([CITY, "Factory"]);

export interface Square {
  things: Thing[];
  patches: Patch[];
  spans: Span[];
  /** Counts the changes: the pass reads it to see what is new. */
  version: number;
  /** When something in it is next to be cleared away. */
  clear: number;
}

interface Known {
  site: Site;
  /** Holds the ground it stands on, laid out or not. */
  ground: Bundle;
  place: Place | null;
  /** When it was first there, and the second of the game that was. */
  founded: number;
  foundedAt: number;
  /** When it last changed: what it builds is as old as that. */
  since: number;
  sinceAt: number;
  /** To be tended, not before then. */
  due: number;
  pride: string;
  /** One of its houses at least is not whole. */
  harmed: boolean;
}

/** What is left of houses, and until which second of the game: not for long
 *  when their town was taken down in peace. */
interface Remains {
  bundle: Bundle;
  until: number;
  soon: number;
  war: boolean;
}

/** What a look at the houses found. */
interface Change {
  bundle: Bundle;
  thing: Thing;
  harm: Harm;
  seen: boolean;
}

/** A light that is about to go on or off. */
interface Flip {
  site: number;
  thing: Thing;
  state: State;
  at: number;
}

/** A building that follows the cursor. */
export interface Planned {
  type: string;
  x: number;
  y: number;
  owner: number;
  allowed: boolean;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class PlaceMap implements Stage, Wilderness {
  readonly claims = new Claims();
  /** Where the icons hang. */
  readonly pins = new Pins(this.claims);
  /** What grows (nature/Flora.ts); null on a map that is not the Earth. */
  woods: { wooded(x: number, y: number): boolean } | null = null;
  /** What war has done where: kept when the map is drawn anew. */
  ravages: Ravages;
  private readonly squares = new Map<number, Square>();
  private readonly known = new Map<number, Known>();
  /** The places to be tended, and the same by square. */
  private readonly stale = new Set<number>();
  /** Those that have just been, whose icon may have to hang elsewhere, and
   *  those whose icon was in their way. */
  private readonly changing = new Set<number>();
  private readonly crowded = new Set<number>();
  private readonly waiting = new Map<number, Set<number>>();
  private readonly wide: number;
  private readonly tall: number;
  private readonly wild: Wild;
  private readonly roads: Roads;
  private readonly lines: PowerLines;
  private readonly landmarks: Landmarks;
  private readonly memorials: Memorials;
  private readonly influences: Influences;
  /** The cities, by square. */
  private readonly towns = new Map<number, Site[]>();
  private flips: Flip[] = [];
  private remains: Remains[] = [];
  private clearAt = -Infinity;
  /** The ruins that smoke. */
  private wisps: { ruin: Thing; bundle: Bundle }[] = [];
  private weatherAt = -Infinity;
  /** The towns in view whose houses are still to be looked at, and what is to
   *  change once all of them were. */
  private round: number[] = [];
  private changed: Change[] = [];
  /** Seconds of the game. */
  private clock = 0;
  private synced = false;
  /** What the place being tended counts its delays from. */
  private base = LONG_AGO;
  /** ...and the second of the game that is: a game may run faster, or stop. */
  private at = -Infinity;
  /** What was looked over last, and when that is to be done again. */
  private readonly looked = { minX: 0, minY: 0, maxX: 0, maxY: 0, zoom: 0 };
  private lookAt = -Infinity;
  /** Changes made to all squares so far, and what a view was last told. */
  private edits = 0;
  private readonly counted = {
    ...{ minX: 0, minY: 0, maxX: 0, maxY: 0 },
    ...{ edits: -1, clear: 0, n: 0 },
  };
  /** Before then no place in view is to be tended. */
  private nextDue = -Infinity;

  constructor(
    readonly land: Land,
    mapW: number,
    mapH: number,
    private readonly now: () => number,
  ) {
    this.wide = Math.ceil(mapW / SQUARE);
    this.tall = Math.ceil(mapH / SQUARE);
    this.ravages = new Ravages(mapW, mapH);
    this.wild = new Wild(this, mapW, mapH, LONG_AGO);
    this.roads = new Roads(this, mapW, mapH, LONG_AGO);
    this.lines = new PowerLines(this, LONG_AGO);
    this.landmarks = new Landmarks(this, LONG_AGO);
    this.memorials = new Memorials(this, this.now, LONG_AGO);
    this.influences = new Influences(this, this.now, LONG_AGO);
  }

  // --------------------------------------------------------------- the game

  /** Every building of the game, as it stands. */
  update(sites: Map<number, Site>): void {
    const now = this.synced ? this.now() : LONG_AGO;
    const at = this.synced ? this.clock : -Infinity;
    const cities: Site[] = [];
    let fresh = false;
    let linked = false;
    const switched: Known[] = [];
    for (const [id, site] of sites) {
      const known = this.known.get(id);
      if (known === undefined) {
        this.known.set(id, {
          site,
          ground: this.settle(site, now),
          place: null,
          founded: now,
          foundedAt: at,
          since: now,
          sinceAt: at,
          due: 0,
          pride: "",
          harmed: false,
        });
        this.wants(site);
        fresh = true;
        linked ||= LINKED.has(site.type);
        if (site.type === CITY) cities.push(site);
        continue;
      }
      const was = known.site;
      if (was === site) continue;
      known.site = site;
      linked ||= LINKED.has(site.type);
      if (was.off !== site.off) switched.push(known);
      if (
        was.level === site.level &&
        was.owner === site.owner &&
        was.rising === site.rising
      )
        continue;
      known.since = now;
      known.sinceAt = at;
      known.due = 0;
      this.wants(site);
      fresh = true;
      if (site.type === CITY) cities.push(was, site);
    }
    if (switched.length > 0) this.light(switched, now);
    if (this.known.size !== sites.size) {
      for (const [id, known] of this.known) {
        if (sites.has(id)) continue;
        linked ||= LINKED.has(known.site.type);
        if (known.site.type === CITY) cities.push(known.site);
        this.fall(known, now);
        this.known.delete(id);
        this.pins.forget(id);
        this.tended(known.site);
      }
    }
    // A city that changes makes its neighbours greater or smaller.
    if (this.synced && cities.length > 0) {
      for (const [id, k] of this.known) {
        if (k.site.type !== CITY || k.place === null) continue;
        const near = cities.some(
          (c) =>
            c.owner === k.site.owner &&
            Math.hypot(c.x - k.site.x, c.y - k.site.y) < NEIGHBOURS,
        );
        if (!near || this.stale.has(id)) continue;
        k.since = now;
        k.sinceAt = at;
        k.due = 0;
        this.wants(k.site);
      }
    }
    const first = !this.synced;
    this.synced = true;
    // Whoever builds sees the works begin at once.
    if (fresh) this.lookAt = -Infinity;
    if (first || linked) this.link(sites);
  }

  /** The towns and the factories, for the roads and the lines. */
  private link(sites: Map<number, Site>): void {
    this.towns.clear();
    for (const site of sites.values()) {
      if (site.type !== CITY) continue;
      const key = this.keyAt(site.x, site.y);
      const list = this.towns.get(key);
      if (list === undefined) this.towns.set(key, [site]);
      else list.push(site);
    }
    const done = [...sites.values()].filter((site) => !site.rising);
    const towns = done.filter((site) => site.type === CITY);
    this.roads.towns(towns);
    this.lines.update(
      done.filter((site) => site.type === "Factory"),
      towns,
      this.now(),
    );
  }

  /** The wonders of the world, with who has each. */
  setWonders(wonders: readonly WonderVisual[]): void {
    this.landmarks.update(wonders);
  }

  /** The stones of the named battles. */
  setMemorials(stones: readonly MemorialVisual[]): void {
    this.memorials.update(stones);
  }

  /** The influences under way, and those that have just ended. */
  setInfluences(list: readonly Shown[]): void {
    this.influences.update(list);
  }

  sites(): Iterable<{ site: Site; place: Place | null }> {
    return this.known.values();
  }

  /** The runways laid out for this airport: from end to end, tiles, as units
   *  are placed. None while nobody has looked at it. */
  runways(id: number): Strip[] {
    const place = this.known.get(id)?.place;
    if (!place) return [];
    const strips: Strip[] = [];
    for (const b of place.bundles()) {
      for (const p of b.patches) {
        const falls = p.kind === Ground.Runway;
        if (!falls && p.kind !== Ground.RunwayUp) continue;
        // The middle of a tile is where a unit on it stands.
        const x0 = (p.x + STRIP_PAD) / PX - 0.5;
        const x1 = (p.x + p.w - STRIP_PAD) / PX - 0.5;
        const top = (p.y + STRIP_PAD) / PX - 0.5;
        const foot = (p.y + p.h - STRIP_PAD) / PX - 0.5;
        strips.push({
          x0,
          y0: falls ? top : foot,
          x1,
          y1: falls ? foot : top,
        });
      }
    }
    return strips;
  }

  /** Ten a second, with the ground that is fought over. */
  tick(tick: number, torn: Iterable<Scar> = []): void {
    this.clock = tick / 10;
    this.ravages.tick(tick, torn);
    // From too far to see them too, or they pile up until somebody looks.
    if (this.flips.length > 0) this.flip(this.now());
    this.clearRemains();
    this.influences.tick(tick / 10);
    this.wild.tick(tick / 10);
    this.roads.tick(tick / 10);
    this.lines.tick(tick / 10);
  }

  /** A tile that was `from`'s changed hands: on nobody's land, all that stood
   *  there burnt. */
  taken(x: number, y: number, from = 0): void {
    const to = this.land.ownerAt(x, y);
    this.ravages.taken(x, y, from, to, this.land);
    this.wild.taken(x, y, this.now);
    if (to !== 0) return;
    if (!this.synced || this.claims.empty) return;
    const tile = { x: x * PX, y: y * PX, w: PX, h: PX };
    for (const { bundle, held } of this.claims.hits(tile)) {
      if (held === Held.Core || !bundle.standing) continue;
      if (bundle.site === REMAINS) continue;
      this.from(this.now());
      const delay = dice(x, y) * 0.6;
      this.raze(bundle, delay);
      this.leave(bundle, delay);
      this.again(bundle.site, MOURNING);
    }
  }

  /** Tracks were laid or taken up in these rows of tiles. */
  railsLaid(from: number, to: number): void {
    this.from(this.now());
    const top = from * PX;
    const bottom = (to + 1) * PX;
    const crossed = (c: Claim) =>
      c.y < bottom && c.y + c.h > top && this.crossed(c);
    this.wild.railsLaid(from, to, crossed, this.base);
    this.roads.railsLaid(crossed, this.now());
    this.lines.railsLaid(crossed, this.now());
    this.from(this.now());
    for (const [id, { site, place }] of this.known) {
      if (place === null || site.y < from - REACH || site.y > to + REACH) {
        continue;
      }
      for (const b of place.bundles()) {
        if (!b.claims.some(crossed)) continue;
        this.raze(b, 0);
        this.again(id, 0);
      }
    }
  }

  private crossed(c: {
    x: number;
    y: number;
    w: number;
    h: number;
    held: Held;
  }) {
    if (c.held === Held.Core || c.held === Held.Street) return false;
    const x1 = Math.floor((c.x + c.w - 0.01) / PX);
    const y1 = Math.floor((c.y + c.h - 0.01) / PX);
    for (let y = Math.floor(c.y / PX); y <= y1; y++) {
      for (let x = Math.floor(c.x / PX); x <= x1; x++) {
        if (this.land.taken(x, y)) return true;
      }
    }
    return false;
  }

  /** Has a place looked at again, `wait` seconds from now. */
  again(id: number, wait: number): void {
    const known = this.known.get(id);
    if (known === undefined) return;
    const now = this.now();
    known.since = now + wait;
    known.sinceAt = this.clock + wait;
    known.due = now + wait;
    this.wants(known.site);
  }

  private wants(site: Site): void {
    this.stale.add(site.id);
    this.nextDue = Math.min(this.nextDue, this.known.get(site.id)!.due);
    const key = this.keyAt(site.x, site.y);
    const here = this.waiting.get(key);
    if (here === undefined) this.waiting.set(key, new Set([site.id]));
    else here.add(site.id);
  }

  private tended(site: Site): void {
    this.stale.delete(site.id);
    this.waiting.get(this.keyAt(site.x, site.y))?.delete(site.id);
  }

  /** A new building takes its ground, whatever stood there. */
  private settle(site: Site, now: number): Bundle {
    this.from(now);
    const { core } = spotOf(this.land, site);
    for (const { bundle, held } of this.claims.hits(core)) {
      if (!bundle.standing || held === Held.Core) continue;
      this.raze(bundle, 0);
      this.again(bundle.site, 1);
    }
    const ground = bundleOf(site.id);
    const claim = { ...core, held: Held.Core, bundle: ground };
    ground.claims.push(claim);
    this.claims.add(claim);
    return ground;
  }

  /**
   * The lights go out, or come back, one after the other from the middle of
   * each on; each blinks once.
   */
  private light(all: readonly Known[], now: number): void {
    const again = new Set(all.map((k) => k.site.id));
    this.flips = this.flips.filter((f) => !again.has(f.site));
    for (const known of all) this.switch(known, now);
    this.flips.sort((a, b) => a.at - b.at);
  }

  private switch({ site, place }: Known, now: number): void {
    const [first, last] = site.off ? [EMP_SPARK, EMP_DARK] : [0, EMP_RELIGHT];
    const state = site.off ? State.Off : State.Well;
    const other = site.off ? State.Well : State.Off;
    const blink = 0.1;
    for (const b of place?.bundles() ?? []) {
      for (const thing of b.things) {
        const far = Math.hypot(thing.x / PX - site.x, thing.y / PX - site.y);
        const late = Math.min(
          1,
          (far / REACH) * 0.8 + dice(thing.x, site.id) * 0.3,
        );
        const at = now + first + (last - first - 2 * blink) * late;
        for (const [i, s] of [state, other, state].entries()) {
          // In steps: each one sends what is in view again.
          const when = Math.round((at + i * blink) * 10) / 10;
          this.flips.push({ site: site.id, thing, state: s, at: when });
        }
      }
    }
  }

  private flip(now: number): void {
    let n = 0;
    for (; n < this.flips.length && this.flips[n].at <= now; n++) {
      const { thing, state } = this.flips[n];
      thing.state = state;
      this.touch(thing);
    }
    this.flips.splice(0, n);
  }

  /** A building is lost: ruins for a while, then the land closes over it. */
  private fall({ site, ground, place }: Known, now: number): void {
    for (const claim of ground.claims) this.claims.remove(claim);
    if (place === null) return;
    this.from(now);
    if (place.works !== null) this.hurry(place.works);
    const style = this.land.styleAt(site.x, site.y);
    for (const b of place.bundles()) {
      const seed = Math.floor(
        dice(site.id, b.claims.length, b.things[0]?.x) * 256,
      );
      const delay = b.main ? 0 : dice(seed, 3) * 5;
      this.raze(b, delay);
      if (b.things.length === 0 || (!b.main && this.leave(b, delay))) continue;
      if (!b.main && dice(seed, 5) < 0.55) continue;
      const left = bundleOf(REMAINS);
      for (const p of b.patches) {
        left.patches.push({
          ...p,
          kind: Ground.Rubble,
          material: material("soil"),
        });
      }
      if (b.main) {
        const [t] = b.things;
        left.things.push({
          ...t,
          picture: picture(seed & 1 ? "ruin" : "ruin2"),
          state: State.Well,
          style,
        });
      }
      this.raise(left, b.main ? 0.2 : 0.5);
      this.raze(left, RUINS + dice(seed, 4) * 15);
    }
  }

  /**
   * What is left of the houses of a bundle that is no more: most of them stand
   * in ruins for some minutes, on nobody's land too, until somebody builds
   * there. False when it had none.
   */
  private leave({ things }: Bundle, delay: number): boolean {
    const left = bundleOf(REMAINS);
    for (const t of things) {
      const ruin = brokenOf(t.whole ?? t.picture)[Harm.Ruin - 1];
      if (ruin === undefined) continue;
      const [w, d] = ruin.plot;
      const foot = { x: t.x - w / 2, y: t.y - d, w, h: d };
      left.claims.push({ ...foot, held: Held.Wild, bundle: left });
      left.patches.push({ ...dustOf(t), wild: true });
      if (dice(t.x, t.y, 19) < FLAT) continue;
      left.things.push({
        ...t,
        picture: ruin,
        whole: undefined,
        harm: undefined,
        dust: undefined,
        wild: true,
        gone: 0,
      });
    }
    if (left.claims.length === 0) return false;
    this.raise(left, delay);
    const { x, y } = left.claims[0];
    const until = this.clock + REMAIN * (1 + dice(x, y, 20) / 2);
    const soon = this.clock + RUINS * (1 + dice(x, y, 21) / 3);
    this.remains.push({ bundle: left, until, soon, war: false });
    return true;
  }

  private clearRemains(): void {
    const { remains, clock } = this;
    if (remains.length === 0 || Math.abs(clock - this.clearAt) < 1) return;
    this.clearAt = clock;
    this.from(this.now());
    let n = 0;
    for (const one of remains) {
      const [c] = one.bundle.claims;
      const at = tileOf({ x: c.x + c.w / 2, y: c.y + c.h });
      one.war ||= this.ravages.calm(...at) < PEACE;
      const rest = (one.war ? one.until : one.soon) - clock;
      // A replay may have gone back to before it; and some bombs leave a hole
      // that the sea runs into.
      const stays = rest > 0 && rest <= REMAIN * 1.5 && this.land.isLand(...at);
      if (one.bundle.standing && stays) remains[n++] = one;
      else this.raze(one.bundle, 0);
    }
    remains.length = n;
  }

  // --------------------------------------------------------------- the houses

  unsafe(x: number, y: number, luck: number): boolean {
    return this.ravages.unsafe(Math.floor(x / PX), Math.floor(y / PX), luck);
  }

  bereft({ things, claims }: Bundle, luck: number): boolean {
    if (!things.some(isHouse)) return false;
    // The bomb takes all of it with any part of its ground.
    return claims.some(({ x, y, w, h }) =>
      [x, x + w / 2, x + w - 1].some((cx) =>
        [y, y + h / 2, y + h - 1].some((cy) =>
          this.ravages.bereft(Math.floor(cx / PX), Math.floor(cy / PX), luck),
        ),
      ),
    );
  }

  lost(bundle: Bundle, luck: number): boolean {
    if (this.at >= 0 || !this.bereft(bundle, luck)) return false;
    return !bundle.things.some((t) => this.ravages.isNew(...tileOf(t)));
  }

  /** What war and peace have made of its houses by now (Ravages.ts). */
  weather(bundle: Bundle): void {
    this.look(bundle, (one) => this.change(one));
  }

  private look(bundle: Bundle, found: (one: Change) => void): void {
    if (this.works(bundle)) return;
    const now = this.now();
    // Before our eyes, or while nobody was looking?
    const seen = now - bundle.looked < Math.max(SEEN, 2 * this.pause);
    bundle.looked = now;
    bundle.harmed = false;
    for (const thing of bundle.things) {
      if (!isHouse(thing)) continue;
      const harm = this.harmOf(thing);
      if (harm !== Harm.None) bundle.harmed = true;
      if (harm !== (thing.harm ?? Harm.None)) {
        found({ bundle, thing, harm, seen });
      }
      if (harm === Harm.Ruin && this.wisps.length < WISPS) this.smokes(thing);
    }
  }

  private harmOf(t: Thing): Harm {
    const luck = dice(t.x, t.y, 17);
    const harm = this.ravages.of(
      ...tileOf(t),
      luck,
      (t.whole ?? t.picture).rise,
    );
    // Nothing stands up again without works.
    return harm === Harm.Hurt && t.harm === Harm.Ruin ? Harm.Ruin : harm;
  }

  /** Seconds between two looks at the houses of the towns. */
  private get pause(): number {
    return this.looked.zoom < NEAR_ENOUGH ? FROM_AFAR : WEATHER;
  }

  /**
   * What stands foremost at that point of the map (tiles, and parts of them),
   * of all that is `shown`. Its picture is what counts, not its ground.
   */
  standingAt(
    x: number,
    y: number,
    shown: (t: Thing) => boolean,
  ): Standing | null {
    const [px, py] = [x * PX, y * PX];
    const near = { minX: x - 12, maxX: x + 12, minY: y - 2, maxY: y + 24 };
    let found: Thing | null = null;
    let front = -Infinity;
    for (const [, s] of this.inside(near)) {
      for (const t of s.things) {
        const [, , w, h] = t.picture.at;
        const [left, top] = [t.x - t.picture.foot[0], t.y - t.picture.foot[1]];
        if (px < left || px >= left + w || py < top || py >= top + h) continue;
        // What wanders is never where it is noted.
        if (t.gone !== 0 || t.roam || t.rare || !shown(t)) continue;
        // Smoke is not what one points at.
        if (t.picture.name === "wisp") continue;
        const depth = t.y - (t.behind ?? 0);
        if (depth < front) continue;
        front = depth;
        found = t;
      }
    }
    return found && this.told(found);
  }

  /** Null for what nobody can say anything of. */
  private told(t: Thing): Standing | null {
    const whole = t.whole ?? t.picture;
    const [tx, ty] = tileOf(t);
    const claims = this.claims.hits({ x: t.x - 1, y: t.y - 3, w: 2, h: 3 });
    // The heart of a building has its ground held for it by another.
    const claim =
      claims.find((c) => c.bundle.things.includes(t)) ??
      claims.find((c) => c.held === Held.Core && !isLandmark(c));
    const bundle = claim?.bundle ?? null;
    const site = bundle && this.known.has(bundle.site) ? bundle.site : -1;
    const out: Standing = {
      what: site < 0 ? "wild" : "building",
      ...{ picture: whole.name, site, style: t.style },
      ...{ harm: "none", back: null },
    };
    if (whole.name === "battlestone") return { ...out, what: "memorial" };
    if (claim === undefined || bundle === null) return t.wild ? out : null;
    if (isLandmark(claim)) return { ...out, what: "wonder" };
    if (bundle.site === REMAINS) {
      const picture = whole.name.split("~")[0];
      return { ...out, what: "house", picture, harm: "ruined" };
    }
    if (site < 0) out.kind = this.wild.kindOf(bundle, tx, ty);
    const house = brokenOf(whole).length > 0 && !this.works(bundle, t);
    if (!house) return out;
    const told = this.ravages.told(tx, ty, dice(t.x, t.y, 17), whole.rise);
    out.what = "house";
    out.harm = (["none", "damaged", "ruined", "rebuilding"] as const)[
      this.harmOf(t)
    ];
    out.back = told.back;
    if (told.last !== null) out.since = told.last;
    if (told.why !== null) out.why = told.why;
    return out;
  }

  /** The game itself built it: it works, and has to look like it. */
  private works(bundle: Bundle, t: Thing | null = null): boolean {
    if (bundle.main || (t !== null && !bundle.things.includes(t))) return true;
    const site = this.known.get(bundle.site)?.site;
    return site !== undefined && site.type !== CITY;
  }

  private change({ bundle: b, thing: t, harm, seen }: Change): void {
    const now = this.now();
    t.whole ??= t.picture;
    if (seen && (harm === Harm.Ruin || t.harm === Harm.Ruin)) {
      // It comes down, or its ruin makes way for the works.
      const old = { ...t };
      this.squareAt(t.x, t.y).things.push(old);
      this.mark(old, t.x, t.y, now || 0.001);
      t.born = now;
    }
    t.picture = harm === Harm.None ? t.whole : brokenOf(t.whole)[harm - 1];
    t.harm = harm;
    this.touch(t);
    if (harm === Harm.Ruin && t.dust === undefined) {
      const dust = dustOf(t);
      dust.born = seen ? now : LONG_AGO;
      t.dust = dust;
      b.patches.push(dust);
      this.squareAt(t.x, t.y).patches.push(dust);
    } else if (harm !== Harm.Ruin && t.dust !== undefined) {
      b.patches.splice(b.patches.indexOf(t.dust), 1);
      this.mark(t.dust, t.x, t.y, now || 0.001);
      t.dust = undefined;
    }
  }

  /**
   * The houses of the towns in view, one town after the other for as long as a
   * frame allows; what changed shows once all of them were looked at, for then
   * the whole view is sent again.
   */
  private weatherTowns(view: Bounds, now: number): void {
    if (now >= this.weatherAt && this.round.length === 0) {
      this.weatherAt = now + this.pause;
      this.beginRound(view);
    }
    if (this.round.length === 0) return;
    const until = performance.now() + AT_ONCE;
    while (this.round.length > 0) {
      const known = this.known.get(this.round.pop()!);
      if (known !== undefined) this.weatherTown(known);
      if (performance.now() > until) break;
    }
    if (this.round.length > 0) return;
    for (const one of this.changed) {
      if (one.bundle.standing) this.change(one);
    }
    this.changed = [];
  }

  private beginRound(view: Bounds): void {
    const now = this.now();
    this.wisps = this.wisps.filter(({ ruin, bundle }) => {
      const stays = this.burns(ruin);
      this.from(now);
      if (!stays) this.raze(bundle, 0);
      return stays;
    });
    const minX = view.minX - REACH;
    const minY = view.minY - REACH;
    const maxX = view.maxX + REACH;
    const maxY = view.maxY + REACH;
    for (const key of this.keysIn(minX, minY, maxX, maxY)) {
      for (const { id } of this.towns.get(key) ?? []) this.round.push(id);
    }
  }

  private weatherTown(known: Known): void {
    const { place, site } = known;
    if (place === null) return;
    const [x0, y0] = [site.x - REACH, site.y - REACH];
    const [x1, y1] = [site.x + REACH, site.y + REACH];
    if (!known.harmed && this.ravages.quiet(x0, y0, x1, y1)) return;
    known.harmed = false;
    for (const b of place.homes()) {
      this.look(b, (one) => this.changed.push(one));
      known.harmed ||= b.harmed;
    }
  }

  private smokes(ruin: Thing): void {
    const { x, y } = ruin;
    if (this.looked.zoom < WISPS_FROM_ZOOM || dice(x, y, 23) < 0.6) return;
    if (!this.burns(ruin) || this.wisps.some((w) => w.ruin === ruin)) return;
    const bundle = bundleOf(REMAINS);
    bundle.things.push({
      ...ruin,
      ...{ picture: picture("wisp"), whole: undefined, harm: undefined },
      ...{ dust: undefined, behind: -1, least: WISPS_FROM_ZOOM },
      ...{ spare: Spare.Early, wild: true, gone: 0 },
    });
    // In the middle of whatever is being built.
    const { base, at } = this;
    this.from(this.now());
    this.raise(bundle, 1);
    this.from(base, at);
    this.wisps.push({ ruin, bundle });
  }

  /** There is war there, and somebody close by to see it. */
  private burns({ x, y, gone, harm }: Thing): boolean {
    const { looked: v } = this;
    const [tx, ty] = tileOf({ x, y });
    if (gone !== 0 || harm !== Harm.Ruin || v.zoom < WISPS_FROM_ZOOM) {
      return false;
    }
    if (tx < v.minX || tx > v.maxX || ty < v.minY || ty > v.maxY) return false;
    return this.ravages.calm(tx, ty) < HOT;
  }

  // ---------------------------------------------------------------- the wild

  put(bundle: Bundle, born: number): void {
    this.from(born);
    this.raise(bundle, 0);
  }

  clear(bundle: Bundle, gone = this.now()): void {
    this.from(gone);
    this.raze(bundle, 0);
  }

  wooded(x: number, y: number): boolean {
    return this.woods?.wooded(x, y) ?? false;
  }

  townNear(x: number, y: number, owner: number, within: number): boolean {
    for (const t of this.townsAround(x, y, within)) {
      if (t.owner !== owner) continue;
      if (Math.hypot(t.x - x, t.y - y) < within) return true;
    }
    return false;
  }

  /** The cities of the squares that lie `within` tiles; some are farther. */
  private *townsAround(x: number, y: number, within: number): Generator<Site> {
    const x1 = Math.floor((x + within) / SQUARE);
    const y1 = Math.floor((y + within) / SQUARE);
    for (let j = Math.floor((y - within) / SQUARE); j <= y1; j++) {
      for (let i = Math.floor((x - within) / SQUARE); i <= x1; i++) {
        const key = j * this.wide + i;
        for (const t of this.towns.get(key) ?? []) yield t;
      }
    }
  }

  /** Whoever builds takes the ground of the wild. */
  private clearWild(bundle: Bundle): void {
    for (const claim of bundle.claims) {
      if (claim.held === Held.Wild) return;
      const road = claim.held === Held.Street;
      for (const { held, bundle: other, soft } of this.claims.hits(claim)) {
        // Roads and streets run through a wood, houses clear it.
        if (road && soft === true) continue;
        if (held === Held.Wild && other.standing) this.raze(other, 0);
      }
    }
  }

  // ------------------------------------------------------------ the builders

  /** What goes up or down next counts its delays from there. */
  private from(base: number, at = base < 0 ? -Infinity : this.clock): void {
    this.base = base;
    this.at = Math.min(at, this.clock);
  }

  raise(bundle: Bundle, delay: number): void {
    this.clearWild(bundle);
    const born = this.base + delay;
    const off = this.known.get(bundle.site)?.site.off === true;
    bundle.standing = true;
    for (const claim of bundle.claims) this.claims.add(claim);
    for (const t of bundle.things) {
      // Saved, or drawn anew: the ravages know which are new (Ravages.ts).
      if (this.at >= 0 && isHouse(t))
        this.ravages.builds(...tileOf(t), this.at);
      t.born = born;
      t.state = off ? State.Off : State.Well;
      this.squareAt(t.x, t.y).things.push(t);
      this.touch(t);
    }
    for (const p of bundle.patches) {
      p.born = born;
      this.squareAt(p.x + p.w / 2, p.y + p.h / 2).patches.push(p);
      this.touch({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
    }
    for (const s of bundle.spans) {
      const { x, y } = middleOf(s);
      s.born = born;
      this.squareAt(x, y).spans.push(s);
      this.touch({ x, y });
    }
    this.weather(bundle);
  }

  raze(bundle: Bundle, delay: number): void {
    if (!bundle.standing) return;
    bundle.standing = false;
    // Never exactly 0: that means it stands.
    const gone = this.base + delay || 0.001;
    for (const claim of bundle.claims) this.claims.remove(claim);
    for (const t of bundle.things) {
      this.mark(t, t.x, t.y, gone);
      if (isHouse(t)) this.ravages.falls(...tileOf(t));
    }
    for (const p of bundle.patches) {
      this.mark(p, p.x + p.w / 2, p.y + p.h / 2, gone + 0.2);
    }
    for (const s of bundle.spans) {
      const { x, y } = middleOf(s);
      this.mark(s, x, y, gone + 0.2);
    }
  }

  hurry({ things, patches }: Bundle): void {
    const gone = this.base || 0.001;
    for (const t of things) {
      if (t.gone > gone) this.mark(t, t.x, t.y, gone);
    }
    for (const p of patches) {
      if (p.gone > gone) this.mark(p, p.x + p.w / 2, p.y + p.h / 2, gone);
    }
  }

  private mark(
    what: Thing | Patch | Span,
    x: number,
    y: number,
    gone: number,
  ): void {
    what.gone = gone;
    const square = this.squareAt(x, y);
    square.version++;
    this.edits++;
    square.clear = Math.min(square.clear, gone + SINKS);
  }

  touch({ x, y }: { x: number; y: number }): void {
    this.squareAt(x, y).version++;
    this.edits++;
  }

  private keyAt(x: number, y: number): number {
    return Math.floor(y / SQUARE) * this.wide + Math.floor(x / SQUARE);
  }

  private squareAt(x: number, y: number): Square {
    const key = this.keyAt(x / PX, y / PX);
    let s = this.squares.get(key);
    if (s === undefined) {
      s = {
        things: [],
        patches: [],
        spans: [],
        version: 0,
        clear: Infinity,
      };
      this.squares.set(key, s);
    }
    return s;
  }

  // ---------------------------------------------------------------- the view

  /**
   * Tends the places in view (tiles) that need it, for at most `budget`
   * milliseconds; the roads once every town has its ground, and the wild
   * where neither wants it, unless it is only seen from nearer than that.
   */
  work(
    view: Bounds,
    zoom: number,
    budget: number,
    wildFrom = WILD_FROM_ZOOM,
  ): void {
    const now = this.now();
    if (this.flips.length > 0) this.flip(now);
    if (zoom >= HOUSES_FROM_ZOOM) this.weatherTowns(view, now);
    // Nothing else in it is due to the tenth: a still view can wait its turn.
    const moved = this.moved(view, zoom);
    if (now < this.lookAt && !moved) {
      this.hang(budget * HANGS);
      return;
    }
    if (moved) this.nextDue = -Infinity;
    const until = performance.now() + budget;
    const more = this.lookOver(view, zoom, wildFrom, now, until);
    this.hang(budget * HANGS);
    this.lookAt = more ? now : now + LOOK_AGAIN;
  }

  private moved(view: Bounds, zoom: number): boolean {
    const was = this.looked;
    const moved =
      zoom !== was.zoom ||
      view.minX !== was.minX ||
      view.minY !== was.minY ||
      view.maxX !== was.maxX ||
      view.maxY !== was.maxY;
    if (moved) Object.assign(was, view, { zoom });
    return moved;
  }

  /** True when time ran out before the end. */
  private lookOver(
    view: Bounds,
    zoom: number,
    wildFrom: number,
    now: number,
    until: number,
  ): boolean {
    if (now >= this.nextDue && this.tendAll(view, now, until)) return true;
    if (zoom < ROADS_FROM_ZOOM) return false;
    if (this.roads.work(view, now, until)) return true;
    if (zoom < wildFrom) return false;
    this.lines.work(view, now);
    return this.wild.work(view, now, until);
  }

  private tendAll(view: Bounds, now: number, until: number): boolean {
    const minX = view.minX - REACH;
    const minY = view.minY - REACH;
    const maxX = view.maxX + REACH;
    const maxY = view.maxY + REACH;
    // Whatever is put off from here on lowers it (wants).
    this.nextDue = Infinity;
    let next = Infinity;
    for (const key of this.keysIn(minX, minY, maxX, maxY)) {
      for (const id of this.waiting.get(key) ?? []) {
        const known = this.known.get(id)!;
        const { x, y } = known.site;
        if (x < minX || y < minY || x > maxX || y > maxY) continue;
        if (known.due > now) {
          next = Math.min(next, known.due);
          continue;
        }
        this.tended(known.site);
        // Whatever has become of it since, nobody saw its houses go up.
        const first = known.place === null;
        this.from(
          first ? known.founded : known.since,
          first ? known.foundedAt : known.sinceAt,
        );
        this.tend(known, now);
        if (performance.now() > until) {
          this.nextDue = -Infinity;
          return true;
        }
      }
    }
    this.nextDue = Math.min(this.nextDue, next);
    return false;
  }

  /** The squares these tiles lie in. */
  private *keysIn(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): Generator<number> {
    const x0 = Math.max(0, Math.floor(minX / SQUARE));
    const x1 = Math.min(this.wide - 1, Math.floor(maxX / SQUARE));
    const y0 = Math.max(0, Math.floor(minY / SQUARE));
    const y1 = Math.min(this.tall - 1, Math.floor(maxY / SQUARE));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) yield y * this.wide + x;
    }
  }

  private tend(known: Known, now: number): void {
    const { site } = known;
    if (known.place === null) {
      const { ground } = known;
      if (site.type === CITY) known.place = new Town(site, this, ground);
      else if (site.type in WORKS) {
        known.place = new Estate(site, this, ground);
      } else return;
    }
    known.place.tend(site, this.rankOf(known), now);
    this.changing.add(site.id);
    if (known.place instanceof Town) known.pride = known.place.pride();
    // Seen for a moment only, they are looked at all the same next time.
    for (const b of known.place.homes()) known.harmed ||= b.harmed;
    if (known.place.wanting) {
      known.due = now + AGAIN;
      known.since = now + AGAIN;
      known.sinceAt = this.clock + AGAIN;
      this.wants(site);
    }
  }

  /** Moves the icons of the places that have changed, then those in the way:
   *  a few a frame, more when many wait, for at most `budget` milliseconds. */
  private hang(budget: number): void {
    const { changing, crowded, pins } = this;
    const waiting = changing.size + crowded.size;
    if (waiting === 0) return;
    const until = performance.now() + budget;
    let left = Math.max(HANG_EACH_FRAME, Math.ceil(waiting / HANG_WITHIN));
    const reach = REACH * PX;
    for (const id of changing) {
      changing.delete(id);
      crowded.delete(id);
      const known = this.known.get(id);
      if (known === undefined) continue;
      this.hangOne(known);
      const { x, y } = known.site;
      const all = grown({ x: x * PX, y: y * PX, w: PX, h: PX }, reach);
      for (const other of pins.covering(all)) {
        if (!changing.has(other)) crowded.add(other);
      }
      if (--left <= 0 || performance.now() > until) return;
    }
    for (const id of crowded) {
      crowded.delete(id);
      const known = this.known.get(id);
      if (known !== undefined) this.hangOne(known);
      if (--left <= 0 || performance.now() > until) return;
    }
  }

  private hangOne({ site, place, ground }: Known): void {
    if (place === null) return;
    const tall = place.core?.things[0]?.picture.foot[1] ?? CORE_H;
    const tile = { x: (site.x + 0.5) * PX, y: (site.y + 0.5) * PX };
    const wet =
      site.type === PORT ? (room: Rect) => this.seaIn(room) : undefined;
    this.pins.put(site.id, tile, spotOf(this.land, site), tall, ground, wet);
  }

  /** The share of a place that is under water, 0 to 1. */
  private seaIn({ x, y, w, h }: Rect): number {
    const [x0, y0] = [Math.floor(x / PX), Math.floor(y / PX)];
    const [x1, y1] = [Math.ceil((x + w) / PX), Math.ceil((y + h) / PX)];
    let sea = 0;
    for (let ty = y0; ty < y1; ty++) {
      for (let tx = x0; tx < x1; tx++) {
        if (!this.land.isLand(tx, ty)) sea++;
      }
    }
    return sea / Math.max(1, (x1 - x0) * (y1 - y0));
  }

  private rankOf(known: Known): Rank {
    const { site } = known;
    let mass = Math.max(1, site.level);
    let first = true;
    let pride = true;
    const style = this.land.styleAt(site.x, site.y);
    for (const other of this.townsAround(site.x, site.y, PRIDE)) {
      const k = this.known.get(other.id);
      if (k === undefined || other.id === site.id) continue;
      const d = Math.hypot(other.x - site.x, other.y - site.y);
      if (d < PRIDE && k.pride !== "" && known.pride === "") {
        pride &&= this.land.styleAt(other.x, other.y) !== style;
      }
      if (d >= NEIGHBOURS || other.owner !== site.owner) continue;
      mass += Math.max(1, other.level) * 0.6 * (1 - d / NEIGHBOURS);
      first &&=
        site.level > other.level ||
        (site.level === other.level && site.id < other.id);
    }
    return { mass, first, pride };
  }

  /** What a building of this type would look like on a tile. */
  planned({ type, x, y, owner, allowed }: Planned): Thing | null {
    const style = this.land.styleAt(x, y);
    const site: Site = {
      id: -1,
      type,
      level: 1,
      x,
      y,
      owner,
      rising: false,
      off: false,
    };
    const names =
      type === CITY
        ? STYLES[style].village
        : type in WORKS
          ? [WORKS[type].main(1, STYLES[style])]
          : [];
    if (names.length === 0) return null;
    const spot = spotOf(this.land, site);
    return {
      picture: picture(names[heartSeed(site) % names.length]),
      x: spot.x,
      y: spot.y,
      seed: 0,
      style,
      least: 0.1,
      afloat: owner,
      state: allowed ? State.Planned : State.Refused,
      born: LONG_AGO,
      gone: 0,
    };
  }

  /**
   * How often what is in view changed so far: the same number for the same
   * view, nothing has. Sweeps out what is gone.
   */
  changes(view: Bounds): number {
    const now = this.now();
    const { counted } = this;
    const { minX, minY, maxX, maxY } = view;
    if (
      counted.edits === this.edits &&
      now <= counted.clear &&
      minX === counted.minX &&
      minY === counted.minY &&
      maxX === counted.maxX &&
      maxY === counted.maxY
    ) {
      return counted.n;
    }
    let n = 0;
    let clear = Infinity;
    for (const key of this.keysIn(minX, minY, maxX, maxY)) {
      const s = this.squares.get(key);
      if (s === undefined || s.version === 0) continue;
      if (now > s.clear) this.sweep(s, now);
      clear = Math.min(clear, s.clear);
      n += s.version;
    }
    Object.assign(counted, { edits: this.edits, minX, minY, maxX, maxY });
    Object.assign(counted, { clear, n });
    return n;
  }

  /** Which squares a view takes in: the same text for the same ones. */
  framing(view: Bounds): string {
    const square = (v: number) => Math.floor(v / SQUARE);
    const { minX, minY, maxX, maxY } = view;
    return `${square(minX)},${square(minY)},${square(maxX)},${square(maxY)}`;
  }

  /** The squares in view that hold anything. */
  *inside(view: Bounds): Generator<[number, Square]> {
    const now = this.now();
    const { minX, minY, maxX, maxY } = view;
    for (const key of this.keysIn(minX, minY, maxX, maxY)) {
      const s = this.squares.get(key);
      if (s === undefined || s.version === 0) continue;
      if (now > s.clear) this.sweep(s, now);
      yield [key, s];
    }
  }

  private sweep(s: Square, now: number): void {
    const stays = (what: Thing | Patch | Span) =>
      what.gone === 0 || what.gone + SINKS > now;
    s.things = s.things.filter(stays);
    s.patches = s.patches.filter(stays);
    s.spans = s.spans.filter(stays);
    s.clear = Infinity;
    for (const what of [...s.things, ...s.patches, ...s.spans]) {
      if (what.gone !== 0) s.clear = Math.min(s.clear, what.gone + SINKS);
    }
    s.version++;
    this.edits++;
  }
}

/** The dust a ruin lies in, a little wider than the house was. */
function dustOf({ x, y, picture: p, seed, style, wild, spare }: Thing): Patch {
  const [w, d] = p.plot;
  return {
    ...grown({ x: x - w / 2, y: y - d, w, h: d }, 5),
    kind: Ground.Rubble,
    material: material("soil"),
    wide: 0,
    dress: Dress.Plain,
    only: 0,
    seed,
    style,
    least: 1.8,
    born: 0,
    gone: 0,
    wild,
    spare,
  };
}

/** The tile a thing stands on. */
function tileOf({ x, y }: { x: number; y: number }): [number, number] {
  return [Math.floor(x / PX), Math.floor((y - 1) / PX)];
}

/** War can break it. */
function isHouse(t: Thing): boolean {
  return brokenOf(t.whole ?? t.picture).length > 0;
}
