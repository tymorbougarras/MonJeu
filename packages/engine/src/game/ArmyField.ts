import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { marchCost } from "@sovnation/engine-lib/game/Climate";
import { nearestSharedBorderTile } from "@sovnation/engine-lib/game/Front";
import { worldEventArmySpeed } from "@sovnation/engine-lib/game/WorldEvents";
import type { Game, Player } from "./Game";
import { worldEvents } from "./WorldEventState";

/**
 * SovNation "living army": where a country's troops stand.
 *
 * The map is cut into CELL×CELL cells. In every cell where a player owns
 * land it keeps an amount of troops: the mass AT REST, which stays and
 * defends, and the mass ON THE MARCH, carried by an order (G, spread on the
 * borders, reinforcements of an attack). The rest plus the marching mass
 * always add up to the player's troops (Player.troops()): every few ticks
 * (FIELD_STEP) any difference is settled, new troops appearing around the
 * capital, cities and farms, missing ones taken from everywhere in
 * proportion. Troops in an attack or a boat are out of the field and come
 * back where the attack or the boat ends.
 *
 * The client draws the field as a darker shade of the owner's colour.
 */
export const CELL = 8;
/** Ticks between two steps of the field (movement, regrowth, losses). */
export const FIELD_STEP = 5;
/** Share of a cell's marching mass that moves on each step, on plains. */
export const MARCH_RATE = 0.3;
/** Reinforcements of an attack march this many times faster. */
export const FORCED_MARCH = 2;
/** Cells (Chebyshev) around a click whose mass leaves at once to attack. */
export const LOCAL_RADIUS = 3;
/** Cells around a tile whose mass defends it. */
export const DEFENSE_RADIUS = 2;
/** Undefended land still resists like this share of the country average. */
export const MILITIA_SHARE = 0.1;
/** Share of the mass of a lost cell that dies falling back. */
export const FALLBACK_LOSS = 0.25;
/** How far (cells) a lost cell's mass looks for friendly land. */
export const FALLBACK_RADIUS = 3;
/** A target this close (cells) to a border sends the mass along it. */
export const BORDER_SNAP = 2;
/** Cells on each side of the border point an arriving mass covers. */
export const BORDER_HALF_WIDTH = 3;
/** Mass per tile at this multiple of a full country's average is darkest. */
export const DARKEST_DENSITY = 2.5;
/** At most this many orders per player; the oldest stops where it is. */
export const MAX_ORDERS = 12;
/**
 * Tiles around an attack's front where reinforcements still find the
 * target's border; farther, the front is gone and they stop.
 */
export const LAUNCH_SEARCH_RADIUS = 2 * CELL;

export enum OrderKind {
  Move = 0,
  Spread = 1,
  Reinforce = 2,
}

export interface FieldOrder {
  id: number;
  kind: OrderKind;
  /** Move: the target tile. Reinforce: the attack's front tile. */
  target: TileRef;
  /** Reinforce: smallID of the attacked player (0 = wilderness). */
  targetSmallID: number;
  /** Reinforce: launch an attack on arrival if none is running there. */
  launch: boolean;
  speed: number;
  /** Destination cells. */
  goals: number[];
  /** Whether goals are a border stretch (mass spreads over them). */
  spreadGoals: boolean;
  carried: Map<number, number>;
  // Not stored: recomputed on demand.
  dist: Map<number, number> | null;
  distStep: number;
  distVersion: number;
  /** PlayerField.lossVersion when dist was last built from scratch. */
  distLoss: number;
}

export class PlayerField {
  /** Owned land tiles per cell. */
  land = new Map<number, number>();
  /** Mass at rest per cell. */
  rest = new Map<number, number>();
  orders: FieldOrder[] = [];
  /** Bumped when a cell is gained or lost entirely. */
  cellVersion = 0;
  /** Bumped when a cell is lost entirely: distances are then rebuilt. */
  lossVersion = 0;
  /** Cells gained since the last march (distances are extended over them). */
  gained: number[] = [];
  constructor(readonly smallID: number) {}

  total(): number {
    let s = 0;
    for (const v of this.rest.values()) s += v;
    for (const o of this.orders) for (const v of o.carried.values()) s += v;
    return s;
  }

  marching(): number {
    let s = 0;
    for (const o of this.orders) for (const v of o.carried.values()) s += v;
    return s;
  }
}

/** One step's changes for the client: darkness 0..255 per (owner, cell). */
export interface FieldDelta {
  owners: number[];
  cells: number[];
  values: number[];
}

const store = new WeakMap<Game, ArmyField>();

/** The game's army field, or null when the game runs without one. */
export function armyField(mg: Game): ArmyField | null {
  return store.get(mg) ?? null;
}

/** The 8 neighbour offsets, in a fixed order. */
const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];

export class ArmyField {
  readonly cw: number;
  readonly ch: number;
  private players = new Map<number, PlayerField>();
  private landBuilt = false;
  private stepCount = 0;
  nextOrderId = 1;
  /** What the client was last told, per owner. */
  private sent = new Map<number, Map<number, number>>();
  /** Local defence cache: (smallID * cells + cell) → per-tile density. */
  private defenseCache = new Map<number, number>();
  private defenseTick = -1;

  constructor(private mg: Game) {
    this.cw = Math.ceil(mg.width() / CELL);
    this.ch = Math.ceil(mg.height() / CELL);
    store.set(mg, this);
    mg.setTileOwnerListener((tile, prev, next) =>
      this.onOwnerChange(tile, prev, next),
    );
  }

