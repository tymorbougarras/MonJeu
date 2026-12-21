import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { marchCost } from "@sovnation/engine-lib/game/Climate";
import { nearestSharedBorderTile } from "@sovnation/engine-lib/game/Front";
import { worldEventArmySpeed } from "@sovnation/engine-lib/game/WorldEvents";
import type { Game, Player } from "./Game";
import { worldEvents } from "./WorldEventState";

/**
 * How many plains cells one cell of land is worth to a march over our own
 * land, from the terrain's full cost (Climate's marchCost).
 */
export function homeMarchCost(terrainCost: number): number {
  return Math.min(MAX_MARCH_COST, 1 + (terrainCost - 1) * TERRAIN_MARCH_SHARE);
}

function fieldMarchCost(
  map: ReturnType<Game["map"]>,
  tile: TileRef,
  polar: boolean,
): number {
  return homeMarchCost(marchCost(map, tile, polar));
}

/**
 * SovNation "living army": where a country's troops stand.
 *
 * The map is cut into CELL×CELL cells. In every cell where a player owns
 * land it keeps an amount of troops: the mass AT REST, which stays and
 * defends, and the mass ON THE MARCH, carried by an order (G, H "spread on
 * the borders", an AI's reinforcements). The rest plus the marching mass
 * always add up to the player's troops (Player.troops()): every few ticks
 * (FIELD_STEP) any difference is settled. New troops join the player's
 * POSTURE, set by its last order: spread evenly on its borders (H, and at
 * the start), or where it last sent the army (G). Missing ones are taken
 * from everywhere in proportion. Troops in an attack or a boat are out of
 * the field and come back where the attack or the boat ends.
 *
 * The army moves only on orders, as a block: all the mass of a cell walks
 * on together, MARCH_CELLS cells a step on plains.
 *
 * The client draws the field as a darker shade of the owner's colour.
 */
export const CELL = 8;
/** Ticks between two steps of the field (movement, regrowth, losses). */
export const FIELD_STEP = 5;
/**
 * Cells a marching army covers per step on plains: 0.625 cells (5 tiles)
 * per half second is 10 tiles a second at 10 ticks a second.
 */
export const MARCH_CELLS = 0.625;
/**
 * Over its own land the army feels only this share of the terrain's slowness
 * (Climate's marchCost), and never more than MAX_MARCH_COST: frozen
 * mountains (8.75x) made it crawl, as if stuck. Attacks keep the full cost.
 */
export const TERRAIN_MARCH_SHARE = 0.4;
export const MAX_MARCH_COST = 2.2;
/** An AI's reinforcements march this many times faster (one cell a step). */
export const FORCED_MARCH = 1.6;
/** Cells (Chebyshev) around a click whose mass leaves at once to attack. */
export const LOCAL_RADIUS = 3;
/** Cells around an attack's front whose troops a G put there follow it. */
export const ATTACK_FOLLOW_RADIUS = 6;
/** Cells around a tile whose mass defends it. */
export const DEFENSE_RADIUS = 2;
/**
 * Undefended land still resists like this share of the country average: a
 * militia levied from the whole country (its losses are paid by all the
 * troops, see AttackExecution). At a tenth, a handful of troops landing
 * behind the lines took half a country that held five times as many.
 */
export const MILITIA_SHARE = 0.45;
/** Share of the mass of a lost cell that dies falling back. */
export const FALLBACK_LOSS = 0.15;
/** How far (cells) a lost cell's mass looks for friendly land. */
export const FALLBACK_RADIUS = 3;
/** A target this close (cells) to a border sends the mass along it. */
export const BORDER_SNAP = 2;
/**
 * G on land that isn't ours: without our land within this many steps over
 * land, it lies beyond the sea and the army sails there.
 */
export const LAND_LINK_STEPS = 60;
/** Cells on each side of the border point an arriving mass covers. */
export const BORDER_HALF_WIDTH = 3;
/** Mass per tile at this multiple of the army's average is darkest. */
export const DARKEST_DENSITY = 2;
/** Darkness is measured against at least this share of the troop ceiling. */
export const ARMY_FLOOR = 0.3;
/** At most this many orders per player; the oldest stops where it is. */
export const MAX_ORDERS = 32;
/** H cuts the border into at most this many stretches, each fed its share. */
export const SPREAD_STRETCHES = 12;
/** Border cells per stretch of H, roughly. */
export const STRETCH_CELLS = 8;
/** H: a cell on a border with a country weighs this much more than wilderness. */
export const ENEMY_BORDER_WEIGHT = 2;
/**
 * A river or a strait this narrow (water tiles, straight across) is a border
 * too when the other bank is not ours: the army lines it, lightly.
 */
export const BANK_REACH = 4;
/**
 * A cell that is a border only across such water weighs this much of a
 * wilderness border: nobody walks over it, a thin line is enough, and the
 * troops stay where the land is open.
 */
export const BANK_BORDER_WEIGHT = 0.5;
/** H meets each attack under way with this many troops per attacking troop… */
export const DEFEND_MATCH = 1;
/** …but with no more than this share of the troops that can walk there. */
export const DEFEND_MAX_SHARE = 0.6;
/** The guard looks at its border and the attacks every this many steps. */
export const GUARD_EVERY = 6;
/** A player's own army is looked at this often: it reads as one flow. */
export const GUARD_EVERY_HUMAN = 2;
/**
 * The guard sets troops walking along the border once those out of place
 * (left inside, or beyond a stretch's due) are this share of the landmass's.
 */
export const LEVEL_MIN_SHARE = 0.01;
/**
 * A stretch of border short of its due by more than this sets the others
 * giving theirs, until none is short any more (LEVEL_GOAL_MIN).
 */
export const LEVEL_SLACK = 0.15;
/** How far the troops of a stretch even out at each look of the guard. */
export const LEVEL_RATE = 0.5;
/** The walkers head for the stretches short of this share of their due. */
export const LEVEL_GOAL_MIN = 0.03;
/**
 * An AI's column opens its attack once what still marches is at most this
 * share of what already stands at the front (see handOver).
 */
export const GATHER_LEFT = 0.25;
/** Steps between two looks at the border a spread posture feeds. */
export const POSTURE_REFRESH = 10;
/**
 * Tiles around an attack's front where reinforcements still find the
 * target's border; farther, the front is gone and they stop.
 */
export const LAUNCH_SEARCH_RADIUS = 2 * CELL;

export enum OrderKind {
  Move = 0,
  Spread = 1,
  Reinforce = 2,
  /**
   * The guard's: the troops out of place walk to the nearest stretch of
   * border short of its due, and settle where they get there.
   */
  Line = 3,
}

export interface FieldOrder {
  id: number;
  kind: OrderKind;
  /**
   * Move: the target tile. Reinforce: the attack's front tile. Spread: the
   * middle of its stretch of border. The mass walks toward it.
   */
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
  /** How far (0..1) the mass of each carried cell is into the next cell. */
  prog: Map<number, number>;
  /**
   * Move beyond the sea: the land tile the army sails to once it has
   * gathered on the coast (-1: none). `landed` is the mass arrived so far.
   */
  embark: TileRef;
  landed: number;
  /**
   * G still held on the part grabbed: it stays one block under the cursor
   * (arrived mass waits in the order) until G is let go.
   */
  hold: boolean;
  // Not stored: recomputed on demand.
  /** The cell each carried cell's mass walks into next (for the client). */
  next: Map<number, number>;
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
  /**
   * Of the mass at rest, what a G stationed there (never more than the
   * rest of the cell): the guard leaves it alone. H frees it all.
   */
  stay = new Map<number, number>();
  orders: FieldOrder[] = [];
  /** Bumped when a cell is gained or lost entirely. */
  cellVersion = 0;
  /** Bumped when a cell is lost entirely: distances are then rebuilt. */
  lossVersion = 0;
  /** Cells gained since the last march (distances are extended over them). */
  gained: number[] = [];
  /**
   * Where new troops go: evenly over these cells when `postureSpread` (the
   * border, looked at again every POSTURE_REFRESH steps), else where the
   * last G sent the army. Empty: the border, looked at on the next birth.
   */
  posture: number[] = [];
  postureSpread = true;
  /**
   * The posture's cells that face a country: they take
   * ENEMY_BORDER_WEIGHT times the new troops their land calls for, like
   * the guard's levelling.
   */
  postureEnemy = new Set<number>();
  /** Those that are a border only across a river (BANK_BORDER_WEIGHT). */
  postureBank = new Set<number>();
  /** Not stored: the landmass of each cell, as of `landmassVersion`. */
  landmasses: Map<number, number> | null = null;
  landmassVersion = -1;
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

