import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import {
  SHADE_WINDOW_TILES,
  shadeOf,
} from "@sovnation/engine-lib/game/ArmyShade";
import {
  BOAT_WAIT,
  GUARD_SECONDS,
  GUARD_SHARE,
  MARCH_SPEED,
} from "@sovnation/engine-lib/game/Balance";
import { fieldMarchCost } from "@sovnation/engine-lib/game/Climate";
import type { Season } from "@sovnation/engine-lib/game/Seasons";
import { worldEventArmySpeed } from "@sovnation/engine-lib/game/WorldEvents";
import { ArmyBorders, type BorderCells } from "./ArmyBorders";
import {
  CELL,
  CELL_BITS,
  CellDistances,
  CellLandmasses,
  CellMap,
  HeldCells,
} from "./ArmyCells";
import { ArmyColumns, type Column, type ColumnSave } from "./ArmyColumns";
import {
  ArmyPerils,
  NO_THREAT,
  type PerilsSave,
  type Threat,
} from "./ArmyPerils";
import { ArmyPull, type PullState, sum } from "./ArmyPull";
import { bridges } from "./Bridges";
import type { Game, Player } from "./Game";
import { iceDecks } from "./IceDecks";
import { WINDOW as PLACE_REACH, placeWeight } from "./PlaceForecast";
import { worldEvents } from "./WorldEventState";

export interface Landmasses {
  of(tile: TileRef): number | undefined;
  troops: ReadonlyMap<number, number>;
}

export { BANK_REACH } from "./ArmyBorders";
export { CELL } from "./ArmyCells";

/**
 * SovNation "living army": where a country's troops stand.
 *
 * The map is cut into CELL×CELL cells. In every cell where a player owns
 * land it keeps an amount of troops: the GUARD, the mass at rest, which stays
 * and defends, and the mass on the march, carried by an order (G, H "spread
 * on the borders"). The two always add up to the player's troops
 * (Player.troops()): every few ticks (FIELD_STEP) any difference is settled.
 * New troops join the player's POSTURE, set by its last order: spread evenly
 * on its borders (H, and at the start), or where it last sent the army (G).
 * Missing ones are taken from everywhere in proportion. The soldiers of an
 * attack stand in cells too, in its COLUMN (ArmyColumns): they are the
 * attack's, not the country's. Those in a boat are out of the field.
 *
 * All the mass of a cell walks on together, MARCH_CELLS cells a step on
 * plains, whoever sent it.
 *
 * The client draws the field as a darker shade of the owner's colour.
 */
/** Ticks between two steps of the field (movement, regrowth, losses). */
export const FIELD_STEP = 5;
/** Cells anyone on the march covers per step on plains (MARCH_SPEED). */
export const MARCH_CELLS = (MARCH_SPEED * FIELD_STEP) / 10 / CELL;
/** Trapped with their land, the player is told from this share of the army. */
const LOST_SHARE = 0.01;
/** A step to a cell in a slant is that much longer. */
const SLANT = 1.41;
/** Cells (Chebyshev) around a tile that count as the army there. */
export const LOCAL_RADIUS = 3;
/** Cells around a tile whose mass defends it. */
export const DEFENSE_RADIUS = 2;
const DEFENSE_CELLS = (2 * DEFENSE_RADIUS + 1) ** 2;
/**
 * Undefended land still resists like this share of the country average: a
 * militia levied from the whole country (its losses are paid by all the
 * troops, see AttackExecution). At a tenth, a handful of troops landing
 * behind the lines took half a country that held five times as many.
 */
export const MILITIA_SHARE = 0.45;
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
/** At most this many orders per player; the oldest stops where it is. */
export const MAX_ORDERS = 32;
/** H cuts the border into at most this many stretches, each fed its share. */
export const SPREAD_STRETCHES = 12;
/** Border cells per stretch of H, roughly. */
export const STRETCH_CELLS = 8;
/** H: a cell on a border with a country weighs this much more than wilderness. */
export const ENEMY_BORDER_WEIGHT = 2;
/**
 * A cell that is a border only across such water weighs this much of a
 * wilderness border: nobody walks over it, a thin line is enough, and the
 * troops stay where the land is open.
 */
export const BANK_BORDER_WEIGHT = 0.5;
/**
 * The guard, and H, meet each attack with this many troops for each one of
 * theirs: enough to throw them back, not only to hold (Contact.ts, EDGE)…
 */
export const DEFEND_MATCH = 1.75;
/** …but with no more than this share of the troops that can walk there. */
export const DEFEND_MAX_SHARE = 0.6;
/** The guard looks at its border and the attacks every this many steps. */
export const GUARD_EVERY = (GUARD_SECONDS * 10) / FIELD_STEP;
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
/** Of a stretch's troops out of place, those who set off at each look. */
export const LEVEL_RATE = 0.5;
/** The walkers head for the stretches short of this share of their due. */
export const LEVEL_GOAL_MIN = 0.03;
/** How far along the border (cells) they look for room, where none is left. */
const ALONG_CELLS = 6;
/** So few more than a cell's due stay there with the others. */
const STAY_SHARE = 0.05;
/** Steps between two looks at the border a spread posture feeds. */
export const POSTURE_REFRESH = 10;
export enum OrderKind {
  Move = 0,
  Spread = 1,
  // 2 was an attack's reinforcements, in saves of launch 1.
  /**
   * The guard's: the troops out of place walk to the nearest cells of
   * border short of their due.
   */
  Line = 3,
  /** The troops G absorbed: held under the cursor, or just let go. */
  Pull = 4,
}

/** Cells around the shore a boat leaves from where one is there for it. */
export const BOARD_REACH = 1;
/** Cells apart at most, two landings are the same one. */
const SAME_LANDING = 3;
/** With less than this share of those asked for near enough, no boat leaves. */
const CALL_LEAST = 0.05;
/** A boat about to leave takes nobody more: ticks. */
const BOAT_JOIN = 50;

const restOf = (f: PlayerField, c: number): number => f.rest.get(c) ?? 0;

/** Soldiers on the way somewhere. */
export interface Walkers {
  /** How many, by the cell they are in. */
  carried: Map<number, number>;
  /** How far (0..1) those of each cell are into the next one. */
  prog: Map<number, number>;
  /** Not stored: the cell those of each cell walk into next. */
  next: Map<number, number>;
}

/** A boat about to leave. */
export interface BoatWait {
  /** The shore it leaves from. */
  coast: TileRef;
  /** The shore it lands on. */
  to: TileRef;
  /** The field step at which it leaves with those who are there. */
  by: number;
}

export interface FieldOrder extends Walkers {
  id: number;
  kind: OrderKind;
  /**
   * Move: the target tile. Spread: the middle of its stretch of border. The
   * mass walks toward it.
   */
  target: TileRef;
  /** Destination cells. */
  goals: number[];
  /**
   * Spread, Line: how many each goal still waits for. Those who come to one
   * that is full walk on along the goals to the next that is not. Null: they
   * settle at the first goal they get to.
   */
  due: Map<number, number> | null;
  /** Whether goals are a border stretch (mass spreads over them). */
  spreadGoals: boolean;
  /**
   * Move beyond the sea: the land tile the army sails to once it has
   * gathered on the coast (-1: none). `landed` is the mass arrived so far.
   */
  embark: TileRef;
  landed: number;
  /** An order to a boat: it waits on the coast for them, not for ever. */
  boat: BoatWait | null;
  /** Pull: how the charge stands (null for every other order). */
  pull: PullState | null;
  // Not stored: recomputed on demand.
  dist: CellDistances | null;
  distStep: number;
  distVersion: number;
  /** PlayerField.lossVersion when dist was last built from scratch. */
  distLoss: number;
}

/** Where land just lost to an attack that is over can still be taken back. */
export interface LostGround {
  /** The attack. */
  id: string;
  /** Whose it was, by small id. */
  by: number;
  /** Tiles of its victim that touch that land, one per place at least. */
  tiles: TileRef[];
}

export class PlayerField {
  /** Owned land tiles per cell. */
  readonly land: CellMap;
  /** Not stored: the same cells as a grid, for the searches. */
  held = new HeldCells();
  /** Mass at rest per cell. */
  readonly rest: CellMap;
  /**
   * Of the mass at rest, what a G stationed there (never more than the
   * rest of the cell): the guard leaves it alone. H frees it all.
   */
  readonly stay: CellMap;
  /**
   * The posts such soldiers left because nobody stays there for now
   * (ArmyPerils): where they wait meanwhile, and how many.
   */
  posts = new Map<number, { at: number; soldiers: number }>();
  orders: FieldOrder[] = [];
  /** The soldiers of its attacks. Not part of total(). */
  columns: Column[] = [];
  /** What it lost to attacks now over, and the guard goes and takes back. */
  lost: LostGround[] = [];
  /**
   * What the player's troops, whole soldiers, are short of (or have beyond)
   * the sum of the cells: less than one.
   */
  owed = 0;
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
  landmasses: CellLandmasses | null = null;
  landmassVersion = -1;
  /** Not stored: whether some of its soldiers may be where it holds no land. */
  astray = true;
  /** Not stored: an order set some of its soldiers off, or stopped them, or a
   *  bomb killed some, since the client was last told of them. */
  stirred = false;
  /** Not stored: its cells in peril (ArmyPerils.threat). */
  threat: Threat = NO_THREAT;

  /** @param across how many cells wide the map is */
  constructor(
    readonly smallID: number,
    across: number,
  ) {
    this.land = new CellMap(across);
    this.rest = new CellMap(across);
    this.stay = new CellMap(across);
  }

  total(): number {
    let s = 0;
    this.rest.forEach((v) => (s += v));
    for (const o of this.orders) for (const v of o.carried.values()) s += v;
    return s;
  }

  marching(): number {
    let s = 0;
    for (const o of this.orders) for (const v of o.carried.values()) s += v;
    return s;
  }
}

/** The border an army lines. */
interface Line {
  readonly cells: readonly number[];
  /**
   * What a cell's land counts for, where it is not 1: more facing a country
   * (ENEMY_BORDER_WEIGHT), less where only a river or a strait makes it a
   * border (BANK_BORDER_WEIGHT).
   */
  readonly factor: ReadonlyMap<number, number>;
}

