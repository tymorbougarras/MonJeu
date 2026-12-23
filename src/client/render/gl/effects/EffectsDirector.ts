/**
 * EffectsDirector — turns what happens in the game into effects on the map:
 * what died and how, where the front moved, what was built, what flies by.
 * It decides what is worth drawing (nothing off screen, less from afar, less
 * on a slow PC) and leaves the look to the recipes.
 *
 * Reads only what the renderer already receives; no WebGL, no game rules.
 */

import { VICTORY } from "../../../sovnation/FinaleTimes";
import {
  buildingsOf,
  moversOf,
  unitsOfType,
  worksAt,
} from "../../frame/UnitStates";
import type { BonusEvent, DeadUnitFx, UnitState } from "../../types";
import {
  NUKE_MAGNITUDES,
  STRUCTURE_TYPES,
  UT_AIRCRAFT_CARRIER,
  UT_ATOM_BOMB,
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_COASTAL_BATTERY,
  UT_CRUISE_MISSILE,
  UT_DEFENSE_POST,
  UT_EMP_MISSILE,
  UT_FIGHTER_JET,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_SUBMARINE,
  UT_TRADE_SHIP,
  UT_TRAIN,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
  UT_WARSHIP,
} from "../../types";
import type { Shown } from "../influence/InfluenceBoard";
import type { Ground } from "../influence/levy";
import type { Blast } from "../passes/BlastPass";
import { type Particle, Ramp } from "../passes/ParticlePass";
import type { Road } from "../units/Courses";
import type { Touch } from "../units/Flights";
import type { Smoke } from "../units/Rails";
import { type Drawn, drawnSize, smoothHeading } from "../units/UnitLooks";
import { Ending, type Wreck } from "../units/Wrecks";
import { BEACON, dropBeacon, FLIES_ON, paradrop } from "./airborne";
import {
  advance,
  battle,
  breakthrough,
  type Clash,
  furnace,
  heart,
  siege,
  skirmish,
} from "./battle";
import { carrierBreaks } from "./carrierLoss";
import {
  EMP_REACH,
  empImpact,
  empLaunch,
  empLeft,
  empOver,
  empShotDown,
  empTrail,
} from "./emp";
import {
  FrontKind,
  FrontLines,
  type FrontSense,
  type Stretch,
} from "./FrontLines";
import {
  iceShatters,
  menFallIn,
  shouldersIce,
  WARSHIP_STEP,
} from "./iceBreaks";
import { type Crossing, halfWidth } from "./iceMarch";
import { InfluenceEffects } from "./InfluenceEffects";
import {
  BEACHED,
  beachLanding,
  bowSpray,
  captured,
  catapult,
  chimney,
  dives,
  foamBurst,
  gunBurst,
  interceptorTrail,
  muzzle,
  planeFalls,
  planeThrown,
  putsOff,
  rocketTrail,
  samLaunch,
  seaLaunch,
  shipBurns,
  shellTrail,
  shipLaunched,
  shipSinks,
  siloLaunch,
  spray,
  surfaces,
  takeOff,
  touchDown,
  type Way,
} from "./movements";
import {
  atomBomb,
  bombStick,
  buildingFalls,
  coins,
  countryFalls,
  firestorm,
  firework,
  hydrogenBomb,
  type Kitchen,
  mirvOpens,
  omen,
  type Rgb,
  shellHit,
  shellPlumes,
  shine,
  shotDown,
  sparks,
  strike,
  warhead,
} from "./recipes";
import { playScene, type SceneName } from "./scenes";
import { Concern, concernOf } from "./warHeat";

/** What one of those missiles or bombs destroys (StrikeRules.BOMB_RADIUS). */
const STRIKE_REACH = 7;

/** Seconds a ship takes to go under: the bigger, the longer. */
const SINKS_IN: Readonly<Record<string, number>> = {
  [UT_AIRCRAFT_CARRIER]: 14,
  [UT_WARSHIP]: 7,
  [UT_SUBMARINE]: 5,
  [UT_TRANSPORT]: 3,
  [UT_TRADE_SHIP]: 3.2,
};
/** Seconds a plane takes to come down. */
const FALLS_IN: Readonly<Record<string, number>> = {
  [UT_FIGHTER_JET]: 1.4,
  [UT_BOMBER]: 2,
  [UT_TRANSPORT_PLANE]: 2,
};
const DIVES_IN = 1.8;
/** Tiles a boat runs up on its beach at the most, from where it is seen. */
const RUNS_UP = 6;
/** Ticks a drop fills the sky for. */
const DROP_TICKS = 50;
/** A ship throws spray once every so many ticks. */
const SPRAY_EVERY: Readonly<Record<string, number>> = {
  [UT_AIRCRAFT_CARRIER]: 1,
  [UT_WARSHIP]: 1,
  [UT_SUBMARINE]: 2,
  [UT_TRANSPORT]: 1,
  [UT_TRADE_SHIP]: 3,
};
/** A fighter opens fire this far from its prey, tiles. */
const DOGFIGHT = 16;
/** The place a missile's fire starts from its middle, share of its length. */
const TAIL = 0.44;
const LAUNCHED_FROM_SILO: ReadonlySet<string> = new Set([
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
]);
/** Whole hulls (Config.unitInfo), to tell a ship in trouble. */
const HULL: Readonly<Record<string, number>> = {
  [UT_WARSHIP]: 1000,
  [UT_AIRCRAFT_CARRIER]: 6000,
  [UT_SUBMARINE]: 600,
};

/** Seconds a bomb is announced before it falls: the bigger, the longer. */
const ANNOUNCED: Readonly<Record<string, number>> = {
  [UT_CRUISE_MISSILE]: 1.2,
  [UT_EMP_MISSILE]: 1.6,
  [UT_ATOM_BOMB]: 2.6,
  [UT_HYDROGEN_BOMB]: 4.2,
  [UT_MIRV]: 5,
};
/** When the fire of each reaches the ground, and how long it takes to run to
 *  its edge, seconds (the pace of recipes.ts). */
const BURNS: Readonly<Record<string, readonly [number, number]>> = {
  [UT_MIRV_WARHEAD]: [0.1, 0.4],
  [UT_ATOM_BOMB]: [0.45, 1.1],
  [UT_HYDROGEN_BOMB]: [0.7, 2],
};
/** When a hole in the ice starts to open, and how long it takes, seconds: the
 *  pace of the blast that makes it. */
export function iceOpens(by: string): { quiet: number; spread: number } {
  const [quiet, spread] = BURNS[by] ?? [0, 0.3];
  return { quiet, spread };
}
/** A MIRV's shadow stays until its warheads reach the ground. */
const MIRV_SHADOW = 3;
const MIRV_REACH = 95;
const TICKS_A_SECOND = 10;

