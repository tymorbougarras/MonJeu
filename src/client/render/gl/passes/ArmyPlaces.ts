/**
 * ArmyPlaces — what the drawing of the armies is told, whoever works it out:
 * for each cell of the map and each army in it (two at the most), how dark
 * those who stand there make the land, how many walk through it and which way.
 * Nothing else of the game comes in, and as dark or as many dots mean as many
 * soldiers in every country.
 *
 * It goes from what it was at the last step to what it is now as the ticks go
 * by, so a paused game stands still.
 */

import {
  FIGHT_FIELDS,
  WALKER_FIELDS,
} from "@sovnation/engine-api/game/GameUpdates";
import { shadeOf, soldiersOf } from "@sovnation/engine-lib/game/ArmyShade";

/** Soldiers a dot is worth for each half tile of its side, squared. */
export const SOLDIERS_A_DOT = 500;
/** Side of the smallest dot, in tiles. */
export const LEAST_DOT = 0.5;
/** Tiles a tick at the most, for troops on the move. */
export const FASTEST = 4;
/** The most that is told of those who walk through a cell. */
const MOST = 255;

/** A place where two armies fight, for the drawing. */
export interface Clash {
  cell: number;
  attacker: number;
  defender: number;
  /** 0..1: how hard they fight. */
  heat: number;
  /** -1..1: how well it goes for the attacker. */
  edge: number;
}

/** Changes of the shade of the armies: three lists, side by side. */
export interface Shades {
  owners: readonly number[];
  cells: readonly number[];
  /** 0..255 (ArmyShade) */
  values: readonly number[];
}

export class ArmyPlaces {
  readonly cw: number;
  readonly ch: number;
  /**
   * Two texels a cell, as the graphics card reads them (RGBA16UI): who, and
   * the shade of those who stand, [owner A, before << 8 | now, owner B, ...];
   * and how many walk, [before << 8 | now, way, ...]: 255 for a dot on every
   * pixel, way = angle << 8 | pace. Those who walk and find no pixel left
   * darken the land, as if they stood there: a dense crowd hides nobody.
   */
  readonly standing: Uint16Array;
  readonly walking: Uint16Array;
  /** Bumped whenever they change. */
  version = 0;
  clashes: readonly Clash[] = [];
  clashVersion = 0;

  /** The cells whose texels say two different things. */
  private changed = new Set<number>();
  /** How dark those who stand are, as last told, by army and cell (keyOf). */
  private readonly shades = new Map<number, number>();
  /** Those who walk, by army and cell too. */
  private readonly walks = new Map<number, Walk>();
  /** Those of `shades` with no room in their cell, for two larger armies. */
  private readonly left = new Set<number>();
  private stepTick = -1;
  private stepTicks = 1;
  private lastTick = -1;
  private lastTickAt = 0;
  private tickMs = 100;

  constructor(
    mapW: number,
    mapH: number,
    readonly cell: number,
  ) {
    this.cw = Math.ceil(mapW / cell);
    this.ch = Math.ceil(mapH / cell);
    this.standing = new Uint16Array(this.cw * this.ch * 4);
    this.walking = new Uint16Array(this.cw * this.ch * 4);
  }

  /**
   * A step of the armies, over the next `stepTicks` ticks: what changed among
   * those who stand, and all those who walk, WALKER_FIELDS numbers each: [owner,
   * column, cell, next cell, way into it (0..1), soldiers, tiles a tick].
   */
  step(
    tick: number,
    stepTicks: number,
    shades: Shades,
    walkers: ArrayLike<number> = [],
  ): void {
    const { standing: st, walking: wk } = this;
    const before = this.changed;
    this.changed = new Set();
    for (const c of before) {
      for (const k of [c * 4, c * 4 + 2]) {
        if (st[k] === 0) continue;
        st[k + 1] = again(st[k + 1] & 255);
        wk[k] = again(wk[k] & 255);
        if (st[k + 1] === 0 && wk[k] === 0) st[k] = 0;
      }
    }
    const { owners, cells, values } = shades;
    const told = new Set<number>(this.left);
    for (const key of this.walks.keys()) told.add(key);
    for (let i = 0; i < cells.length; i++) {
      told.add(this.hear(owners[i], cells[i], values[i]));
    }
    // Those who walk are told whole each time.
    this.walks.clear();
    this.gather(walkers);
    for (const key of this.walks.keys()) told.add(key);
    // At the first look they are there, they don't come out of nothing.
    const way = this.stepTick < 0 ? 1 : 0;
    for (const key of told) this.put(key, way);
    // The tick it tells of is over: they go on from now.
    this.stepTick = Math.max(tick, this.lastTick);
    this.stepTicks = Math.max(1, stepTicks);
    this.version++;
  }