function spreadGoalsOf(f: PlayerField, b: BorderCells): number[] {
  const land = [...new Set([...b.enemy, ...b.wild, ...b.bank])]
    .filter((c) => f.land.has(c))
    .sort((x, y) => x - y);
  if (land.length > 0) return land;
  const ally = b.ally.filter((c) => f.land.has(c));
  if (ally.length > 0) return ally;
  return b.coast.filter((c) => f.land.has(c));
}

function borderFactors(b: BorderCells): Map<number, number> {
  const out = new Map<number, number>();
  const wild = new Set(b.wild);
  for (const c of b.bank) if (!wild.has(c)) out.set(c, BANK_BORDER_WEIGHT);
  for (const c of b.enemy) out.set(c, ENEMY_BORDER_WEIGHT);
  return out;
}

/** The kind of an order of older saves: soldiers sent after an attack. */
const OLD_REINFORCEMENTS = 2;

/** One step's changes for the client: darkness 0..255 per (owner, cell). */
export interface FieldDelta {
  owners: number[];
  cells: number[];
  values: number[];
}

/** Soldiers whose goal is full: where they are, how many, and whether they
 *  were there a step ago. */
type Leftover = [cell: number, soldiers: number, waited: boolean];

function tell(out: FieldDelta, owner: number, cell: number, v: number): void {
  out.owners.push(owner);
  out.cells.push(cell);
  out.values.push(v);
}

const store = new WeakMap<Game, ArmyField>();

/** The game's army field, or null when the game runs without one. */
export function armyField(mg: Game): ArmyField | null {
  return store.get(mg) ?? null;
}

/** The cells within DEFENSE_RADIUS of one, the nearest first, then in order. */
const WINDOW: [dx: number, dy: number][] = [];
for (let dy = -DEFENSE_RADIUS; dy <= DEFENSE_RADIUS; dy++) {
  for (let dx = -DEFENSE_RADIUS; dx <= DEFENSE_RADIUS; dx++) {
    WINDOW.push([dx, dy]);
  }
}
WINDOW.sort(
  ([ax, ay], [bx, by]) =>
    ax * ax + ay * ay - (bx * bx + by * by) || ay - by || ax - bx,
);