/** Particles a tick for whoever has a show of their own (brush). */
const BRUSH = 60;
/** Squares of front drawn a tick at most, the hottest first, and the
 *  particles they share. */
const STRETCHES_PER_TICK = 40;
const FRONT_PARTICLES = 170;
/** The part of them the wars of the others may use, and how much of a front
 *  they show, from afar and up close: what concerns the player stands out. */
const OTHERS_SHARE = 0.4;
const OTHERS_FAR = 0.3;
const OTHERS_NEAR = 0.7;
const WATCHED = 0.7;
/** Room (Stretch.room) from which a front shows all it has. */
const SHOWY_ROOM = 2.4;
/** What fires back at a siege, and how far it can be from the line, tiles. */
const FORTS: readonly string[] = [UT_DEFENSE_POST, UT_COASTAL_BATTERY];
const FORT_RANGE = 16;
const FORTS_EVERY = 20;
/** A war's hottest place is at least this wide on screen, pixels. */
const HEART_PX = 18;

/** Zoom (screen pixels a tile) under which small things aren't drawn. */
const SMALL_ZOOM = 1.1;
/** Guns are seen from further out, larger than life: whose fight it is, and
 *  where, is worth knowing on a map of the whole sea. */
const GUNS_ZOOM = 0.45;
const GUNS_FAR_SIZE = 2.4;

/** Seconds of fireworks, and ticks between two rockets. */
const SHOW_TICKS = VICTORY.ends * 10;
/** The scene over the map has its own until the end screen opens. */
const SHOW_FROM = VICTORY.opens * 10;
const ROCKET_EVERY = 3;

interface Fort {
  x: number;
  y: number;
  owner: number;
}

interface Built {
  building: boolean;
  level: number;
  owner: number;
  /** Switched off by an EMP missile. */
  off: boolean;
  /** When it was last in view. */
  tick: number;
}

/** What a moving unit was last tick, to see what changed. */
interface Mover {
  owner: number;
  /** For a plane, in the air; for a submarine, on the surface. */
  up: boolean;
  heading: number;
  tick: number;
  /** Its fall has been announced on the ground. */
  announced: boolean;
}

/** Warheads falling on the same land, until the last one is down. */
interface Raid {
  /** Sums over the warheads, then their middle and how far they spread. */
  x: number;
  y: number;
  n: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  lastTick: number;
}

/** Ticks without a warhead after which a raid is over, and its least size. */
const RAID_OVER = 6;
const RAID_LEAST = 5;

interface Show {
  color: Rgb;
  /** Ticks to go. */
  left: number;
}

/** The air slows a drop: how far it gets, for its speed and its life. */
const SPLASH_REACH = 0.75;

export type SeaWord = "prize" | "robbed";

export interface EffectOutput {
  /** Where a unit is seen, or was as it went: see Road. */
  roadOf(unitID: number): Road | undefined;
  /** The chimney of a train's engine, if it burns something. */
  smokeOf(engine: number): Smoke | undefined;
  /** Seconds a tick lasts. */
  tickSeconds(): number;
  /** Where the wheels of planes touch the ground during this tick. */
  touching(): readonly Touch[];
  /** 1 by day, 0 by night. */
  dayAt(x: number, y: number): number;
  /** Hired soldiers and tribes: no gold for the land they take. */
  isUnpaid(smallID: number): boolean;
  isLand(x: number, y: number): boolean;
  /** Written over the sea: a merchant the player takes, or loses. */
  word(x: number, y: number, word: SeaWord): void;
  emit(p: Particle): void;
  add(b: Blast): void;
  flash(
    x: number,
    y: number,
    radius: number,
    life: number,
    delay?: number,
  ): void;
  /** The signs of a bomb that is no longer coming go away. */
  cancel(tag: number): void;
  /** Its last moments, with its own picture (UnitPass). */
  wreck(w: Wreck): void;
  /** Its fire starts after `quiet` seconds, and takes `spread` to get there. */
  scorch(
    x: number,
    y: number,
    reach: number,
    quiet: number,
    spread: number,
  ): void;
}

export interface EffectView {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Ticks between two looks at a building where nothing goes on. */
const LOOKS_EVERY = 3;
/** What stands this far out of the screen still counts as seen, tiles. */
const IN_VIEW = 6;

function within(v: EffectView, x: number, y: number, margin: number): boolean {
  return (
    x >= v.minX - margin &&
    x <= v.maxX + margin &&
    y >= v.minY - margin &&
    y <= v.maxY + margin
  );
}

/** Ticks a ship goes on pushing ice after it broke some: it is drawn a little
 *  behind where it is. */
const PUSHES_ON = 9;

export class EffectsDirector {
  private view: EffectView = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  /** The view of the last tick: what was in it is known. */
  private lastView: EffectView = this.view;
  private zoom = 1;
  private readonly fronts: FrontLines;
  /** By square of FORT_RANGE tiles. */
  private forts = new Map<number, Fort>();
  private readonly built = new Map<number, Built>();
  private readonly movers = new Map<number, Mover>();
  /** False until a first tick has been seen: nothing "just left" then. */
  private primed = false;
  private raid: Raid | null = null;
  /** Bombs announced and still in the air. */
  private readonly coming = new Set<number>();
  /** Where a ship has just broken the ice, and when. */
  private readonly cuts = new Map<number, number>();
  private shows: Show[] = [];
  /** When and where the last planes dropped their men. */
  private drops: { tick: number; x: number; y: number }[] = [];
  private ticks = 0;
  private gameTick = 0;
  private units: ReadonlyMap<number, UnitState> = new Map();
  /** What stands on each tile and can fire or launch, found when needed. */
  private launchers: Map<number, UnitState> | null = null;
  private readonly influences: InfluenceEffects;
  private readonly kitchen: { -readonly [K in keyof Kitchen]: Kitchen[K] };

  constructor(
    private readonly out: EffectOutput,
    private readonly mapW: number,
    private readonly colorOf: (smallID: number) => Rgb,
    private readonly sense: FrontSense,
    random: () => number = Math.random,
  ) {
    this.fronts = new FrontLines(sense);
    this.influences = new InfluenceEffects({
      mapW,
      me: () => sense.me(),
      colorOf: (smallID) => this.colorOf(smallID),
      sees: (x, y, margin) => this.sees(x, y, margin),
      dayAt: (x, y) => out.dayAt(x, y),
      isUnpaid: (smallID) => out.isUnpaid(smallID),
    });
    this.kitchen = {
      particle: (p) => out.emit(p),
      blast: (b) => out.add(b),
      flash: (x, y, r, life, delay) => out.flash(x, y, r, life, delay),
      density: 1,
      random,
    };
  }