  /**
   * What changed of one army since then, before the next step (key G): from
   * how it is drawn now it goes on to there, and gets there as the others
   * finish theirs.
   */
  between(
    tick: number,
    owner: number,
    shades: Omit<Shades, "owners">,
    walkers: ArrayLike<number>,
  ): void {
    const { cells, values } = shades;
    const told = new Set<number>();
    for (const [key, w] of this.walks) {
      if (w.owner !== owner) continue;
      told.add(key);
      this.walks.delete(key);
    }
    for (let i = 0; i < cells.length; i++) {
      told.add(this.hear(owner, cells[i], values[i]));
    }
    this.gather(walkers);
    for (const [key, w] of this.walks) if (w.owner === owner) told.add(key);
    const now = Math.max(tick, this.lastTick);
    const way = Math.min(1, (now - this.stepTick) / this.stepTicks);
    for (const key of told) this.put(key, this.stepTick < 0 ? 1 : way);
    this.version++;
  }

  /** That army's shade in that cell, as told. */
  private hear(owner: number, cell: number, shade: number): number {
    const key = keyOf(cell, owner);
    const v = byte(shade);
    if (v > 0) this.shades.set(key, v);
    else this.shades.delete(key);
    return key;
  }

  /**
   * Has the texels of an army's cell go, from `way` (0..1) of this step on,
   * from what they show there to what was told.
   */
  private put(key: number, way: number): void {
    const { standing: st, walking: wk } = this;
    const cell = Math.floor(key / OWNERS);
    const w = this.walks.get(key);
    const full = this.fullOfWalkers();
    const soldiers = w?.soldiers ?? 0;
    const walk = byte((Math.min(soldiers, full) / full) * MOST);
    let shade = this.shades.get(key) ?? 0;
    const more = (soldiers - full) / this.cell ** 2;
    if (more > 0) shade = Math.max(shade, shadeOf(soldiersOf(shade) + more));
    this.left.delete(key);
    const k = this.slot(cell, key % OWNERS, shade + walk);
    if (k < 0) {
      if (shade > 0) this.left.add(key);
      return;
    }
    st[k + 1] = onward(st[k + 1], shade, way);
    wk[k] = onward(wk[k], walk, way);
    if (w !== undefined && walk > 0) {
      wk[k + 1] = wayOf(w.x / w.soldiers, w.y / w.soldiers);
    }
    this.changed.add(cell);
  }

  /** Soldiers on the move that put a dot on every pixel of a cell. */
  fullOfWalkers(): number {
    return SOLDIERS_A_DOT * (this.cell / LEAST_DOT) ** 2;
  }

  /** Adds up by army and cell those who walk: each group is a little in its
   *  cell, a little in the next. */
  private gather(walkers: ArrayLike<number>): void {
    const { cw } = this;
    // Twice a second, thousands of them: nothing is made for each.
    for (let i = 0; i + WALKER_FIELDS <= walkers.length; i += WALKER_FIELDS) {
      const owner = walkers[i];
      const cell = walkers[i + 2];
      const next = walkers[i + 3];
      const into = walkers[i + 4];
      const soldiers = walkers[i + 5];
      const dx = (next % cw) - (cell % cw);
      const dy = Math.floor(next / cw) - Math.floor(cell / cw);
      const pace = walkers[i + 6] / (Math.hypot(dx, dy) || 1);
      this.add(owner, cell, soldiers * (1 - into), dx * pace, dy * pace);
      this.add(owner, next, soldiers * into, dx * pace, dy * pace);
    }
  }

  /** `n` more of an army walk through a cell, that way. */
  private add(owner: number, at: number, n: number, x: number, y: number) {
    if (!(n > 0)) return;
    const key = keyOf(at, owner);
    let w = this.walks.get(key);
    if (w === undefined) {
      this.walks.set(key, (w = { cell: at, owner, soldiers: 0, x: 0, y: 0 }));
    }
    w.soldiers += n;
    w.x += x * n;
    w.y += y * n;
  }

  /** Where they fight now: FIGHT_FIELDS numbers each (ArmyFieldUpdate). */
  fight(fights: readonly number[]): void {
    if (fights.length === 0 && this.clashes.length === 0) return;
    const clashes: Clash[] = [];
    for (let i = 0; i + FIGHT_FIELDS <= fights.length; i += FIGHT_FIELDS) {
      const defender = fights[i + 2];
      const ratio = fights[i + 3];
      const edge = Math.log2(Math.max(0.01, ratio)) / EDGE_DOUBLINGS;
      clashes.push({
        cell: fights[i],
        attacker: fights[i + 1],
        defender,
        // The hardest where they are as many.
        heat: defender === 0 ? 0.3 : 1 - 0.4 * Math.min(1, Math.abs(edge)),
        edge: Math.min(1, Math.max(-1, edge)),
      });
    }
    this.clashes = clashes.sort((a, b) => a.heat - b.heat);
    this.clashVersion++;
  }

  /** How dark (0..1) those who stand make that tile; about. */
  denseAt(x: number, y: number): number {
    const c = this.cellAt(x, y);
    if (c < 0) return 0;
    const { standing: st } = this;
    return Math.max(st[c * 4 + 1] & 255, st[c * 4 + 3] & 255) / 255;
  }

