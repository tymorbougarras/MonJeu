import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { ArmyPullUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { fieldMarchCost } from "@sovnation/engine-lib/game/Climate";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import { isSharedBorder } from "@sovnation/engine-lib/game/Front";
import { worldEventArmySpeed } from "@sovnation/engine-lib/game/WorldEvents";
import type { CellDistances } from "./ArmyCells";
import {
  type ArmyField,
  BANK_BORDER_WEIGHT,
  BORDER_SNAP,
  CELL,
  ENEMY_BORDER_WEIGHT,
  type FieldOrder,
  LAND_LINK_STEPS,
  MILITIA_SHARE,
  OrderKind,
  type PlayerField,
} from "./ArmyField";
import type { Game, Player } from "./Game";
import { worldEvents } from "./WorldEventState";

/**
 * SovNation key G, "absorption": while G is held, the troops flow to the
 * cursor from all over the country, those nearby first of all, a growing
 * share of the army (chargeShare). Once the
 * cursor moves away the share is set, and what was absorbed follows it. Let
 * go, it dashes to the spot: on own land it stays there (until H), over a
 * country or free land next to ours it attacks with exactly those troops,
 * beyond the sea it sails from the coast.
 *
 * An absorbed army is an order of its own kind (OrderKind.Pull) in the
 * player's field, stepped every tick (not every FIELD_STEP ticks): the
 * player's hand is on it.
 */
export enum PullPhase {
  /** G held where it was pressed: the share grows. */
  Absorb = 0,
  /** The cursor moved: what was absorbed follows it. */
  Aim = 1,
  /** G let go: it runs to the spot, and the order ends there. */
  Drop = 2,
}

export interface PullState {
  phase: PullPhase;
  /** Ticks G has been absorbing. */
  ticks: number;
  /** Ticks since G was let go. */
  dropped: number;
  /** Whom it attacks if let go here: smallID, 0 free land, -1 nobody. */
  strike: number;
  /** strike: our border tile the attack opens from (else -1). */
  front: TileRef;
  /** The spot is across an ocean, and takes a carrier to land on. */
  barred: boolean;
  /** In a snapshot: its land changed since it last looked at its way. */
  stale?: boolean;
}

/**
 * The share of the army absorbed after holding G for some seconds: a big
 * blow takes time to prepare. Straight lines between these points.
 */
export const CHARGE_CURVE: readonly (readonly [number, number])[] = [
  [0, 0.02],
  [1, 0.1],
  [5, 0.5],
  [12, 1],
];
/** Ticks per second of game at normal speed. */
const TICKS_PER_SECOND = 10;
/**
 * Below a full charge, this share of the army stays on the borders as a
 * guard; only the last tenth of the charge takes it too.
 */
export const GUARD_KEEP = 0.1;
/**
 * Cells a tick, per square root of the cells left to walk: the farther, the
 * faster, so the tail catches up and the whole lands as one, slowing down as
 * it arrives.
 */
export const ABSORB_PACE = 0.14;
export const DROP_PACE = 0.17;
/** The absorbed army covers the ground this many times denser than average. */
export const POOL_DENSITY = 3;
/** Cells from the cursor at which a quarter as many troops answer G. */
const CALL_REACH = 6;
/** How far, each tick, the troops under the cursor even out. */
const POOL_RATE = 0.3;
/** An attack opens once this share of the dropped troops is at the front. */
export const STRIKE_GATHERED = 0.85;
/** Cells on each side of the front the attackers gather on. */
const STRIKE_HALF_WIDTH = 2;
/** After this long (ticks) a drop ends with whoever has arrived. */
export const DROP_PATIENCE = 400;

export function chargeShare(ticks: number): number {
  const s = ticks / TICKS_PER_SECOND;
  for (let i = 1; i < CHARGE_CURVE.length; i++) {
    const [t1, v1] = CHARGE_CURVE[i];
    if (s > t1) continue;
    const [t0, v0] = CHARGE_CURVE[i - 1];
    return v0 + ((v1 - v0) * (s - t0)) / (t1 - t0);
  }
  return 1;
}

/** How well G is heard `d` cells away. */
function heard(d: number): number {
  const k = CALL_REACH / (CALL_REACH + d);
  return k * k;
}

/** Sum of a mass map. */
function sum(m: ReadonlyMap<number, number>): number {
  let s = 0;
  for (const v of m.values()) s += v;
  return s;
}

export class ArmyPull {
  constructor(
    private readonly mg: Game,
    private readonly af: ArmyField,
  ) {}

  /** The army G holds now, if any. */
  held(f: PlayerField): FieldOrder | null {
    for (let i = f.orders.length - 1; i >= 0; i--) {
      const o = f.orders[i];
      if (o.pull !== null && o.pull.phase !== PullPhase.Drop) return o;
    }
    return null;
  }

  /** Whether any absorbed army is on the move (held, or just let go). */
  active(f: PlayerField): boolean {
    return f.orders.some((o) => o.pull !== null);
  }

  /** G pressed at `tile`. False when no troops can come. */
  grab(p: Player, tile: TileRef): boolean {
    this.af.ensureLand();
    const f = this.af.field(p);
    const before = this.held(f);
    if (before !== null) this.let(before);
    const o = this.af.newOrder(OrderKind.Pull, tile, [], false, new Map());
    o.pull = {
      phase: PullPhase.Absorb,
      ticks: 0,
      dropped: 0,
      strike: -1,
      front: -1,
      barred: false,
    };
    if (!this.aimAt(p, f, o, tile)) return false;
    this.absorb(f, o);
    if (o.carried.size === 0) return false;
    this.af.addOrder(f, o);
    return true;
  }

  /** The cursor moved to `tile` with G held: the share is set. */
  aim(p: Player, tile: TileRef): boolean {
    this.af.ensureLand();
    const f = this.af.field(p);
    const o = this.held(f);
    if (o === null) return false;
    // Out of reach: it keeps going where it was.
    if (!this.aimAt(p, f, o, tile)) return false;
    o.pull!.phase = PullPhase.Aim;
    return true;
  }

  /** G let go at `tile`: the absorbed army runs there. */
  drop(p: Player, tile: TileRef): boolean {
    this.af.ensureLand();
    const f = this.af.field(p);
    const o = this.held(f);
    if (o === null) return false;
    if (tile !== o.target) this.aimAt(p, f, o, tile);
    this.let(o);
    this.sends.set(p.smallID(), {
      tile,
      strike: o.pull!.strike,
      boat: o.embark >= 0,
    });
    return true;
  }

  /** Esc: the absorbed army is let go where it is and goes home. */
  cancel(p: Player): void {
    const f = this.af.field(p);
    const o = this.held(f);
    if (o === null) return;
    this.af.stop(f, o);
    f.orders = f.orders.filter((x) => x !== o);
  }

  private let(o: FieldOrder): void {
    o.pull!.phase = PullPhase.Drop;
    o.pull!.dropped = 0;
  }

  /**
   * Points `o` at `tile`: that very spot on own land, the border it attacks
   * from over land it can take, the nearest border or coast otherwise.
   */
  private aimAt(
    p: Player,
    f: PlayerField,
    o: FieldOrder,
    tile: TileRef,
  ): boolean {
    const pull = o.pull!;
    const af = this.af;
    const tc = af.cellOf(tile);
    const owner = this.mg.owner(tile);
    let cells: number[];
    let embark = -1;
    let strike = -1;
    let front = -1;
    let spread = false;
    let barred = false;
    if (owner === p && f.land.has(tc)) {
      cells = [tc];
    } else {
      const s = this.strikeAt(p, tile);
      const g =
        s !== null && this.byLand(p, f, tile, s)
          ? null
          : af.moveGoals(p, f, tile);
      if (g?.sea === true) {
        cells = g.cells;
        spread = true;
        // Crossing an ocean takes a carrier, as for any boat: without one
        // they go no further than the coast.
        barred = !canLandOn(this.mg, p, tile);
        if (!barred) embark = tile;
      } else if (s !== null) {
        strike = s.target;
        front = s.front;
        cells = [];
        af.forCellsAround(af.cellOf(front), STRIKE_HALF_WIDTH, (c) => {
          if (f.land.has(c)) cells.push(c);
        });
        spread = true;
      } else {
        if (g === null) return false;
        cells = g.cells;
        spread = g.spread;
      }
    }
    let dist = af.distances(f, spread ? cells : [tc]);
    const from = [...o.carried.keys()];
    if (from.length > 0 && !from.some((c) => dist.has(c))) {
      // Land of ours those troops can't walk to: they sail there from
      // their own coast nearest the spot.
      const sea = af.coastGoalsFrom(p, f, tile, from);
      if (sea === null) return false;
      cells = sea.cells;
      spread = true;
      barred = owner !== p && !canLandOn(this.mg, p, tile);
      embark = barred ? -1 : tile;
      strike = front = -1;
      dist = af.distances(f, cells);
    }
    o.target = tile;
    o.goals = cells;
    o.spreadGoals = spread;
    o.embark = embark;
    o.landed = 0;
    pull.strike = strike;
    pull.front = front;
    pull.barred = barred;
    af.setDistances(f, o, dist);
    return true;
  }

  /**
   * Whether `tile` is to be reached from the land front `s` rather than by
   * boat: yes, however deep it lies and behind however many rivers, unless
   * our own coast is plainly nearer to it than that front and no walk leads
   * there (an island, a colony right across the water).
   */
  private byLand(
    p: Player,
    f: PlayerField,
    tile: TileRef,
    s: { target: number; front: TileRef },
  ): boolean {
    const af = this.af;
    const tc = af.cellOf(tile);
    let coast = Infinity;
    for (const c of af.borderCells(p).coast) {
      if (f.land.has(c)) coast = Math.min(coast, af.cheb(c, tc));
    }
    const front = af.cheb(af.cellOf(s.front), tc);
    const near =
      s.target > 0 ? coast * 1.5 + BORDER_SNAP < front : coast + 1 < front;
    return !near || af.landLinked(p, tile, LAND_LINK_STEPS, FORD);
  }

  /** Whom letting go over `tile` attacks, and from which border tile. */
  private strikeAt(
    p: Player,
    tile: TileRef,
  ): { target: number; front: TileRef } | null {
    const map = this.mg.map();
    if (!map.isLand(tile) || map.isImpassable(tile)) return null;
    const owner = this.mg.owner(tile);
    if (owner === p) return null;
    if (owner.isPlayer() && !p.canAttackPlayer(owner)) return null;
    const target = owner.smallID();
    const me = p.smallID();
    const x = map.x(tile);
    const y = map.y(tile);
    const buf: TileRef[] = [0, 0, 0, 0];
    let front = -1;
    let bestD = Infinity;
    p.borderTiles().forEach((t) => {
      const dx = map.x(t) - x;
      const dy = map.y(t) - y;
      const d = dx * dx + dy * dy;
      if (d > bestD || (d === bestD && t > front)) return;
      if (!isSharedBorder(map, me, target, t, buf)) return;
      front = t;
      bestD = d;
    });
    return front < 0 ? null : { target, front };
  }

  /**
   * The troops facing the front `o` would attack: what defends the land on
   * the other side, its militia at the least (-1: it attacks nobody, or free
   * land).
   */
  facing(o: FieldOrder): number {
    const s = o.pull?.strike ?? -1;
    if (s <= 0) return -1;
    const owner = this.mg.playerBySmallID(s);
    if (!owner.isPlayer()) return -1;
    const other = owner as Player;
    const f = this.af.field(other);
    const militia =
      (MILITIA_SHARE * other.troops()) / Math.max(1, other.numTilesOwned());
    let n = 0;
    this.af.forCellsAround(this.af.cellOf(o.pull!.front), STRIKE_REACH, (c) => {
      const land = f.land.get(c) ?? 0;
      n += Math.max(f.rest.get(c) ?? 0, land * militia);
    });
    return n;
  }

  /** Cells a tick, on plains, for those of `o` on `c`. */
  paceOf(o: FieldOrder, c: number): number {
    const pace = o.pull!.phase === PullPhase.Absorb ? ABSORB_PACE : DROP_PACE;
    return pace * Math.sqrt(Math.max(1, o.dist?.get(c) ?? 1));
  }

  /** What the client's gauge shows of the army G holds. */
  heldState(p: Player, o: FieldOrder): NonNullable<ArmyPullUpdate["held"]> {
    const pull = o.pull!;
    return {
      troops: Math.round(sum(o.carried)),
      total: Math.round(p.troops()),
      phase: pull.phase,
      strike: pull.strike,
      facing: Math.round(this.facing(o)),
      boat: o.embark >= 0,
      barred: pull.barred,
      at: o.target,
      wide: o.spreadGoals ? 0 : Math.round(this.poolRadius(o, p) * 10) / 10,
      muster: pull.front >= 0 ? pull.front : this.poolTile(o),
    };
  }

  /** How wide (tiles) the troops of `o` pool under the cursor. */
  private poolRadius(o: FieldOrder, p: Player): number {
    const density = p.troops() / Math.max(1, p.numTilesOwned());
    const tiles = sum(o.carried) / Math.max(1e-9, density * POOL_DENSITY);
    return Math.sqrt(tiles / 3.14);
  }

  /** Troops that landed since last asked, per player: [tile, troops] each. */
  private landings = new Map<number, number[]>();

  /** What the players' last drops did, until told. */
  private sends = new Map<number, NonNullable<ArmyPullUpdate["sent"]>>();

  takeSent(id: number): ArmyPullUpdate["sent"] {
    const s = this.sends.get(id) ?? null;
    this.sends.delete(id);
    return s;
  }

  takeLanded(id: number): number[] {
    const l = this.landings.get(id) ?? [];
    this.landings.delete(id);
    return l;
  }

  /** What `f` keeps on border cell `c` as a guard, for each unit of land. */
  private guardKeep(f: PlayerField, total: number): (c: number) => number {
    const weight = (c: number) =>
      (f.land.get(c) ?? 0) *
      (f.postureEnemy.has(c)
        ? ENEMY_BORDER_WEIGHT
        : f.postureBank.has(c)
          ? BANK_BORDER_WEIGHT
          : 1);
    if (!f.postureSpread) return () => 0;
    const border = new Set(f.posture);
    let all = 0;
    for (const c of border) all += weight(c);
    if (!(all > 0)) return () => 0;
    return (c) => (border.has(c) ? (total * GUARD_KEEP * weight(c)) / all : 0);
  }

  /**
   * Takes in what the charge calls for now: from the whole country at once,
   * so it is seen to gather, but far more from nearby (CALL_REACH).
   */
  private absorb(f: PlayerField, o: FieldOrder): void {
    const dist = o.dist!;
    const share = chargeShare(o.pull!.ticks);
    const total = f.total();
    let need = share * total - sum(o.carried);
    if (!(need > 1e-6)) return;
    const keep = share > 1 - GUARD_KEEP ? () => 0 : this.guardKeep(f, total);
    const near: [cell: number, troops: number, d: number][] = [];
    let weight = 0;
    for (const [c, m] of f.rest) {
      const n = m - keep(c);
      const d = n > 0 ? dist.get(c) : undefined;
      if (d === undefined) continue;
      near.push([c, n, d]);
      weight += n * heard(d);
    }
    const take = (c: number, n: number) => {
      this.af.setRest(f, c, f.rest.get(c)! - n);
      const had = o.carried.get(c) ?? 0;
      const q = o.prog.get(c) ?? 0;
      o.carried.set(c, had + n);
      if (q > 0) o.prog.set(c, (q * had) / (had + n));
      called.set(c, (called.get(c) ?? 0) + n);
      need -= n;
    };
    const called = this.calledOf(f.smallID);
    const each = need / weight;
    for (const x of near) {
      const n = x[1] * Math.min(1, each * heard(x[2]));
      take(x[0], n);
      x[1] -= n;
    }
    // Those nearby have no more to give: the next nearest do.
    near.sort((a, b) => a[2] - b[2] || a[0] - b[0]);
    for (const [c, n] of near) {
      if (!(need > 1e-6)) return;
      if (n > 0) take(c, Math.min(n, need));
    }
  }

  /** Troops G called since last asked, by the cell they stood in. */
  private called = new Map<number, Map<number, number>>();

  private calledOf(id: number): Map<number, number> {
    let m = this.called.get(id);
    if (m === undefined) this.called.set(id, (m = new Map()));
    return m;
  }

  /** [cell, troops] each. */
  takeCalled(id: number): number[] {
    const out: number[] = [];
    for (const [c, n] of this.called.get(id) ?? []) out.push(c, Math.round(n));
    this.called.delete(id);
    return out;
  }

  /** The cells the arrived troops cover, and each one's share. */
  private pool(f: PlayerField, o: FieldOrder, p: Player): Map<number, number> {
    const af = this.af;
    const out = new Map<number, number>();
    if (o.spreadGoals) {
      const at = af.cellOf(o.pull!.front >= 0 ? o.pull!.front : o.target);
      let near = Infinity;
      for (const c of o.goals) near = Math.min(near, af.cheb(c, at));
      for (const c of o.goals) {
        const l = f.land.get(c) ?? 0;
        if (l > 0) out.set(c, l / (1 + af.cheb(c, at) - near));
      }
      return out;
    }
    // A round pool under the cursor, as wide as its troops call for.
    const reach = this.poolRadius(o, p) / CELL + 0.8;
    const c0 = o.goals[0];
    // The cursor inside its cell, so the pool glides with it.
    const map = this.mg.map();
    const ax = (map.x(o.target) + 0.5) / CELL - 0.5;
    const ay = (map.y(o.target) + 0.5) / CELL - 0.5;
    const r = Math.ceil(reach);
    af.forCellsAround(c0, r, (c) => {
      const l = f.land.get(c);
      if (l === undefined) return;
      const d = o.dist!.get(c);
      if (d === undefined || d > r + 1) return;
      const dx = af.cellX(c) - ax;
      const dy = af.cellY(c) - ay;
      const w = 1 - (dx * dx + dy * dy) / (reach * reach);
      if (w > 0) out.set(c, l * w);
    });
    if (out.size === 0) out.set(c0, 1);
    return out;
  }

  /** One tick of every absorbed army of `p`. */
  step(p: Player, f: PlayerField): void {
    let ended = false;
    for (const o of [...f.orders]) {
      if (o.pull === null) continue;
      if (this.stepOne(p, f, o)) ended = true;
    }
    if (ended) f.orders = f.orders.filter((o) => o.carried.size > 0);
  }

  /** True once the order is over (nothing left in it). */
  private stepOne(p: Player, f: PlayerField, o: FieldOrder): boolean {
    const af = this.af;
    const pull = o.pull!;
    // Gone from the game with G held: it is let go.
    if (pull.phase !== PullPhase.Drop && p.isDisconnected()) this.let(o);
    let look = o.distVersion !== f.cellVersion;
    if (o.dist === null) {
      // Just restored.
      look = pull.stale === true;
      delete pull.stale;
      af.setDistances(f, o, af.distances(f, o.goals));
    }
    if (look) {
      // Its land changed under it: it looks at its way again.
      if (!this.aimAt(p, f, o, o.target)) {
        af.stop(f, o);
        return true;
      }
    }
    if (pull.phase === PullPhase.Absorb) {
      pull.ticks++;
      this.absorb(f, o);
    } else if (pull.phase === PullPhase.Drop) {
      pull.dropped++;
    }
    const pool = this.pool(f, o, p);
    const arrived = this.flow(f, o, pool);
    if (pull.phase !== PullPhase.Drop) return o.carried.size === 0;
    return this.land(p, f, o, pool, arrived);
  }

  /**
   * Walks the absorbed troops on by one tick; those in the pool even out
   * over it. Returns how many are in the pool.
   */
  private flow(
    f: PlayerField,
    o: FieldOrder,
    pool: ReadonlyMap<number, number>,
  ): number {
    const af = this.af;
    const map = this.mg.map();
    const config = this.mg.config();
    const events = worldEvents(this.mg);
    const tick = this.mg.ticks();
    const dist = o.dist!;
    const pace = o.pull!.phase === PullPhase.Absorb ? ABSORB_PACE : DROP_PACE;
    const aim = af.cellOf(o.pull!.front >= 0 ? o.pull!.front : o.target);
    const carried = new Map<number, number>();
    const prog = new Map<number, number>();
    o.next.clear();
    let arrived = 0;
    for (const [c0, m] of o.carried) {
      let c = c0;
      let q = o.prog.get(c0) ?? 0;
      const d0 = dist.get(c);
      if (!f.land.has(c)) {
        // Lost under them: they fall back at the next step of the field.
        carried.set(c, (carried.get(c) ?? 0) + m);
        continue;
      }
      if (d0 === undefined) {
        // Cut off from the spot: they stop here.
        af.setRest(f, c, (f.rest.get(c) ?? 0) + m);
        continue;
      }
      let left = pace * Math.sqrt(Math.max(1, d0));
      let n = pool.has(c) ? -1 : this.towards(c, dist, aim);
      while (n >= 0 && left > 0) {
        const at = af.cellCentre(n);
        let cost = fieldMarchCost(map, at, config.groundAt(map, at, tick));
        if (events.length > 0) {
          cost /= Math.max(0.1, worldEventArmySpeed(map, events, at, tick));
        }
        const need = (1 - q) * cost;
        if (left < need) {
          q += left / cost;
          break;
        }
        left -= need;
        c = n;
        q = 0;
        n = pool.has(c) ? -1 : this.towards(c, dist, aim);
      }
      if (n < 0) {
        q = 0;
        arrived += m;
      }
      const had = carried.get(c) ?? 0;
      const pq = prog.get(c) ?? 0;
      carried.set(c, had + m);
      if (q > 0 || pq > 0) prog.set(c, (pq * had + q * m) / (had + m));
      if (n >= 0) o.next.set(c, n);
    }
    if (arrived > 0) {
      let all = 0;
      for (const w of pool.values()) all += w;
      for (const [c, w] of pool) {
        const have = carried.get(c) ?? 0;
        const v = have + ((arrived * w) / all - have) * POOL_RATE;
        if (v > 1e-9) carried.set(c, v);
        else carried.delete(c);
      }
    }
    o.carried = carried;
    o.prog = prog;
    return arrived;
  }

  /**
   * The next cell on the way: one step nearer, and the closest to the
   * straight line to `aim`, so the troops don't all fall into one file.
   */
  private towards(c: number, dist: CellDistances, aim: number): number {
    const af = this.af;
    const cx = af.cellX(c);
    const cy = af.cellY(c);
    const d = dist.at(cx, cy);
    if (d <= 0) return -1;
    const dx = af.cellX(aim) - cx;
    const dy = af.cellY(aim) - cy;
    const long = Math.max(1, Math.abs(dx), Math.abs(dy));
    const ix = dx / long;
    const iy = dy / long;
    let best = -1;
    let bestE = Infinity;
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        if (dist.at(cx + x, cy + y) !== d - 1) continue;
        const e = (x - ix) * (x - ix) + (y - iy) * (y - iy);
        if (e < bestE) {
          bestE = e;
          best = (cy + y) * af.cw + cx + x;
        }
      }
    }
    return best;
  }

  /** G let go: what happens as the troops get there. True once over. */
  private land(
    p: Player,
    f: PlayerField,
    o: FieldOrder,
    pool: ReadonlyMap<number, number>,
    arrived: number,
  ): boolean {
    const af = this.af;
    const pull = o.pull!;
    const mass = sum(o.carried);
    const late = pull.dropped >= DROP_PATIENCE;
    const all = arrived >= mass - 1e-6;
    const strike = pull.strike >= 0;
    if (!late && !all && !(strike && arrived >= mass * STRIKE_GATHERED)) {
      return false;
    }
    // Those in the pool are there. Own land: they stay until H.
    let there = 0;
    for (const c of pool.keys()) {
      const m = o.carried.get(c) ?? 0;
      if (!(m > 0)) continue;
      o.carried.delete(c);
      o.prog.delete(c);
      af.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      if (!strike && o.embark < 0) af.addStay(f, c, m);
      there += m;
    }
    if (there >= 1) {
      const l = this.landings.get(p.smallID()) ?? [];
      l.push(strike ? pull.front : this.poolTile(o), Math.round(there));
      this.landings.set(p.smallID(), l);
      if (strike) af.onLaunch?.(p, pull.strike, pull.front, there);
      else if (o.embark >= 0) {
        af.onEmbark?.(p, o.embark, there, af.cellCentre(o.goals[0]));
      }
    }
    if (late || o.carried.size === 0) {
      af.stop(f, o);
      return true;
    }
    return false;
  }

  /** The middle of where the troops of `o` gather. */
  private poolTile(o: FieldOrder): TileRef {
    if (!o.spreadGoals) return o.target;
    const af = this.af;
    const at = af.cellOf(o.target);
    let best = o.goals[0];
    for (const c of o.goals) if (af.cheb(c, at) < af.cheb(best, at)) best = c;
    return af.cellCentre(best);
  }

  /**
   * Where the troops on the move head, for the companies the client draws:
   * [cell, dx, dy, density] each, (dx, dy) as long as they walk fast
   * (thousandths of a cell a tick), density 64 for the country's average.
   */
  flowOf(p: Player, f: PlayerField): number[] {
    const af = this.af;
    const out: number[] = [];
    const average = p.troops() / Math.max(1, p.numTilesOwned());
    for (const o of f.orders) {
      if (o.pull === null) continue;
      const aim = af.cellOf(o.pull.front >= 0 ? o.pull.front : o.target);
      const pace = o.pull.phase === PullPhase.Absorb ? ABSORB_PACE : DROP_PACE;
      for (const [c, n] of o.next) {
        const land = f.land.get(c);
        const m = o.carried.get(c) ?? 0;
        if (land === undefined || !(m > 0)) continue;
        let dx = af.cellX(aim) - af.cellX(c);
        let dy = af.cellY(aim) - af.cellY(c);
        const straight = Math.max(Math.abs(dx), Math.abs(dy));
        // A detour (a gulf, a neighbour in the way): the next step.
        if ((o.dist?.get(c) ?? 0) > straight + 1) {
          dx = af.cellX(n) - af.cellX(c);
          dy = af.cellY(n) - af.cellY(c);
        }
        // A step to a neighbour takes as long in a slant, so the longer
        // side is what counts.
        const v = 1000 * pace * Math.sqrt(Math.max(1, o.dist?.get(c) ?? 1));
        const long = Math.max(1, Math.abs(dx), Math.abs(dy));
        out.push(
          c,
          Math.round((dx * v) / long),
          Math.round((dy * v) / long),
          Math.min(255, Math.round((64 * m) / land / Math.max(1e-9, average))),
        );
      }
    }
    return out;
  }
}

/** Water this wide (tiles) doesn't stop a walk: a stream, not a strait. */
const FORD = 1;
/** Cells around the front whose defenders count as facing it. */
export const STRIKE_REACH = 4;