  /** Share of the particles this PC is asked for. */
  setAllowance(density: number): void {
    this.kitchen.density = density;
  }

  /** What is on screen, in tiles, and how big a tile is, in screen pixels. */
  setView(view: EffectView, zoom: number): void {
    this.view = view;
    this.zoom = zoom;
  }

  /** What the countries are under from now on. */
  setInfluences(list: readonly Shown[], ground: Ground): void {
    this.influences.set(list, ground);
  }

  /** Every stretch of front, for those who show them another way. */
  get stretches(): Iterable<Stretch> {
    return this.fronts.stretches.values();
  }

  /** What to draw with at (x, y) for whoever has a show of their own there:
   *  null out of view or from too far. A war of others gets less of it. */
  brush(x: number, y: number, concern: Concern): Kitchen | null {
    const near = this.nearness();
    if (near === 0 || !this.sees(x, y)) return null;
    const share = this.shareOf(concern);
    return this.kitchenOf(BRUSH * this.kitchen.density * share, near);
  }

  private sees(x: number, y: number, margin = IN_VIEW): boolean {
    return within(this.view, x, y, margin);
  }

  /** Whether it was in view at the last tick. */
  private saw(x: number, y: number): boolean {
    return within(this.lastView, x, y, IN_VIEW);
  }

  private get close(): boolean {
    return this.zoom >= SMALL_ZOOM;
  }

  /** How many times its size a shot is shown, or 0 from too far. */
  private gunsSize(): number {
    if (this.zoom < GUNS_ZOOM) return 0;
    return Math.min(GUNS_FAR_SIZE, Math.max(1, SMALL_ZOOM / this.zoom));
  }

  // ---------------------------------------------------------------- fronts

  /** One tile changed hands. */
  tileTaken(x: number, y: number, from: number, to: number): void {
    if (from === to || to === 0) return;
    this.fronts.taken(x, y, from, to);
    if (!this.sees(x, y, 0)) return;
    this.influences.landTaken(x, y, from, to);
    // The land itself lights up: the least there is to an advance.
    const k = this.kitchen;
    const fought = from !== 0;
    const share = this.shareOf(concernOf(this.sense.me(), from, to));
    if (
      k.random() <
      (fought ? 0.7 : 0.3) * share * k.density * this.nearness()
    ) {
      k.particle({
        x: x + 0.5,
        y: y + 0.5,
        life: fought ? 0.7 : 0.45,
        size: 1,
        ramp: Ramp.Ground,
        color: this.colorOf(to),
      });
    }
  }

  /** 1 close up, down to 0 when a tile is far smaller than a pixel. */
  private nearness(): number {
    return Math.min(1, Math.max(0, (this.zoom - 0.6) / 2.4));
  }

  /** How much of what happens is shown, by whose war it is. */
  private shareOf(concern: Concern): number {
    if (concern === Concern.Mine) return 1;
    if (concern === Concern.Watched) return WATCHED;
    // Whoever leans over a war of others wants to see it.
    const near = this.nearness();
    return OTHERS_FAR + (OTHERS_NEAR - OTHERS_FAR) * near * near;
  }

  private fight(): void {
    this.fronts.tick((x, y) => this.sees(x, y));
    const near = this.nearness();
    const seen: Stretch[] = [];
    for (const s of this.fronts.stretches.values()) {
      if (this.sees(s.x, s.y)) seen.push(s);
    }
    if (seen.length === 0) return;
    // The player's own first, then the hottest.
    const others = (s: Stretch) => s.concern === Concern.Others;
    const rank = (s: Stretch) => s.heat + (others(s) ? 0 : 1);
    seen.sort((a, b) => rank(b) - rank(a));
    // The fronts share a purse, so that a world war costs what a war costs;
    // those of the others have a small one, whoever else fights.
    const allowed = FRONT_PARTICLES * this.kitchen.density;
    const mine = this.kitchenOf(allowed, near);
    const theirs = this.kitchenOf(allowed * OTHERS_SHARE, near);
    const most = Math.ceil(STRETCHES_PER_TICK * this.kitchen.density);
    // The hottest first; those left over take turns.
    const sure = Math.min(seen.length, Math.ceil(most * 0.7));
    const rest = seen.length - sure;
    for (let i = 0; i < Math.min(seen.length, most); i++) {
      const s =
        i < sure
          ? seen[i]
          : seen[sure + ((this.ticks * (most - sure) + i - sure) % rest)];
      this.stretch(others(s) ? theirs : mine, s, near);
    }
  }

  /** What the fronts draw with: so many particles a tick, fewer from afar. */
  private kitchenOf(purse: number, near: number): Kitchen {
    return {
      ...this.kitchen,
      density: this.kitchen.density * (0.3 + 0.7 * near),
      particle: (p) => {
        // From afar a spark is as big as a village: few are left.
        if (p.size < 1.2 && this.kitchen.random() > near * near) return;
        if (purse-- > 0) this.kitchen.particle(p);
      },
      blast: (b) => {
        if (this.kitchen.random() < near) this.kitchen.blast(b);
      },
    };
  }

  private stretch(kitchen: Kitchen, s: Stretch, near: number): void {
    // A small front is a small affair: less of everything, not only smaller.
    const calm = Math.min(1, Math.max(0.2, (s.room - 0.7) / SHOWY_ROOM));
    const share = this.shareOf(s.concern);
    const k = { ...kitchen, density: kitchen.density * calm * share };
    const still = Math.hypot(s.dx, s.dy) < 0.05;
    const c: Clash = {
      x: s.x + 0.5,
      y: s.y + 0.5,
      way: still ? s.key % 7 : Math.atan2(s.dy, s.dx),
      heat: s.concern === Concern.Others ? s.heat * 0.7 : s.heat,
      balance: s.balance,
      room: s.room,
      taker: this.colorOf(s.taker),
      loser: this.colorOf(s.loser),
    };
    if (s.hottest) {
      const least = HEART_PX / this.zoom / 2;
      heart(this.kitchen, c, this.ticks + s.key, least);
    }
    // From afar only the hottest places are left.
    if (near === 0) return;
    // A siege is for whoever is in it: the others see a battle.
    const siegeShown =
      s.kind !== FrontKind.Advance && s.concern !== Concern.Others;
    const fort = siegeShown ? this.fortNear(s) : null;
    if (fort !== null) {
      siege(k, c, fort.x, fort.y);
      return;
    }
    switch (s.kind) {
      case FrontKind.Advance:
        advance(k, c);
        return;
      case FrontKind.Skirmish:
        skirmish(k, c);
        return;
      case FrontKind.Breakthrough:
        breakthrough(k, c);
        return;
      case FrontKind.Furnace:
        furnace(k, c);
        return;
      default:
        battle(k, c);
    }
  }