  /**
   * Digest of where every army stands and what each order carries, whatever
   * order the maps are in (a restored field fills them anew). A player's
   * troops alone don't say it: two clients can agree on the total and not
   * on the border it guards.
   */
  hash(): number {
    let hash = 0;
    const add = (weight: number, cells: ReadonlyMap<number, number>) => {
      for (const [cell, mass] of cells) {
        const m = Math.round(mass * 16);
        if (m === 0) continue;
        // The mass times its place, so two swapped cells show.
        hash = (hash + weight * (cell + 1) + ((cell % 8191) + 1) * m) >>> 0;
      }
    };
    for (const f of this.players.values()) {
      add(f.smallID, f.rest);
      for (const o of f.orders) add(f.smallID * 31 + o.id, o.carried);
    }
    return hash;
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

  /**
   * Puts `amount` at rest around `tile` (on the owner's cells near it);
   * `stay`: stationed there, the guard leaves it (an airdrop's garrison).
   */
  deposit(p: Player, tile: TileRef, amount: number, stay = false): void {
    if (!(amount > 0)) return;
    this.ensureLand();
    const f = this.field(p);
    const c0 = this.cellOf(tile);
    const target = f.land.has(c0) ? c0 : this.nearestOwnCell(f, c0, 6);
    if (target === null) {
      // Nowhere near: the settle step places it at the sources.
      return;
    }
    this.blob(f, target, amount, 1, stay);
  }

  /** Spreads `amount` over own cells within `r` of `c0`, peaking at c0. */
  private blob(
    f: PlayerField,
    c0: number,
    amount: number,
    r: number,
    stay = false,
  ) {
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
      if (stay) this.addStay(f, c0, amount);
      return;
    }
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const m = (amount * weights[i]) / total;
      this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      if (stay) this.addStay(f, c, m);
    }
  }

  private setRest(f: PlayerField, c: number, v: number) {
    if (v > 1e-9) f.rest.set(c, v);
    else f.rest.delete(c);
    // What leaves a cell leaves its free mass first, then what G put there.
    const st = f.stay.get(c);
    if (st !== undefined && st > v) {
      if (v > 1e-9) f.stay.set(c, v);
      else f.stay.delete(c);
    }
  }

  /** Marks `m` of the mass at rest on `c` as stationed by a G. */
  private addStay(f: PlayerField, c: number, m: number) {
    const v = Math.min(f.rest.get(c) ?? 0, (f.stay.get(c) ?? 0) + m);
    if (v > 1e-9) f.stay.set(c, v);
    else f.stay.delete(c);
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
      this.stop(f, old);
    }
  }

  /** An order's marching mass stops where it stands. */
  private stop(f: PlayerField, o: FieldOrder): void {
    for (const [c, m] of o.carried) {
      this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
    }
    o.carried.clear();
    o.prog.clear();
    o.next.clear();
  }

  private newOrder(
    kind: OrderKind,
    target: TileRef,
    goals: number[],
    spreadGoals: boolean,
    carried: Map<number, number>,
  ): FieldOrder {
    return {
      id: this.nextOrderId++,
      kind,
      target,
      targetSmallID: 0,
      launch: false,
      speed: 1,
      goals,
      spreadGoals,
      carried,
      prog: new Map(),
      embark: -1,
      landed: 0,
      hold: false,
      next: new Map(),
      dist: null,
      distStep: -1,
      distVersion: -1,
      distLoss: -1,
    };
  }

  /** Gives `o` the distances `dist`, built afresh over today's land. */
  private setDistances(
    f: PlayerField,
    o: FieldOrder,
    dist: Map<number, number>,
  ): void {
    o.dist = dist;
    o.distStep = this.stepCount;
    o.distVersion = f.cellVersion;
    o.distLoss = f.lossVersion;
  }

  /**
   * G: `amount` troops of the mass at rest, nearest `tile` first (by the
   * way over own land), walk to `tile`. With `follow`, the army already on
   * the march to the last G turns toward `tile` instead (G held down: the
   * army follows the cursor). On the sea, the army goes to the own coast
   * nearest the spot. Returns false (and moves nothing) when no mass can
   * get there.
   */
  orderMove(
    p: Player,
    tile: TileRef,
    amount: number,
    follow = false,
    grab = 0,
    release = false,
  ): boolean {
    this.ensureLand();
    const f = this.field(p);
    // G held over our own land: the part grabbed goes right under the
    // cursor, and stays there when let go (no snapping to a border nearby,
    // or a small country's army would hug its border wherever the cursor
    // went). Let go ON a border, it wraps that stretch.
    const tc = this.cellOf(tile);
    const exact =
      follow &&
      this.mg.owner(tile) === p &&
      f.land.has(tc) &&
      !(release && this.isBorderCell(p, tc));
    const goals: { cells: number[]; spread: boolean; sea?: boolean } | null =
      exact ? { cells: [tc], spread: false } : this.moveGoals(p, f, tile);
    if (goals === null) return false;
    const dist = this.distances(f, goals.cells);
    if (follow) {
      for (let i = f.orders.length - 1; i >= 0; i--) {
        const o = f.orders[i];
        if (o.kind !== OrderKind.Move) continue;
        let g = goals;
        let d = dist;
        // The spot is on land of ours the part grabbed cannot walk to (an
        // island, the far side of a strait): it sails there from the coast
        // of its own landmass nearest the spot.
        const from = [...o.carried.keys()];
        if (from.length > 0 && !from.some((c) => d.has(c))) {
          const sea = this.coastGoalsFrom(p, f, tile, from);
          if (sea !== null) {
            g = sea;
            d = this.distances(f, sea.cells);
          }
        }
        o.target = tile;
        o.goals = g.cells;
        o.spreadGoals = g.spread;
        if (g.sea !== true) o.landed = 0;
        o.embark = g.sea === true ? tile : -1;
        if (release) o.hold = false;
        // Short of the share asked (the first spot was out of reach of
        // most of the army): the mass at rest nearest the new spot joins.
        let have = 0;
        for (const v of o.carried.values()) have += v;
        if (have < amount) {
          for (const [c, t] of this.takeNearest(f, d, amount - have)) {
            const had = o.carried.get(c) ?? 0;
            o.carried.set(c, had + t);
            const q = o.prog.get(c) ?? 0;
            if (q > 0) o.prog.set(c, (q * had) / (had + t));
          }
        }
        this.setDistances(f, o, d);
        return true;
      }
    }
    const carried =
      grab > 0
        ? this.takePatch(
            f,
            tile,
            Math.max(1, Math.ceil(grab / CELL)),
            dist,
            amount,
          )
        : this.takeNearest(f, dist, amount);
    if (carried.size === 0) return false;
    const o = this.newOrder(
      OrderKind.Move,
      tile,
      goals.cells,
      goals.spread,
      carried,
    );
    if (goals.sea === true) o.embark = tile;
    o.hold = grab > 0 && !release;
    this.setDistances(f, o, dist);
    this.addOrder(f, o);
    return true;
  }

  /**
   * A player's boat from `coast` to `tile`: `amount` troops, nearest first,
   * walk to that coast; once all there they sail (onEmbark), so no troop
   * appears in a boat out of nowhere. Returns the mass set on the march.
   */
  orderEmbark(
    p: Player,
    coast: TileRef,
    tile: TileRef,
    amount: number,
  ): number {
    this.ensureLand();
    const f = this.field(p);
    const c0 = this.cellOf(coast);
    const goal = f.land.has(c0) ? c0 : this.nearestOwnCell(f, c0, 2);
    if (goal === null) return 0;
    const dist = this.distances(f, [goal]);
    const carried = this.takeNearest(f, dist, amount);
    let sent = 0;
    for (const v of carried.values()) sent += v;
    if (carried.size === 0) return 0;
    const o = this.newOrder(OrderKind.Move, tile, [goal], false, carried);
    o.embark = tile;
    this.setDistances(f, o, dist);
    this.addOrder(f, o);
    return sent;
  }

  /**
   * G pressed over the army: the patch of mass at rest under `tile` (or
   * the nearest one), the cells holding mass joined to it within `r` cells,
   * up to `amount`. Only cells that can walk to the goals (`dist`).
   */
  private takePatch(
    f: PlayerField,
    tile: TileRef,
    r: number,
    dist: Map<number, number>,
    amount: number,
  ): Map<number, number> {
    const taken = new Map<number, number>();
    let start = -1;
    for (const c of this.cellsByDistance(f, tile)) {
      if (dist.has(c)) {
        start = c;
        break;
      }
    }
    if (start < 0) return taken;
    const patch = [start];
    const seen = new Set<number>([start]);
    for (let i = 0; i < patch.length; i++) {
      const c = patch[i];
      const cx = this.cellX(c);
      const cy = this.cellY(c);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
          const n = y * this.cw + x;
          if (seen.has(n)) continue;
          seen.add(n);
          if ((f.rest.get(n) ?? 0) <= 0 || !dist.has(n)) continue;
          if (this.cheb(n, start) > r) continue;
          patch.push(n);
        }
      }
    }
    // Nearest the press first, if the share asked is smaller than the patch.
    const c0 = this.cellOf(tile);
    patch.sort((a, b) => this.cheb(a, c0) - this.cheb(b, c0) || a - b);
    let total = 0;
    for (const c of patch) {
      if (total >= amount) break;
      const m = f.rest.get(c)!;
      const t = Math.min(m, amount - total);
      this.setRest(f, c, m - t);
      taken.set(c, t);
      total += t;
    }
    return taken;
  }

  /** Up to `amount` of the mass at rest, nearest first by `dist`. */
  private takeNearest(
    f: PlayerField,
    dist: Map<number, number>,
    amount: number,
  ): Map<number, number> {
    const near: number[] = [];
    for (const [c, m] of f.rest) if (m > 0 && dist.has(c)) near.push(c);
    near.sort((a, b) => dist.get(a)! - dist.get(b)! || a - b);
    const taken = new Map<number, number>();
    let total = 0;
    for (const c of near) {
      if (total >= amount) break;
      const m = f.rest.get(c)!;
      const t = Math.min(m, amount - total);
      this.setRest(f, c, m - t);
      taken.set(c, t);
      total += t;
    }
    return taken;
  }

  /**
   * H, spread on the borders: `amount` troops of the mass at rest (taken
   * from every cell in proportion) go to the border. H cancels G: every
   * order of the player's own (Move, Spread) stops first, so the whole army
   * answers. Then, on each landmass, with the troops standing on it:
   * - every attack under way on it is met where it hits, with as many
   *   troops as it has (DEFEND_MATCH), at most DEFEND_MAX_SHARE of them;
   * - the rest spreads over its border, in proportion to the land of each
   *   border cell (a small island gets what its size calls for, not the
   *   share of a full cell), borders with countries counting double.
   * Each stretch of border takes the mass nearest it.
   */
  orderSpread(p: Player, amount: number): boolean {
    this.ensureLand();
    const f = this.field(p);
    const b = this.borderCells(p);
    const border = this.spreadGoalsOf(f, b);
    if (border.length === 0) return false;
    for (const o of f.orders) {
      if (o.kind !== OrderKind.Reinforce) this.stop(f, o);
    }
    f.orders = f.orders.filter((o) => o.carried.size > 0);
    // Every troop answers H, those a G stationed too.
    f.stay.clear();
    const factor = this.borderFactors(b);
    this.setPosture(f, border, true, factor);
    let rest = 0;
    for (const m of f.rest.values()) rest += m;
    // Nothing at rest: the posture alone changes (new troops go there).
    if (!(rest > 0) || !(amount > 0)) return true;
    const lifted = this.lift(f, amount / rest);
    const comp = this.components(f);
    // What can walk to each landmass's border: the mass standing on it.
    const mass = new Map<number, number>();
    for (const [c, m] of lifted) {
      const k = comp.get(c);
      if (k !== undefined) mass.set(k, (mass.get(k) ?? 0) + m);
    }
    const groups: number[][] = [];
    const quota: number[] = [];
    // 1. The attacks under way, met where they hit.
    const fronts: { k: number; cells: number[]; troops: number }[] = [];
    const asked = new Map<number, number>();
    for (const fr of this.attackFronts(p, f)) {
      for (const piece of this.byLandmass(f, comp, fr.cells, fr.troops)) {
        fronts.push(piece);
        asked.set(piece.k, (asked.get(piece.k) ?? 0) + piece.troops);
      }
    }
    const used = new Map<number, number>();
    for (const fr of fronts) {
      const ask = asked.get(fr.k)!;
      const give = Math.min(ask, (mass.get(fr.k) ?? 0) * DEFEND_MAX_SHARE);
      if (!(give > 0)) continue;
      const share = (give * fr.troops) / ask;
      used.set(fr.k, (used.get(fr.k) ?? 0) + share);
      const all = this.landOf(f, fr.cells);
      for (const s of this.stretches(fr.cells)) {
        groups.push(s);
        quota.push((share * this.landOf(f, s)) / all);
      }
    }
    // 2. What is left of each landmass's mass: its border, by weight.
    for (const [k, parts] of this.borderParts(border, comp, factor)) {
      const left = (mass.get(k) ?? 0) - (used.get(k) ?? 0);
      if (!(left > 0)) continue;
      let all = 0;
      for (const cells of parts) all += this.borderWeight(f, cells, factor);
      if (!(all > 0)) continue;
      for (const cells of parts) {
        for (const s of cells.length > 0 ? this.stretches(cells) : []) {
          groups.push(s);
          quota.push((left * this.borderWeight(f, s, factor)) / all);
        }
      }
    }
    this.dispatch(f, groups, quota, lifted);
    return true;
  }

  /**
   * The guard, the army's standing order (H's, and the start's): the troops
   * no G stationed line the border, all of it, and keep doing so as it
   * moves.
   * - An attack under way gets what it lacks to face it (DEFEND_MATCH),
   *   nearest troops first, at most DEFEND_MAX_SHARE of the landmass's;
   *   the troops facing it stay there while it lasts.
   * - The others are owed to each stretch of border by its weight (its
   *   land, borders with countries counting double). Troops left inside
   *   (the border moved on, an attack ended there) walk to the nearest
   *   stretch short of its due; when one is plainly short (LEVEL_SLACK),
   *   those holding more than theirs give it. Within a stretch the troops
   *   even out.
   * Troops already walking to the border count where they are going.
   */
  private guard(p: Player, f: PlayerField): void {
    const b = this.borderCells(p);
    const border = this.spreadGoalsOf(f, b);
    if (border.length === 0) return;
    const factor = this.borderFactors(b);
    // New troops join the line as it stands now.
    this.setPosture(f, border, true, factor);
    // What the orders to the border bring, where they bring it.
    const coming = new Map<number, number>();
    for (const o of f.orders) {
      if (o.kind !== OrderKind.Spread) continue;
      let m = 0;
      for (const v of o.carried.values()) m += v;
      const all = this.landOf(f, o.goals);
      if (!(m > 0) || !(all > 0)) continue;
      for (const g of o.goals) {
        const l = f.land.get(g) ?? 0;
        if (l > 0) coming.set(g, (coming.get(g) ?? 0) + (m * l) / all);
      }
    }
    const comp = this.components(f);
    const free = (c: number) => (f.rest.get(c) ?? 0) - (f.stay.get(c) ?? 0);
    const freeOf = new Map<number, number>();
    for (const c of f.rest.keys()) {
      const k = comp.get(c);
      if (k !== undefined) freeOf.set(k, (freeOf.get(k) ?? 0) + free(c));
    }
    for (const [c, m] of coming) {
      const k = comp.get(c);
      if (k !== undefined) freeOf.set(k, (freeOf.get(k) ?? 0) + m);
    }
    // 1. Attacks under way: what each front lacks comes, nearest first,
    // and the share of the troops there that faces it is held (0..1).
    const held = new Map<number, number>();
    const used = new Map<number, number>();
    for (const fr of this.attackFronts(p, f)) {
      for (const piece of this.byLandmass(f, comp, fr.cells, fr.troops)) {
        const zone = new Set<number>();
        for (const c of piece.cells) {
          this.forCellsAround(c, DEFENSE_RADIUS, (n) => {
            if (f.land.has(n)) zone.add(n);
          });
        }
        let there = 0;
        let freeThere = 0;
        for (const c of zone) {
          const m = coming.get(c) ?? 0;
          there += (f.rest.get(c) ?? 0) + m;
          freeThere += free(c) + m;
        }
        const k = piece.k;
        const need = piece.troops * DEFEND_MATCH - there;
        let sent = 0;
        if (need >= Math.max(1, piece.troops * 0.05)) {
          const cap =
            (freeOf.get(k) ?? 0) * DEFEND_MAX_SHARE - (used.get(k) ?? 0);
          const want = Math.min(need, cap);
          if (want >= 1) {
            const dist = this.distances(f, piece.cells);
            const carried = this.takeFree(f, dist, want, zone);
            for (const v of carried.values()) sent += v;
            if (sent > 0) {
              used.set(k, (used.get(k) ?? 0) + sent);
              const all = this.landOf(f, piece.cells);
              for (const c of piece.cells) {
                const l = f.land.get(c) ?? 0;
                if (l > 0 && all > 0) {
                  coming.set(c, (coming.get(c) ?? 0) + (sent * l) / all);
                }
              }
              const o = this.newOrder(
                OrderKind.Spread,
                this.cellCentre(piece.cells[piece.cells.length >> 1]),
                piece.cells,
                true,
                carried,
              );
              this.setDistances(f, o, dist);
              this.addOrder(f, o);
            }
          }
        }
        // The free troops there that the front needs are not levelled away.
        const stationed = there - freeThere;
        const wanted = piece.troops * DEFEND_MATCH - stationed;
        const share =
          freeThere + sent > 0
            ? Math.min(1, Math.max(0, wanted / (freeThere + sent)))
            : 0;
        if (share > 0) {
          for (const c of zone) held.set(c, Math.max(held.get(c) ?? 0, share));
        }
      }
    }
    // 2. The others line the border: each stretch its due.
    /** Free troops of a cell that may leave it (not held by a front). */
    const loose = (c: number) =>
      Math.max(0, free(c)) * (1 - (held.get(c) ?? 0));
    /** All its free troops, and the ones on their way there. */
    const due = (c: number) => Math.max(0, free(c)) + (coming.get(c) ?? 0);
    const onBorder = new Set(border);
    const insideOf = new Map<number, number>();
    for (const c of f.rest.keys()) {
      if (onBorder.has(c)) continue;
      const k = comp.get(c);
      const t = loose(c);
      if (k !== undefined && t > 1e-9) {
        insideOf.set(k, (insideOf.get(k) ?? 0) + t);
      }
    }
    // The troops already walking along the border (one order, see below).
    let line: FieldOrder | null = null;
    for (const o of f.orders) if (o.kind === OrderKind.Line) line = o;
    const walking = new Map<number, number>();
    if (line !== null) {
      for (const [c, m] of line.carried) {
        const k = comp.get(c);
        if (k !== undefined) walking.set(k, (walking.get(k) ?? 0) + m);
      }
    }
    const lifted = new Map<number, number>();
    const goals: number[] = [];
    const lines: number[][] = [];
    for (const [k, parts] of this.borderParts(border, comp, factor)) {
      const ss: number[][] = [];
      for (const cells of parts) {
        if (cells.length > 0) for (const s of this.stretches(cells)) ss.push(s);
      }
      for (const s of ss) lines.push(s);
      const inside = insideOf.get(k) ?? 0;
      const onWay = walking.get(k) ?? 0;
      let pool = inside + onWay;
      let weights = 0;
      const has: number[] = [];
      const weight: number[] = [];
      for (const s of ss) {
        let h = 0;
        for (const c of s) h += due(c);
        has.push(h);
        pool += h;
        const w = this.borderWeight(f, s, factor);
        weight.push(w);
        weights += w;
      }
      if (!(pool >= 1) || !(weights > 0)) continue;
      const over: number[] = [];
      let extra = 0;
      let lacking = 0;
      // Whether a stretch is plainly short (the line then evens out all
      // the way; small gaps alone never set troops walking).
      let uneven = line !== null;
      for (let i = 0; i < ss.length; i++) {
        const target = (pool * weight[i]) / weights;
        let can = 0;
        for (const c of ss[i]) can += loose(c);
        const e = Math.min(can, Math.max(0, has[i] - target));
        over.push(e);
        extra += e;
        const lack = target - has[i];
        // Where the walkers go: the stretches short of their due.
        if (lack > target * LEVEL_GOAL_MIN) {
          lacking += lack;
          for (const c of ss[i]) goals.push(c);
          if (lack > target * LEVEL_SLACK) uneven = true;
        }
      }
      // What must still set off: what those stretches lack, less the
      // walkers. The troops inside go anyway; the stretches holding more
      // than their due give the rest.
      const give = uneven
        ? Math.min(extra, Math.max(0, lacking - onWay - inside))
        : 0;
      if (inside + give < Math.max(1, pool * LEVEL_MIN_SHARE)) continue;
      for (const c of f.rest.keys()) {
        if (onBorder.has(c) || comp.get(c) !== k) continue;
        const t = loose(c);
        if (t > 1e-9) lifted.set(c, t);
      }
      if (!(give > 1e-9)) continue;
      for (let i = 0; i < ss.length; i++) {
        if (!(over[i] > 1e-9)) continue;
        let can = 0;
        for (const c of ss[i]) can += loose(c);
        const part = (over[i] * give) / extra;
        for (const c of ss[i]) {
          const t = (part * loose(c)) / can;
          if (t > 1e-9) lifted.set(c, (lifted.get(c) ?? 0) + t);
        }
      }
    }
    // One order carries them all: each troop walks to the nearest stretch
    // short of its due (to the nearest border when none is), and settles
    // where it gets there. The next looks send on what a stretch got
    // beyond its due.
    if (line !== null || lifted.size > 0) {
      const to = goals.length > 0 ? goals : border;
      if (line === null) {
        line = this.newOrder(
          OrderKind.Line,
          this.cellCentre(to[0]),
          to,
          false,
          new Map(),
        );
        this.addOrder(f, line);
      } else if (
        line.goals.length !== to.length ||
        line.goals.some((c, i) => c !== to[i])
      ) {
        line.goals = [...to];
        line.target = this.cellCentre(to[0]);
        line.dist = null;
      }
      for (const [c, t] of lifted) {
        this.setRest(f, c, f.rest.get(c)! - t);
        const had = line.carried.get(c) ?? 0;
        line.carried.set(c, had + t);
        // Those who join walk on with the ones already crossing the cell.
        const q = line.prog.get(c) ?? 0;
        if (q > 0) line.prog.set(c, (q * had) / (had + t));
      }
    }
    // 3. Along each stretch the troops even out, like water finding its
    // level (LEVEL_RATE of the way at each look).
    for (const s of lines) {
      let mass = 0;
      let land = 0;
      for (const c of s) {
        mass += loose(c);
        land += f.land.get(c) ?? 0;
      }
      if (!(mass >= 1) || !(land > 0)) continue;
      const moves: number[] = [];
      for (const c of s) {
        const even = (mass * (f.land.get(c) ?? 0)) / land;
        moves.push((even - loose(c)) * LEVEL_RATE);
      }
      for (let i = 0; i < s.length; i++) {
        if (Math.abs(moves[i]) <= 1e-9) continue;
        this.setRest(f, s[i], Math.max(0, (f.rest.get(s[i]) ?? 0) + moves[i]));
      }
    }
  }

  /** Up to `amount` of free mass at rest (not stationed), nearest first. */
  private takeFree(
    f: PlayerField,
    dist: Map<number, number>,
    amount: number,
    skip: Set<number>,
  ): Map<number, number> {
    const near: number[] = [];
    for (const c of f.rest.keys()) {
      if (dist.has(c) && !skip.has(c)) near.push(c);
    }
    near.sort((a, b) => dist.get(a)! - dist.get(b)! || a - b);
    const taken = new Map<number, number>();
    let total = 0;
    for (const c of near) {
      if (total >= amount) break;
      const m = f.rest.get(c)!;
      const t = Math.min(m - (f.stay.get(c) ?? 0), amount - total);
      if (t <= 1e-9) continue;
      this.setRest(f, c, m - t);
      taken.set(c, t);
      total += t;
    }
    return taken;
  }

  /** A front's cells split by landmass, its troops shared by their land. */
  private byLandmass(
    f: PlayerField,
    comp: ReadonlyMap<number, number>,
    cells: number[],
    troops: number,
  ): { k: number; cells: number[]; troops: number }[] {
    const byComp = new Map<number, number[]>();
    for (const c of cells) {
      const k = comp.get(c);
      if (k === undefined) continue;
      const l = byComp.get(k);
      if (l === undefined) byComp.set(k, [c]);
      else l.push(c);
    }
    const all = this.landOf(f, cells);
    const out: { k: number; cells: number[]; troops: number }[] = [];
    for (const [k, cs] of byComp) {
      const t = (troops * DEFEND_MATCH * this.landOf(f, cs)) / all;
      if (t > 0) out.push({ k, cells: cs, troops: t });
    }
    return out;
  }

  /**
   * The border per landmass, in two parts: the cells facing countries and
   * the others (a stretch spreads its mass evenly by land, so they never
   * share one).
   */
  private borderParts(
    border: number[],
    comp: ReadonlyMap<number, number>,
    factor: ReadonlyMap<number, number>,
  ): Map<number, number[][]> {
    const out = new Map<number, number[][]>();
    for (const c of border) {
      const k = comp.get(c);
      if (k === undefined) continue;
      let l = out.get(k);
      if (l === undefined) out.set(k, (l = [[], [], []]));
      const w = factor.get(c) ?? 1;
      l[w > 1 ? 0 : w < 1 ? 2 : 1].push(c);
    }
    return out;
  }

  /**
   * What a border cell's land counts for, where it is not 1: more facing a
   * country (ENEMY_BORDER_WEIGHT), less where only a river or a strait
   * makes it a border (BANK_BORDER_WEIGHT).
   */
  private borderFactors(
    b: ReturnType<ArmyField["borderCells"]>,
  ): Map<number, number> {
    const out = new Map<number, number>();
    const wild = new Set(b.wild);
    for (const c of b.bank) if (!wild.has(c)) out.set(c, BANK_BORDER_WEIGHT);
    for (const c of b.enemy) out.set(c, ENEMY_BORDER_WEIGHT);
    return out;
  }

  private landOf(f: PlayerField, cells: number[]): number {
    let n = 0;
    for (const c of cells) n += f.land.get(c) ?? 0;
    return n;
  }

  /** A border's weight: its land, by what it faces (borderFactors). */
  private borderWeight(
    f: PlayerField,
    cells: number[],
    factor: ReadonlyMap<number, number>,
  ): number {
    let w = 0;
    for (const c of cells) w += (f.land.get(c) ?? 0) * (factor.get(c) ?? 1);
    return w;
  }

  /**
   * Sends `lifted` (mass already off the ground) to `groups`, each up to
   * its quota, nearest mass first. What finds no group stays where it was;
   * a group whose mass is already there (a cell away at most) gets it at
   * once, the others by a march (a Spread order).
   */
  private dispatch(
    f: PlayerField,
    groups: number[][],
    quota: number[],
    lifted: Map<number, number>,
  ): void {
    const dists = groups.map((s) => this.distances(f, s));
    const pc: number[] = [];
    const pk: number[] = [];
    const pd: number[] = [];
    for (const c of lifted.keys()) {
      for (let k = 0; k < groups.length; k++) {
        const d = dists[k].get(c);
        if (d === undefined) continue;
        pc.push(c);
        pk.push(k);
        pd.push(d);
      }
    }
    const order = pc.map((_, i) => i);
    order.sort((i, j) => pd[i] - pd[j] || pc[i] - pc[j] || pk[i] - pk[j]);
    const carried = groups.map(() => new Map<number, number>());
    const far = groups.map(() => 0);
    const q = [...quota];
    for (const i of order) {
      const c = pc[i];
      const k = pk[i];
      const left = lifted.get(c)!;
      if (left <= 1e-9 || q[k] <= 1e-9) continue;
      const t = Math.min(left, q[k]);
      lifted.set(c, left - t);
      q[k] -= t;
      carried[k].set(c, (carried[k].get(c) ?? 0) + t);
      far[k] = Math.max(far[k], pd[i]);
    }
    for (const [c, m] of lifted) {
      if (m > 1e-9) this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
    }
    for (let k = 0; k < groups.length; k++) {
      if (carried[k].size === 0) continue;
      const s = groups[k];
      if (far[k] <= 1) {
        // Already there (a small island, a cell away): it settles at once.
        let m = 0;
        for (const v of carried[k].values()) m += v;
        this.spreadOver(f, s, m);
        continue;
      }
      const o = this.newOrder(
        OrderKind.Spread,
        this.cellCentre(s[s.length >> 1]),
        s,
        true,
        carried[k],
      );
      this.setDistances(f, o, dists[k]);
      this.addOrder(f, o);
    }
  }

  /** `m` at rest over `cells`, in proportion to their land. */
  private spreadOver(f: PlayerField, cells: number[], m: number): void {
    let all = 0;
    for (const c of cells) all += f.land.get(c) ?? 0;
    if (!(all > 0)) return;
    for (const c of cells) {
      const l = f.land.get(c) ?? 0;
      if (l > 0) this.setRest(f, c, (f.rest.get(c) ?? 0) + (m * l) / all);
    }
  }

  /**
   * The player's land cut into landmasses (cells joined to a neighbouring
   * cell of its land, as the mass walks): landmass id per cell.
   */
  private components(f: PlayerField): ReadonlyMap<number, number> {
    // The same for as long as the player holds the same cells.
    if (f.landmasses !== null && f.landmassVersion === f.cellVersion) {
      return f.landmasses;
    }
    const comp = new Map<number, number>();
    f.landmasses = comp;
    f.landmassVersion = f.cellVersion;
    const cells = [...f.land.keys()].sort((a, b) => a - b);
    let next = 0;
    const queue: number[] = [];
    for (const c0 of cells) {
      if (comp.has(c0)) continue;
      const k = next++;
      comp.set(c0, k);
      queue.length = 0;
      queue.push(c0);
      for (let qi = 0; qi < queue.length; qi++) {
        const c = queue[qi];
        const cx = this.cellX(c);
        const cy = this.cellY(c);
        for (let i = 0; i < 8; i++) {
          const x = cx + NX[i];
          const y = cy + NY[i];
          if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
          const n = y * this.cw + x;
          if (comp.has(n) || !f.land.has(n)) continue;
          comp.set(n, k);
          queue.push(n);
        }
      }
    }
    return comp;
  }

  /** The own cells each attack under way against `p` is fighting over. */
  private attackFronts(
    p: Player,
    f: PlayerField,
  ): { cells: number[]; troops: number }[] {
    const out: { cells: number[]; troops: number }[] = [];
    for (const a of p.incomingAttacks()) {
      if (!a.isActive() || a.retreating()) continue;
      const troops = a.troops();
      if (!(troops > 0)) continue;
      const cells = new Set<number>();
      for (const t of a.borderTiles()) {
        const c = this.cellOf(t);
        if (f.land.has(c)) cells.add(c);
      }
      if (cells.size === 0) continue;
      out.push({ cells: [...cells].sort((x, y) => x - y), troops });
    }
    return out;
  }

  private setPosture(
    f: PlayerField,
    cells: number[],
    spread: boolean,
    factor: ReadonlyMap<number, number> | null = null,
  ) {
    f.posture = [...cells];
    f.postureSpread = spread;
    f.postureEnemy = new Set<number>();
    f.postureBank = new Set<number>();
    if (factor !== null) {
      for (const c of cells) {
        const w = factor.get(c) ?? 1;
        if (w > 1) f.postureEnemy.add(c);
        else if (w < 1) f.postureBank.add(c);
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
   * Border cells (of one landmass) cut into stretches of about
   * STRETCH_CELLS cells (at most SPREAD_STRETCHES), in turn around their
   * middle.
   */
  private stretches(border: number[]): number[][] {
    let sx = 0;
    let sy = 0;
    for (const c of border) {
      sx += this.cellX(c);
      sy += this.cellY(c);
    }
    const cx = border.length > 0 ? sx / border.length : 0;
    const cy = border.length > 0 ? sy / border.length : 0;
    const angle = new Map<number, number>();
    for (const c of border) {
      angle.set(c, pseudoAngle(this.cellX(c) - cx, this.cellY(c) - cy));
    }
    const sorted = [...border].sort(
      (a, b) => angle.get(a)! - angle.get(b)! || a - b,
    );
    const k = Math.max(
      1,
      Math.min(SPREAD_STRETCHES, Math.round(sorted.length / STRETCH_CELLS)),
    );
    const out: number[][] = [];
    for (let i = 0; i < k; i++) {
      const s = sorted.slice(
        Math.floor((i * sorted.length) / k),
        Math.floor(((i + 1) * sorted.length) / k),
      );
      if (s.length > 0) out.push(s);
    }
    return out;
  }

  /**
   * Reinforcements: `amount` of mass at rest, nearest `front` first, runs
   * there in forced march and joins the attack on `targetSmallID` (the
   * AI's own G before an attack; what a player's click asked for and the
   * front lacked, `keepStationed` then sparing the troops a G put
   * elsewhere). Returns the mass set on the march.
   */
  /** Whether `p` has a column gathering to open an attack on that target. */
  gathering(p: Player, targetSmallID: number): boolean {
    const f = this.players.get(p.smallID());
    return (
      f !== undefined &&
      f.orders.some(
        (o) =>
          o.kind === OrderKind.Reinforce &&
          o.launch &&
          o.targetSmallID === targetSmallID,
      )
    );
  }

  reinforce(
    p: Player,
    front: TileRef,
    targetSmallID: number,
    amount: number,
    launch: boolean,
    keepStationed = false,
  ): number {
    this.ensureLand();
    const f = this.field(p);
    const carried = new Map<number, number>();
    let taken = 0;
    for (const c of this.cellsByDistance(f, front)) {
      if (taken >= amount) break;
      const m = f.rest.get(c)!;
      // A player's click leaves alone what a G stationed elsewhere.
      const free = keepStationed ? m - (f.stay.get(c) ?? 0) : m;
      const t = Math.min(free, amount - taken);
      if (t <= 1e-9) continue;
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
    const o = this.newOrder(OrderKind.Reinforce, front, goals, false, carried);
    o.targetSmallID = targetSmallID;
    o.launch = launch;
    o.speed = FORCED_MARCH;
    this.addOrder(f, o);
    return taken;
  }

  /**
   * A player's attack on a country: the troops a G stationed near its
   * front (within `r` cells) follow it in forced march and join it as they
   * reach the front (with `launch`, the first to arrive opens it). Returns
   * the mass set on the march.
   */
  followAttack(
    p: Player,
    front: TileRef,
    targetSmallID: number,
    r: number,
    launch: boolean,
  ): number {
    this.ensureLand();
    const f = this.field(p);
    const carried = new Map<number, number>();
    let taken = 0;
    this.forCellsAround(this.cellOf(front), r, (c) => {
      const st = f.stay.get(c) ?? 0;
      if (st <= 1e-9) return;
      f.stay.delete(c);
      this.setRest(f, c, (f.rest.get(c) ?? 0) - st);
      carried.set(c, st);
      taken += st;
    });
    if (taken <= 0) return 0;
    const fc = this.cellOf(front);
    const goals: number[] = [];
    this.forCellsAround(fc, 1, (c) => {
      if (f.land.has(c)) goals.push(c);
    });
    if (goals.length === 0) {
      for (const [c, m] of carried) {
        this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
        this.addStay(f, c, m);
      }
      return 0;
    }
    const o = this.newOrder(OrderKind.Reinforce, front, goals, false, carried);
    o.targetSmallID = targetSmallID;
    o.launch = launch;
    o.speed = FORCED_MARCH;
    this.addOrder(f, o);
    return taken;
  }

  /**
   * Border cells of a player: cells holding one of its tiles next to land
   * it does not own. Enemy (non-friendly) borders, wilderness, allies,
   * then coasts.
   */
  /**
   * The stretch of coast nearest `tile` on the landmass of `from` (cells of
   * the army), for a part of the army that must sail to `tile`; null when
   * that landmass has no coast.
   */
  private coastGoalsFrom(
    p: Player,
    f: PlayerField,
    tile: TileRef,
    from: number[],
  ): { cells: number[]; spread: boolean; sea: boolean } | null {
    const mass = this.distances(f, from);
    const coast = this.borderCells(p).coast.filter((c) => mass.has(c));
    if (coast.length === 0) return null;
    const tc = this.cellOf(tile);
    const tx = this.cellX(tc);
    const ty = this.cellY(tc);
    let best = coast[0];
    let bestD = Infinity;
    for (const c of coast) {
      const dx = this.cellX(c) - tx;
      const dy = this.cellY(c) - ty;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && c < best)) {
        bestD = d;
        best = c;
      }
    }
    return {
      cells: coast.filter((c) => this.cheb(c, best) <= BORDER_HALF_WIDTH),
      spread: true,
      sea: true,
    };
  }

  /** Whether cell `c` lies on `p`'s border with land not its own. */
  private isBorderCell(p: Player, c: number): boolean {
    const b = this.borderCells(p);
    return b.enemy.includes(c) || b.wild.includes(c) || b.ally.includes(c);
  }

  /**
   * The cells of `p`'s land on its edge, by what they face: a country
   * (`enemy`), land of no one (`wild`), an ally, the water (`coast`), and,
   * among those, the `bank` of a river or a strait whose other side, at
   * most BANK_REACH tiles away, is neither its own nor an ally's.
   */
  borderCells(p: Player): {
    enemy: number[];
    wild: number[];
    ally: number[];
    coast: number[];
    bank: number[];
  } {
    const enemy = new Set<number>();
    const wild = new Set<number>();
    const ally = new Set<number>();
    const coast = new Set<number>();
    const bank = new Set<number>();
    const me = p.smallID();
    const map = this.mg.map();
    const nb: TileRef[] = [0, 0, 0, 0];
    // A border faces few neighbours: each is looked up once.
    const friendly = new Map<number, boolean>();
    const isFriend = (o: number): boolean => {
      let friend = friendly.get(o);
      if (friend === undefined) {
        const other = this.mg.playerBySmallID(o);
        friend = other.isPlayer() && p.isFriendly(other as Player);
        friendly.set(o, friend);
      }
      return friend;
    };
    p.borderTiles().forEach((t) => {
      const n = map.neighbors4(t, nb);
      const c = this.cellOf(t);
      for (let i = 0; i < n; i++) {
        const u = nb[i];
        if (map.isWater(u)) {
          coast.add(c);
          // One tile of the cell facing another bank is enough.
          if (bank.has(c)) continue;
          const across = this.acrossWater(t, u, me);
          if (across === 0 || (across > 0 && !isFriend(across))) bank.add(c);
          continue;
        }
        const o = map.ownerID(u);
        if (o === me || map.isImpassable(u)) continue;
        if (o === 0) {
          wild.add(c);
          continue;
        }
        if (isFriend(o)) ally.add(c);
        else enemy.add(c);
      }
    });
    const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);
    return {
      enemy: sorted(enemy),
      wild: sorted(wild),
      ally: sorted(ally),
      coast: sorted(coast),
      bank: sorted(bank),
    };
  }

  /**
   * Whose land lies straight across the water from own tile `t`, looking
   * over its water neighbour `u`, within BANK_REACH tiles of water: that
   * owner's smallID, 0 for land of no one, -1 when there is none (open
   * water, ice, or our own other bank).
   */
  private acrossWater(t: TileRef, u: TileRef, me: number): number {
    const map = this.mg.map();
    const dx = map.x(u) - map.x(t);
    const dy = map.y(u) - map.y(t);
    let x = map.x(u);
    let y = map.y(u);
    for (let i = 0; i < BANK_REACH; i++) {
      x += dx;
      y += dy;
      if (!map.isValidCoord(x, y)) return -1;
      const r = map.ref(x, y);
      if (map.isWater(r)) continue;
      if (map.isImpassable(r)) return -1;
      const o = map.ownerID(r);
      return o === me ? -1 : o;
    }
    return -1;
  }

  private spreadGoals(p: Player, f: PlayerField): number[] {
    return this.spreadGoalsOf(f, this.borderCells(p));
  }

  private spreadGoalsOf(
    f: PlayerField,
    b: ReturnType<ArmyField["borderCells"]>,
  ): number[] {
    const land = [...new Set([...b.enemy, ...b.wild, ...b.bank])]
      .filter((c) => f.land.has(c))
      .sort((x, y) => x - y);
    if (land.length > 0) return land;
    const ally = b.ally.filter((c) => f.land.has(c));
    if (ally.length > 0) return ally;
    return b.coast.filter((c) => f.land.has(c));
  }

  /**
   * Where G at `tile` sends the army: that cell of own land; the stretch of
   * border nearest it when it lies near a border or beyond one; on the sea,
   * or beyond the sea, the stretch of own coast nearest it. Null when the
   * player holds no land at all.
   */
  private moveGoals(
    p: Player,
    f: PlayerField,
    tile: TileRef,
  ): { cells: number[]; spread: boolean; sea?: boolean } | null {
    const tc = this.cellOf(tile);
    const mine = this.mg.owner(tile) === p;
    const b = this.borderCells(p);
    // (A river bank is no border here: G on it posts the troops there.)
    let borders = [...new Set([...b.enemy, ...b.wild])];
    if (borders.length === 0) borders = b.ally;
    borders = borders.filter((c) => f.land.has(c)).sort((x, y) => x - y);
    const coast = b.coast.filter((c) => f.land.has(c));
    const tx = this.cellX(tc);
    const ty = this.cellY(tc);
    const nearestOf = (cells: number[]): number | null => {
      let best: number | null = null;
      let bestD = Infinity;
      for (const c of cells) {
        const dx = this.cellX(c) - tx;
        const dy = this.cellY(c) - ty;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      return best;
    };
    const stretch = (cells: number[], at: number) =>
      cells.filter((c) => this.cheb(c, at) <= BORDER_HALF_WIDTH);
    if (!this.mg.map().isLand(tile)) {
      // The sea: the army gathers on the coast nearest the spot.
      const c = nearestOf(coast);
      if (c === null) return null;
      return { cells: stretch(coast, c), spread: true };
    }
    const nearest = nearestOf(borders);
    const nearBorder =
      nearest !== null && this.cheb(nearest, tc) <= BORDER_SNAP;
    if (mine && !nearBorder) {
      if (!f.land.has(tc)) return null;
      return { cells: [tc], spread: false };
    }
    if (!mine) {
      // Beyond the sea rather than over a land border: no land way to our
      // land nearby, and our coast is about as near as our border (deep
      // inside a far country, the army still goes to the border).
      const c = nearestOf(coast);
      if (
        c !== null &&
        (nearest === null ||
          this.cheb(c, tc) <= this.cheb(nearest, tc) + BORDER_SNAP) &&
        !this.landLinked(p, tile, LAND_LINK_STEPS)
      ) {
        return { cells: stretch(coast, c), spread: true, sea: true };
      }
    }
    if (nearest === null) {
      if (!mine) {
        const n = this.nearestOwnCell(f, tc, 12);
        return n === null ? null : { cells: [n], spread: false };
      }
      return { cells: [tc], spread: false };
    }
    return { cells: stretch(borders, nearest), spread: true };
  }

  /** Whether `p` holds land within `steps` steps over land from `tile`. */
  private landLinked(p: Player, tile: TileRef, steps: number): boolean {
    const map = this.mg.map();
    const id = p.smallID();
    const seen = new Set<TileRef>([tile]);
    const buf: TileRef[] = [0, 0, 0, 0];
    let layer: TileRef[] = [tile];
    for (let d = 0; d < steps && layer.length > 0; d++) {
      const next: TileRef[] = [];
      for (const t of layer) {
        const k = map.neighbors4(t, buf);
        for (let i = 0; i < k; i++) {
          const n = buf[i];
          if (seen.has(n) || !map.isLand(n)) continue;
          if (map.ownerID(n) === id) return true;
          seen.add(n);
          next.push(n);
        }
      }
      layer = next;
    }
    return false;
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
          f.stay.clear();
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
      const every =
        p.type() === PlayerType.Human
          ? GUARD_EVERY_HUMAN
          : p.type() === PlayerType.Nation
            ? GUARD_EVERY
            : 0;
      if (every > 0 && (this.stepCount + p.smallID()) % every === 0) {
        this.guard(p, pf);
      }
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
      f.stay.delete(c);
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
      const aim = this.cellOf(o.target);
      // The block moves: each cell's whole mass walks into one next cell
      // once it has crossed its own. Built anew, so a cell that leaves and
      // one that arrives never mix up.
      const carried = new Map<number, number>();
      const prog = new Map<number, number>();
      const put = (c: number, m: number, q: number) => {
        const had = carried.get(c) ?? 0;
        const all = had + m;
        // Mass that merges walks on at its mass-weighted progress.
        prog.set(c, all > 0 ? ((prog.get(c) ?? 0) * had + q * m) / all : 0);
        carried.set(c, all);
      };
      let arrived = 0;
      const arrivedAt: number[] = [];
      let landedAt = -1;
      for (const [c, m] of o.carried) {
        const d = dist.get(c);
        if (d === undefined) {
          // Cut off from the goal: it stops here.
          this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
          continue;
        }
        if (d === 0 && o.hold) {
          // G still held: the block waits under the cursor.
          put(c, m, 0);
          continue;
        }
        if (d === 0) {
          if (o.kind === OrderKind.Reinforce) {
            // Gathered, then handed over once per step (see joinAttack).
            this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
            arrived += m;
            arrivedAt.push(c);
            continue;
          }
          this.arrive(p, f, o, c, m);
          if (o.embark >= 0) {
            o.landed += m;
            landedAt = c;
          }
          continue;
        }
        if (m < 1) {
          this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
          continue;
        }
        const n = this.nextCell(c, d, dist, aim);
        if (n < 0) {
          put(c, m, o.prog.get(c) ?? 0);
          continue;
        }
        const centre = this.cellCentre(n);
        let speed = o.speed / fieldMarchCost(map, centre, polar);
        if (events.length > 0) {
          speed *= worldEventArmySpeed(map, events, centre, tick);
        }
        const q = (o.prog.get(c) ?? 0) + Math.min(1, MARCH_CELLS * speed);
        if (q >= 1) put(n, m, q - 1);
        else put(c, m, q);
      }
      o.carried = carried;
      o.prog = prog;
      // Where each cell walks next, for the client's smooth motion.
      o.next.clear();
      for (const c of carried.keys()) {
        const d = dist.get(c);
        if (d === undefined || d === 0) continue;
        const n = this.nextCell(c, d, dist, aim);
        if (n >= 0) o.next.set(c, n);
      }
      if (o.kind === OrderKind.Reinforce) {
        this.handOver(p, f, o, arrived, arrivedAt);
      } else if (arrived > 0 && !this.joinAttack(p, f, o, arrived, arrivedAt)) {
        // The front is gone: the rest of the column stops where it is.
        this.stop(f, o);
      }
      if (o.carried.size === 0) {
        done.push(o);
        // Gathered on the coast: the army sails on to the land beyond.
        if (o.embark >= 0 && o.landed >= 1 && this.onEmbark !== null) {
          const at = landedAt >= 0 ? landedAt : (o.goals[0] ?? -1);
          this.onEmbark(
            p,
            o.embark,
            o.landed,
            at >= 0 ? this.cellCentre(at) : o.embark,
          );
        }
      }
    }
    if (done.length > 0) f.orders = f.orders.filter((o) => !done.includes(o));
    // Every order's distances now cover the cells gained so far.
    f.gained.length = 0;
  }

  /**
   * The neighbour one step nearer the goals (`dist` one less) that lies
   * nearest `aim`, so the army walks straight; -1 if none.
   */
  private nextCell(
    c: number,
    d: number,
    dist: Map<number, number>,
    aim: number,
  ): number {
    const cx = this.cellX(c);
    const cy = this.cellY(c);
    const ax = this.cellX(aim);
    const ay = this.cellY(aim);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < 8; i++) {
      const x = cx + NX[i];
      const y = cy + NY[i];
      if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
      const n = y * this.cw + x;
      if (dist.get(n) !== d - 1) continue;
      const e = (x - ax) * (x - ax) + (y - ay) * (y - ay);
      if (e < bestD) {
        bestD = e;
        best = n;
      }
    }
    return best;
  }

  /** New goals for an order whose goals were all lost. */
  private regoal(p: Player, f: PlayerField, o: FieldOrder): void {
    if (o.kind === OrderKind.Spread || o.kind === OrderKind.Line) {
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
  /**
   * Reinforcements that reached the front this step. An AI's column that
   * is to open the attack gathers first (`landed` counts what stands at
   * the front) and strikes once most of it is there, in one blow: opening
   * with the first arrivals only nibbled 50 tiles at a time, and the
   * attack died before the rest came. Otherwise they join (or open) the
   * attack at once.
   */
  private handOver(
    p: Player,
    f: PlayerField,
    o: FieldOrder,
    arrived: number,
    at: number[],
  ): void {
    // Nothing new at the front (and nothing gathered left to send).
    if (arrived <= 0 && !(o.carried.size === 0 && o.landed >= 1)) return;
    const gather =
      o.launch &&
      p.type() !== PlayerType.Human &&
      this.findAttack(p, o) === null;
    if (!gather) {
      if (arrived > 0 && !this.joinAttack(p, f, o, arrived, at)) {
        // The front is gone: the rest of the column stops where it is.
        this.stop(f, o);
      }
      return;
    }
    o.landed += arrived;
    if (o.landed < 1) return;
    let left = 0;
    for (const v of o.carried.values()) left += v;
    if (left > o.landed * GATHER_LEFT) return;
    const amount = o.landed;
    o.landed = 0;
    // Most of the column stands at the front: it opens the attack with
    // all of it (the attack takes the troops nearest the front).
    if (!this.joinAttack(p, f, o, amount, at)) this.stop(f, o);
  }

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
      // H: over its stretch, in proportion to each cell's land.
      this.spreadOver(f, o.goals, m);
      return;
    }
    if (o.kind === OrderKind.Line) {
      // The guard's walkers settle where they reach the border: the guard
      // evens them out along the stretch.
      this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      return;
    }
    // A G's troops stay where it put them: the guard leaves them alone.
    const stay = o.kind === OrderKind.Move;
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
        const v = (m * w[i]) / total;
        this.setRest(f, g, (f.rest.get(g) ?? 0) + v);
        if (stay) this.addStay(f, g, v);
      }
      return;
    }
    this.blob(f, c, m, 1, stay);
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

  /**
   * Set by ArmyFieldExecution: boats take `troops` (the army just gathered
   * on the coast) to `tile` beyond the sea.
   */
  onEmbark:
    | ((p: Player, tile: TileRef, troops: number, from: TileRef) => void)
    | null = null;

  /** Reinforcements on their way to an attack on `targetSmallID` stop. */
  cancelReinforcements(p: Player, targetSmallID: number): void {
    const f = this.field(p);
    for (const o of f.orders) {
      if (o.kind !== OrderKind.Reinforce || o.targetSmallID !== targetSmallID)
        continue;
      this.stop(f, o);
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
   * Makes the field add up to the player's troops: new troops join the
   * posture (evenly on the border, or where the last G sent the army);
   * missing ones leave every cell in proportion.
   */
  private settle(p: Player, f: PlayerField): void {
    const delta = p.troops() - f.total();
    if (Math.abs(delta) < 1e-6) return;
    if (delta > 0) {
      const cells = this.postureCells(p, f);
      if (cells.length === 0) {
        // No border at all: anywhere it holds land.
        let first = -1;
        for (const c of f.land.keys()) if (first < 0 || c < first) first = c;
        if (first < 0) return;
        this.setRest(f, first, (f.rest.get(first) ?? 0) + delta);
        return;
      }
      if (!f.postureSpread && cells.length === 1) {
        this.blob(f, cells[0], delta, 1);
        return;
      }
      // In proportion to each cell's land (a cell that is mostly sea, a
      // small island or a cape, gets what its land calls for), borders
      // with countries counting more: the line the guard keeps.
      let all = 0;
      const w = (c: number) =>
        (f.land.get(c) ?? 0) *
        (f.postureEnemy.has(c)
          ? ENEMY_BORDER_WEIGHT
          : f.postureBank.has(c)
            ? BANK_BORDER_WEIGHT
            : 1);
      for (const c of cells) all += w(c);
      if (!(all > 0)) return;
      for (const c of cells) {
        const v = w(c);
        if (v > 0) this.setRest(f, c, (f.rest.get(c) ?? 0) + (delta * v) / all);
      }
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

  /**
   * The own cells new troops go to. A spread posture looks at the border
   * again every POSTURE_REFRESH steps (and when none of its cells is left);
   * a G posture whose cells were all lost falls back to the border.
   */
  private postureCells(p: Player, f: PlayerField): number[] {
    let cells = f.posture.filter((c) => f.land.has(c));
    if (!f.postureSpread && cells.length > 0) return cells;
    // The guard keeps its players' posture on their border as it looks.
    const guarded =
      p.type() === PlayerType.Human || p.type() === PlayerType.Nation;
    if (
      !f.postureSpread ||
      cells.length === 0 ||
      (!guarded && this.stepCount % POSTURE_REFRESH === 0)
    ) {
      const b = this.borderCells(p);
      this.setPosture(f, this.spreadGoalsOf(f, b), true, this.borderFactors(b));
      cells = f.posture;
    }
    return cells;
  }

  // ---- for the client -----------------------------------------------

  /**
   * The darkness (0..255) of every (owner, cell) that changed since the
   * last call: the owner's mass there (with its attacks spread along their
   * fronts) per tile of its land, against DARKEST_DENSITY times the
   * average of the army it has now.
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
          for (const [c, v] of o.carried) {
            // Marching mass shows part-way into the cell it walks into,
            // so the client sees it glide instead of hop.
            const n = o.next.get(c);
            const q =
              n !== undefined && f.land.has(n) ? (o.prog.get(c) ?? 0) : 0;
            mass.set(c, (mass.get(c) ?? 0) + v * (1 - q));
            if (q > 0) mass.set(n!, (mass.get(n!) ?? 0) + v * q);
          }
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
        // Against the army it has NOW (not its ceiling), so where the mass
        // stands always reads dark; a nearly empty country stays light
        // (ARMY_FLOOR). Stepped by 5 % so a growing army doesn't resend
        // every cell each step.
        const max = this.mg.config().maxTroops(p);
        const share = Math.max(p.troops(), ARMY_FLOOR * max) / Math.max(1, max);
        const army = Math.min(1, Math.ceil(share * 20) / 20) * max;
        const full = (army / Math.max(1, p.numTilesOwned())) * DARKEST_DENSITY;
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

  /**
   * The armies humans have on the march after a G, for the client's
   * arrows: [ownerSmallID, targetTile, troops, centreX, centreY, etaTicks,
   * reach, orderId, held] per order, flat. The centre is the marching
   * mass's, in tiles; the time left is the mean march left on plains; the
   * id lets the client follow one army from update to update.
   */
  armies(): number[] {
    const out: number[] = [];
    const map = this.mg.map();
    const polar = this.mg.config().polarClimate();
    for (const p of this.mg.allPlayers()) {
      if (p.type() !== PlayerType.Human) continue;
      const f = this.players.get(p.smallID());
      if (f === undefined) continue;
      for (const o of f.orders) {
        if (o.kind !== OrderKind.Move || o.dist === null) continue;
        let m = 0;
        let sx = 0;
        let sy = 0;
        let left = 0;
        for (const [c, v] of o.carried) {
          m += v;
          sx += (this.cellX(c) * CELL + CELL / 2) * v;
          sy += (this.cellY(c) * CELL + CELL / 2) * v;
          left +=
            ((o.dist.get(c) ?? 0) - (o.prog.get(c) ?? 0)) *
            v *
            fieldMarchCost(map, this.cellCentre(c), polar);
        }
        if (m < 1) continue;
        const steps = Math.max(0, left / m) / MARCH_CELLS;
        const mx = sx / m;
        const my = sy / m;
        // How far the block reaches from its centre (tiles).
        let reach = CELL / 2;
        for (const c of o.carried.keys()) {
          const dx = this.cellX(c) * CELL + CELL / 2 - mx;
          const dy = this.cellY(c) * CELL + CELL / 2 - my;
          reach = Math.max(
            reach,
            Math.abs(dx) + CELL / 2,
            Math.abs(dy) + CELL / 2,
          );
        }
        out.push(
          p.smallID(),
          o.target,
          Math.round(m),
          Math.round(mx),
          Math.round(my),
          Math.ceil(steps * FIELD_STEP),
          Math.round(reach),
          o.id,
          o.hold ? 1 : 0,
        );
      }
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
      if (
        f.rest.size === 0 &&
        f.orders.length === 0 &&
        f.posture.length === 0 &&
        f.postureSpread
      ) {
        continue;
      }
      players.push({
        id: f.smallID,
        restCells: [...f.rest.keys()],
        restMass: [...f.rest.values()],
        ...(f.stay.size > 0
          ? { stayCells: [...f.stay.keys()], stayMass: [...f.stay.values()] }
          : {}),
        posture: [...f.posture],
        postureSpread: f.postureSpread,
        ...(f.postureEnemy.size > 0
          ? { postureEnemy: [...f.postureEnemy] }
          : {}),
        ...(f.postureBank.size > 0 ? { postureBank: [...f.postureBank] } : {}),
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
          prog: [...o.carried.keys()].map((c) => o.prog.get(c) ?? 0),
          ...(o.embark >= 0 ? { embark: o.embark } : {}),
          // Boats: mass on the coast; AI columns: mass gathered at the front.
          ...(o.landed !== 0 ? { landed: o.landed } : {}),
          ...(o.hold ? { hold: true } : {}),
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
      const sc = ps.stayCells ?? [];
      for (let i = 0; i < sc.length; i++) {
        f.stay.set(sc[i], ps.stayMass?.[i] ?? 0);
      }
      f.posture = [...(ps.posture ?? [])];
      f.postureSpread = ps.postureSpread ?? true;
      f.postureEnemy = new Set(ps.postureEnemy ?? []);
      f.postureBank = new Set(ps.postureBank ?? []);
      for (const os of ps.orders) {
        const carried = new Map<number, number>();
        const prog = new Map<number, number>();
        for (let i = 0; i < os.cells.length; i++) {
          carried.set(os.cells[i], os.mass[i]);
          const q = os.prog?.[i] ?? 0;
          if (q > 0) prog.set(os.cells[i], q);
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
          prog,
          embark: os.embark ?? -1,
          landed: os.landed ?? 0,
          hold: os.hold ?? false,
          next: new Map(),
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
    stayCells?: number[];
    stayMass?: number[];
    posture?: number[];
    postureSpread?: boolean;
    postureEnemy?: number[];
    postureBank?: number[];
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
      prog?: number[];
      embark?: number;
      landed?: number;
      hold?: boolean;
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
  stay = false,
): void {
  if (!(amount > 0)) return;
  p.addTroops(amount);
  const field = armyField(mg);
  if (field !== null && tile !== null) field.deposit(p, tile, amount, stay);
}

/**
 * An angle-like number in [0, 4) that grows anticlockwise with the
 * direction (dx, dy), from plain arithmetic (no trigonometry, so it is the
 * same on every machine).
 */
function pseudoAngle(dx: number, dy: number): number {
  const s = Math.abs(dx) + Math.abs(dy);
  if (s === 0) return 0;
  const p = dy / s;
  if (dx < 0) return 2 - p;
  return dy < 0 ? 4 + p : p;
}
