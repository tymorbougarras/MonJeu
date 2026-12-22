/**
 * EffectsDirector — turns what happens in the game into effects on the map:
 * what died and how, where the front moved, what was built, what flies by.
 * It decides what is worth drawing (nothing off screen, less from afar, less
 * on a slow PC) and leaves the look to the recipes.
 *
 * Reads only what the renderer already receives; no WebGL, no game rules.
 */

import type { BonusEvent, DeadUnitFx, UnitState } from "../../types";
import {
  NUKE_MAGNITUDES,
  STRUCTURE_TYPES,
  UT_AIRCRAFT_CARRIER,
  UT_ATOM_BOMB,
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_CRUISE_MISSILE,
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
import { type Blast, BlastKind } from "../passes/BlastPass";
import { type Particle, Ramp } from "../passes/ParticlePass";
import {
  atomBomb,
  beachLanding,
  bombStick,
  buildingFalls,
  coins,
  countryFalls,
  firestorm,
  firework,
  foamBurst,
  hydrogenBomb,
  type Kitchen,
  mirvOpens,
  muzzle,
  paradrop,
  planeFalls,
  type Rgb,
  runwayDust,
  samLaunch,
  seaLaunch,
  shellHit,
  shine,
  shipLaunched,
  shipSinks,
  shotDown,
  siloLaunch,
  smoke,
  sparks,
  strike,
  warhead,
} from "./recipes";

/** What one of those missiles or bombs destroys (StrikeRules.BOMB_RADIUS). */
const STRIKE_REACH = 7;

/** Length of a ship, tiles, for its wreck. */
const SHIP_SIZE: Readonly<Record<string, number>> = {
  [UT_AIRCRAFT_CARRIER]: 10,
  [UT_WARSHIP]: 6,
  [UT_SUBMARINE]: 5.5,
  [UT_TRANSPORT]: 4,
  [UT_TRADE_SHIP]: 4,
};
const PLANE_SIZE: Readonly<Record<string, number>> = {
  [UT_FIGHTER_JET]: 2.6,
  [UT_BOMBER]: 4,
  [UT_TRANSPORT_PLANE]: 4,
};
/** A ship leaves foam once every so many ticks. */
const WAKE_EVERY: Readonly<Record<string, number>> = {
  [UT_AIRCRAFT_CARRIER]: 1,
  [UT_WARSHIP]: 2,
  [UT_TRANSPORT]: 2,
  [UT_TRADE_SHIP]: 4,
};
const PLANE_TRAIL_EVERY: Readonly<Record<string, number>> = {
  [UT_FIGHTER_JET]: 1,
  [UT_BOMBER]: 1,
  [UT_TRANSPORT_PLANE]: 1,
  [UT_CARGO_PLANE]: 3,
};
/** Half the span of a plane, tiles: where its two trails start. */
const HALF_SPAN: Readonly<Record<string, number>> = {
  [UT_FIGHTER_JET]: 0.7,
  [UT_BOMBER]: 1.6,
  [UT_TRANSPORT_PLANE]: 1.6,
  [UT_CARGO_PLANE]: 1.2,
};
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

/** Fighting is felt over squares of this many tiles. */
const CELL = 8;
/** What is left of a square's fighting from one tick to the next. */
const CELL_COOLS = 0.78;
const CELLS_PER_TICK = 48;

/** Zoom (screen pixels a tile) under which small things aren't drawn. */
const SMALL_ZOOM = 1.1;

/** Seconds of fireworks, and ticks between two rockets. */
const SHOW_TICKS = 150;
const ROCKET_EVERY = 3;

interface Fight {
  x: number;
  y: number;
  /** Way the front moves, tiles. */
  dx: number;
  dy: number;
  heat: number;
}

interface Built {
  building: boolean;
  level: number;
  owner: number;
}

/** What a moving unit was last tick, to see what changed. */
interface Mover {
  owner: number;
  /** For a plane, in the air; for a submarine, on the surface. */
  up: boolean;
  heading: number;
  tick: number;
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
const RAID_LEAST = 10;

interface Show {
  color: Rgb;
  /** Ticks to go. */
  left: number;
}

export interface EffectOutput {
  emit(p: Particle): void;
  add(b: Blast): void;
  flash(x: number, y: number, radius: number, life: number): void;
}

export interface EffectView {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class EffectsDirector {
  private view: EffectView = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private zoom = 1;
  private readonly fights = new Map<number, Fight>();
  private readonly built = new Map<number, Built>();
  private readonly movers = new Map<number, Mover>();
  /** False until a first tick has been seen: nothing "just left" then. */
  private primed = false;
  private raid: Raid | null = null;
  private shows: Show[] = [];
  private ticks = 0;
  private readonly kitchen: { -readonly [K in keyof Kitchen]: Kitchen[K] };

  constructor(
    out: EffectOutput,
    private readonly mapW: number,
    private readonly colorOf: (smallID: number) => Rgb,
    random: () => number = Math.random,
  ) {
    this.kitchen = {
      particle: (p) => out.emit(p),
      blast: (b) => out.add(b),
      flash: (x, y, r, life) => out.flash(x, y, r, life),
      density: 1,
      clouds: true,
      random,
    };
  }

  /** Share of the particles this PC is asked for, and whether clouds rise. */
  setAllowance(density: number, clouds: boolean): void {
    this.kitchen.density = density;
    this.kitchen.clouds = clouds;
  }

  /** What is on screen, in tiles, and how big a tile is, in screen pixels. */
  setView(view: EffectView, zoom: number): void {
    this.view = view;
    this.zoom = zoom;
  }

  private sees(x: number, y: number, margin = 6): boolean {
    const v = this.view;
    return (
      x >= v.minX - margin &&
      x <= v.maxX + margin &&
      y >= v.minY - margin &&
      y <= v.maxY + margin
    );
  }

  private get close(): boolean {
    return this.zoom >= SMALL_ZOOM;
  }

  // ---------------------------------------------------------------- fronts

  /** One tile changed hands. */
  tileTaken(x: number, y: number, from: number, to: number): void {
    if (from === to || to === 0 || !this.sees(x, y, 0)) return;
    const k = this.kitchen;
    const fought = from !== 0;
    if (k.random() < (fought ? 0.75 : 0.22) * k.density * this.nearness()) {
      k.particle({
        x: x + 0.5,
        y: y + 0.5,
        life: fought ? 0.7 : 0.45,
        size: 1,
        ramp: Ramp.Ground,
        color: this.colorOf(to),
      });
    }
    if (!fought) return;
    const key = ((y / CELL) | 0) * 4096 + ((x / CELL) | 0);
    const fight = this.fights.get(key);
    if (fight === undefined) {
      this.fights.set(key, { x, y, dx: 0, dy: 0, heat: 1 });
      return;
    }
    fight.dx = fight.dx * 0.7 + (x - fight.x) * 0.3;
    fight.dy = fight.dy * 0.7 + (y - fight.y) * 0.3;
    fight.x = x;
    fight.y = y;
    fight.heat = Math.min(16, fight.heat + 1);
  }

  /** 1 close up, down to 0 when a tile is far smaller than a pixel. */
  private nearness(): number {
    return Math.min(1, Math.max(0, (this.zoom - 0.35) / 1.2));
  }

  private fight(): void {
    const k = this.kitchen;
    let budget = Math.ceil(CELLS_PER_TICK * k.density);
    const near = this.nearness();
    for (const [key, f] of this.fights) {
      f.heat *= CELL_COOLS;
      if (f.heat < 0.35) {
        this.fights.delete(key);
        continue;
      }
      if (budget <= 0 || near === 0 || !this.sees(f.x, f.y)) continue;
      budget--;
      const force = Math.min(1, f.heat / 7) * near;
      const x = f.x + 0.5 + (k.random() - 0.5) * 3;
      const y = f.y + 0.5 + (k.random() - 0.5) * 3;
      if (k.random() < 0.55 * force + 0.15) sparks(k, x, y, 2 + 3 * force, 2.6);
      if (k.random() < 0.5 * force) this.shots(f, x, y);
      if (k.random() < 0.3 * force) smoke(k, x, y, 1.5, 1.7, 1.7);
      if (k.random() < 0.13 * force) {
        k.blast({
          kind: BlastKind.Burst,
          x,
          y,
          size: 1.6 + 1.6 * force * k.random(),
          life: 0.55,
        });
        k.flash(x, y, 9, 0.35);
      }
    }
  }

  /** Two or three shots across the line, the way it moves. */
  private shots(f: Fight, x: number, y: number): void {
    const k = this.kitchen;
    const still = Math.hypot(f.dx, f.dy) < 0.2;
    const way = still ? k.random() * Math.PI * 2 : Math.atan2(f.dy, f.dx);
    for (let i = 0; i < 3; i++) {
      const back = k.random() < 0.35 ? Math.PI : 0;
      const a = way + back + (k.random() - 0.5) * 0.7;
      k.particle({
        x: x - Math.cos(a) * 1.5,
        y: y - Math.sin(a) * 1.5,
        vx: Math.cos(a) * 24,
        vy: Math.sin(a) * 24,
        delay: i * 0.06,
        life: 0.2,
        size: 0.5,
        ramp: Ramp.Tracer,
      });
    }
  }

  // ---------------------------------------------------------------- deaths

  deaths(dead: readonly DeadUnitFx[]): void {
    for (const d of dead) {
      const x = (d.pos % this.mapW) + 0.5;
      const y = Math.floor(d.pos / this.mapW) + 0.5;
      const reach = NUKE_MAGNITUDES[d.unitType]?.outer;
      if (d.unitType === UT_MIRV_WARHEAD && d.reachedTarget) {
        this.countWarhead(x, y);
      }
      if (this.sees(x, y, (reach ?? 6) * 2.5)) this.death(d, x, y, reach);
    }
  }

  private death(
    d: DeadUnitFx,
    x: number,
    y: number,
    reach: number | undefined,
  ): void {
    const k = this.kitchen;
    const heading = d.heading ?? 0;
    const type = d.unitType;
    if (reach !== undefined) {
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
        if (d.reachedTarget) strike(k, x, y, STRIKE_REACH, d.heading);
        else shotDown(k, x, y, 3.5);
        return;
      case UT_SAM_MISSILE:
        shotDown(k, x, y, 4.5);
        return;
      case UT_SHELL:
        if (d.reachedTarget && this.close) shellHit(k, x, y);
        return;
      case UT_TRAIN:
        if (!d.reachedTarget) shotDown(k, x, y, 2.6);
        return;
    }
    const color = this.colorOf(d.ownerSmallID);
    const ship = SHIP_SIZE[type];
    const plane = PLANE_SIZE[type];
    if (d.fell === true) {
      if (ship !== undefined) shipSinks(k, x, y, ship, heading, color);
      else if (plane !== undefined) {
        planeFalls(k, x, y, plane, heading, d.overLand === true);
      }
      return;
    }
    // It got where it was going.
    if (type === UT_TRANSPORT) beachLanding(k, x, y, heading, color);
    else if (type === UT_TRANSPORT_PLANE) paradrop(k, x, y, color);
    else if (!this.close) return;
    else if (type === UT_TRADE_SHIP) foamBurst(k, x, y, 2.6);
    else if (type === UT_CARGO_PLANE) runwayDust(k, x, y, heading);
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
  tick(units: ReadonlyMap<number, UnitState>): void {
    this.ticks++;
    this.fight();
    this.endRaid();
    this.playShows();
    const close = this.close;
    for (const u of units.values()) {
      if (!u.isActive) continue;
      if (STRUCTURE_TYPES.has(u.unitType)) this.structure(u, close);
      else this.mover(u, close);
    }
    // Forget those that are gone.
    if (this.ticks % 50 === 0) {
      for (const [id, m] of this.movers) {
        if (m.tick !== this.ticks) this.movers.delete(id);
      }
    }
    this.primed = true;
  }

  private mover(u: UnitState, close: boolean): void {
    const type = u.unitType;
    const x = (u.pos % this.mapW) + 0.5;
    const y = Math.floor(u.pos / this.mapW) + 0.5;
    const moved = u.pos !== u.lastPos;
    const lx = (u.lastPos % this.mapW) + 0.5;
    const ly = Math.floor(u.lastPos / this.mapW) + 0.5;
    const up = u.targetable;
    let m = this.movers.get(u.id);
    const isNew = m === undefined;
    if (m === undefined) {
      m = { owner: u.ownerID, up, heading: 0, tick: this.ticks };
      this.movers.set(u.id, m);
    }
    m.tick = this.ticks;
    if (moved) m.heading = Math.atan2(y - ly, x - lx);
    const { owner: wasOwner, up: wasUp } = m;
    m.owner = u.ownerID;
    m.up = up;
    if (!this.sees(x, y)) return;
    const k = this.kitchen;
    if (isNew) {
      if (this.primed) this.leaves(u, moved ? lx : x, moved ? ly : y, close);
    } else {
      if (wasOwner !== u.ownerID) {
        // Boarded, or turned round by a fighter.
        shine(k, x, y, 7, this.colorOf(u.ownerID), 10);
      }
      if (wasUp !== up && close) this.rises(type, x, y, m.heading, up);
    }
    // A submarine under water shows nothing: it would give it away.
    if (type === UT_SUBMARINE && !up) return;
    this.burns(u, x, y, close);
    if (moved) this.trail(u, x, y, lx, ly, close);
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
    if (LAUNCHED_FROM_SILO.has(type)) {
      siloLaunch(k, x, y);
    } else if (type === UT_CRUISE_MISSILE) {
      // A bomber's load appears right over what it falls on.
      if (u.targetTile === u.pos) bombStick(k, x, y, 0.35);
      else seaLaunch(k, x, y);
    } else if (type === UT_SAM_MISSILE) {
      samLaunch(k, x, y);
    } else if (
      type === UT_WARSHIP ||
      type === UT_AIRCRAFT_CARRIER ||
      type === UT_SUBMARINE
    ) {
      shipLaunched(k, x, y, SHIP_SIZE[type], this.colorOf(u.ownerID));
    } else if (!close) {
      return;
    } else if (type === UT_SHELL) {
      muzzle(k, x, y, heading);
    } else if (type === UT_TRANSPORT) {
      foamBurst(k, x, y, 4);
    } else if (type === UT_TRADE_SHIP) {
      foamBurst(k, x, y, 2.6);
    } else if (type === UT_FIGHTER_JET) {
      runwayDust(k, x, y, heading, true);
    } else if (type === UT_CARGO_PLANE || type === UT_TRANSPORT_PLANE) {
      runwayDust(k, x, y, heading);
    }
  }

  /** A bomber takes off or lands; a submarine surfaces or dives. */
  private rises(
    type: string,
    x: number,
    y: number,
    heading: number,
    up: boolean,
  ): void {
    if (type === UT_BOMBER) runwayDust(this.kitchen, x, y, heading);
    else if (type === UT_SUBMARINE) {
      foamBurst(this.kitchen, x, y, up ? 5 : 3.5);
    }
  }

  /** A ship in trouble smokes, then burns. */
  private burns(u: UnitState, x: number, y: number, close: boolean): void {
    const hull = HULL[u.unitType];
    if (hull === undefined || u.health === null || !close) return;
    const left = u.health / hull;
    if (left >= 0.6) return;
    const k = this.kitchen;
    const bad = 1 - left / 0.6;
    const wide = SHIP_SIZE[u.unitType] * 0.35;
    if (k.random() < (0.35 + 0.6 * bad) * k.density) {
      k.particle({
        x: x + (k.random() - 0.5) * wide,
        y: y + (k.random() - 0.5) * wide,
        vx: 0.4 + k.random(),
        vz: 2 + k.random() * 3,
        drag: 0.5,
        life: 0.9 + k.random() * 1.3,
        size: 0.8 + k.random() * 1.4,
        ramp: k.random() < bad * 0.8 ? Ramp.Fire : Ramp.Smoke,
      });
    }
  }

  private trail(
    u: UnitState,
    x: number,
    y: number,
    lx: number,
    ly: number,
    close: boolean,
  ): void {
    const k = this.kitchen;
    const type = u.unitType;
    const len = Math.hypot(x - lx, y - ly);
    const cx = (x - lx) / len;
    const cy = (y - ly) / len;
    if (type === UT_MIRV_WARHEAD || LAUNCHED_FROM_SILO.has(type)) {
      this.flame(type, x, y, lx, ly);
      return;
    }
    if (type === UT_CRUISE_MISSILE) {
      // Skims the waves: fire behind it, spray to both sides.
      this.flame(type, x, y, lx, ly);
      for (const side of [-1, 1]) {
        if (k.random() > k.density) continue;
        k.particle({
          x: lx - cy * side * 0.5,
          y: ly + cx * side * 0.5,
          vx: -cy * side * 3,
          vy: cx * side * 3,
          drag: 2.5,
          life: 0.6,
          size: 0.5,
          ramp: Ramp.Foam,
        });
      }
      return;
    }
    if (type === UT_SAM_MISSILE) {
      for (let i = 0; i < 4; i++) {
        if (k.random() > k.density) continue;
        const t = i / 4;
        k.particle({
          x: lx + (x - lx) * t,
          y: ly + (y - ly) * t,
          vz: 0.5,
          life: 0.7 + k.random() * 0.8,
          size: 0.8 + k.random() * 0.6,
          ramp: i === 0 ? Ramp.Spark : Ramp.Smoke,
        });
      }
      return;
    }
    if (!close) return;
    if (type === UT_SHELL) {
      k.particle({
        x: lx,
        y: ly,
        vx: (x - lx) * 10,
        vy: (y - ly) * 10,
        life: 0.12,
        size: 0.5,
        ramp: Ramp.Tracer,
      });
      return;
    }
    const wake = WAKE_EVERY[type];
    if (wake !== undefined) {
      if ((this.ticks + u.id) % wake === 0) this.wake(type, x, y, cx, cy);
      return;
    }
    if (type === UT_TRAIN) {
      // Steam off the engine only.
      if (u.trainType !== 0 || (this.ticks + u.id) % 2 !== 0) return;
      if (k.random() > k.density) return;
      k.particle({
        x,
        y: y - 0.4,
        vz: 2,
        vx: 0.5,
        drag: 0.8,
        life: 0.6 + k.random() * 0.5,
        size: 0.8 + k.random() * 0.6,
        ramp: Ramp.Smoke,
      });
      return;
    }
    const every = PLANE_TRAIL_EVERY[type];
    if (every === undefined || (this.ticks + u.id) % every !== 0) return;
    const span = HALF_SPAN[type];
    for (const side of [-1, 1]) {
      if (k.random() > k.density) continue;
      k.particle({
        x: lx - cy * side * span,
        y: ly + cx * side * span,
        life: 0.6 + k.random() * 0.7,
        size: 0.5,
        ramp: Ramp.Foam,
      });
    }
  }

  /** The fire behind a missile, thicker for a bigger one. */
  private flame(
    type: string,
    x: number,
    y: number,
    lx: number,
    ly: number,
  ): void {
    const k = this.kitchen;
    const big = type === UT_HYDROGEN_BOMB || type === UT_MIRV;
    const small = type === UT_MIRV_WARHEAD || type === UT_CRUISE_MISSILE;
    const n = big ? 8 : small ? 3 : 5;
    for (let i = 0; i < n; i++) {
      if (k.random() > k.density) continue;
      const t = k.random();
      const smoky = !small && i % 3 === 0;
      k.particle({
        x: lx + (x - lx) * t,
        y: ly + (y - ly) * t,
        vx: (k.random() - 0.5) * 1.8,
        vy: (k.random() - 0.5) * 1.8,
        life: (smoky ? 1 : 0.3) + k.random() * (small ? 0.4 : 0.8),
        size: (small ? 0.6 : 0.9) + k.random() * (big ? 1.6 : 0.9),
        ramp: smoky ? Ramp.Smoke : Ramp.Fire,
      });
    }
  }

  /** Two lines of foam opening behind a ship. */
  private wake(
    type: string,
    x: number,
    y: number,
    cx: number,
    cy: number,
  ): void {
    const k = this.kitchen;
    const big = type === UT_AIRCRAFT_CARRIER;
    const back = SHIP_SIZE[type] * 0.45;
    const out = big ? 1.4 : 0.6;
    const spread = big ? 1.5 : 0.8;
    for (const side of [-1, 1]) {
      if (k.random() > k.density) continue;
      k.particle({
        x: x - cx * back - cy * side * out,
        y: y - cy * back + cx * side * out,
        vx: -cy * side * spread,
        vy: cx * side * spread,
        drag: 0.8,
        life: (big ? 1.7 : 0.9) + k.random() * 0.7,
        size: big ? 1 : 0.5,
        ramp: Ramp.Foam,
      });
    }
  }

  private structure(u: UnitState, close: boolean): void {
    const was = this.built.get(u.id);
    if (was === undefined) {
      this.built.set(u.id, {
        building: u.underConstruction,
        level: u.level,
        owner: u.ownerID,
      });
      if (this.primed && u.underConstruction && close) this.siteOpens(u);
      return;
    }
    const done = was.building && !u.underConstruction;
    const better = !u.underConstruction && u.level > was.level;
    const taken = u.ownerID !== was.owner;
    was.building = u.underConstruction;
    was.level = u.level;
    was.owner = u.ownerID;
    const hit = isHit(u);
    if (!done && !better && !taken && !hit && !u.underConstruction) return;
    const x = (u.pos % this.mapW) + 0.5;
    const y = Math.floor(u.pos / this.mapW) + 0.5;
    if (!this.sees(x, y)) return;
    const k = this.kitchen;
    if (done) shine(k, x, y, 7, this.colorOf(u.ownerID), 16);
    else if (better) shine(k, x, y, 5.5, [1, 0.86, 0.5], 12);
    else if (taken) shine(k, x, y, 6.5, this.colorOf(u.ownerID), 0);
    if (!close) return;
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

  /** The first sod: a ring of dust where a building will stand. */
  private siteOpens(u: UnitState): void {
    const x = (u.pos % this.mapW) + 0.5;
    const y = Math.floor(u.pos / this.mapW) + 0.5;
    if (!this.sees(x, y)) return;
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
      if (s.left % ROCKET_EVERY !== 0) continue;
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

  clear(): void {
    this.fights.clear();
    this.built.clear();
    this.movers.clear();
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