  cellOf(tile: TileRef): number {
    return (
      Math.floor(this.mg.y(tile) / CELL) * this.cw +
      Math.floor(this.mg.x(tile) / CELL)
    );
  }

  cellX(cell: number): number {
    return cell % this.cw;
  }

  cellY(cell: number): number {
    return Math.floor(cell / this.cw);
  }

  /** The tile at the middle of a cell (clamped to the map). */
  cellCentre(cell: number): TileRef {
    const x = Math.min(this.mg.width() - 1, this.cellX(cell) * CELL + 4);
    const y = Math.min(this.mg.height() - 1, this.cellY(cell) * CELL + 4);
    return this.mg.ref(x, y);
  }

  private cheb(a: number, b: number): number {
    return Math.max(
      Math.abs(this.cellX(a) - this.cellX(b)),
      Math.abs(this.cellY(a) - this.cellY(b)),
    );
  }

  field(p: Player): PlayerField {
    let f = this.players.get(p.smallID());
    if (f === undefined) {
      f = new PlayerField(p.smallID());
      this.players.set(p.smallID(), f);
    }
    return f;
  }

  fieldBySmallID(id: number): PlayerField | undefined {
    return this.players.get(id);
  }

  allFields(): IterableIterator<PlayerField> {
    return this.players.values();
  }

  // ---- land ----------------------------------------------------------

  private onOwnerChange(tile: TileRef, prev: number, next: number): void {
    if (!this.landBuilt) return;
    const cell = this.cellOf(tile);
    if (prev !== 0) {
      const f = this.players.get(prev);
      if (f !== undefined) {
        const n = (f.land.get(cell) ?? 0) - 1;
        if (n <= 0) {
          f.land.delete(cell);
          f.cellVersion++;
          f.lossVersion++;
        } else f.land.set(cell, n);
      }
    }
    if (next !== 0) {
      const p = this.mg.playerBySmallID(next);
      if (!p.isPlayer()) return;
      const f = this.field(p as Player);
      const n = (f.land.get(cell) ?? 0) + 1;
      if (n === 1) {
        f.cellVersion++;
        f.gained.push(cell);
      }
      f.land.set(cell, n);
    }
  }

  private buildLand(): void {
    for (const f of this.players.values()) {
      f.land.clear();
      f.cellVersion++;
      f.lossVersion++;
      f.gained.length = 0;
    }
    for (const p of this.mg.allPlayers()) {
      const tiles = p.tiles();
      if (tiles.size === 0) continue;
      const f = this.field(p);
      tiles.forEach((t) => {
        const c = this.cellOf(t);
        f.land.set(c, (f.land.get(c) ?? 0) + 1);
      });
    }
    this.landBuilt = true;
  }

  ensureLand(): void {
    if (!this.landBuilt) this.buildLand();
  }

  // ---- queries -------------------------------------------------------

  /** Mass at rest within `r` cells of `tile`. */
  restNear(p: Player, tile: TileRef, r: number): number {
    this.ensureLand();
    const f = this.field(p);
    const c0 = this.cellOf(tile);
    let s = 0;
    this.forCellsAround(c0, r, (c) => {
      s += f.rest.get(c) ?? 0;
    });
    return s;
  }