  /** How dark (0..255) `owner`'s army is around a tile: the darkest of its
   *  cell and the four next to it. */
  darknessAround(owner: number, x: number, y: number): number {
    const { standing: st } = this;
    let most = 0;
    for (const [dx, dy] of AROUND) {
      const c = this.cellAt(x + dx * this.cell, y + dy * this.cell);
      if (c < 0) continue;
      for (const k of [c * 4, c * 4 + 2]) {
        if (st[k] === owner) most = Math.max(most, st[k + 1] & 255);
      }
    }
    return most;
  }

  private cellAt(x: number, y: number): number {
    const i = Math.floor(x / this.cell);
    const j = Math.floor(y / this.cell);
    if (i < 0 || j < 0 || i >= this.cw || j >= this.ch) return -1;
    return j * this.cw + i;
  }

  /** Where that army goes in its cell: its own place, a free one, or that of
   *  a smaller one. -1: nowhere, it is the smallest of three. */
  private slot(cell: number, owner: number, much: number): number {
    const { standing: st, walking: wk } = this;
    const k = cell * 4;
    if (!(k >= 0 && k < st.length)) return -1;
    let least = -1;
    let leastMen = Infinity;
    for (const at of [k, k + 2]) {
      if (st[at] === owner) return at;
      const men = st[at] === 0 ? -1 : (st[at + 1] & 255) + (wk[at] & 255);
      if (men < leastMen) {
        least = at;
        leastMen = men;
      }
    }
    if (much === 0 || leastMen >= much) return -1;
    const other = keyOf(cell, st[least]);
    if (st[least] !== 0 && this.shades.has(other)) this.left.add(other);
    st[least] = owner;
    st[least + 1] = wk[least] = wk[least + 1] = 0;
    return least;
  }

  /** About how many dots those cells call for, in cells full of them; those
   *  who stand too, or only those who walk. */
  amount(x0: number, y0: number, w: number, h: number, all = true): number {
    let sum = 0;
    for (let y = y0; y < y0 + h; y++) {
      const end = (y * this.cw + x0 + w) * 4;
      for (let k = (y * this.cw + x0) * 4; k < end; k += 4) {
        const a = COVERED[this.standing[k + 1] & 255];
        const b = COVERED[this.standing[k + 3] & 255];
        const walk = (this.walking[k] & 255) + (this.walking[k + 2] & 255);
        // Two armies in a cell share its land.
        if (all) sum += a && b ? (a + b) / 2 : a + b;
        sum += walk;
      }
    }
    return sum / MOST;
  }

  /** A game tick arrived (never while paused). */
  onTick(tick: number, nowMs: number): void {
    if (tick === this.lastTick) return;
    if (this.lastTick >= 0 && tick === this.lastTick + 1) {
      const dt = nowMs - this.lastTickAt;
      if (dt > 0 && dt < 1000) this.tickMs = this.tickMs * 0.8 + dt * 0.2;
    }
    this.lastTick = tick;
    this.lastTickAt = nowMs;
  }

  /** Game ticks, with the way into the next one. It stops there: a paused
   *  game stands still. */
  clock(nowMs: number): number {
    const part = (nowMs - this.lastTickAt) / this.tickMs;
    return Math.max(0, this.lastTick) + Math.min(1, Math.max(0, part));
  }

  /** How far (0..1) the drawing is from the step before to this one. */
  alpha(nowMs: number): number {
    if (this.stepTick < 0) return 1;
    const a = (this.clock(nowMs) - this.stepTick) / this.stepTicks;
    return Math.min(1, Math.max(0, a));
  }
}

/** The share of the land the dots of the darkest army at rest cover; and how
 *  much faster than the shade they thicken (army-cover.glsl). */
export const COVER = 0.9;
export const COVER_BEND = 1.6;
const COVERED = Uint8Array.from(
  { length: 256 },
  (_, v) => COVER * (v / 255) ** COVER_BEND * 255,
);

/** A cell and the four next to it. */
const AROUND = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** So many times twice the other's soldiers is as well as it can go. */
const EDGE_DOUBLINGS = 1.5;

interface Walk {
  cell: number;
  owner: number;
  soldiers: number;
  /** The sum of their ways, tiles a tick. */
  x: number;
  y: number;
}

function byte(v: number): number {
  return Math.min(255, Math.max(0, Math.round(v)));
}

/** The same before and now. */
function again(v: number): number {
  return (v << 8) | v;
}

/** From what [before << 8 | now] shows at `way` (0..1), on to `to`; those who
 *  come where nobody was are ahead of that, as far as `way` is. */
function onward(pair: number, to: number, way: number): number {
  if (way >= 1) return again(to);
  const now = pair & 255;
  const shown = (pair >> 8) * (1 - way) + now * way;
  return (byte((shown - to * way) / (1 - way)) << 8) | to;
}

/** A place in the lists for each army of each cell. */
const OWNERS = 4096;
function keyOf(cell: number, owner: number): number {
  return cell * OWNERS + owner;
}

function wayOf(x: number, y: number): number {
  const pace = Math.hypot(x, y);
  if (pace === 0) return 0;
  const angle = Math.atan2(y, x) / (2 * Math.PI);
  return (
    (Math.floor((angle - Math.floor(angle)) * 256) << 8) |
    byte((pace / FASTEST) * 255)
  );
}