  private fortNear(s: Stretch): Fort | null {
    const cx = (s.x / FORT_RANGE) | 0;
    const cy = (s.y / FORT_RANGE) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const f = this.forts.get((cy + dy) * 8192 + cx + dx);
        if (
          f?.owner === s.loser &&
          Math.hypot(f.x - s.x, f.y - s.y) <= FORT_RANGE
        ) {
          return f;
        }
      }
    }
    return null;
  }

  private findForts(units: ReadonlyMap<number, UnitState>): void {
    this.forts.clear();
    const forts = FORTS.flatMap((type) => [...unitsOfType(units, type)]);
    for (const u of forts) {
      if (!worksAt(u, this.gameTick)) continue;
      const x = (u.pos % this.mapW) + 0.5;
      const y = Math.floor(u.pos / this.mapW) + 0.5;
      const key = ((y / FORT_RANGE) | 0) * 8192 + ((x / FORT_RANGE) | 0);
      this.forts.set(key, { x, y, owner: u.ownerID });
    }
  }

  // ---------------------------------------------------------------- deaths

  deaths(dead: readonly DeadUnitFx[]): void {
    const smallCatch = dead.some(
      (d) => d.unitType === UT_EMP_MISSILE && !d.reachedTarget,
    );
    for (const d of dead) {
      const x = (d.pos % this.mapW) + 0.5;
      const y = Math.floor(d.pos / this.mapW) + 0.5;
      const reach = NUKE_MAGNITUDES[d.unitType]?.outer;
      if (d.unitType === UT_MIRV_WARHEAD && d.reachedTarget) {
        this.countWarhead(x, y);
      }
      const wide =
        d.unitType === UT_TRANSPORT_PLANE ? BEACON : (reach ?? 6) * 2.5;
      if (this.sees(x, y, wide)) this.death(d, x, y, reach, smallCatch);
    }
  }

  /** The ice was broken: by a bomb that fell on (x, y), or by the ship on
   *  that tile. */
  iceBroken(by: string, tile: number, reach: number): void {
    if (by === UT_AIRCRAFT_CARRIER || by === UT_WARSHIP) {
      this.cuts.set(tile, this.ticks);
      return;
    }
    const x = (tile % this.mapW) + 0.5;
    const y = Math.floor(tile / this.mapW) + 0.5;
    if (!this.sees(x, y, reach)) return;
    const { quiet, spread } = iceOpens(by);
    iceShatters(this.kitchen, x, y, reach, quiet, spread);
  }

  /** The ice has just given way under those who crossed it. */
  fallThroughIce(c: Crossing): void {
    if (this.nearness() === 0) return;
    if (!this.sees(c.x + (c.wayX * c.long) / 2, c.y + (c.wayY * c.long) / 2)) {
      return;
    }
    menFallIn(this.kitchen, c, halfWidth(c));
  }

  private death(
    d: DeadUnitFx,
    x: number,
    y: number,
    reach: number | undefined,
    smallCatch: boolean,
  ): void {
    const k = this.kitchen;
    const road = d.unitID === undefined ? undefined : this.out.roadOf(d.unitID);
    const heading = road?.heading ?? d.heading ?? 0;
    // What did not get where it was going ends where one sees it.
    if (!d.reachedTarget && road !== undefined) ({ x, y } = road);
    const type = d.unitType;
    if (reach !== undefined) {
      if (d.reachedTarget) {
        const [quiet, spread] = BURNS[type] ?? [0, 0.3];
        this.out.scorch(x, y, reach, quiet, spread);
      }
      if (!d.reachedTarget) shotDown(k, x, y, 7);
      else if (type === UT_MIRV_WARHEAD) {
        warhead(k, x, y, reach, d.overLand !== false);
      } else if (type === UT_HYDROGEN_BOMB) hydrogenBomb(k, x, y, reach);
      else atomBomb(k, x, y, reach);
      return;
    }
    if (STRUCTURE_TYPES.has(type)) {
      buildingFalls(k, x, y);
      return;
    }
    switch (type) {
      case UT_MIRV:
        mirvOpens(k, x, y);
        return;
      case UT_CRUISE_MISSILE:
        if (d.reachedTarget)
          strike(k, x, y, STRIKE_REACH, road?.heading ?? d.heading);
        else shotDown(k, x, y, 3.5);
        return;
      case UT_EMP_MISSILE:
        if (d.reachedTarget) empImpact(k, x, y, heading, this.goesDark(d.pos));
        else empShotDown(k, x, y);
        return;
      case UT_SAM_MISSILE:
        // A small missile makes a small bang of its own: nothing to add.
        if (!smallCatch) shotDown(k, x, y, 4.5);
        return;
      case UT_SHELL: {
        const size = this.gunsSize();
        const atSea = d.overLand === false;
        if (size === 0) return;
        if (d.reachedTarget) shellHit(k, x, y, atSea, size);
        // Across a merchant's bow, or lost in the water.
        else if (atSea) shellPlumes(k, x, y, size);
        return;
      }
      case UT_TRAIN:
        // One inside a station blows up unseen.
        if (!d.reachedTarget && road !== undefined) shotDown(k, x, y, 2.6);
        return;
    }
    const color = this.colorOf(d.ownerSmallID);
    if (d.fell === true) {
      this.lost(d, road?.x ?? x, road?.y ?? y, heading);
      return;
    }
    // It got where it was going.
    const drawn = drawnSize(type, this.zoom);
    if (type === UT_TRANSPORT) {
      const beach = this.beachOf(d, road);
      beachLanding(k, x, y, heading, drawn, color);
      this.out.wreck({
        ...{ type, owner: d.ownerSmallID, ending: Ending.Stays },
        ...(beach === undefined || road === undefined ? { x, y } : road),
        ...{ heading, beach, seconds: BEACHED },
      });
    } else if (type === UT_TRANSPORT_PLANE) this.drop(d, x, y, heading, color);
    else if (!this.close) return;
    else if (type === UT_TRADE_SHIP) foamBurst(k, x, y, drawn.length * 0.4);
  }

  /** The boat one sees comes a little behind the game's: it runs up on the
   *  beach it is on, from as fast as it goes. */
  private beachOf(d: DeadUnitFx, road: Road | undefined): Wreck["beach"] {
    if (road === undefined) return undefined;
    const x = (d.pos % this.mapW) + 0.5;
    const y = Math.floor(d.pos / this.mapW) + 0.5;
    const left = Math.hypot(x - road.x, y - road.y);
    if (left < 0.05 || left > RUNS_UP) return undefined;
    const speed = Math.hypot(road.dx, road.dy) / this.out.tickSeconds();
    // It slows down evenly.
    const seconds = Math.min(0.8, (2 * left) / Math.max(speed, 1));
    return { x, y, seconds };
  }

  /** Wheels on the runway: once the plane one sees is there. */
  private landings(): void {
    if (!this.close) return;
    for (const { type, x, y, heading } of this.out.touching()) {
      if (!this.sees(x, y)) continue;
      const drawn = drawnSize(type, this.zoom);
      touchDown(this.kitchen, x + 0.5, y + 0.5, heading, drawn);
    }
  }

  /** Troops jump, and the plane that brought them flies on. */
  private drop(
    d: DeadUnitFx,
    x: number,
    y: number,
    heading: number,
    color: Rgb,
  ): void {
    this.drops = this.drops.filter((o) => this.ticks - o.tick < DROP_TICKS);
    const drawn = drawnSize(d.unitType, this.zoom);
    const { length: crowd } = this.drops;
    // It goes on from where it is seen.
    const seen = d.unitID === undefined ? undefined : this.out.roadOf(d.unitID);
    paradrop(this.kitchen, x, y, heading, drawn, color, crowd);
    // Several planes on one place share their ripples.
    if (this.drops.every((o) => Math.hypot(o.x - x, o.y - y) > BEACON / 2)) {
      dropBeacon(this.kitchen, x, y, color);
    }
    this.drops.push({ tick: this.ticks, x, y });
    this.out.wreck({
      type: d.unitType,
      ending: Ending.Leaves,
      owner: d.ownerSmallID,
      x: seen?.x ?? x,
      y: seen?.y ?? y,
      heading,
      ...FLIES_ON,
    });
  }

  /** A ship goes under, a plane comes down. */
  private lost(d: DeadUnitFx, x: number, y: number, heading: number): void {
    const type = d.unitType;
    const drawn = drawnSize(type, this.zoom);
    const wreck = { type, owner: d.ownerSmallID, x, y, heading };
    const sinks = SINKS_IN[type];
    if (type === UT_AIRCRAFT_CARRIER) {
      this.carrierLost(wreck, drawn);
      return;
    }
    if (sinks !== undefined) {
      this.out.wreck({ ...wreck, ending: Ending.Sinks, seconds: sinks });
      shipSinks(this.kitchen, x, y, drawn, heading, sinks);
      return;
    }
    const falls = FALLS_IN[type];
    if (falls === undefined) return;
    const fall: Wreck = {
      ...wreck,
      ending: Ending.Falls,
      seconds: falls,
      way: drawn.length * 1.6 + 5,
    };
    this.out.wreck(fall);
    planeFalls(
      this.kitchen,
      fall,
      drawn,
      d.overLand === true,
      this.colorOf(d.ownerSmallID),
    );
  }

  private carrierLost(wreck: Omit<Wreck, "ending" | "seconds">, d: Drawn) {
    const { x, y, heading } = wreck;
    const seconds = SINKS_IN[UT_AIRCRAFT_CARRIER];
    this.out.wreck({ ...wreck, ending: Ending.Breaks, seconds });
    const planes = carrierBreaks(this.kitchen, x, y, d, heading, seconds);
    const jet = drawnSize(UT_FIGHTER_JET, this.zoom);
    for (const p of planes) {
      const fall = { ...wreck, ...p, type: UT_FIGHTER_JET };
      const thrown: Wreck = { ...fall, ending: Ending.Falls };
      this.out.wreck(thrown);
      planeThrown(this.kitchen, thrown, jet);
    }
  }

  /** A MIRV's warheads make one raid; its end is a moment of its own. */
  private countWarhead(x: number, y: number): void {
    const r = this.raid;
    if (r === null) {
      this.raid = {
        x,
        y,
        n: 1,
        minX: x,
        maxX: x,
        minY: y,
        maxY: y,
        lastTick: this.ticks,
      };
      return;
    }
    r.x += x;
    r.y += y;
    r.n++;
    r.minX = Math.min(r.minX, x);
    r.maxX = Math.max(r.maxX, x);
    r.minY = Math.min(r.minY, y);
    r.maxY = Math.max(r.maxY, y);
    r.lastTick = this.ticks;
  }

  private endRaid(): void {
    const r = this.raid;
    if (r === null || this.ticks - r.lastTick < RAID_OVER) return;
    this.raid = null;
    if (r.n < RAID_LEAST) return;
    const x = r.x / r.n;
    const y = r.y / r.n;
    const size = Math.min(
      160,
      Math.max(20, (r.maxX - r.minX + r.maxY - r.minY) / 4),
    );
    if (this.sees(x, y, size * 1.8)) firestorm(this.kitchen, x, y, size);
  }

  // ----------------------------------------------------- what moves, burns

  /** Once a tick: departures, trails, wakes, fires, building sites. */
  /** `gameTick`: the game's own count, which outages are told in. */
  tick(units: ReadonlyMap<number, UnitState>, gameTick = 0): void {
    this.ticks++;
    this.gameTick = gameTick;
    this.units = units;
    this.launchers = null;
    if (this.ticks % FORTS_EVERY === 1) this.findForts(units);
    this.fight();
    this.endRaid();
    this.influences.tick(this.kitchen, units, gameTick);
    this.playShows();
    this.landings();
    const close = this.close;
    for (const u of buildingsOf(units)) {
      if (!u.isActive) continue;
      const busy =
        u.underConstruction ||
        typeof u.conversionStart === "number" ||
        (u.disabledEnd ?? 0) > gameTick;
      // The others only change once in a while.
      if (busy || (u.id + this.ticks) % LOOKS_EVERY === 0) {
        this.structure(u, close);
      }
    }
    for (const u of moversOf(units)) {
      // Behind the engine, carriages do nothing of their own.
      if (u.isActive && (u.trainType ?? 0) === 0) this.mover(u, close);
    }
    // Fallen or shot down: nothing is coming any more.
    for (const id of this.coming) {
      if (this.movers.get(id)?.tick === this.ticks) continue;
      this.coming.delete(id);
      this.out.cancel(id);
    }
    // Forget those that are gone.
    if (this.ticks % 50 === 0) {
      for (const [tile, tick] of this.cuts) {
        if (this.ticks - tick > PUSHES_ON) this.cuts.delete(tile);
      }
      for (const [id, m] of this.movers) {
        if (m.tick !== this.ticks) this.movers.delete(id);
      }
    }
    this.primed = true;
    this.lastView = { ...this.view };
  }

  private mover(u: UnitState, close: boolean): void {
    const type = u.unitType;
    let x = (u.pos % this.mapW) + 0.5;
    let y = Math.floor(u.pos / this.mapW) + 0.5;
    const seen = this.sees(x, y);
    // Most of the world's traffic is out of view: nothing to do for it, but
    // a bomb is told from afar.
    if (!seen && ANNOUNCED[type] === undefined) return;
    const moved = u.pos !== u.lastPos;
    let lx = (u.lastPos % this.mapW) + 0.5;
    let ly = Math.floor(u.lastPos / this.mapW) + 0.5;
    const up = u.targetable;
    let m = this.movers.get(u.id);
    // Unknown, or lost from view meanwhile: it only comes back into it.
    const back = m === undefined || m.tick !== this.ticks - 1;
    const isNew = m === undefined && this.saw(x, y) && this.saw(lx, ly);
    if (m === undefined) {
      m = {
        owner: u.ownerID,
        up,
        heading: 0,
        tick: this.ticks,
        announced: false,
      };
      this.movers.set(u.id, m);
    }
    m.tick = this.ticks;
    const road = this.out.roadOf(u.id);
    m.heading =
      road?.heading ??
      smoothHeading(back ? undefined : m.heading, u.lastPos, u.pos, this.mapW);
    const { owner: wasOwner, up: wasUp } = m;
    m.owner = u.ownerID;
    m.up = up;
    if (moved && !m.announced && u.targetTile !== null) {
      m.announced = this.announce(u, x, y, Math.hypot(x - lx, y - ly));
    }
    if (!seen) return;
    const k = this.kitchen;
    if (isNew) {
      if (this.primed) this.leaves(u, moved ? lx : x, moved ? ly : y, close);
    }
    // From here on as the unit is drawn, so that its foam leaves its stern.
    if (road !== undefined) {
      ({ x: lx, y: ly } = road);
      x = lx + road.dx;
      y = ly + road.dy;
    }
    if (!isNew && !back) {
      if (wasOwner !== u.ownerID) {
        // Boarded, or turned round by a fighter.
        captured(k, x, y, drawnSize(type, this.zoom), this.colorOf(u.ownerID));
        if (type === UT_TRADE_SHIP) {
          const me = this.sense.me();
          if (u.ownerID === me) this.out.word(x, y, "prize");
          else if (wasOwner === me) this.out.word(x, y, "robbed");
        }
      }
      if (wasUp !== up && close) this.rises(u, x, y, m.heading, up);
    }
    // A submarine under water shows nothing: it would give it away.
    if (type === UT_SUBMARINE && !up) return;
    this.burns(u, lx, ly, m.heading, close);
    if (moved) this.trail(u, x, y, lx, ly, m.heading, close);
    if (type === UT_FIGHTER_JET && close) this.dogfight(u, x, y);
  }

  /** A bomb near its end: its place on the ground is told, once. */
  private announce(u: UnitState, x: number, y: number, step: number): boolean {
    const seconds = ANNOUNCED[u.unitType];
    if (seconds === undefined || u.targetTile === null) return false;
    const tx = (u.targetTile % this.mapW) + 0.5;
    const ty = Math.floor(u.targetTile / this.mapW) + 0.5;
    const left = Math.hypot(tx - x, ty - y) / step / TICKS_A_SECOND;
    if (left > seconds) return false;
    const mirv = u.unitType === UT_MIRV;
    const reach = mirv
      ? MIRV_REACH
      : u.unitType === UT_EMP_MISSILE
        ? EMP_REACH
        : (NUKE_MAGNITUDES[u.unitType]?.outer ?? STRIKE_REACH);
    if (left > 0.3 && this.sees(tx, ty, reach)) {
      omen(
        this.kitchen,
        tx,
        ty,
        reach,
        left + (mirv ? MIRV_SHADOW : 0.1),
        u.id,
        u.unitType === UT_EMP_MISSILE ? [0.45, 0.8, 1] : undefined,
      );
      // A MIRV's shadow outlives it: its warheads are still falling.
      if (!mirv) this.coming.add(u.id);
    }
    return true;
  }

  /** First seen: what a departure looks like, by kind. */
  private leaves(u: UnitState, x: number, y: number, close: boolean): void {
    const k = this.kitchen;
    const type = u.unitType;
    const heading =
      u.targetTile === null
        ? 0
        : Math.atan2(
            Math.floor(u.targetTile / this.mapW) + 0.5 - y,
            (u.targetTile % this.mapW) + 0.5 - x,
          );
    const drawn = drawnSize(type, this.zoom);
    if (LAUNCHED_FROM_SILO.has(type)) {
      siloLaunch(k, x, y, type === UT_ATOM_BOMB ? 1 : 1.6);
    } else if (type === UT_EMP_MISSILE) {
      empLaunch(k, x, y, heading);
    } else if (type === UT_CRUISE_MISSILE) {
      // A bomber's load appears right over what it falls on.
      if (u.targetTile === u.pos) bombStick(k, x, y, this.bomberOver(u));
      else seaLaunch(k, x, y);
    } else if (type === UT_SAM_MISSILE) {
      samLaunch(k, x, y);
    } else if (
      type === UT_WARSHIP ||
      type === UT_AIRCRAFT_CARRIER ||
      type === UT_SUBMARINE
    ) {
      shipLaunched(k, x, y, drawn, this.colorOf(u.ownerID));
    } else if (type === UT_SHELL) {
      const shot = this.gunsSize();
      if (shot === 0) return;
      const gun = this.launcherAt(u);
      const out =
        gun === undefined || STRUCTURE_TYPES.has(gun.unitType)
          ? 1
          : drawnSize(gun.unitType, this.zoom).length * 0.3;
      muzzle(k, x + Math.cos(heading) * out, y + Math.sin(heading) * out, {
        heading,
        size: (out > 1 ? 1.8 : 1.2) * shot,
      });
    } else if (!close) {
      return;
    } else if (type === UT_TRANSPORT) {
      putsOff(k, x, y, heading, drawn, this.colorOf(u.ownerID));
    } else if (type === UT_TRADE_SHIP) {
      foamBurst(k, x, y, drawn.length * 0.5);
    } else if (
      type === UT_FIGHTER_JET ||
      type === UT_CARGO_PLANE ||
      type === UT_TRANSPORT_PLANE
    ) {
      // Down the runway or the deck one sees, not straight to where it goes.
      const from = this.launcherAt(u);
      const c = this.out.roadOf(
        from?.unitType === UT_AIRCRAFT_CARRIER ? from.id : u.id,
      );
      const at = c ?? { x, y };
      const way = c?.heading ?? heading;
      if (from?.unitType === UT_AIRCRAFT_CARRIER) {
        const deck = drawnSize(UT_AIRCRAFT_CARRIER, this.zoom).length;
        catapult(k, at.x, at.y, way, deck);
      } else {
        takeOff(k, at.x, at.y, way, drawn);
      }
    }
  }

  /** The ship or the building a shell or a plane has just left. */
  private launcherAt(u: UnitState): UnitState | undefined {
    if (this.launchers === null) {
      this.launchers = new Map();
      for (const v of this.units.values()) {
        const type = v.unitType;
        if (
          type === UT_WARSHIP ||
          type === UT_AIRCRAFT_CARRIER ||
          STRUCTURE_TYPES.has(type)
        ) {
          this.launchers.set(v.pos, v);
          if (v.lastPos !== v.pos) this.launchers.set(v.lastPos, v);
        }
      }
    }
    return this.launchers.get(u.lastPos) ?? this.launchers.get(u.pos);
  }

  /** The way the bomber above goes: its bombs fall along it. */
  private bomberOver(load: UnitState): number {
    const x = load.pos % this.mapW;
    const y = Math.floor(load.pos / this.mapW);
    let best = 0.35;
    let least = 12;
    for (const [id, m] of this.movers) {
      const v = this.units.get(id);
      if (v?.unitType !== UT_BOMBER || v.ownerID !== load.ownerID) continue;
      const far = Math.hypot(
        (v.pos % this.mapW) - x,
        Math.floor(v.pos / this.mapW) - y,
      );
      if (far < least) {
        least = far;
        best = m.heading;
      }
    }
    return best;
  }

  /** Two fighters turn round each other: short bursts of tracers. */
  private dogfight(u: UnitState, x: number, y: number): void {
    if (u.targetUnitId === null || (this.ticks + u.id) % 4 > 1) return;
    const prey = this.units.get(u.targetUnitId);
    if (prey === undefined) return;
    const seen = this.out.roadOf(prey.id);
    const px = seen ? seen.x + seen.dx : (prey.pos % this.mapW) + 0.5;
    const py = seen ? seen.y + seen.dy : Math.floor(prey.pos / this.mapW) + 0.5;
    const [dx, dy] = [px - x, py - y];
    if (Math.hypot(dx, dy) > DOGFIGHT) return;
    gunBurst(this.kitchen, x, y, x + dx, y + dy);
  }

  /** A bomber takes off or lands; a submarine surfaces or dives. */
  private rises(
    u: UnitState,
    x: number,
    y: number,
    heading: number,
    up: boolean,
  ): void {
    const type = u.unitType;
    const drawn = drawnSize(type, this.zoom);
    if (type === UT_BOMBER) {
      // Its landing is told by its wheels (landings()).
      if (up) takeOff(this.kitchen, x, y, heading, drawn);
    } else if (type === UT_SUBMARINE) {
      if (up) {
        surfaces(this.kitchen, x, y, heading, drawn);
      } else {
        this.out.wreck({
          type,
          owner: u.ownerID,
          x,
          y,
          heading,
          ending: Ending.Dives,
          seconds: DIVES_IN,
        });
        dives(this.kitchen, x, y, heading, drawn, DIVES_IN);
      }
    }
  }

  /** A ship in trouble smokes, then burns. */
  private burns(
    u: UnitState,
    x: number,
    y: number,
    heading: number,
    close: boolean,
  ): void {
    const hull = HULL[u.unitType];
    if (hull === undefined || u.health === null || !close) return;
    const left = u.health / hull;
    if (left >= 0.6) return;
    const { length, width } = drawnSize(u.unitType, this.zoom);
    shipBurns(this.kitchen, x, y, heading, length, width, 1 - left / 0.6, u.id);
  }

  /** What splashes: nothing of it on the banks of a river. */
  private onWater(): Kitchen {
    const dry = (x: number, y: number) =>
      this.out.isLand(Math.floor(x), Math.floor(y));
    return {
      ...this.kitchen,
      particle: (p) => {
        const falls = p.life * SPLASH_REACH;
        const x = p.x + (p.vx ?? 0) * falls;
        const y = p.y + (p.vy ?? 0) * falls;
        if (!dry(p.x, p.y) && !dry(x, y)) this.out.emit(p);
      },
    };
  }

  private trail(
    u: UnitState,
    x: number,
    y: number,
    lx: number,
    ly: number,
    heading: number,
    close: boolean,
  ): void {
    const k = this.kitchen;
    const type = u.unitType;
    const { length, width } = drawnSize(type, this.zoom);
    // Units glide from their last tile to this one while the tick lasts.
    const takes = this.out.tickSeconds();
    const way: Way = { x: lx, y: ly, dx: x - lx, dy: y - ly, heading, takes };
    if (type === UT_MIRV_WARHEAD || LAUNCHED_FROM_SILO.has(type)) {
      this.flame(type, way, length);
      return;
    }
    if (type === UT_CRUISE_MISSILE) {
      // Skims the waves: fire behind it, spray to both sides.
      this.flame(type, way, length);
      spray(this.onWater(), way, width);
      return;
    }
    if (type === UT_EMP_MISSILE) {
      empTrail(k, way, length);
      return;
    }
    if (type === UT_SAM_MISSILE) {
      interceptorTrail(k, way, length);
      return;
    }
    if (type === UT_SHELL) {
      if (this.gunsSize() > 0) shellTrail(k, way);
      return;
    }
    if (!close) return;
    const spell = SPRAY_EVERY[type];
    if (spell !== undefined) {
      if (this.cutsIce(u)) {
        const slow = type === UT_WARSHIP;
        shouldersIce(
          k,
          way,
          length,
          width,
          way.takes * (slow ? WARSHIP_STEP : 1),
        );
        return;
      }
      if ((this.ticks + u.id) % spell === 0) {
        const rich = type === UT_TRADE_SHIP ? 0.5 : 1;
        bowSpray(this.onWater(), way, length, width, rich);
      }
      return;
    }
    if (type === UT_TRAIN && u.trainType === 0) {
      const smoke = this.out.smokeOf(u.id);
      if (smoke !== undefined) chimney(k, way, smoke.at, smoke.much);
    }
  }

  /** The fire behind a missile and the smoke it leaves, by its size. */
  private flame(type: string, way: Way, length: number): void {
    const big = type === UT_HYDROGEN_BOMB || type === UT_MIRV;
    const small = type === UT_MIRV_WARHEAD || type === UT_CRUISE_MISSILE;
    rocketTrail(
      this.kitchen,
      way,
      length * TAIL,
      small ? 0.5 : big ? 1.7 : 1,
      type !== UT_MIRV_WARHEAD,
    );
  }

  /** Whether this ship has just broken ice on its way. */
  private cutsIce(u: UnitState): boolean {
    if (this.cuts.size === 0) return false;
    const at = this.cuts.get(u.pos) ?? this.cuts.get(u.lastPos);
    return at !== undefined && this.ticks - at <= PUSHES_ON;
  }

  private structure(u: UnitState, close: boolean): void {
    const x = (u.pos % this.mapW) + 0.5;
    const y = Math.floor(u.pos / this.mapW) + 0.5;
    if (!this.sees(x, y)) return;
    const was = this.built.get(u.id);
    const off = (u.disabledEnd ?? 0) > this.gameTick;
    if (was === undefined || was.tick < this.ticks - LOOKS_EVERY) {
      this.built.set(u.id, {
        building: u.underConstruction,
        level: u.level,
        owner: u.ownerID,
        off,
        tick: this.ticks,
      });
      const isNew = was === undefined && this.primed && this.saw(x, y);
      if (isNew && u.underConstruction && close) this.siteOpens(x, y);
      return;
    }
    was.tick = this.ticks;
    const done = was.building && !u.underConstruction;
    const better = !u.underConstruction && u.level > was.level;
    const taken = u.ownerID !== was.owner;
    was.building = u.underConstruction;
    was.level = u.level;
    was.owner = u.ownerID;
    const back = was.off && !off;
    was.off = off;
    const hit = isHit(u);
    const quiet = !done && !better && !taken && !hit && !off && !back;
    if (quiet && !u.underConstruction) return;
    const k = this.kitchen;
    if (done) shine(k, x, y, 7, this.colorOf(u.ownerID), 16);
    else if (better) shine(k, x, y, 5.5, [1, 0.86, 0.5], 12);
    else if (taken) shine(k, x, y, 6.5, this.colorOf(u.ownerID), 0);
    const alone = !this.influences.isCut(u.ownerID);
    if (back && alone) empOver(k, x, y);
    if (!close) return;
    if (off && alone) empLeft(k, x, y);
    if (u.underConstruction) {
      if (k.random() < 0.35 * k.density) sparks(k, x, y, 2, 2.2);
      if (k.random() < 0.3 * k.density) {
        k.particle({
          x: x + (k.random() - 0.5) * 4,
          y: y + 1.5,
          vx: (k.random() - 0.5) * 2,
          vz: 1,
          life: 0.8,
          size: 1,
          ramp: Ramp.Dust,
        });
      }
    } else if (hit && k.random() < 0.55 * k.density) {
      k.particle({
        x: x + (k.random() - 0.5) * 3,
        y: y + (k.random() - 0.5) * 2,
        vx: 0.3 + k.random() * 0.8,
        vz: 2 + k.random() * 2.5,
        drag: 0.4,
        life: 0.8 + k.random() * 1.1,
        size: 0.8 + k.random() * 1.2,
        ramp: k.random() < 0.5 ? Ramp.Fire : Ramp.Smoke,
      });
    }
  }

  /** Whether the EMP missile that has just landed there switches it off. */
  private goesDark(pos: number): boolean {
    for (const u of buildingsOf(this.units)) {
      if (u.pos !== pos) continue;
      return Math.abs((u.disabledStart ?? -100) - this.gameTick) <= 3;
    }
    return false;
  }

  /** The first sod: a ring of dust where a building will stand. */
  private siteOpens(x: number, y: number): void {
    const k = this.kitchen;
    for (let i = 0; i < 18 * k.density; i++) {
      const a = k.random() * Math.PI * 2;
      k.particle({
        x,
        y,
        vx: Math.cos(a) * 6,
        vy: Math.sin(a) * 4,
        vz: 1,
        drag: 2,
        life: 0.5 + k.random() * 0.6,
        size: 1,
        ramp: Ramp.Dust,
      });
    }
  }

  /** Rails that have just been laid: a little dust off each. */
  railsLaid(tiles: readonly number[]): void {
    if (!this.close) return;
    const k = this.kitchen;
    for (const tile of tiles) {
      const x = (tile % this.mapW) + 0.5;
      const y = Math.floor(tile / this.mapW) + 0.5;
      if (k.random() > 0.6 * k.density || !this.sees(x, y, 0)) continue;
      k.particle({
        x,
        y,
        vx: (k.random() - 0.5) * 3,
        vz: 1 + k.random() * 2,
        drag: 1.5,
        life: 0.5 + k.random() * 0.6,
        size: 1,
        ramp: Ramp.Dust,
      });
    }
  }

  // ---------------------------------------------------------- great moments

  gold(events: readonly BonusEvent[]): void {
    for (const e of events) {
      if (e.gold <= 0) continue;
      const x = (e.tile % this.mapW) + 0.5;
      const y = Math.floor(e.tile / this.mapW) + 0.5;
      if (this.close && this.sees(x, y)) coins(this.kitchen, x, y, e.gold);
    }
  }

  countryFell(x: number, y: number, size: number, smallID: number): void {
    if (!this.sees(x, y, size)) return;
    countryFalls(
      this.kitchen,
      x,
      y,
      Math.min(60, Math.max(14, size)),
      this.colorOf(smallID),
    );
  }

  /** Fireworks in a country's colours, for a while, wherever we look. */
  celebrate(smallID: number): void {
    this.shows.push({ color: this.colorOf(smallID), left: SHOW_TICKS });
  }

  private playShows(): void {
    if (this.shows.length === 0) return;
    const k = this.kitchen;
    const v = this.view;
    const wide = v.maxX - v.minX;
    const high = v.maxY - v.minY;
    for (const s of this.shows) {
      s.left--;
      if (s.left > SHOW_TICKS - SHOW_FROM || s.left % ROCKET_EVERY !== 0) {
        continue;
      }
      firework(
        k,
        v.minX + wide * (0.06 + 0.88 * k.random()),
        v.minY + high * (0.35 + 0.6 * k.random()),
        high * (0.055 + 0.05 * k.random()),
        s.color,
      );
    }
    this.shows = this.shows.filter((s) => s.left > 0);
  }

  private performed = 0;

  /** The solo test panel's gallery: one effect, where the player clicks. */
  perform(name: SceneName, x: number, y: number, owner: number): void {
    const pos = Math.floor(y) * this.mapW + Math.floor(x);
    playScene(
      name,
      {
        k: this.kitchen,
        zoom: this.zoom,
        owner,
        color: this.colorOf(owner),
        ticks: this.performed++,
        wreck: (w) => this.out.wreck(w),
        ends: (unitType, fell, heading) =>
          this.deaths([
            {
              unitType,
              pos,
              ownerSmallID: owner,
              reachedTarget: !fell,
              fell,
              heading,
              overLand: true,
            },
          ]),
      },
      x,
      y,
    );
  }

  clear(): void {
    this.fronts.clear();
    this.built.clear();
    this.movers.clear();
    this.coming.clear();
    this.cuts.clear();
    this.raid = null;
    this.primed = false;
    this.shows = [];
  }
}

/** Out of service after a strike; a captured building says so another way. */
function isHit(u: UnitState): boolean {
  return (
    typeof u.conversionStart === "number" &&
    (u.lastOwnerID === null || u.lastOwnerID === u.ownerID)
  );
}