  private forCellsAround(c0: number, r: number, fn: (c: number) => void) {
    const cx = this.cellX(c0);
    const cy = this.cellY(c0);
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= this.ch) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= this.cw) continue;
        fn(y * this.cw + x);
      }
    }
  }

  /**
   * The defender's troops per tile around `tile`: its mass (at rest and on
   * the march) within DEFENSE_RADIUS cells over its land there, never under
   * MILITIA_SHARE of its country-wide average.
   */
  localDensity(p: Player, tile: TileRef): number {
    this.ensureLand();
    const tick = this.mg.ticks();
    if (tick !== this.defenseTick) {
      this.defenseCache.clear();
      this.defenseTick = tick;
    }
    const c0 = this.cellOf(tile);
    const key = p.smallID() * this.cw * this.ch + c0;
    const cached = this.defenseCache.get(key);
    if (cached !== undefined) return cached;
    const f = this.field(p);
    let mass = 0;
    let land = 0;
    this.forCellsAround(c0, DEFENSE_RADIUS, (c) => {
      const l = f.land.get(c);
      if (l === undefined) return;
      land += l;
      mass += f.rest.get(c) ?? 0;
      for (const o of f.orders) mass += o.carried.get(c) ?? 0;
    });
    const average = p.troops() / Math.max(1, p.numTilesOwned());
    const local = land > 0 ? mass / land : 0;
    const d = Math.max(local, average * MILITIA_SHARE);
    this.defenseCache.set(key, d);
    return d;
  }

  // ---- taking and giving mass ----------------------------------------

  /**
   * Own cells holding mass at rest, nearest `tile` first (Chebyshev, then
   * cell index), optionally limited to `r` cells.
   */
  private cellsByDistance(
    f: PlayerField,
    tile: TileRef,
    r = Infinity,
  ): number[] {
    const c0 = this.cellOf(tile);
    const cells: number[] = [];
    if (r !== Infinity && (2 * r + 1) * (2 * r + 1) < f.rest.size) {
      // A small window: look at its cells rather than at every one held.
      this.forCellsAround(c0, r, (c) => {
        if ((f.rest.get(c) ?? 0) > 0) cells.push(c);
      });
    } else {
      for (const [c, m] of f.rest) {
        if (m <= 0) continue;
        if (r !== Infinity && this.cheb(c, c0) > r) continue;
        cells.push(c);
      }
    }
    const x0 = this.cellX(c0);
    const y0 = this.cellY(c0);
    const d = (c: number) => {
      const dx = this.cellX(c) - x0;
      const dy = this.cellY(c) - y0;
      return dx * dx + dy * dy;
    };
    cells.sort((a, b) => d(a) - d(b) || a - b);
    return cells;
  }

  /**
   * Takes up to `amount` of mass at rest within `r` cells of `tile`,
   * nearest first. Returns what was taken. The caller takes the same out of
   * the player's troops.
   */
  take(p: Player, tile: TileRef, amount: number, r: number): number {
    this.ensureLand();
    const f = this.field(p);
    let taken = 0;
    for (const c of this.cellsByDistance(f, tile, r)) {
      if (taken >= amount) break;
      const m = f.rest.get(c)!;
      const t = Math.min(m, amount - taken);
      this.setRest(f, c, m - t);
      taken += t;
    }
    return taken;
  }

  /** Puts `amount` at rest around `tile` (on the owner's cells near it). */
  deposit(p: Player, tile: TileRef, amount: number): void {
    if (!(amount > 0)) return;
    this.ensureLand();
    const f = this.field(p);
    const c0 = this.cellOf(tile);
    const target = f.land.has(c0) ? c0 : this.nearestOwnCell(f, c0, 6);
    if (target === null) {
      // Nowhere near: the settle step places it at the sources.
      return;
    }
    this.blob(f, target, amount, 1);
  }

  /** Spreads `amount` over own cells within `r` of `c0`, peaking at c0. */
  private blob(f: PlayerField, c0: number, amount: number, r: number) {
    const cells: number[] = [];
    const weights: number[] = [];
    let total = 0;
    this.forCellsAround(c0, r, (c) => {
      if (!f.land.has(c)) return;
      const dx = this.cellX(c) - this.cellX(c0);
      const dy = this.cellY(c) - this.cellY(c0);
      const w = 1 / (1 + dx * dx + dy * dy);
      cells.push(c);
      weights.push(w);
      total += w;
    });
    if (cells.length === 0) {
      this.setRest(f, c0, (f.rest.get(c0) ?? 0) + amount);
      return;
    }
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      this.setRest(f, c, (f.rest.get(c) ?? 0) + (amount * weights[i]) / total);
    }
  }

  private setRest(f: PlayerField, c: number, v: number) {
    if (v > 1e-9) f.rest.set(c, v);
    else f.rest.delete(c);
  }

  private nearestOwnCell(f: PlayerField, c0: number, r: number): number | null {
    for (let k = 1; k <= r; k++) {
      let best: number | null = null;
      let bestD = Infinity;
      this.forCellsAround(c0, k, (c) => {
        if (this.cheb(c, c0) !== k || !f.land.has(c)) return;
        const dx = this.cellX(c) - this.cellX(c0);
        const dy = this.cellY(c) - this.cellY(c0);
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      });
      if (best !== null) return best;
    }
    return null;
  }

  // ---- orders ---------------------------------------------------------

  private addOrder(f: PlayerField, o: FieldOrder): void {
    f.orders.push(o);
    while (f.orders.length > MAX_ORDERS) {
      const old = f.orders.shift()!;
      for (const [c, m] of old.carried) {
        this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      }
    }
  }

  /** Moves `share` of every cell's mass at rest into a new order. */
  private lift(f: PlayerField, share: number): Map<number, number> {
    const k = Math.min(1, Math.max(0, share));
    const carried = new Map<number, number>();
    if (k <= 0) return carried;
    for (const [c, m] of [...f.rest]) {
      const t = m * k;
      if (t <= 0) continue;
      this.setRest(f, c, m - t);
      carried.set(c, t);
    }
    return carried;
  }

  /**
   * G: `share` of the mass at rest flows to `tile`. Returns false (and
   * moves nothing) when the target cannot be reached over own land.
   */
  orderMove(p: Player, tile: TileRef, share: number): boolean {
    this.ensureLand();
    const f = this.field(p);
    const goals = this.moveGoals(p, f, tile);
    if (goals === null) return false;
    const carried = this.lift(f, share);
    if (carried.size === 0) return false;
    this.addOrder(f, {
      id: this.nextOrderId++,
      kind: OrderKind.Move,
      target: tile,
      targetSmallID: 0,
      launch: false,
      speed: 1,
      goals: goals.cells,
      spreadGoals: goals.spread,
      carried,
      dist: null,
      distStep: -1,
      distVersion: -1,
      distLoss: -1,
    });
    return true;
  }

  /** Spread on the borders: `share` of the mass at rest flows to them. */
  orderSpread(p: Player, share: number): boolean {
    this.ensureLand();
    const f = this.field(p);
    const goals = this.spreadGoals(p, f);
    if (goals.length === 0) return false;
    const carried = this.lift(f, share);
    if (carried.size === 0) return false;
    this.addOrder(f, {
      id: this.nextOrderId++,
      kind: OrderKind.Spread,
      target: 0,
      targetSmallID: 0,
      launch: false,
      speed: 1,
      goals,
      spreadGoals: false,
      carried,
      dist: null,
      distStep: -1,
      distVersion: -1,
      distLoss: -1,
    });
    return true;
  }

  /**
   * Reinforcements: `amount` of mass at rest, nearest `front` first, runs
   * there in forced march and joins the attack on `targetSmallID`.
   * Returns the mass set on the march.
   */
  reinforce(
    p: Player,
    front: TileRef,
    targetSmallID: number,
    amount: number,
    launch: boolean,
  ): number {
    this.ensureLand();
    const f = this.field(p);
    const carried = new Map<number, number>();
    let taken = 0;
    for (const c of this.cellsByDistance(f, front)) {
      if (taken >= amount) break;
      const m = f.rest.get(c)!;
      const t = Math.min(m, amount - taken);
      this.setRest(f, c, m - t);
      carried.set(c, t);
      taken += t;
    }
    if (taken <= 0) return 0;
    const fc = this.cellOf(front);
    const goals: number[] = [];
    this.forCellsAround(fc, 1, (c) => {
      if (f.land.has(c)) goals.push(c);
    });
    if (goals.length === 0) {
      const n = this.nearestOwnCell(f, fc, 8);
      if (n !== null) goals.push(n);
    }
    if (goals.length === 0) {
      for (const [c, m] of carried) {
        this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      }
      return 0;
    }
    this.addOrder(f, {
      id: this.nextOrderId++,
      kind: OrderKind.Reinforce,
      target: front,
      targetSmallID,
      launch,
      speed: FORCED_MARCH,
      goals,
      spreadGoals: false,
      carried,
      dist: null,
      distStep: -1,
      distVersion: -1,
      distLoss: -1,
    });
    return taken;
  }

  /**
   * Border cells of a player: cells holding one of its tiles next to land
   * it does not own. Enemy (non-friendly) borders, wilderness, allies,
   * then coasts.
   */
  borderCells(p: Player): {
    enemy: number[];
    wild: number[];
    ally: number[];
    coast: number[];
  } {
    const enemy = new Set<number>();
    const wild = new Set<number>();
    const ally = new Set<number>();
    const coast = new Set<number>();
    const me = p.smallID();
    const map = this.mg.map();
    const nb: TileRef[] = [0, 0, 0, 0];
    p.borderTiles().forEach((t) => {
      const n = map.neighbors4(t, nb);
      const c = this.cellOf(t);
      for (let i = 0; i < n; i++) {
        const u = nb[i];
        if (map.isWater(u)) {
          coast.add(c);
          continue;
        }
        const o = map.ownerID(u);
        if (o === me || map.isImpassable(u)) continue;
        if (o === 0) {
          wild.add(c);
          continue;
        }
        const other = this.mg.playerBySmallID(o);
        if (other.isPlayer() && p.isFriendly(other as Player)) ally.add(c);
        else enemy.add(c);
      }
    });
    const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);
    return {
      enemy: sorted(enemy),
      wild: sorted(wild),
      ally: sorted(ally),
      coast: sorted(coast),
    };
  }

  private spreadGoals(p: Player, f: PlayerField): number[] {
    const b = this.borderCells(p);
    const land = [...new Set([...b.enemy, ...b.wild])]
      .filter((c) => f.land.has(c))
      .sort((x, y) => x - y);
    if (land.length > 0) return land;
    const ally = b.ally.filter((c) => f.land.has(c));
    if (ally.length > 0) return ally;
    return b.coast.filter((c) => f.land.has(c));
  }

  private moveGoals(
    p: Player,
    f: PlayerField,
    tile: TileRef,
  ): { cells: number[]; spread: boolean } | null {
    const tc = this.cellOf(tile);
    const mine = this.mg.owner(tile) === p;
    const b = this.borderCells(p);
    let borders = [...new Set([...b.enemy, ...b.wild])];
    if (borders.length === 0) borders = b.ally;
    borders = borders.filter((c) => f.land.has(c)).sort((x, y) => x - y);
    let nearest: number | null = null;
    let nearestD = Infinity;
    const tx = this.cellX(tc);
    const ty = this.cellY(tc);
    for (const c of borders) {
      const dx = this.cellX(c) - tx;
      const dy = this.cellY(c) - ty;
      const d = dx * dx + dy * dy;
      if (d < nearestD) {
        nearestD = d;
        nearest = c;
      }
    }
    const nearBorder =
      nearest !== null && this.cheb(nearest, tc) <= BORDER_SNAP;
    if (mine && !nearBorder) {
      if (!f.land.has(tc)) return null;
      return { cells: [tc], spread: false };
    }
    if (nearest === null) {
      // No land border: go to the own cell nearest the target.
      if (!mine) {
        const n = this.nearestOwnCell(f, tc, 12);
        return n === null ? null : { cells: [n], spread: false };
      }
      return { cells: [tc], spread: false };
    }
    if (!mine && this.cheb(nearest, tc) > 12) return null;
    const stretch = borders.filter(
      (c) => this.cheb(c, nearest) <= BORDER_HALF_WIDTH,
    );
    return { cells: stretch, spread: true };
  }

  // ---- the step ---------------------------------------------------------

  /** Runs every FIELD_STEP ticks. */
  step(): void {
    for (let phase = 0; phase < FIELD_STEP; phase++) this.stepPhase(phase);
  }

  /**
   * Steps the players whose smallID falls in `phase` (mod FIELD_STEP). The
   * game steps one phase per tick, so each player still steps every
   * FIELD_STEP ticks and the work is spread over the ticks instead of
   * landing on one.
   */
  stepPhase(phase: number): void {
    this.ensureLand();
    if (phase === 0) this.stepCount++;
    for (const p of this.mg.allPlayers()) {
      if (p.smallID() % FIELD_STEP !== phase) continue;
      const f = this.players.get(p.smallID());
      if (!p.isAlive() || p.numTilesOwned() === 0) {
        if (f !== undefined && (f.rest.size > 0 || f.orders.length > 0)) {
          f.rest.clear();
          f.orders.length = 0;
        }
        // No land left: no troops left either.
        if (p.numTilesOwned() === 0 && p.troops() > 0) {
          p.removeTroops(p.troops());
        }
        continue;
      }
      const pf = f ?? this.field(p);
      this.fallBack(p, pf);
      this.march(p, pf);
      this.settle(p, pf);
    }
  }

  /** Mass on cells the player no longer holds falls back, or is lost. */
  private fallBack(p: Player, f: PlayerField): void {
    let lost = 0;
    const move = (
      c: number,
      m: number,
      put: (c: number, m: number) => void,
    ) => {
      const to = this.nearestOwnCell(f, c, FALLBACK_RADIUS);
      if (to === null) {
        lost += m;
        return;
      }
      lost += m * FALLBACK_LOSS;
      put(to, m * (1 - FALLBACK_LOSS));
    };
    const orphanRest: [number, number][] = [];
    for (const [c, m] of f.rest) if (!f.land.has(c)) orphanRest.push([c, m]);
    for (const [c, m] of orphanRest) {
      f.rest.delete(c);
      move(c, m, (to, v) => this.setRest(f, to, (f.rest.get(to) ?? 0) + v));
    }
    for (const o of f.orders) {
      const orphans: [number, number][] = [];
      for (const [c, m] of o.carried) if (!f.land.has(c)) orphans.push([c, m]);
      for (const [c, m] of orphans) {
        o.carried.delete(c);
        move(c, m, (to, v) => o.carried.set(to, (o.carried.get(to) ?? 0) + v));
      }
    }
    if (lost >= 1) p.removeTroops(lost);
  }

  private march(p: Player, f: PlayerField): void {
    const map = this.mg.map();
    const polar = this.mg.config().polarClimate();
    const events = worldEvents(this.mg);
    const tick = this.mg.ticks();
    const done: FieldOrder[] = [];
    for (const o of f.orders) {
      // Goals may have been lost.
      if (o.goals.some((c) => !f.land.has(c))) {
        o.goals = o.goals.filter((c) => f.land.has(c));
        if (o.goals.length === 0) this.regoal(p, f, o);
        o.dist = null;
      }
      // Recomputed whenever the player's cells change, so a restored game
      // (which recomputes it) walks exactly the same way.
      if (o.dist === null || o.distLoss !== f.lossVersion) {
        o.dist = this.distances(f, o.goals);
        o.distStep = this.stepCount;
        o.distLoss = f.lossVersion;
      } else if (o.distVersion !== f.cellVersion) {
        // Only gains since: extending gives the very same distances.
        this.extendDistances(f, o.dist, f.gained);
      }
      o.distVersion = f.cellVersion;
      const dist = o.dist;
      // Flat move lists (from, to, amount): no tuple per move.
      const movesFrom: number[] = [];
      const movesTo: number[] = [];
      const movesV: number[] = [];
      let arrived = 0;
      const arrivedAt: number[] = [];
      for (const [c, m] of o.carried) {
        const d = dist.get(c);
        if (d === undefined) {
          // Cut off from the goal: it stops here.
          o.carried.delete(c);
          this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
          continue;
        }
        if (d === 0) {
          o.carried.delete(c);
          if (o.kind === OrderKind.Reinforce) {
            // Gathered, then handed over once per step (see joinAttack).
            this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
            arrived += m;
            arrivedAt.push(c);
            continue;
          }
          this.arrive(p, f, o, c, m);
          continue;
        }
        if (m < 1) {
          o.carried.delete(c);
          this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
          continue;
        }
        // Downhill neighbours share the moving part.
        const next: number[] = [];
        const cx = this.cellX(c);
        const cy = this.cellY(c);
        for (let i = 0; i < 8; i++) {
          const x = cx + NX[i];
          const y = cy + NY[i];
          if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
          const n = y * this.cw + x;
          if (dist.get(n) === d - 1) next.push(n);
        }
        if (next.length === 0) continue;
        const centre = this.cellCentre(next[0]);
        let speed = o.speed / marchCost(map, centre, polar);
        if (events.length > 0) {
          speed *= worldEventArmySpeed(map, events, centre, tick);
        }
        const rate = Math.min(0.9, MARCH_RATE * speed);
        const moving = m * rate;
        for (const n of next) {
          movesFrom.push(c);
          movesTo.push(n);
          movesV.push(moving / next.length);
        }
      }
      for (let k = 0; k < movesFrom.length; k++) {
        const from = movesFrom[k];
        const to = movesTo[k];
        const v = movesV[k];
        const left = (o.carried.get(from) ?? 0) - v;
        if (left > 1e-9) o.carried.set(from, left);
        else o.carried.delete(from);
        o.carried.set(to, (o.carried.get(to) ?? 0) + v);
      }
      if (arrived > 0 && !this.joinAttack(p, f, o, arrived, arrivedAt)) {
        // The front is gone: the rest of the column stops where it is.
        for (const [c, m] of o.carried) {
          this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
        }
        o.carried.clear();
      }
      if (o.carried.size === 0) done.push(o);
    }
    if (done.length > 0) f.orders = f.orders.filter((o) => !done.includes(o));
    // Every order's distances now cover the cells gained so far.
    f.gained.length = 0;
  }

  /** New goals for an order whose goals were all lost. */
  private regoal(p: Player, f: PlayerField, o: FieldOrder): void {
    if (o.kind === OrderKind.Spread) {
      o.goals = this.spreadGoals(p, f);
    } else {
      const g = this.moveGoals(p, f, o.target);
      o.goals = g?.cells ?? [];
      o.spreadGoals = g?.spread ?? false;
      if (o.goals.length === 0) {
        const n = this.nearestOwnCell(f, this.cellOf(o.target), 12);
        if (n !== null) o.goals = [n];
      }
    }
  }

  /**
   * Updates breadth-first distances after the player gained `cells` (and
   * lost none): each gained cell takes its best neighbour's distance plus
   * one, and any shorter way it opens spreads on. The result equals
   * distances() run afresh (shortest distances are unique), so a restored
   * game, which runs it afresh, walks the same way.
   */
  private extendDistances(
    f: PlayerField,
    dist: Map<number, number>,
    cells: readonly number[],
  ): void {
    const queue: number[] = [];
    for (const c of cells) {
      if (!f.land.has(c) || dist.has(c)) continue;
      let best = -1;
      const cx = this.cellX(c);
      const cy = this.cellY(c);
      for (let i = 0; i < 8; i++) {
        const x = cx + NX[i];
        const y = cy + NY[i];
        if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
        const d = dist.get(y * this.cw + x);
        if (d !== undefined && (best < 0 || d < best)) best = d;
      }
      if (best < 0) continue;
      dist.set(c, best + 1);
      queue.push(c);
    }
    for (let qi = 0; qi < queue.length; qi++) {
      const c = queue[qi];
      const d = dist.get(c)! + 1;
      const cx = this.cellX(c);
      const cy = this.cellY(c);
      for (let i = 0; i < 8; i++) {
        const x = cx + NX[i];
        const y = cy + NY[i];
        if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
        const n = y * this.cw + x;
        if (!f.land.has(n)) continue;
        const old = dist.get(n);
        if (old !== undefined && old <= d) continue;
        dist.set(n, d);
        queue.push(n);
      }
    }
  }

  /** Breadth-first cell distances to the goals over the player's cells. */
  private distances(f: PlayerField, goals: number[]): Map<number, number> {
    const dist = new Map<number, number>();
    const queue: number[] = [];
    for (const g of goals) {
      if (!f.land.has(g) || dist.has(g)) continue;
      dist.set(g, 0);
      queue.push(g);
    }
    for (let qi = 0; qi < queue.length; qi++) {
      const c = queue[qi];
      const d = dist.get(c)! + 1;
      const cx = this.cellX(c);
      const cy = this.cellY(c);
      for (let i = 0; i < 8; i++) {
        const x = cx + NX[i];
        const y = cy + NY[i];
        if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
        const n = y * this.cw + x;
        if (dist.has(n) || !f.land.has(n)) continue;
        dist.set(n, d);
        queue.push(n);
      }
    }
    return dist;
  }

  /**
   * Reinforcements that reached the front this step (`amount`, already put
   * at rest on the `at` cells) join the attack there. With no attack there
   * (never opened, or beaten back) they open one, once per step whatever
   * the number of cells they arrived on. Returns false when the target no
   * longer borders the front: the order is over.
   */
  private joinAttack(
    p: Player,
    f: PlayerField,
    o: FieldOrder,
    amount: number,
    at: number[],
  ): boolean {
    const attack = this.findAttack(p, o);
    if (attack !== null) {
      const removed = p.removeTroops(amount);
      // removeTroops takes whole troops: the fraction stays at rest.
      let left = removed;
      for (const c of at) {
        if (left <= 0) break;
        const m = f.rest.get(c) ?? 0;
        const t = Math.min(m, left);
        this.setRest(f, c, m - t);
        left -= t;
      }
      attack.setTroops(attack.troops() + removed);
      return true;
    }
    const map = this.mg.map();
    if (
      nearestSharedBorderTile(
        map,
        p.smallID(),
        o.targetSmallID,
        o.target,
        LAUNCH_SEARCH_RADIUS,
      ) === null
    ) {
      return false;
    }
    if (amount >= 1 && this.onLaunch !== null) {
      this.onLaunch(p, o.targetSmallID, o.target, amount);
    }
    return true;
  }

  private arrive(
    p: Player,
    f: PlayerField,
    o: FieldOrder,
    c: number,
    m: number,
  ): void {
    if (o.kind === OrderKind.Spread) {
      this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      return;
    }
    if (o.spreadGoals && o.goals.length > 1) {
      // Along the border stretch, mostly near where it arrived.
      let total = 0;
      const w: number[] = [];
      for (const g of o.goals) {
        const v = 1 / (1 + this.cheb(g, c));
        w.push(v);
        total += v;
      }
      for (let i = 0; i < o.goals.length; i++) {
        const g = o.goals[i];
        this.setRest(f, g, (f.rest.get(g) ?? 0) + (m * w[i]) / total);
      }
      return;
    }
    this.blob(f, c, m, 1);
  }

  /** Set by AttackExecution's module: opens an attack for reinforcements. */
  onLaunch:
    | ((
        p: Player,
        targetSmallID: number,
        front: TileRef,
        troops: number,
      ) => void)
    | null = null;

  /** Reinforcements on their way to an attack on `targetSmallID` stop. */
  cancelReinforcements(p: Player, targetSmallID: number): void {
    const f = this.field(p);
    for (const o of f.orders) {
      if (o.kind !== OrderKind.Reinforce || o.targetSmallID !== targetSmallID)
        continue;
      for (const [c, m] of o.carried) {
        this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      }
      o.carried.clear();
    }
    f.orders = f.orders.filter((o) => o.carried.size > 0);
  }

  private findAttack(p: Player, o: FieldOrder) {
    const fx = this.mg.x(o.target);
    const fy = this.mg.y(o.target);
    for (const a of p.outgoingAttacks()) {
      if (!a.isActive() || a.retreating() || a.sourceTile() !== null) continue;
      if (a.target().smallID() !== o.targetSmallID) continue;
      const ft = a.frontTile();
      if (ft === null) return a;
      if (Math.abs(this.mg.x(ft) - fx) + Math.abs(this.mg.y(ft) - fy) <= 40) {
        return a;
      }
      for (const t of a.borderTiles()) {
        if (Math.abs(this.mg.x(t) - fx) + Math.abs(this.mg.y(t) - fy) <= 40) {
          return a;
        }
      }
    }
    return null;
  }

  /**
   * Makes the field add up to the player's troops: new troops appear around
   * the capital, cities and farms; missing ones leave every cell in
   * proportion.
   */
  private settle(p: Player, f: PlayerField): void {
    const delta = p.troops() - f.total();
    if (Math.abs(delta) < 1e-6) return;
    if (delta > 0) {
      const sources = this.sources(p, f);
      if (sources.length === 0) {
        // No source on own land: anywhere it holds land.
        let first = -1;
        for (const c of f.land.keys()) if (first < 0 || c < first) first = c;
        if (first < 0) return;
        this.setRest(f, first, (f.rest.get(first) ?? 0) + delta);
        return;
      }
      let total = 0;
      for (const s of sources) total += s.w;
      for (const s of sources) this.blob(f, s.cell, (delta * s.w) / total, 1);
      return;
    }
    let need = -delta;
    let rest = 0;
    for (const v of f.rest.values()) rest += v;
    if (rest > 0) {
      const k = Math.min(1, need / rest);
      for (const [c, v] of [...f.rest]) this.setRest(f, c, v * (1 - k));
      need -= rest * k;
    }
    if (need > 1e-9) {
      const marching = f.marching();
      if (marching > 0) {
        const k = Math.min(1, need / marching);
        for (const o of f.orders) {
          for (const [c, v] of [...o.carried]) {
            const left = v * (1 - k);
            if (left > 1e-9) o.carried.set(c, left);
            else o.carried.delete(c);
          }
        }
        f.orders = f.orders.filter((o) => o.carried.size > 0);
      }
    }
  }

  /** Where troops are born: capital ×3, cities ×2×level, farms ×level. */
  private sources(p: Player, f: PlayerField): { cell: number; w: number }[] {
    const out: { cell: number; w: number }[] = [];
    const spawn = p.spawnTile();
    if (spawn !== undefined && this.mg.owner(spawn) === p) {
      out.push({ cell: this.cellOf(spawn), w: 3 });
    }
    for (const u of p.units(UnitType.City, UnitType.Farm)) {
      if (!u.isActive() || u.isUnderConstruction()) continue;
      if (this.mg.owner(u.tile()) !== p) continue;
      const lv = Math.max(1, u.level());
      out.push({
        cell: this.cellOf(u.tile()),
        w: (u.type() === UnitType.City ? 2 : 1) * lv,
      });
    }
    if (out.length === 0) {
      // Captured capital, no city or farm: the heart of what is left.
      const c = this.heartCell(f);
      if (c !== null) out.push({ cell: c, w: 1 });
    }
    return out.filter((s) => f.land.has(s.cell));
  }

  private heartCell(f: PlayerField): number | null {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const [c, l] of f.land) {
      sx += this.cellX(c) * l;
      sy += this.cellY(c) * l;
      n += l;
    }
    if (n === 0) return null;
    const cx = sx / n;
    const cy = sy / n;
    let best: number | null = null;
    let bestD = Infinity;
    for (const c of f.land.keys()) {
      const dx = this.cellX(c) - cx;
      const dy = this.cellY(c) - cy;
      const d = dx * dx + dy * dy;
      // Ties by cell index: the land map's order differs after a restore.
      if (d < bestD || (d === bestD && best !== null && c < best)) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  // ---- for the client -----------------------------------------------

  /**
   * The darkness (0..255) of every (owner, cell) that changed since the
   * last call: the owner's mass there (with its attacks spread along their
   * fronts) per tile of its land, against DARKEST_DENSITY times its full
   * average.
   */
  delta(phase = -1): FieldDelta {
    const out: FieldDelta = { owners: [], cells: [], values: [] };
    for (const p of this.mg.allPlayers()) {
      const id = p.smallID();
      // Only the players stepped in `phase` (all of them without one).
      if (phase >= 0 && id % FIELD_STEP !== phase) continue;
      const f = this.players.get(id);
      const sent = this.sent.get(id);
      const now = new Map<number, number>();
      if (f !== undefined && p.isAlive() && p.numTilesOwned() > 0) {
        const mass = new Map<number, number>(f.rest);
        for (const o of f.orders) {
          for (const [c, v] of o.carried) mass.set(c, (mass.get(c) ?? 0) + v);
        }
        // Troops fighting in an attack stand on its front.
        for (const a of p.outgoingAttacks()) {
          if (!a.isActive() || a.troops() < 1) continue;
          const cells = new Set<number>();
          for (const t of a.borderTiles()) {
            const c = this.cellOf(t);
            if (f.land.has(c)) cells.add(c);
            if (cells.size >= 64) break;
          }
          if (cells.size === 0) continue;
          const each = a.troops() / cells.size;
          for (const c of cells) mass.set(c, (mass.get(c) ?? 0) + each);
        }
        const full =
          (this.mg.config().maxTroops(p) / Math.max(1, p.numTilesOwned())) *
          DARKEST_DENSITY;
        for (const [c, m] of mass) {
          const land = f.land.get(c);
          if (land === undefined) continue;
          const v = Math.min(255, Math.round((255 * (m / land)) / full));
          if (v > 0) now.set(c, v);
        }
      }
      if (sent !== undefined) {
        for (const [c, v] of sent) {
          if (!now.has(c)) {
            out.owners.push(id);
            out.cells.push(c);
            out.values.push(0);
          } else if (now.get(c) !== v) {
            out.owners.push(id);
            out.cells.push(c);
            out.values.push(now.get(c)!);
          }
        }
      }
      for (const [c, v] of now) {
        if (sent !== undefined && sent.has(c)) continue;
        out.owners.push(id);
        out.cells.push(c);
        out.values.push(v);
      }
      if (now.size > 0) this.sent.set(id, now);
      else this.sent.delete(id);
    }
    return out;
  }

  // ---- snapshot -------------------------------------------------------

  toState(): ArmyFieldState {
    const players: ArmyFieldState["players"] = [];
    const fields = [...this.players.values()].sort(
      (a, b) => a.smallID - b.smallID,
    );
    for (const f of fields) {
      if (f.rest.size === 0 && f.orders.length === 0) continue;
      players.push({
        id: f.smallID,
        restCells: [...f.rest.keys()],
        restMass: [...f.rest.values()],
        orders: f.orders.map((o) => ({
          id: o.id,
          kind: o.kind,
          target: o.target,
          targetSmallID: o.targetSmallID,
          launch: o.launch,
          speed: o.speed,
          goals: [...o.goals],
          spreadGoals: o.spreadGoals,
          cells: [...o.carried.keys()],
          mass: [...o.carried.values()],
        })),
      });
    }
    return {
      nextOrderId: this.nextOrderId,
      stepCount: this.stepCount,
      players,
    };
  }

  fromState(s: ArmyFieldState): void {
    this.players.clear();
    this.sent.clear();
    this.landBuilt = false;
    this.nextOrderId = s.nextOrderId;
    this.stepCount = s.stepCount;
    for (const ps of s.players) {
      const f = new PlayerField(ps.id);
      for (let i = 0; i < ps.restCells.length; i++) {
        f.rest.set(ps.restCells[i], ps.restMass[i]);
      }
      for (const os of ps.orders) {
        const carried = new Map<number, number>();
        for (let i = 0; i < os.cells.length; i++) {
          carried.set(os.cells[i], os.mass[i]);
        }
        f.orders.push({
          id: os.id,
          kind: os.kind as OrderKind,
          target: os.target,
          targetSmallID: os.targetSmallID,
          launch: os.launch,
          speed: os.speed,
          goals: [...os.goals],
          spreadGoals: os.spreadGoals,
          carried,
          dist: null,
          distStep: -1,
          distVersion: -1,
          distLoss: -1,
        });
      }
      this.players.set(ps.id, f);
    }
  }
}