/** Farther than any cell of the map, squared. */
const FAR = 1e9;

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
  private sent = new Map<number, CellMap>();
  /** Local defence cache: (smallID * cells + cell) → per-tile density. */
  /** Used by deltaOf alone, kept from one player to the next. */
  private readonly fronts: CellMap;
  private readonly shown: CellMap;
  /** How many countries have land in each cell. */
  private readonly holders: Uint8Array;
  private defenseCache = new Map<number, number>();
  /** Scratch of measureDensity(). */
  private readonly passing: Map<number, number>[] = [];
  private defenseTick = -1;
  /** By cell: the country first asked about this tick, and its density. */
  private readonly densityTick: Int32Array;
  private readonly densityOf: Uint16Array;
  private readonly density: Float64Array;
  /** What each army's border faces. */
  private readonly borders: ArmyBorders;
  /** What the guards make of it, as long as it stays the same. */
  private readonly lines = new WeakMap<BorderCells, Line>();
  /** marchCostTo's answers (0: not asked yet), for a season and a terrain. */
  private readonly costs: Float64Array;
  private costSeason: Season | null = null;
  private costTerrain = -1;
  /** The troops G holds under the cursor, or has just let go. */
  readonly pull: ArmyPull;
  /** The soldiers of the attacks. */
  readonly columns: ArmyColumns;
  /** Where nobody stays, or walks: floods, fires, storms, bombs. */
  readonly perils: ArmyPerils;
  /** Not stored: a bomb has killed some of them during this tick. */
  struck = false;

  constructor(private mg: Game) {
    this.cw = Math.ceil(mg.width() / CELL);
    this.ch = Math.ceil(mg.height() / CELL);
    this.fronts = new CellMap(this.cw);
    this.shown = new CellMap(this.cw);
    this.holders = new Uint8Array(this.cw * this.ch);
    this.densityTick = new Int32Array(this.cw * this.ch).fill(-1);
    this.densityOf = new Uint16Array(this.cw * this.ch);
    this.density = new Float64Array(this.cw * this.ch);
    this.costs = new Float64Array(this.cw * this.ch);
    this.borders = new ArmyBorders(mg, this.cw, this.ch);
    this.pull = new ArmyPull(mg, this);
    this.columns = new ArmyColumns(mg, this);
    this.perils = new ArmyPerils(mg, this);
    store.set(mg, this);
    mg.setTileOwnerListener((tile, prev, next) =>
      this.onOwnerChange(tile, prev, next),
    );
  }

  cellOf(tile: TileRef): number {
    return (
      (this.mg.y(tile) >> CELL_BITS) * this.cw + (this.mg.x(tile) >> CELL_BITS)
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

  cheb(a: number, b: number): number {
    return Math.max(
      Math.abs(this.cellX(a) - this.cellX(b)),
      Math.abs(this.cellY(a) - this.cellY(b)),
    );
  }

  field(p: Player): PlayerField {
    let f = this.players.get(p.smallID());
    if (f === undefined) {
      f = new PlayerField(p.smallID(), this.cw);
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
    const add = (weight: number, cells: Iterable<[number, number]>) => {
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
      for (const col of f.columns) {
        add(f.smallID * 31 + col.id, col.carried);
        add(f.smallID * 37 + col.id, col.arrived);
      }
    }
    return hash;
  }

  // ---- land ----------------------------------------------------------

  private onOwnerChange(tile: TileRef, prev: number, next: number): void {
    this.borders.stir(tile);
    if (!this.landBuilt) return;
    const cell = this.cellOf(tile);
    if (prev !== 0) this.loseLand(prev, cell);
    if (next !== 0) this.gainLand(next, cell);
  }

  private loseLand(owner: number, cell: number): void {
    const f = this.players.get(owner);
    if (f === undefined) return;
    const n = (f.land.get(cell) ?? 0) - 1;
    if (n > 0) {
      f.land.set(cell, n);
      return;
    }
    if (f.land.delete(cell)) this.holders[cell]--;
    f.held.delete(this.cellX(cell), this.cellY(cell));
    f.cellVersion++;
    f.lossVersion++;
    f.astray = true;
  }

  private gainLand(owner: number, cell: number): void {
    const p = this.mg.playerBySmallID(owner);
    if (!p.isPlayer()) return;
    const f = this.field(p as Player);
    const n = (f.land.get(cell) ?? 0) + 1;
    if (n === 1) {
      this.holders[cell]++;
      f.held.add(this.cellX(cell), this.cellY(cell));
      f.cellVersion++;
      f.gained.push(cell);
    }
    f.land.set(cell, n);
  }

  /**
   * A bridge whose two banks one player holds: its deck counts as land of
   * theirs (one tile a cell), so the army walks over it. Closed or broken,
   * those on it fall back as from any lost land.
   */
  changeDeck(cells: readonly number[], prev: number, next: number): void {
    if (!this.landBuilt) return;
    for (const cell of cells) {
      if (prev !== 0) this.loseLand(prev, cell);
      if (next !== 0) this.gainLand(next, cell);
    }
  }

  private buildLand(): void {
    this.holders.fill(0);
    for (const f of this.players.values()) {
      f.land.clear();
      f.held.clear();
      f.cellVersion++;
      f.lossVersion++;
      f.astray = true;
      f.gained.length = 0;
    }
    /** Of the country being counted, its tiles in each cell. */
    const tilesIn = new Uint8Array(this.cw * this.ch);
    const cells: number[] = [];
    for (const p of this.mg.allPlayers()) {
      const tiles = p.tiles();
      if (tiles.size === 0) continue;
      const f = this.field(p);
      tiles.forEach((t) => {
        const c = this.cellOf(t);
        if (tilesIn[c]++ === 0) cells.push(c);
      });
      for (const c of cells) {
        f.land.set(c, tilesIn[c]);
        f.held.add(this.cellX(c), this.cellY(c));
        this.holders[c]++;
        tilesIn[c] = 0;
      }
      cells.length = 0;
    }
    this.landBuilt = true;
    for (const { cells, holder } of bridges(this.mg).decks()) {
      this.changeDeck(cells, 0, holder);
    }
    for (const { cells, holder } of iceDecks(this.mg).held()) {
      this.changeDeck(cells, 0, holder);
    }
  }

  /**
   * The ice gives way under these cells: `p`'s troops there with no land
   * under their feet are lost. Returns how many.
   */
  drown(p: Player, cells: readonly number[]): number {
    const f = this.players.get(p.smallID());
    if (f === undefined || !this.landBuilt) return 0;
    let lost = 0;
    for (const c of cells) {
      if (f.land.has(c)) continue;
      const m = f.rest.get(c);
      if (m !== undefined) {
        lost += m;
        f.rest.delete(c);
        f.stay.delete(c);
      }
      for (const o of f.orders) {
        lost += o.carried.get(c) ?? 0;
        o.carried.delete(c);
      }
    }
    let sent = 0;
    for (const col of f.columns) {
      for (const c of cells) {
        if (f.land.has(c)) continue;
        for (const group of [col.arrived, col.carried]) {
          const m = group.get(c) ?? 0;
          col.dead += m;
          sent += m;
          group.delete(c);
        }
      }
      col.changed();
    }
    return (lost >= 1 ? p.removeTroops(lost) : 0) + Math.floor(sent);
  }

  /** Whether it has looked at the map yet: a restored game does at its first
   *  tick, and nothing asked before must have it done earlier. */
  knowsLand(): boolean {
    return this.landBuilt;
  }

  ensureLand(): void {
    if (!this.landBuilt) this.buildLand();
  }

  /**
   * A bomb has just wiped out that many tiles of `p`'s land in each of these
   * cells: whoever stood on them is dead. Returns how many.
   */
  bombed(p: Player, lost: ReadonlyMap<number, number>): number {
    this.ensureLand();
    const { land } = this.field(p);
    const shares = new Map<number, number>();
    for (const [c, n] of lost) shares.set(c, n / (n + (land.get(c) ?? 0)));
    return this.strike(p, shares);
  }

  /**
   * In each of these cells, that share (0..1) of all of `p`'s soldiers dies at
   * once, on guard, on the march or at the front. Returns how many.
   */
  private strike(p: Player, shares: ReadonlyMap<number, number>): number {
    this.ensureLand();
    const f = this.field(p);
    let guard = 0;
    let sent = 0;
    const hit = (group: Map<number, number>): number => {
      let dead = 0;
      for (const [c, share] of shares) {
        const m = group.get(c);
        if (m === undefined) continue;
        dead += m * share;
        if (share < 1) group.set(c, m * (1 - share));
        else group.delete(c);
      }
      return dead;
    };
    for (const [c, share] of shares) {
      const m = f.rest.get(c);
      if (m === undefined) continue;
      guard += m * share;
      this.setStay(f, c, (f.stay.get(c) ?? 0) * (1 - share));
      this.setRest(f, c, m * (1 - share));
    }
    for (const o of f.orders) guard += hit(o.carried);
    for (const col of f.columns) {
      const dead = hit(col.arrived) + hit(col.carried);
      if (!(dead > 0)) continue;
      col.dead += dead;
      col.changed();
      sent += dead;
    }
    this.count(p, f, -guard);
    f.stirred = true;
    this.struck = true;
    return guard + sent;
  }

  /** `amount` of `p`'s soldiers within a cell of `tile` die at once, the
   *  nearest first. Returns how many. */
  strikeNear(p: Player, tile: TileRef, amount: number): number {
    const shares = new Map<number, number>();
    const here = this.cellOf(tile);
    let left = amount;
    for (const c of [here, ...this.cellsBeside(here)]) {
      const there = this.standingNear(p, c, 0);
      if (!(there > 0) || !(left > 0)) continue;
      shares.set(c, Math.min(1, left / there));
      left -= there;
    }
    return shares.size > 0 ? this.strike(p, shares) : 0;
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

  /** How fast those on `c` walk to `next` now, in tiles a tick. */
  paceOf(c: number, next: number): number {
    if (next === c || this.perils.waits(c, next)) return 0;
    return (CELL * MARCH_CELLS) / FIELD_STEP / this.stepCost(c, next);
  }

  /**
   * What it takes to walk from a cell to a neighbour, in cells of plain: the
   * ground of the one entered, the slant, the storms.
   */
  stepCost(c: number, next: number): number {
    const straight = c % this.cw === next % this.cw || Math.abs(c - next) === 1;
    let cost = this.marchCostTo(next) * (straight ? 1 : SLANT);
    const events = worldEvents(this.mg);
    if (events.length > 0) {
      const at = this.cellCentre(next);
      const speed = worldEventArmySpeed(
        this.mg.map(),
        events,
        at,
        this.mg.ticks(),
      );
      cost /= Math.max(0.1, speed);
    }
    return cost;
  }

  /** Every soldier of `p` within `r` cells of `c0`, whatever they do there. */
  standingNear(p: Player, c0: number, r: number): number {
    this.ensureLand();
    const f = this.field(p);
    let n = 0;
    this.forCellsAround(c0, r, (c) => {
      n += f.rest.get(c) ?? 0;
      for (const o of f.orders) n += o.carried.get(c) ?? 0;
      for (const col of f.columns) {
        n += (col.carried.get(c) ?? 0) + (col.arrived.get(c) ?? 0);
      }
    });
    return n;
  }

  /**
   * The guard and those on the march changed by `by`: the player's troops,
   * whole soldiers, follow.
   */
  count(p: Player, f: PlayerField, by: number): void {
    f.owed += by;
    const whole = Math.trunc(f.owed);
    if (whole > 0) p.addTroops(whole);
    else if (whole < 0) p.removeTroops(-whole);
    f.owed -= whole;
  }

  /** The own cell those of a lost one step back to, if any. */
  refuge(f: PlayerField, cell: number): number | null {
    return this.nearestOwnCell(f, cell, FALLBACK_RADIUS);
  }

  /** The cells that touch `c`, those straight across first. */
  cellsBeside(c: number): number[] {
    const x = c % this.cw;
    const y = this.cellY(c);
    const out: number[] = [];
    for (let i = 0; i < 8; i++) {
      const nx = x + NX[i];
      const ny = y + NY[i];
      if (nx < 0 || ny < 0 || nx >= this.cw || ny >= this.ch) continue;
      out.push(ny * this.cw + nx);
    }
    return out;
  }

  forCellsAround(c0: number, r: number, fn: (c: number) => void) {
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
    // Asked for every tile an attack takes: the first country asked about in
    // a cell this tick has its answer in the arrays, any other in the map.
    const id = p.smallID();
    const first = this.densityTick[c0] !== tick;
    if (!first && this.densityOf[c0] === id) return this.density[c0];
    const key = id * this.cw * this.ch + c0;
    if (!first) {
      const cached = this.defenseCache.get(key);
      if (cached !== undefined) return cached;
    }
    const d = this.measureDensity(p, c0);
    if (first) {
      this.densityTick[c0] = tick;
      this.densityOf[c0] = id;
      this.density[c0] = d;
    } else {
      this.defenseCache.set(key, d);
    }
    return d;
  }

  private measureDensity(p: Player, c0: number): number {
    const f = this.field(p);
    const { land, rest } = f;
    const { cw } = this;
    const cx = c0 % cw;
    const cy = (c0 - cx) / cw;
    const x0 = Math.max(0, cx - DEFENSE_RADIUS);
    const x1 = Math.min(cw - 1, cx + DEFENSE_RADIUS);
    const y0 = Math.max(0, cy - DEFENSE_RADIUS);
    const y1 = Math.min(this.ch - 1, cy + DEFENSE_RADIUS);
    // The columns that may have troops among these cells. A long one is not
    // worth going through: its cells are looked up.
    const marching = this.passing;
    marching.length = 0;
    const first = y0 * cw + x0;
    const last = y1 * cw + x1;
    const groups = f.orders.map((o) => o.carried);
    for (const col of f.columns) groups.push(col.carried, col.arrived);
    for (const carried of groups) {
      let passes = carried.size > DEFENSE_CELLS;
      if (!passes) {
        for (const c of carried.keys()) {
          if (c < first || c > last) continue;
          const x = c % cw;
          passes = x >= x0 && x <= x1;
          if (passes) break;
        }
      }
      if (passes) marching.push(carried);
    }
    let mass = 0;
    let tiles = 0;
    for (let y = y0; y <= y1; y++) {
      for (let c = y * cw + x0; c <= y * cw + x1; c++) {
        const l = land.get(c);
        if (l === undefined) continue;
        tiles += l;
        mass += rest.get(c) ?? 0;
        for (let i = 0; i < marching.length; i++) {
          mass += marching[i].get(c) ?? 0;
        }
      }
    }
    const average = p.troops() / Math.max(1, p.numTilesOwned());
    const local = tiles > 0 ? mass / tiles : 0;
    return Math.max(local, average * MILITIA_SHARE);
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
    if (r <= DEFENSE_RADIUS) {
      // A small window: look at its cells, already in order.
      const cx = c0 % this.cw;
      const cy = (c0 - cx) / this.cw;
      for (const [dx, dy] of WINDOW) {
        const x = cx + dx;
        const y = cy + dy;
        if (Math.abs(dx) > r || Math.abs(dy) > r) continue;
        if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) continue;
        const c = y * this.cw + x;
        if ((f.rest.get(c) ?? 0) > 0) cells.push(c);
      }
      return cells;
    }
    if (r !== Infinity && (2 * r + 1) * (2 * r + 1) < f.rest.size) {
      // A window: look at its cells rather than at every one held.
      this.forCellsAround(c0, r, (c) => {
        if ((f.rest.get(c) ?? 0) > 0) cells.push(c);
      });
    } else {
      f.rest.forEach((m, c) => {
        if (m > 0 && (r === Infinity || this.cheb(c, c0) <= r)) cells.push(c);
      });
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
    // Nearly always the nearest cell has enough.
    const here = this.cellOf(tile);
    const near = f.rest.get(here) ?? 0;
    if (near >= amount && near > 0) {
      if (!(amount > 0)) return 0;
      this.setRest(f, here, near - amount);
      return amount;
    }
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
      if (!f.land.has(c) || this.perils.behind(f, c) !== c) return;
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

  setRest(f: PlayerField, c: number, v: number) {
    if (v > 1e-9) {
      if (!f.land.has(c)) f.astray = true;
      f.rest.set(c, v);
    } else f.rest.delete(c);
    // What leaves a cell leaves its free mass first, then what G put there.
    const st = f.stay.get(c);
    if (st !== undefined && st > v) {
      if (v > 1e-9) f.stay.set(c, v);
      else f.stay.delete(c);
    }
  }

  setStay(f: PlayerField, c: number, v: number) {
    if (v > 1e-9) f.stay.set(c, v);
    else f.stay.delete(c);
  }

  /** Marks `m` of the mass at rest on `c` as stationed by a G. */
  addStay(f: PlayerField, c: number, m: number) {
    this.setStay(f, c, Math.min(f.rest.get(c) ?? 0, (f.stay.get(c) ?? 0) + m));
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

  addOrder(f: PlayerField, o: FieldOrder): void {
    f.stirred = true;
    f.orders.push(o);
    while (f.orders.length > MAX_ORDERS) {
      const old = f.orders.shift()!;
      this.stop(f, old);
    }
  }

  /** An order's marching mass stops where it stands. */
  stop(f: PlayerField, o: FieldOrder): void {
    f.stirred = true;
    for (const [c, m] of o.carried) {
      this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
    }
    o.carried.clear();
    o.prog.clear();
    o.next.clear();
  }

  newOrder(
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
      goals,
      due: null,
      spreadGoals,
      carried,
      prog: new Map(),
      embark: -1,
      landed: 0,
      boat: null,
      pull: null,
      next: new Map(),
      dist: null,
      distStep: -1,
      distVersion: -1,
      distLoss: -1,
    };
  }

  /** `m` more set off with `o` from `c`: they walk on with those of its who
   *  are already crossing that cell. */
  join(o: FieldOrder, c: number, m: number): void {
    const had = o.carried.get(c) ?? 0;
    o.carried.set(c, had + m);
    const q = o.prog.get(c) ?? 0;
    if (q > 0) o.prog.set(c, (q * had) / (had + m));
  }

  /** Gives `o` the distances `dist`, built afresh over today's land. */
  setDistances(f: PlayerField, o: FieldOrder, dist: CellDistances): void {
    o.dist = dist;
    o.distStep = this.stepCount;
    o.distVersion = f.cellVersion;
    o.distLoss = f.lossVersion;
  }

  /**
   * `amount` troops of the mass at rest, nearest `tile` first (by the way
   * over own land), walk to `tile` and stay there. On the sea, the army goes
   * to the own coast nearest the spot. Returns false (and moves nothing)
   * when no mass can get there. (Key G is ArmyPull.)
   */
  orderMove(p: Player, tile: TileRef, amount: number): boolean {
    this.ensureLand();
    const f = this.field(p);
    const goals = this.moveGoals(p, f, tile);
    if (goals === null) return false;
    const dist = this.distances(f, goals.cells);
    const carried = this.takeNearest(f, dist, amount);
    if (carried.size === 0) return false;
    const o = this.newOrder(
      OrderKind.Move,
      tile,
      goals.cells,
      goals.spread,
      carried,
    );
    if (goals.sea === true) o.embark = tile;
    else this.perils.forget(f, goals.cells);
    this.setDistances(f, o, dist);
    this.addOrder(f, o);
    return true;
  }

  /**
   * A boat from the shore `coast` to `tile`, on the shore `to`: `amount`
   * troops, nearest first, walk to that coast, and nobody appears in a boat
   * out of nowhere. Only those who can be there before it leaves are called,
   * BOAT_WAIT after the first order at the latest; an order to the same
   * landing meanwhile adds its own. Returns the mass set on the march, and in
   * how many ticks at most the boat leaves (onEmbark).
   */
  orderEmbark(
    p: Player,
    coast: TileRef,
    tile: TileRef,
    to: TileRef,
    amount: number,
  ): { sent: number; left: number } {
    this.ensureLand();
    const f = this.field(p);
    const same = f.orders.find(
      (o) =>
        o.boat !== null &&
        this.boatLeavesIn(o) >= BOAT_JOIN &&
        this.mg.owner(o.boat.to) === this.mg.owner(to) &&
        this.cheb(this.cellOf(o.boat.to), this.cellOf(to)) <= SAME_LANDING,
    );
    const c0 = this.cellOf(coast);
    const goal = f.land.has(c0) ? c0 : this.nearestOwnCell(f, c0, 2);
    const goals = same?.goals ?? (goal === null ? [] : [goal]);
    const left = same ? this.boatLeavesIn(same) : BOAT_WAIT;
    if (goals.length === 0) return { sent: 0, left };
    const dist = this.distances(f, goals);
    const aim = this.cellOf(same?.target ?? tile);
    const carried = this.callTo(f, dist, aim, amount, left);
    const sent = sum(carried);
    if (sent < 1) return { sent, left };
    if (same !== undefined) {
      for (const [c, m] of carried) {
        // Those who meet walk on together, as far as they are on average.
        const had = same.carried.get(c) ?? 0;
        const q = same.prog.get(c) ?? 0;
        same.carried.set(c, had + m);
        if (q > 0) same.prog.set(c, (q * had) / (had + m));
      }
      return { sent, left };
    }
    const o = this.newOrder(OrderKind.Move, tile, goals, false, carried);
    o.embark = tile;
    o.boat = { coast, to, by: this.stepCount + BOAT_WAIT / FIELD_STEP };
    this.setDistances(f, o, dist);
    this.addOrder(f, o);
    return { sent, left };
  }

  /**
   * `amount` troops, nearest first, walk to `coast` and wait there for the
   * boats of a landing: those who can be there in BOAT_WAIT. Returns how many.
   */
  orderMuster(p: Player, coast: TileRef, amount: number): number {
    this.ensureLand();
    const f = this.field(p);
    const c0 = this.cellOf(coast);
    const goal = f.land.has(c0) ? c0 : this.nearestOwnCell(f, c0, 2);
    if (goal === null) return 0;
    const dist = this.distances(f, [goal]);
    const carried = this.callTo(f, dist, goal, amount, BOAT_WAIT);
    if (carried.size === 0) return 0;
    const at = this.cellCentre(goal);
    const o = this.newOrder(OrderKind.Move, at, [goal], false, carried);
    this.setDistances(f, o, dist);
    this.addOrder(f, o);
    return sum(carried);
  }

  /** The troops of `p` around `tile` are the guard's again (orderMuster). */
  dismiss(p: Player, tile: TileRef): void {
    const f = this.field(p);
    this.forCellsAround(this.cellOf(tile), BOARD_REACH, (c) =>
      f.stay.delete(c),
    );
  }

  /**
   * Up to `amount` of the mass at rest, nearest first, who can walk the way
   * `dist` in `ticks`. Nobody rather than a handful (CALL_LEAST).
   */
  private callTo(
    f: PlayerField,
    dist: CellDistances,
    aim: number,
    amount: number,
    ticks: number,
  ): Map<number, number> {
    // One step to spare: the first may be a part of one.
    const reach = MARCH_CELLS * (ticks / FIELD_STEP - 1);
    const carried = this.takeNearest(f, dist, amount, reach, aim);
    if (sum(carried) >= Math.max(1, amount * CALL_LEAST)) return carried;
    for (const [c, m] of carried) this.setRest(f, c, restOf(f, c) + m);
    return new Map();
  }

  /** In how many ticks at most the boat `o` waits on leaves. */
  boatLeavesIn(o: FieldOrder): number {
    if (o.boat === null) return 0;
    return Math.max(0, o.boat.by - this.stepCount) * FIELD_STEP;
  }

  /** Where the boats of `p` that wait for their soldiers will land. */
  boatsWaiting(p: Player): TileRef[] {
    const orders = this.players.get(p.smallID())?.orders ?? [];
    return orders.flatMap((o) => (o.boat === null ? [] : [o.boat.to]));
  }

  /**
   * Up to `amount` of the mass at rest, nearest first by `dist`. With `reach`:
   * only those who walk no more than that, in cells of plain, towards `aim`.
   */
  private takeNearest(
    f: PlayerField,
    dist: CellDistances,
    amount: number,
    reach = Infinity,
    aim = -1,
  ): Map<number, number> {
    const near: number[] = [];
    for (const [c, m] of f.rest) {
      if (m > 0 && dist.has(c) && dist.get(c)! - BOARD_REACH <= reach) {
        near.push(c);
      }
    }
    near.sort((a, b) => dist.get(a)! - dist.get(b)! || a - b);
    const walks = new Map<number, number>();
    if (reach < Infinity) this.keepCosts();
    const taken = new Map<number, number>();
    let total = 0;
    for (const c of near) {
      if (total >= amount) break;
      if (reach < Infinity && this.walkOf(c, dist, aim, walks) > reach) {
        continue;
      }
      const m = f.rest.get(c)!;
      const t = Math.min(m, amount - total);
      this.setRest(f, c, m - t);
      taken.set(c, t);
      total += t;
    }
    return taken;
  }

  /** How long the way from `c` to a boat is, in cells of plain. */
  private walkOf(
    c: number,
    dist: CellDistances,
    aim: number,
    known: Map<number, number>,
  ): number {
    const way: [number, number][] = [];
    let at = c;
    let d = dist.get(c)!;
    while (d > BOARD_REACH && !known.has(at)) {
      const n = this.nextCell(at, d, dist, aim);
      way.push([at, this.stepCost(at, n)]);
      at = n;
      d--;
    }
    let long = known.get(at) ?? 0;
    for (let i = way.length - 1; i >= 0; i--) {
      long += way[i][1];
      known.set(way[i][0], long);
    }
    return long;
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
    const { cells: border, factor } = this.lineOf(p, f);
    if (border.length === 0) return false;
    for (const o of f.orders) this.stop(f, o);
    f.orders = [];
    // Every troop answers H, those a G stationed too.
    f.stay.clear();
    f.posts.clear();
    this.setPosture(f, border, true, factor);
    let rest = 0;
    f.rest.forEach((m) => (rest += m));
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
   * - Where an attack fights or is about to, enough come to throw it back
   *   (DEFEND_MATCH), the nearest first, as soon as it sets out; the troops
   *   facing it stay there while it lasts, and until the land it took is
   *   theirs again. They never go beyond.
   * - The others are owed to each stretch of border by its weight (its
   *   land, borders with countries counting double). Troops left inside
   *   (the border moved on, an attack ended there) walk to the nearest
   *   stretch short of its due; when one is plainly short (LEVEL_SLACK),
   *   those holding more than theirs give it. Within a stretch the troops
   *   even out, on foot too.
   * Troops already walking to the border count where they are going, those
   * of a column where they stand.
   * No more than GUARD_SHARE of a landmass's free troops sets off, or shifts,
   * at each look.
   */
  private guard(p: Player, f: PlayerField): void {
    const { cells: border, factor } = this.lineOf(p, f);
    if (border.length === 0) return;
    // New troops join the line as it stands now.
    this.setPosture(f, border, true, factor);
    // What the orders to the border bring, where they bring it.
    const coming = new Map<number, number>();
    for (const o of f.orders) {
      if (o.kind !== OrderKind.Spread) continue;
      if (o.due !== null) {
        for (const [c, n] of o.due) coming.set(c, (coming.get(c) ?? 0) + n);
        continue;
      }
      let m = 0;
      for (const v of o.carried.values()) m += v;
      this.shareOut(f, o.goals, m, coming);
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
    const budget = new Map<number, number>();
    for (const [k, m] of freeOf) budget.set(k, m * GUARD_SHARE);
    /** Those of its columns standing on their fronts. */
    const sent = new Map<number, number>();
    for (const col of f.columns) {
      for (const [c, m] of col.arrived) sent.set(c, (sent.get(c) ?? 0) + m);
    }
    // 1. Attacks under way: what each front lacks comes, nearest first,
    // and the share of the troops there that faces it is held (0..1).
    const held = new Map<number, number>();
    for (const fr of this.attackFronts(p, f)) {
      for (const piece of this.byLandmass(f, comp, fr.cells, fr.troops)) {
        const zone = new Set<number>();
        for (const c of piece.cells) {
          this.forCellsAround(c, PLACE_REACH, (n) => {
            if (f.land.has(n)) zone.add(n);
          });
        }
        let there = 0;
        let freeThere = 0;
        for (const c of zone) {
          const m = coming.get(c) ?? 0;
          there += (f.rest.get(c) ?? 0) + (sent.get(c) ?? 0) + m;
          freeThere += free(c) + m;
        }
        const k = piece.k;
        const need = piece.troops - there;
        let come = 0;
        if (need >= Math.max(1, piece.troops * 0.05)) {
          const want = Math.min(need, budget.get(k) ?? 0);
          if (want >= 1) {
            const dist = this.distances(f, piece.cells);
            const carried = this.takeFree(f, dist, want, zone);
            for (const v of carried.values()) come += v;
            if (come > 0) {
              budget.set(k, budget.get(k)! - come);
              this.shareOut(f, piece.cells, come, coming);
              const o = this.newOrder(
                OrderKind.Spread,
                this.cellCentre(piece.cells[piece.cells.length >> 1]),
                piece.cells,
                true,
                carried,
              );
              o.due = new Map();
              this.shareOut(f, piece.cells, come, o.due);
              this.setDistances(f, o, dist);
              this.addOrder(f, o);
            }
          }
        }
        // The free troops there that the front needs are not levelled away.
        const stationed = there - freeThere;
        const wanted = piece.troops - stationed;
        const share =
          freeThere + come > 0
            ? Math.min(1, Math.max(0, wanted / (freeThere + come)))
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
    /** All its free troops, those on their way there and its columns'. */
    const due = (c: number) =>
      Math.max(0, free(c)) + (coming.get(c) ?? 0) + (sent.get(c) ?? 0);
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
    /** What each cell is short of: those who walk there. */
    const short = new Map<number, number>();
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
          this.shareOut(f, ss[i], lack, short);
          if (lack > target * LEVEL_SLACK) uneven = true;
        }
      }
      // What must still set off: what those stretches lack, less the
      // walkers. The troops inside go anyway; the stretches holding more
      // than their due give the rest.
      const give = uneven
        ? Math.min(extra, Math.max(0, lacking - onWay - inside))
        : 0;
      const go = inside + give;
      const least = Math.max(1, pool * LEVEL_MIN_SHARE);
      const left = budget.get(k) ?? 0;
      // What would be too few to set off at the next look goes with them.
      const may = go < least ? 0 : left + least > go ? 1 : left / go;
      // More than the short ones call for: a place on the whole border.
      const more = onWay + may * go - lacking;
      for (let i = 0; more > 0 && i < ss.length; i++) {
        this.shareOut(f, ss[i], (more * weight[i]) / weights, short);
      }
      if (!(may > 0)) continue;
      budget.set(k, left - may * go);
      for (const c of f.rest.keys()) {
        if (onBorder.has(c) || comp.get(c) !== k) continue;
        const t = loose(c) * may;
        if (t > 1e-9) lifted.set(c, t);
      }
      if (!(give > 1e-9)) continue;
      for (let i = 0; i < ss.length; i++) {
        if (!(over[i] > 1e-9)) continue;
        let can = 0;
        for (const c of ss[i]) can += loose(c);
        const part = (may * over[i] * give) / extra;
        for (const c of ss[i]) {
          const t = (part * loose(c)) / can;
          if (t > 1e-9) lifted.set(c, (lifted.get(c) ?? 0) + t);
        }
      }
    }
    // 3. Along each stretch the troops even out, like water finding its
    // level: LEVEL_RATE of those out of place walk at each look.
    for (const s of lines) {
      const land = this.landOf(f, s);
      const here = (c: number) => loose(c) - (lifted.get(c) ?? 0);
      const there = (c: number) => here(c) + (coming.get(c) ?? 0);
      let mass = 0;
      for (const c of s) mass += there(c);
      if (!(mass >= 1) || !(land > 0)) continue;
      const lack = (c: number) =>
        (mass * (f.land.get(c) ?? 0)) / land - there(c);
      let off = 0;
      let most = 0;
      for (const c of s) {
        const l = Math.max(0, lack(c));
        off += l;
        most = Math.max(most, l);
      }
      const k = comp.get(s[0]);
      const left = k === undefined ? 0 : (budget.get(k) ?? 0);
      if (off < Math.max(1, mass * LEVEL_MIN_SHARE) || !(left > 0)) continue;
      const may = Math.min(LEVEL_RATE, left / off);
      // No cell waits for a whole soldier: they would walk about for ever.
      if (most * may < 1) continue;
      budget.set(k!, left - off * may);
      for (const c of s) {
        const by = lack(c) * may;
        short.set(c, (short.get(c) ?? 0) + Math.max(0, by));
        const go = Math.min(-by, here(c));
        if (go > 1e-9) lifted.set(c, (lifted.get(c) ?? 0) + go);
      }
    }
    // One order carries them all: each walks to the nearest stretch that
    // waits for some, and takes his place there.
    if (line === null && lifted.size === 0) return;
    const to = short.size > 0 ? [...short.keys()] : [...border];
    if (line === null) {
      line = this.newOrder(OrderKind.Line, 0, [], false, new Map());
      this.addOrder(f, line);
    }
    if (
      line.goals.length !== to.length ||
      line.goals.some((c, i) => c !== to[i])
    ) {
      line.goals = to;
      line.target = this.cellCentre(to[0]);
      line.dist = null;
    }
    line.due = short.size > 0 ? short : null;
    for (const [c, t] of lifted) {
      this.setRest(f, c, f.rest.get(c)! - t);
      this.join(line, c, t);
    }
  }

  /** Up to `amount` of free mass at rest (not stationed), nearest first. */
  private takeFree(
    f: PlayerField,
    dist: CellDistances,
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

  /** A front's cells split by landmass, and how many it takes on each to
   *  throw back its `troops`, shared by their land. */
  private byLandmass(
    f: PlayerField,
    comp: CellLandmasses,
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
    border: readonly number[],
    comp: CellLandmasses,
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

  private landOf(f: PlayerField, cells: readonly number[]): number {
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
   * the others walk to a place of their own there (a Spread order).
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
    // Those whose mass is there already (small islands, a cell away) share
    // one order, like those beyond what a player may have.
    let shared: FieldOrder | null = null;
    let own = 0;
    for (let k = 0; k < groups.length; k++) {
      let m = 0;
      for (const v of carried[k].values()) m += v;
      if (!(m > 0)) continue;
      const s = groups[k];
      const share = far[k] <= 1 || own === MAX_ORDERS - 1;
      if (share && shared !== null) {
        shared.goals.push(...s);
        this.shareOut(f, s, m, shared.due!);
        for (const [c, v] of carried[k]) {
          shared.carried.set(c, (shared.carried.get(c) ?? 0) + v);
        }
        shared.dist = null;
        continue;
      }
      const o = this.newOrder(
        OrderKind.Spread,
        this.cellCentre(s[s.length >> 1]),
        [...s],
        true,
        carried[k],
      );
      o.due = new Map();
      this.shareOut(f, s, m, o.due);
      this.setDistances(f, o, dists[k]);
      this.addOrder(f, o);
      if (share) shared = o;
      else own++;
    }
  }

  /**
   * The player's land cut into landmasses (cells joined to a neighbouring
   * cell of its land, as the mass walks): landmass id per cell.
   */
  components(f: PlayerField): CellLandmasses {
    // The same for as long as the player holds the same cells.
    if (f.landmasses === null || f.landmassVersion !== f.cellVersion) {
      f.landmasses = new CellLandmasses(f.held, this.cw);
      f.landmassVersion = f.cellVersion;
    }
    return f.landmasses;
  }

  /**
   * The player's landmasses: nobody walks from one to another. Which one a
   * tile of theirs stands on, and the troops on each, at rest or on the march.
   */
  landmasses(p: Player): Landmasses {
    this.ensureLand();
    const f = this.field(p);
    const comp = this.components(f);
    const troops = new Map<number, number>();
    const add = (m: number, c: number) => {
      const k = comp.get(c);
      if (k !== undefined) troops.set(k, (troops.get(k) ?? 0) + m);
    };
    f.rest.forEach(add);
    for (const o of f.orders) o.carried.forEach(add);
    return { of: (tile) => comp.get(this.cellOf(tile)), troops };
  }

  /**
   * Where `p` has somebody to face: its cells each attack fights over or is
   * about to, and those it takes back lost land from. With everyone the
   * others have there, those on their way included, each worth what the
   * ground makes of them.
   */
  private attackFronts(
    p: Player,
    f: PlayerField,
  ): { cells: number[]; troops: number }[] {
    const out: { cells: number[]; troops: number }[] = [];
    const face = (
      other: Player,
      tiles: Iterable<TileRef>,
      count: (there: number) => number,
    ) => {
      const at = new Map<number, TileRef>();
      for (const t of tiles) {
        const c = this.cellOf(t);
        if (f.land.has(c)) at.set(c, Math.min(t, at.get(c) ?? t));
      }
      if (at.size === 0) return;
      const cells = [...at.keys()].sort((x, y) => x - y);
      let weight = 0;
      for (const t of at.values()) weight += placeWeight(this.mg, t, other);
      const there = this.standingAt(this.field(other), cells);
      const troops = (count(there) * weight) / at.size;
      if (troops > 0) out.push({ cells, troops });
    };
    for (const a of p.incomingAttacks()) {
      if (!a.isActive() || a.retreating()) continue;
      const fight = a.atFront();
      face(
        a.attacker(),
        a.borderTiles(),
        (there) => a.troops() - fight + Math.max(fight, there),
      );
    }
    for (const { by, tiles } of f.lost) {
      const other = this.mg.playerBySmallID(by);
      if (other.isPlayer()) face(other, tiles, (there) => there);
    }
    return out;
  }

  /** All the soldiers of `f` who count at one of these cells (FrontBattle). */
  private standingAt(f: PlayerField, cells: number[]): number {
    const near = new Set<number>();
    for (const c of cells)
      this.forCellsAround(c, PLACE_REACH, (n) => near.add(n));
    let all = 0;
    const add = (at: ReadonlyMap<number, number>) => {
      if (at.size < near.size) {
        for (const [c, m] of at) if (near.has(c)) all += m;
      } else {
        for (const c of near) all += at.get(c) ?? 0;
      }
    };
    for (const c of near) all += f.rest.get(c) ?? 0;
    for (const o of f.orders) add(o.carried);
    for (const col of f.columns) add(col.arrived);
    return all;
  }

  /** An attack on `p` that is over left it land to take back; none: no more. */
  lostGround(p: Player, ground: LostGround): void {
    const f = this.field(p);
    f.lost = f.lost.filter((l) => l.id !== ground.id);
    if (ground.tiles.length > 0) f.lost.push(ground);
  }

  private setPosture(
    f: PlayerField,
    cells: readonly number[],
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

  /** Whether soldiers of `p` are on their way to fight that country. */
  gathering(p: Player, targetSmallID: number): boolean {
    const f = this.players.get(p.smallID());
    if (f === undefined) return false;
    return f.columns.some((c) => c.target === targetSmallID && c.coming() >= 1);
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
  coastGoalsFrom(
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

  /**
   * The cells of `p`'s land on its edge, by what they face. Not to be
   * changed: it is the same as long as nothing moves there.
   */
  borderCells(p: Player): BorderCells {
    this.ensureLand();
    return this.borders.of(p, this.field(p).land);
  }

  /** The cells an army spread on `p`'s borders stands on, and their weights. */
  private lineOf(p: Player, f: PlayerField): Line {
    const b = this.borderCells(p);
    let line = this.lines.get(b);
    if (line === undefined) {
      line = { cells: spreadGoalsOf(f, b), factor: borderFactors(b) };
      this.lines.set(b, line);
    }
    return this.bent(f, line);
  }

  /** The same line, which runs behind the cells where nobody stays. */
  private bent(f: PlayerField, line: Line): Line {
    if (this.perils.threat(f).out.size === 0) return line;
    const factor = new Map<number, number>();
    for (const c of line.cells) {
      const at = this.perils.behind(f, c);
      const w = line.factor.get(c) ?? 1;
      factor.set(at, Math.max(factor.get(at) ?? 0, w));
    }
    return { cells: [...factor.keys()].sort((a, b) => a - b), factor };
  }

  private spreadGoals(p: Player, f: PlayerField): number[] {
    return [...this.lineOf(p, f).cells];
  }

  /**
   * Where G at `tile` sends the army: that cell of own land; the stretch of
   * border nearest it when it lies near a border or beyond one; on the sea,
   * or beyond the sea, the stretch of own coast nearest it. Null when the
   * player holds no land at all.
   */
  moveGoals(
    p: Player,
    f: PlayerField,
    tile: TileRef,
  ): { cells: number[]; spread: boolean; sea?: boolean } | null {
    const tc = this.cellOf(tile);
    const mine = this.mg.owner(tile) === p;
    const b = this.borderCells(p);
    // (A river bank is no border here: G on it posts the troops there.)
    let borders = [...new Set([...b.enemy, ...b.wild])];
    if (borders.length === 0) borders = [...b.ally];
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
  landLinked(p: Player, tile: TileRef, steps: number, ford = 0): boolean {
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
          let n = buf[i];
          // Straight across a stream at most `ford` tiles wide.
          const dx = map.x(n) - map.x(t);
          const dy = map.y(n) - map.y(t);
          for (let w = 0; w < ford && !map.isLand(n); w++) {
            const x = map.x(n) + dx;
            const y = map.y(n) + dy;
            if (!map.isValidCoord(x, y)) break;
            n = map.ref(x, y);
          }
          if (seen.has(n) || !map.isLand(n)) continue;
          if (map.ownerID(n) === id) return true;
          seen.add(n);
          next.push(n);
        }
        for (const n of map.crossings(t)) {
          if (seen.has(n)) continue;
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
   * The players whose smallID falls in `phase` (mod FIELD_STEP). They are
   * numbered from 1 in the order of allPlayers(): the others, hundreds in a
   * long game and most of them dead, aren't even looked at.
   */
  private inPhase(phase: number): Player[] {
    const all = this.mg.allPlayers();
    const out: Player[] = [];
    for (let id = phase === 0 ? FIELD_STEP : phase; id <= all.length;) {
      out.push(all[id - 1]);
      id += FIELD_STEP;
    }
    return out;
  }

  /**
   * Steps the players whose smallID falls in `phase` (mod FIELD_STEP). The
   * game steps one phase per tick, so each player still steps every
   * FIELD_STEP ticks and the work is spread over the ticks instead of
   * landing on one.
   */
  stepPhase(phase: number): void {
    this.ensureLand();
    this.perils.look();
    if (phase === 0) this.stepCount++;
    for (const p of this.inPhase(phase)) {
      const f = this.players.get(p.smallID());
      if (!p.isAlive() || p.numTilesOwned() === 0) {
        if (f !== undefined && (f.rest.size > 0 || f.orders.length > 0)) {
          f.rest.clear();
          f.stay.clear();
          f.posts.clear();
          f.orders.length = 0;
        }
        if (f !== undefined) {
          for (const col of f.columns) col.gone = true;
          f.owed = 0;
        }
        // No land left: no troops left either.
        if (p.numTilesOwned() === 0 && p.troops() > 0) {
          p.removeTroops(p.troops());
        }
        continue;
      }
      const pf = f ?? this.field(p);
      this.fallBack(p, pf);
      this.perils.step(p, pf);
      this.march(p, pf);
      this.settle(p, pf);
      if (
        p.type() !== PlayerType.Bot &&
        (this.stepCount + p.smallID()) % GUARD_EVERY === 0 &&
        // G held: the guard doesn't call back what the player is calling.
        this.pull.held(pf) === null
      ) {
        this.guard(p, pf);
      }
    }
  }

  /**
   * One tick of the troops G holds or has just let go, for every player with
   * any. Returns those players' smallIDs.
   */
  stepPulls(): number[] {
    const out: number[] = [];
    for (const f of this.players.values()) {
      if (!this.pull.active(f)) continue;
      const p = this.mg.playerBySmallID(f.smallID);
      if (!p.isPlayer() || !p.isAlive()) continue;
      this.pull.step(p as Player, f);
      out.push(f.smallID);
    }
    return out;
  }

  /** Mass on cells the player no longer holds falls back, or is lost. */
  private fallBack(p: Player, f: PlayerField): void {
    if (!f.astray) return;
    let lost = 0;
    let at = -1;
    let most = 0;
    const move = (
      c: number,
      m: number,
      put: (c: number, m: number) => void,
    ) => {
      const to = this.refuge(f, c);
      if (to !== null) return put(to, m);
      lost += m;
      if (m <= most) return;
      at = c;
      most = m;
    };
    const orphanRest: [number, number][] = [];
    f.rest.forEach((m, c) => {
      if (!f.land.has(c)) orphanRest.push([c, m]);
    });
    f.astray = false;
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
    if (!(lost > 0)) return;
    this.count(p, f, -lost);
    const tile = this.cellCentre(at);
    const by = this.mg.owner(tile);
    if (by.isPlayer() && by !== p && lost >= 1) {
      this.mg.addUpdate({
        type: GameUpdateType.Losses,
        attacker: by.smallID(),
        defender: p.smallID(),
        lost: 0,
        killed: Math.round(lost),
      });
    }
    if (p.type() !== PlayerType.Human) return;
    if (lost < Math.max(1, p.troops() * LOST_SHARE)) return;
    this.mg.displayMessage(
      "events_display.troops_trapped",
      MessageType.UNIT_DESTROYED,
      p.id(),
      undefined,
      { troops: renderTroops(lost) },
      undefined,
      undefined,
      tile,
    );
  }

  /**
   * One step of soldiers on their way: each cell's walk on towards the goals
   * of `dist` (straight for `aim` where the way allows it), into the next
   * cell and the one after if they have time. `there` for those who get
   * within `reach` of the goals, `cut` for those with no way to go. `hold`:
   * they leave no ground, whatever happens there. Returns whether anybody
   * walked: a storm or a fire may hold them all up.
   */
  walk(
    f: PlayerField,
    w: Walkers,
    dist: CellDistances,
    aim: number,
    there: (cell: number, soldiers: number, from: number) => void,
    cut: (cell: number, soldiers: number) => void,
    reach = 0,
    hold = false,
  ): boolean {
    this.keepCosts();
    // Built anew, so a cell that leaves and one that arrives never mix up.
    const carried = new Map<number, number>();
    const prog = new Map<number, number>();
    const next = new Map<number, number>();
    /** Something on its land keeps them away from it. */
    const peril = this.perils.threat(f).cells.length > 0;
    let walked = false;
    for (const [from, m] of w.carried) {
      let c = from;
      const before = w.prog.get(from) ?? 0;
      let q = before;
      let d = dist.get(c);
      let left = MARCH_CELLS;
      let arrived = false;
      while (d !== undefined) {
        arrived = d <= reach && (hold || !peril || !this.perils.flees(f, c));
        if (arrived) break;
        let n = this.nextCell(c, d, dist, aim);
        if (peril) {
          if (!hold) n = this.perils.towards(f, c, n);
          if (this.perils.waits(c, n)) {
            next.set(c, n);
            break;
          }
        }
        const cost = this.stepCost(c, n);
        if (left < (1 - q) * cost) {
          q += left / cost;
          next.set(c, n);
          break;
        }
        left -= (1 - q) * cost;
        c = n;
        q = 0;
        d = peril ? dist.get(c) : d - 1;
      }
      if (arrived || d === undefined || c !== from || q !== before) {
        walked = true;
      }
      if (d === undefined) {
        cut(c, m);
        continue;
      }
      if (arrived) {
        there(c, m, from);
        continue;
      }
      // Those who meet walk on together, as far as they are on average.
      const had = carried.get(c) ?? 0;
      const theirs = prog.get(c) ?? 0;
      carried.set(c, had + m);
      prog.set(c, (theirs * had + q * m) / (had + m));
    }
    w.carried = carried;
    w.prog = prog;
    w.next = next;
    return walked;
  }

  private march(p: Player, f: PlayerField): void {
    const done: FieldOrder[] = [];
    for (const o of f.orders) {
      // G's troops walk every tick (ArmyPull).
      if (o.kind === OrderKind.Pull) continue;
      // Goals may have been lost.
      if (o.goals.some((c) => !f.land.has(c))) {
        o.goals = o.goals.filter((c) => f.land.has(c));
        for (const c of o.due?.keys() ?? []) {
          if (!f.land.has(c)) o.due!.delete(c);
        }
        if (o.goals.length === 0) this.regoal(p, f, o);
        o.dist = null;
      }
      // Recomputed whenever the player's cells change, so a restored game
      // (which recomputes it) walks exactly the same way.
      const walkers = [...o.carried.keys()];
      let dist = o.dist;
      if (
        dist === null ||
        this.waysLost(f, o) ||
        // Not whole, it holds for the land and the walkers it was made for.
        (!dist.whole &&
          (o.distVersion !== f.cellVersion ||
            !walkers.every((c) => dist!.has(c))))
      ) {
        dist = this.distances(f, o.goals, false, walkers);
        this.setDistances(f, o, dist);
      } else if (o.distVersion !== f.cellVersion) {
        // Only gains since: extending gives the very same distances.
        dist.extend(f.held, f.gained);
        o.distVersion = f.cellVersion;
      }
      // Less than a soldier walks no further.
      for (const [c, m] of o.carried) {
        if (m >= 1) continue;
        o.carried.delete(c);
        this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      }
      if (o.boat !== null) {
        if (this.boards(p, f, o, dist)) done.push(o);
        continue;
      }
      let landedAt = -1;
      /** Those who are where nobody is waited for any more. */
      const tooMany: Leftover[] = [];
      this.walk(
        f,
        o,
        dist,
        this.cellOf(o.target),
        (c, m, from) => {
          const more = this.arrive(f, o, c, m);
          if (more > 0) tooMany.push([c, more, from === c]);
          if (o.embark < 0) return;
          o.landed += m;
          landedAt = c;
        },
        (c, m) => this.setRest(f, c, (f.rest.get(c) ?? 0) + m),
      );
      if (tooMany.length > 0) this.sendOn(f, o, tooMany);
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
    this.columns.step(p, f, this.stepCount);
    // Every way now covers the cells gained so far.
    f.gained.length = 0;
  }

  /**
   * A step of those a boat waits for. True once it leaves: they are all there,
   * or it waited long enough. Those who are late stay where they stand.
   */
  private boards(
    p: Player,
    f: PlayerField,
    o: FieldOrder,
    dist: CellDistances,
  ): boolean {
    const boat = o.boat!;
    const there = new Map<number, number>();
    const rest = (c: number, m: number) => this.setRest(f, c, restOf(f, c) + m);
    this.walk(
      f,
      o,
      dist,
      this.cellOf(o.target),
      (c, m) => there.set(c, (there.get(c) ?? 0) + m),
      rest,
      BOARD_REACH,
    );
    o.landed = sum(there);
    if (o.carried.size > 0 && this.stepCount < boat.by) {
      // They wait on the shore for the others.
      for (const [c, m] of there) o.carried.set(c, m);
      return false;
    }
    this.stop(f, o);
    for (const [c, m] of there) rest(c, m);
    if (this.onEmbark === null) return true;
    this.onEmbark(p, o.embark, o.landed, boat.coast, true);
    return true;
  }

  /**
   * Whether distances over its land must be built anew, those it gained being
   * no longer enough. (Around what is in peril, a gain changes the way round.)
   */
  waysLost(
    f: PlayerField,
    known: { distVersion: number; distLoss: number },
  ): boolean {
    const { cells } = this.perils.threat(f);
    return (
      known.distLoss !== f.lossVersion ||
      (cells.length > 0 && known.distVersion !== f.cellVersion)
    );
  }

  /** Forgets marchCostTo's answers once the season or the land changed. */
  keepCosts(): void {
    const season = this.mg.config().seasonAt(this.mg.ticks());
    const terrain = this.mg.map().terrainVersion();
    if (this.costSeason === season && this.costTerrain === terrain) return;
    this.costSeason = season;
    this.costTerrain = terrain;
    this.costs.fill(0);
  }

  /** What it costs an army to walk into a cell, as its middle is today. */
  private marchCostTo(cell: number): number {
    const known = this.costs[cell];
    if (known !== 0) return known;
    const map = this.mg.map();
    const centre = this.cellCentre(cell);
    const ground = this.mg.config().groundAt(map, centre, this.mg.ticks());
    return (this.costs[cell] = fieldMarchCost(map, centre, ground));
  }

  /**
   * The neighbour one step nearer the goals (`dist` one less) that lies
   * nearest `aim`, so the army walks straight; -1 if none.
   */
  private nextCell(
    c: number,
    d: number,
    dist: CellDistances,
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
      if (dist.at(x, y) !== d - 1) continue;
      const n = y * this.cw + x;
      let e = (x - ax) * (x - ax) + (y - ay) * (y - ay);
      if (this.perils.shuns(n)) e += FAR;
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
      o.due = null;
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
   * Breadth-first cell distances to the goals over the player's cells, round
   * those in peril wherever there is a way; to the nearest safe land when the
   * goals are in peril too, unless they `hold` them. Given the cells some walk
   * `from`, it may know no more than the way of those.
   */
  distances(
    f: PlayerField,
    goals: number[],
    hold = false,
    from: readonly number[] | null = null,
  ): CellDistances {
    const to = hold ? goals : this.perils.safe(f, goals);
    const { cells } = this.perils.threat(f);
    return CellDistances.from(f.held, to, this.cw, cells, from);
  }

  /** `m` of `o` are at its goal `c`. Returns how many can't stay there. */
  private arrive(f: PlayerField, o: FieldOrder, c: number, m: number): number {
    if (o.kind === OrderKind.Spread || o.kind === OrderKind.Line) {
      // The guard's walkers settle where they reach the border.
      const room = o.due === null ? m : (o.due.get(c) ?? 0);
      let n = Math.min(m, room);
      // Those G put there don't count: the guard weighs its own men only.
      const has = (f.rest.get(c) ?? 0) - (f.stay.get(c) ?? 0) + n;
      // A few too many, that nobody could see: they stay.
      if (m - n < has * STAY_SHARE) n = m;
      if (n > 0) this.setRest(f, c, (f.rest.get(c) ?? 0) + n);
      o.due?.set(c, Math.max(0, room - n));
      return m - n;
    }
    // A G's troops stay where it put them: the guard leaves them alone.
    const stay = o.kind === OrderKind.Move;
    if (o.spreadGoals && o.goals.length > 1) {
      // Along the border stretch, mostly near where it arrived.
      const goals = this.perils
        .safe(f, o.goals)
        .filter((g) => this.cheb(g, c) <= 2 * BORDER_HALF_WIDTH);
      let total = 0;
      const w: number[] = [];
      for (const g of goals) {
        const v = 1 / (1 + this.cheb(g, c));
        w.push(v);
        total += v;
      }
      for (let i = 0; i < goals.length; i++) {
        const g = goals[i];
        const v = (m * w[i]) / total;
        this.setRest(f, g, (f.rest.get(g) ?? 0) + v);
        if (stay) this.addStay(f, g, v);
      }
      return 0;
    }
    this.blob(f, c, m, 1, stay);
    return 0;
  }

  /**
   * Those of `o` whose goal is full walk on along its goals, a cell a step,
   * to one near by that waits for some; when none does, to the nearest of all
   * the others, and when none does at all, they stay.
   */
  private sendOn(f: PlayerField, o: FieldOrder, them: Leftover[]): void {
    const due = o.due!;
    const put = (c: number, m: number) =>
      o.carried.set(c, (o.carried.get(c) ?? 0) + m);
    let open: number[] | null = null;
    for (const [c, m, waited] of them) {
      const way = this.along(f, due, c);
      if (way === null) {
        open ??= o.goals.filter((g) => due.get(g)! >= 1);
        if (open.length > 0) put(c, m);
        else this.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      } else if (waited) {
        const more = this.arrive(f, o, way[0], m);
        if (!(more > 0)) continue;
        put(way[0], more);
        if (way[1] >= 0) o.next.set(way[0], way[1]);
      } else {
        // Just there: that was their step.
        put(c, m);
        o.next.set(c, way[0]);
      }
    }
    if (open === null || open.length === 0) return;
    o.goals = open;
    o.due = new Map(open.map((g) => [g, due.get(g)!]));
    o.dist = null;
  }

  /**
   * The way from `c` over the cells of `due` that touch, to the nearest that
   * waits for a soldier at least: its first two cells (-1: it has only one).
   * Null when none within ALONG_CELLS does.
   */
  private along(
    f: PlayerField,
    due: ReadonlyMap<number, number>,
    c: number,
  ): readonly [first: number, second: number] | null {
    const seen = new Set([c]);
    let edge: (readonly [cell: number, first: number, second: number])[] = [
      [c, -1, -1],
    ];
    for (let far = 0; far < ALONG_CELLS && edge.length > 0; far++) {
      const on: typeof edge = [];
      for (const [at, first, second] of edge) {
        const x = at % this.cw;
        for (let i = 0; i < 8; i++) {
          const nx = x + NX[i];
          const n = at + NX[i] + NY[i] * this.cw;
          if (nx < 0 || nx >= this.cw || seen.has(n)) continue;
          const room = due.get(n);
          if (room === undefined) continue;
          if (this.perils.behind(f, n) !== n) continue;
          seen.add(n);
          const one = far === 0 ? n : first;
          const two = far === 1 ? n : second;
          if (room >= 1) return [one, two];
          on.push([n, one, two]);
        }
      }
      edge = on;
    }
    return null;
  }

  /** `m` soldiers for `goals`, where one can stay: each its share by its
   *  land. */
  private shareOut(
    f: PlayerField,
    goals: readonly number[],
    m: number,
    to: Map<number, number>,
  ): void {
    const cells = this.perils.safe(f, goals);
    const all = this.landOf(f, cells);
    for (const c of cells) {
      const l = f.land.get(c) ?? 0;
      if (l > 0) to.set(c, (to.get(c) ?? 0) + (m * l) / all);
    }
  }

  /**
   * Set by ArmyFieldExecution: those G let go over a country attack it. Its
   * attack takes over the order `crowd`, with all who are in it.
   */
  onLaunch:
    | ((
        p: Player,
        targetSmallID: number,
        front: TileRef,
        troops: number,
        crowd: number,
      ) => void)
    | null = null;

  /**
   * Set by ArmyFieldExecution: boats take `troops` (the army just gathered
   * on the coast) to `tile` beyond the sea. `ordered`: the boat was waiting
   * for them, and has its place among those at sea.
   */
  onEmbark:
    | ((
        p: Player,
        tile: TileRef,
        troops: number,
        from: TileRef,
        ordered?: boolean,
      ) => void)
    | null = null;

  /**
   * Makes the field add up to the player's troops: new troops join the
   * posture (evenly on the border, or where the last G sent the army);
   * missing ones leave every cell in proportion.
   */
  settle(p: Player, f: PlayerField): void {
    const delta = p.troops() + f.owed - f.total();
    if (Math.abs(delta) < 1e-6) return;
    if (delta > 0) {
      const cells = this.perils.safe(f, this.postureCells(p, f));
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
      const weights = new Float64Array(cells.length);
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        const w =
          (f.land.get(c) ?? 0) *
          (f.postureEnemy.has(c)
            ? ENEMY_BORDER_WEIGHT
            : f.postureBank.has(c)
              ? BANK_BORDER_WEIGHT
              : 1);
        weights[i] = w;
        all += w;
      }
      if (!(all > 0)) return;
      for (let i = 0; i < cells.length; i++) {
        const v = weights[i];
        if (!(v > 0)) continue;
        const c = cells[i];
        this.setRest(f, c, (f.rest.get(c) ?? 0) + (delta * v) / all);
      }
      return;
    }
    let need = -delta;
    let rest = 0;
    f.rest.forEach((v) => (rest += v));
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
      const line = this.lineOf(p, f);
      this.setPosture(f, line.cells, true, line.factor);
      cells = f.posture;
    }
    return cells;
  }

  // ---- for the client -----------------------------------------------

  /**
   * The darkness (0..255) of every (owner, cell) that changed since the last
   * call: the owner's soldiers who stand there, on guard or at a front, on the
   * one scale of ArmyShade (those on the way are told one by one: armyNews).
   * On a border it is that of the cells around, so two armies face to face
   * are as dark as they are strong. Of the players stepped in `phase`, all of
   * them without one.
   */
  delta(phase = -1): FieldDelta {
    const out: FieldDelta = { owners: [], cells: [], values: [] };
    const players = phase < 0 ? this.mg.allPlayers() : this.inPhase(phase);
    for (const p of players) {
      const f = phase < 0 ? undefined : this.players.get(p.smallID());
      // Key G: told more often than that (ArmyFieldExecution).
      if (f !== undefined && this.pull.active(f)) continue;
      this.deltaOf(p, out);
    }
    return out;
  }

  /**
   * The same of those whose soldiers were set off or stopped since they were
   * last told of: seen where they stood and on their way at once, or in
   * neither place, they would be too many or too few.
   */
  deltaOfStirred(out: FieldDelta): void {
    for (const f of this.players.values()) {
      if (!f.stirred && !this.pull.active(f)) continue;
      const p = this.mg.playerBySmallID(f.smallID);
      if (p.isPlayer()) this.deltaOf(p as Player, out);
    }
  }

  deltaOf(p: Player, out: FieldDelta): void {
    const id = p.smallID();
    const f = this.players.get(id);
    if (f !== undefined) f.stirred = false;
    let sent = this.sent.get(id);
    if (f === undefined || !p.isAlive() || p.numTilesOwned() === 0) {
      for (const c of sent?.keys() ?? []) tell(out, id, c, 0);
      this.sent.delete(id);
      return;
    }
    if (sent === undefined) this.sent.set(id, (sent = new CellMap(this.cw)));
    /** Those who stand at a front, or under G. */
    const fronts = this.fronts;
    fronts.clear();
    const stand = (c: number, m: number) => {
      fronts.set(c, (fronts.get(c) ?? 0) + m);
    };
    for (const col of f.columns) {
      for (const [c, m] of col.arrived) stand(c, m);
    }
    for (const o of f.orders) {
      for (const [c, m] of o.carried) if (!o.next.has(c)) stand(c, m);
    }
    const { holders, cw } = this;
    /** Whether another country's land is next to its own in that cell. */
    const atBorder = (c: number) => {
      if (holders[c] > 1) return true;
      const x = c % cw;
      return (
        (x > 0 && holders[c - 1] > 0 && !f.land.has(c - 1)) ||
        (x < cw - 1 && holders[c + 1] > 0 && !f.land.has(c + 1)) ||
        (c >= cw && holders[c - cw] > 0 && !f.land.has(c - cw)) ||
        (c + cw < holders.length && holders[c + cw] > 0 && !f.land.has(c + cw))
      );
    };
    /** How many cells are told something else than nothing. */
    let shown = 0;
    const show = (c: number, border: boolean) => {
      const v = border
        ? shadeOf((f.rest.around(c) + fronts.around(c)) / SHADE_WINDOW_TILES)
        : shadeOf(
            ((f.rest.get(c) ?? 0) + (fronts.get(c) ?? 0)) / (CELL * CELL),
          );
      if (v > 0) {
        shown++;
        if (sent.get(c) !== v) {
          sent.set(c, v);
          tell(out, id, c, v);
        }
      } else if (sent.delete(c)) {
        tell(out, id, c, 0);
      }
    };
    /** 1 for a cell told of, 0 for one only known not to be at a border. */
    const seen = this.shown;
    seen.clear();
    const once = (c: number) => {
      const known = seen.get(c);
      if (known === 1 || !f.land.has(c)) return;
      seen.set(c, 1);
      const border = known === undefined && atBorder(c);
      show(c, border);
      // The soldiers around a border cell are its own too: its neighbours
      // there show them even where none stands.
      if (!border) return;
      const x = c % cw;
      for (let k = 0; k < 8; k++) {
        const nx = x + NX[k];
        const n = c + NX[k] + NY[k] * cw;
        if (nx < 0 || nx >= cw || n < 0 || n >= holders.length) continue;
        if (seen.has(n) || !f.land.has(n)) continue;
        const beside = atBorder(n);
        seen.set(n, beside ? 1 : 0);
        if (beside) show(n, true);
      }
    };
    f.rest.forEach((_, c) => once(c));
    fronts.forEach((_, c) => once(c));
    // The cells it left, or lost.
    if (sent.size > shown) {
      for (const c of [...sent.keys()]) {
        if (seen.get(c) === 1) continue;
        sent.delete(c);
        tell(out, id, c, 0);
      }
    }
    if (sent.size === 0) this.sent.delete(id);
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
        f.columns.length === 0 &&
        f.lost.length === 0 &&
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
        ...(f.posts.size > 0
          ? {
              posts: [...f.posts].flatMap(([c, { at, soldiers }]) => [
                c,
                at,
                soldiers,
              ]),
            }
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
          goals: [...o.goals],
          ...(o.due !== null
            ? { due: o.goals.map((c) => o.due!.get(c) ?? 0) }
            : {}),
          spreadGoals: o.spreadGoals,
          cells: [...o.carried.keys()],
          mass: [...o.carried.values()],
          prog: [...o.carried.keys()].map((c) => o.prog.get(c) ?? 0),
          ...(o.embark >= 0 ? { embark: o.embark } : {}),
          // Boats: mass on the coast.
          ...(o.landed !== 0 ? { landed: o.landed } : {}),
          ...(o.boat !== null ? { boat: { ...o.boat } } : {}),
          ...(o.pull !== null
            ? {
                pull: {
                  ...o.pull,
                  // Whether it looks at its way again at its next step.
                  // (Just restored, it still says so itself.)
                  stale: o.pull.stale ?? o.distVersion !== f.cellVersion,
                },
              }
            : {}),
        })),
        ...(f.columns.length > 0 ? { columns: this.columns.toState(f) } : {}),
        ...(f.lost.length > 0
          ? { lost: f.lost.map((l) => ({ ...l, tiles: [...l.tiles] })) }
          : {}),
        ...(f.owed !== 0 ? { owed: f.owed } : {}),
      });
    }
    return {
      nextOrderId: this.nextOrderId,
      stepCount: this.stepCount,
      players,
      perils: this.perils.toState(),
    };
  }

  fromState(s: ArmyFieldState): void {
    this.players.clear();
    this.sent.clear();
    this.landBuilt = false;
    this.perils.fromState(s.perils);
    this.nextOrderId = s.nextOrderId;
    this.stepCount = s.stepCount;
    for (const ps of s.players) {
      const f = new PlayerField(ps.id, this.cw);
      for (let i = 0; i < ps.restCells.length; i++) {
        f.rest.set(ps.restCells[i], ps.restMass[i]);
      }
      const sc = ps.stayCells ?? [];
      for (let i = 0; i < sc.length; i++) {
        f.stay.set(sc[i], ps.stayMass?.[i] ?? 0);
      }
      for (let i = 0; i < (ps.posts?.length ?? 0); i += 3) {
        const [c, at, soldiers] = ps.posts!.slice(i, i + 3);
        f.posts.set(c, { at, soldiers });
      }
      f.posture = [...(ps.posture ?? [])];
      f.postureSpread = ps.postureSpread ?? true;
      f.postureEnemy = new Set(ps.postureEnemy ?? []);
      f.postureBank = new Set(ps.postureBank ?? []);
      f.owed = ps.owed ?? 0;
      this.columns.fromState(f, ps.columns ?? []);
      f.lost = (ps.lost ?? []).map((l) => ({ ...l, tiles: [...l.tiles] }));
      for (const os of ps.orders) {
        if (os.kind === OLD_REINFORCEMENTS) {
          // They wait where they are for the next click.
          os.cells.forEach((c, i) =>
            f.rest.set(c, (f.rest.get(c) ?? 0) + os.mass[i]),
          );
          continue;
        }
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
          goals: [...os.goals],
          due:
            os.due === undefined
              ? null
              : new Map(os.goals.map((c, i) => [c, os.due![i]])),
          spreadGoals: os.spreadGoals,
          carried,
          prog,
          embark: os.embark ?? -1,
          landed: os.landed ?? 0,
          boat: os.boat !== undefined ? { ...os.boat } : null,
          pull: os.pull !== undefined ? { ...os.pull } : null,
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
  /** None in a save from before soldiers minded the weather. */
  perils?: PerilsSave;
  players: {
    id: number;
    restCells: number[];
    restMass: number[];
    stayCells?: number[];
    stayMass?: number[];
    /** Three numbers each: PlayerField.posts. */
    posts?: number[];
    posture?: number[];
    postureSpread?: boolean;
    postureEnemy?: number[];
    postureBank?: number[];
    columns?: ColumnSave[];
    lost?: LostGround[];
    owed?: number;
    orders: {
      id: number;
      kind: number;
      target: number;
      goals: number[];
      due?: number[];
      spreadGoals: boolean;
      cells: number[];
      mass: number[];
      prog?: number[];
      embark?: number;
      landed?: number;
      boat?: BoatWait;
      pull?: PullState;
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