export interface ArmyFieldState {
  nextOrderId: number;
  stepCount: number;
  players: {
    id: number;
    restCells: number[];
    restMass: number[];
    orders: {
      id: number;
      kind: number;
      target: number;
      targetSmallID: number;
      launch: boolean;
      speed: number;
      goals: number[];
      spreadGoals: boolean;
      cells: number[];
      mass: number[];
    }[];
  }[];
}

// ---- helpers for executions -----------------------------------------------

/**
 * Takes up to `amount` of `p`'s troops from its mass within `r` cells of
 * `tile` (without a field: from the pool). Returns what was taken.
 */
export function takeTroopsNear(
  mg: Game,
  p: Player,
  tile: TileRef,
  amount: number,
  r: number,
): number {
  const field = armyField(mg);
  if (field === null) return p.removeTroops(amount);
  const t = field.take(p, tile, Math.min(amount, p.troops()), r);
  return p.removeTroops(t);
}

/** Gives `amount` troops back to `p`, at rest around `tile`. */
export function returnTroopsAt(
  mg: Game,
  p: Player,
  tile: TileRef | null,
  amount: number,
): void {
  if (!(amount > 0)) return;
  p.addTroops(amount);
  const field = armyField(mg);
  if (field !== null && tile !== null) field.deposit(p, tile, amount);
}
