import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  FRONT_REACH,
  FRONTS_MOST,
  JOIN_REACH,
  TAKE_FIRST,
} from "@sovnation/engine-lib/game/Balance";
import { frontCells } from "@sovnation/engine-lib/game/Contact";
import type { CellDistances } from "./ArmyCells";
import {
  type ArmyField,
  FIELD_STEP,
  type FieldOrder,
  type PlayerField,
  type Walkers,
} from "./ArmyField";
import { contactsOf } from "./Contacts";
import type { Game, Player } from "./Game";

/**
 * SovNation: the soldiers of an attack. A click takes its share out of the
 * guard, nearest first (plan, send); they walk to a stretch of the border, as
 * wide as the size of the country allows, and fight once they stand on it.
 * What is seen marching is what will fight, one by one: an attack has no other
 * soldiers than its column's (Attack.troops()).
 */

/** Steps between two looks at where the front is now (2 s). */
const LOOK_EVERY = 4;
/** Free land: those this near (cells) take part, it moves faster than they do. */
const FREE_REACH = 2;

/** Those of one attack: on the way, or arrived. */
export class Column implements Walkers {
  carried = new Map<number, number>();
  prog = new Map<number, number>();
  next = new Map<number, number>();
  /** Standing on the stretch: they fight. */
  arrived = new Map<number, number>();
  /** The own cells they fight from. */
  stretch: number[] = [];
  /** Grows each time the stretch is looked at again. */
  looks = 0;
  /** There is no border left to fight on. */
  gone = false;
  /** Cut off on the way since last told: they went back to the guard. */
  cut = 0;
  /** Lost with their land under them, since last told. */
  trapped = 0;
  // Not stored.
  /** Its places as last counted: cell, attackers a defender, the reverse. */
  fights: number[] = [];
  /** 1: it advances somewhere; -1: it falls back; 0: it holds. */
  way = 0;
  dist: CellDistances | null = null;
  distVersion = -1;
  distLoss = -1;
  private sums: { front: number; coming: number } | null = null;

  constructor(
    readonly id: number,
    readonly owner: number,
    readonly target: number,
    /** The own border tile in the middle of the stretch. */
    public front: TileRef,
    /** The id of its attack. */
    public attack: string,
  ) {}

  /** To be called after any change of `carried` or `arrived`. */
  changed(): void {
    this.sums = null;
  }

  private count(): { front: number; coming: number } {
    if (this.sums === null) {
      let front = 0;
      let coming = 0;
      for (const m of this.arrived.values()) front += m;
      for (const m of this.carried.values()) coming += m;
      this.sums = { front, coming };
    }
    return this.sums;
  }

  atFront(): number {
    return this.count().front;
  }

  coming(): number {
    return this.count().coming;
  }

  total(): number {
    const { front, coming } = this.count();
    return front + coming;
  }

  /** Leaves `k` (0..1) of everyone. */
  scale(k: number): void {
    scale(this.arrived, k);
    scale(this.carried, k);
    this.changed();
  }

  /** `dead` fewer among those at the front, the same share everywhere. */
  lose(dead: number): void {
    const front = this.atFront();
    if (!(dead > 0) || !(front > 0)) return;
    scale(this.arrived, Math.max(0, 1 - dead / front));
    this.changed();
  }
}

export function scale(cells: Map<number, number>, k: number): void {
  for (const [c, m] of cells) {
    const left = m * k;
    if (left > 1e-9) cells.set(c, left);
    else cells.delete(c);
  }
}

/** Where a click strikes. */
export interface Aim {
  target: number;
  front: TileRef;
  stretch: number[];
  /** The running column it strengthens. */
  joins: Column | null;
}

/** What a click would do: where it strikes, and who goes. */
export interface Plan extends Aim {
  dist: CellDistances;
  /** Soldiers taken, by cell, the nearest first. */
  takes: [cell: number, soldiers: number][];
  /** Or those G held: that very crowd goes, nobody else. */
  crowd: FieldOrder | null;
  total: number;
}

export interface ColumnSave {
  id: number;
  target: number;
  front: number;
  attack: string;
  stretch: number[];
  looks: number;
  gone: boolean;
  cut: number;
  trapped: number;
  cells: number[];
  mass: number[];
  prog: number[];
  frontCells: number[];
  frontMass: number[];
}

/** Tiles of ours, and those of one other owner's they touch, in pairs. */
export interface Touch {
  readonly ours: TileRef[];
  readonly theirs: TileRef[];
  /** The cell of each of `ours`. */
  readonly cells: number[];
}
const NO_TOUCH: Touch = { ours: [], theirs: [], cells: [] };

export class ArmyColumns {
  /** touch(): what was read of each country, and when. */
  private readonly read = new Map<
    number,
    { tick: number; by: Map<number, Touch> }
  >();

  constructor(
    private readonly mg: Game,
    private readonly af: ArmyField,
  ) {}

  // ---- a click ----------------------------------------------------------

  /**
   * What sending `want` soldiers from the border tile `front` at `target`
   * would do. Changes nothing. Null: nobody can walk there.
   */
  plan(
    p: Player,
    target: number,
    front: TileRef,
    want: number,
    /** A landing or free land has a front of its own. */
    alone = false,
    /** The order of the crowd that goes (then `want` doesn't count). */
    crowd: FieldOrder | null = null,
  ): Plan | null {
    const aim = this.aim(p, target, front, alone);
    if (aim === null) return null;
    const f = this.af.field(p);
    const dist = this.af.distances(f, aim.stretch);
    const takes = crowd !== null ? [] : this.nearest(f, dist, aim.front, want);
    let total = 0;
    for (const [, n] of takes) total += n;
    if (crowd !== null) for (const n of crowd.carried.values()) total += n;
    return { ...aim, dist, takes, crowd, total };
  }

  /** The front of the column it joins, or else one of its own. */
  aim(p: Player, target: number, front: TileRef, alone = false): Aim | null {
    const { af } = this;
    af.ensureLand();
    const f = af.field(p);
    const joins = alone ? null : this.running(p, f, target, af.cellOf(front));
    if (joins !== null) {
      return { target, front: joins.front, stretch: joins.stretch, joins };
    }
    const map = this.mg.map();
    const seen = this.look(p, f, target, map.x(front), map.y(front), null);
    if (seen === null) return null;
    return { target, front: seen.tile, stretch: seen.stretch, joins };
  }

  /**
   * Up to `want` of the guard, the nearest first by the way they walk: most
   * of each cell (TAKE_FIRST), then the rest if that isn't enough.
   */
  private nearest(
    f: PlayerField,
    dist: CellDistances,
    front: TileRef,
    want: number,
  ): [number, number][] {
    const { af, mg } = this;
    const x = mg.x(front);
    const y = mg.y(front);
    const from: { c: number; m: number; d: number; e: number }[] = [];
    f.rest.forEach((m, c) => {
      const d = m >= 1 ? dist.get(c) : undefined;
      if (d === undefined) return;
      const t = af.cellCentre(c);
      const dx = mg.x(t) - x;
      const dy = mg.y(t) - y;
      from.push({ c, m, d, e: dx * dx + dy * dy });
    });
    from.sort((a, b) => a.d - b.d || a.e - b.e || a.c - b.c);
    const out: [number, number][] = [];
    let left = want;
    for (const { c, m } of from) {
      if (!(left > 0)) return out;
      const n = Math.min(left, m * TAKE_FIRST);
      out.push([c, n]);
      left -= n;
    }
    for (let i = 0; i < from.length && left > 0; i++) {
      const n = Math.min(left, from[i].m - out[i][1]);
      out[i][1] += n;
      left -= n;
    }
    return out;
  }

  /** The running column against `target` whose front `at` belongs to. */
  private running(
    p: Player,
    f: PlayerField,
    target: number,
    at: number,
  ): Column | null {
    let best: Column | null = null;
    let least = JOIN_REACH + 1;
    for (const a of p.outgoingAttacks()) {
      if (a.retreating() || a.target().smallID() !== target) continue;
      const col = f.columns.find((x) => x.attack === a.id());
      if (col === undefined || col.gone) continue;
      for (const c of col.stretch) {
        const d = this.af.cheb(c, at);
        if (d < least) {
          least = d;
          best = col;
        }
      }
    }
    return best;
  }

  /** Whether `p` already has as many fronts against countries as it may. */
  full(p: Player): boolean {
    let n = 0;
    for (const a of p.outgoingAttacks()) {
      const target = a.target();
      if (!a.isActive() || !target.isPlayer()) continue;
      if ((target as Player).type() !== PlayerType.Bot) n++;
    }
    return n >= FRONTS_MOST;
  }

  /** Sends them off: they leave the guard now, and march for that attack. */
  send(p: Player, plan: Plan, attack: string): Column {
    const { af } = this;
    const f = af.field(p);
    const col =
      plan.joins ?? this.open(p, plan.target, plan.front, attack, plan.stretch);
    for (const [c, n] of plan.takes) af.setRest(f, c, f.rest.get(c)! - n);
    f.orders = f.orders.filter((o) => o !== plan.crowd);
    this.enlist(col, plan);
    af.count(p, f, -plan.total);
    if (plan.joins === null) this.know(f, col, plan.dist);
    this.arrive(f, col);
    return col;
  }

  /** Those of `plan`, from where they are, are of that column. */
  private enlist(col: Column, { takes, crowd }: Plan): void {
    for (const [c, n] of takes) this.put(col, c, n, 0);
    for (const [c, n] of crowd?.carried ?? []) {
      this.put(col, c, n, crowd!.prog.get(c) ?? 0);
    }
  }

  /**
   * What `plan` comes to: the column once the last of its soldiers is there,
   * those of the one it joins too, and the steps they take. They walk as in
   * the game, but on paper: nothing changes, and nobody dies on the way.
   */
  foresee(p: Player, plan: Plan): { column: Column; steps: number } {
    const f = this.af.field(p);
    const column = new Column(-1, p.smallID(), plan.target, plan.front, "");
    column.stretch = plan.stretch;
    this.know(f, column, plan.dist);
    const { joins } = plan;
    if (joins !== null) {
      column.arrived = new Map(joins.arrived);
      column.carried = new Map(joins.carried);
      column.prog = new Map(joins.prog);
    }
    this.enlist(column, plan);
    this.arrive(f, column);
    let steps = 0;
    for (; column.carried.size > 0; steps++) this.walkOn(f, column, () => {});
    if (steps === 0 && column.target !== 0) this.evenOut(column);
    return { column, steps };
  }

  /** `troops` more at that front, as if they all stood there already. */
  lined(p: Player, { target, front, stretch, joins }: Aim, troops: number) {
    const column = new Column(-1, p.smallID(), target, front, "");
    column.stretch = stretch;
    const each = (troops + (joins?.total() ?? 0)) / stretch.length;
    for (const c of stretch) column.arrived.set(c, each);
    return column;
  }

  /** An empty column. */
  open(
    p: Player,
    target: number,
    front: TileRef,
    attack: string,
    stretch: number[],
  ): Column {
    const f = this.af.field(p);
    const id = this.af.nextOrderId++;
    const col = new Column(id, p.smallID(), target, front, attack);
    col.stretch = stretch;
    f.columns.push(col);
    return col;
  }

  /**
   * `troops` that don't come from the guard (a landing, an attack of an older
   * save) fight around `front` from now on. Null: no border there.
   */
  land(
    p: Player,
    target: number,
    front: TileRef,
    troops: number,
    attack: string,
  ): Column | null {
    const { af, mg } = this;
    af.ensureLand();
    const f = af.field(p);
    const seen = this.look(p, f, target, mg.x(front), mg.y(front), null);
    if (seen === null) return null;
    const col = this.open(p, target, seen.tile, attack, seen.stretch);
    const near = af.cellOf(seen.tile);
    const by = col.stretch.filter((c) => af.cheb(c, near) <= 1);
    for (const c of by) col.arrived.set(c, troops / by.length);
    col.changed();
    return col;
  }

  /** Everyone of `from` goes on with `to` (free land: one front, one column). */
  merge(p: Player, from: Column, to: Column): void {
    const f = this.af.field(p);
    for (const [c, m] of from.arrived) this.put(to, c, m, 0);
    for (const [c, m] of from.carried) {
      this.put(to, c, m, from.prog.get(c) ?? 0);
    }
    f.columns = f.columns.filter((x) => x !== from);
    this.arrive(f, to);
  }

  /** Its soldiers stay where they stand, as guards. */
  stop(p: Player, col: Column): void {
    const { af } = this;
    const f = af.field(p);
    const total = col.total();
    for (const cells of [col.arrived, col.carried]) {
      for (const [c, m] of cells) af.setRest(f, c, (f.rest.get(c) ?? 0) + m);
      cells.clear();
    }
    col.changed();
    f.columns = f.columns.filter((x) => x !== col);
    af.count(p, f, total);
  }

  /** It is over: whoever it still had is lost. */
  drop(col: Column): void {
    const f = this.af.fieldBySmallID(col.owner);
    if (f !== undefined) f.columns = f.columns.filter((x) => x !== col);
  }

  of(owner: number, attack: string): Column | null {
    const f = this.af.fieldBySmallID(owner);
    return f?.columns.find((c) => c.attack === attack) ?? null;
  }

  // ---- the front ----------------------------------------------------------

  /**
   * Where `p` touches `target`, as it was when first asked this tick: all the
   * fronts of a country look on the same tick, and read its border once. For
   * the game's own steps only: a screen that asked between two ticks would
   * change what they read (it asks touchNow).
   */
  touch(p: Player, target: number): Touch {
    const tick = this.mg.ticks();
    let known = this.read.get(p.smallID());
    if (known?.tick !== tick) {
      known = { tick, by: this.readTouch(p) };
      this.read.set(p.smallID(), known);
    }
    return known.by.get(target) ?? NO_TOUCH;
  }

  /** The same as it is now, remembering nothing. */
  touchNow(p: Player, target: number): Touch {
    return this.readTouch(p).get(target) ?? NO_TOUCH;
  }

  /** Where `p` touches each country (0: free land), as it is now. */
  private readTouch(p: Player): Map<number, Touch> {
    const { mg, af } = this;
    const map = mg.map();
    const by = new Map<number, Touch>();
    const { count, ours, theirs } = contactsOf(mg, p);
    let last: Touch = NO_TOUCH;
    let of = -1;
    for (let i = 0; i < count; i++) {
      const o = map.ownerID(theirs[i]);
      if (o !== of) {
        of = o;
        const had = by.get(o);
        last = had ?? { ours: [], theirs: [], cells: [] };
        if (had === undefined) by.set(o, last);
      }
      last.ours.push(ours[i]);
      last.theirs.push(theirs[i]);
      last.cells.push(af.cellOf(ours[i]));
    }
    return by;
  }

  /**
   * The stretch of border with `target` around (x, y): the nearest own cells
   * that touch it, as many as the country may use, all of one land. `on`: only
   * on these lands.
   */
  private look(
    p: Player,
    f: PlayerField,
    target: number,
    x: number,
    y: number,
    on: ReadonlySet<number> | null,
    touch: Touch = this.touchNow(p, target),
  ): { tile: TileRef; stretch: number[] } | null {
    const { af, mg } = this;
    const map = mg.map();
    const lands = af.components(f);
    const me = p.smallID();
    const { ours, theirs, cells: at } = touch;
    const cells = new Set<number>();
    let tile = -1;
    let least = Infinity;
    let last = -1;
    for (let i = 0; i < ours.length; i++) {
      const t = ours[i];
      if (t === last) continue;
      // Since it was read, this tick.
      if (map.ownerID(t) !== me || map.ownerID(theirs[i]) !== target) continue;
      last = t;
      const c = at[i];
      if (on !== null && !cells.has(c) && !on.has(lands.get(c)!)) continue;
      cells.add(c);
      const dx = map.x(t) - x;
      const dy = map.y(t) - y;
      const d = dx * dx + dy * dy;
      if (d < least || (d === least && t < tile)) {
        least = d;
        tile = t;
      }
    }
    if (tile < 0) return null;
    const land = lands.get(af.cellOf(tile));
    const stretch = [...cells].filter((c) => lands.get(c) === land);
    const most = target === 0 ? Infinity : frontCells(p.numTilesOwned());
    if (stretch.length > most) {
      const far = (c: number) => {
        const t = af.cellCentre(c);
        const dx = mg.x(t) - x;
        const dy = mg.y(t) - y;
        return dx * dx + dy * dy;
      };
      stretch.sort((a, b) => far(a) - far(b) || a - b);
      stretch.length = most;
    }
    stretch.sort((a, b) => a - b);
    return { tile, stretch };
  }

  /** Where its front is now: around the middle of those who fight. */
  private lookAgain(p: Player, f: PlayerField, col: Column): void {
    const { af, mg } = this;
    let x = 0;
    let y = 0;
    let n = 0;
    for (const [c, m] of col.arrived) {
      const t = af.cellCentre(c);
      x += mg.x(t) * m;
      y += mg.y(t) * m;
      n += m;
    }
    if (n >= 1 && col.target !== 0) {
      x /= n;
      y /= n;
    } else {
      x = mg.x(col.front);
      y = mg.y(col.front);
    }
    const lands = af.components(f);
    const on = new Set<number>();
    for (const cells of [col.arrived, col.carried]) {
      for (const c of cells.keys()) {
        const k = lands.get(c);
        if (k !== undefined) on.add(k);
      }
    }
    const touch = this.touch(p, col.target);
    const seen = this.look(p, f, col.target, x, y, on, touch);
    col.looks++;
    if (seen !== null && col.target !== 0) {
      const at = af.cellOf(mg.ref(Math.floor(x), Math.floor(y)));
      if (af.cheb(af.cellOf(seen.tile), at) > FRONT_REACH) {
        col.gone = true;
        return;
      }
    }
    if (seen === null) {
      col.gone = true;
      return;
    }
    col.front = seen.tile;
    const same =
      seen.stretch.length === col.stretch.length &&
      seen.stretch.every((c, i) => c === col.stretch[i]);
    if (same) return;
    col.stretch = seen.stretch;
    col.dist = null;
  }

  // ---- the step -------------------------------------------------------

  /** Every FIELD_STEP ticks: they walk, those who are there even out. */
  step(p: Player, f: PlayerField, step: number): void {
    const looks =
      (step + Math.floor(p.smallID() / FIELD_STEP)) % LOOK_EVERY === 0;
    for (const col of f.columns) {
      if (col.gone) continue;
      this.fallBack(f, col);
      const lost = col.stretch.some((c) => !f.land.has(c));
      if (lost || looks) {
        this.lookAgain(p, f, col);
        if (col.gone) continue;
      }
      this.way(f, col);
      this.leaveBehind(p, f, col);
      this.walkOn(f, col, (c, m) => this.cutOff(p, f, col, c, m));
    }
  }

  /** `cut`: for those who have no way to the front any more. */
  private walkOn(
    f: PlayerField,
    col: Column,
    cut: (cell: number, soldiers: number) => void,
  ): void {
    this.af.walk(
      f,
      col,
      col.dist!,
      this.af.cellOf(col.front),
      (c, m) => this.stand(col, c, m),
      cut,
      reachOf(col),
    );
    if (col.target !== 0) this.evenOut(col);
    col.changed();
  }

  /** Those whose land was lost under them step back, or are lost with it. */
  private fallBack(f: PlayerField, col: Column): void {
    for (const cells of [col.arrived, col.carried]) {
      for (const [c, m] of [...cells]) {
        if (f.land.has(c)) continue;
        cells.delete(c);
        const to = this.af.refuge(f, c);
        if (to === null) col.trapped += m;
        else this.put(col, to, m, 0);
      }
    }
    col.changed();
  }

  private know(f: PlayerField, col: Column, dist: CellDistances): void {
    col.dist = dist;
    col.distVersion = f.cellVersion;
    col.distLoss = f.lossVersion;
  }

  /** Keeps the way to its stretch up to date with its land. */
  private way(f: PlayerField, col: Column): void {
    if (col.dist === null || col.distLoss !== f.lossVersion) {
      this.know(f, col, this.af.distances(f, col.stretch));
    } else if (col.distVersion !== f.cellVersion) {
      col.dist.extend(f.held, f.gained);
      col.distVersion = f.cellVersion;
    }
  }

  /** The line has moved on: those left behind walk again. */
  private leaveBehind(p: Player, f: PlayerField, col: Column): void {
    const reach = reachOf(col);
    for (const [c, m] of [...col.arrived]) {
      const d = col.dist!.get(c);
      if (d !== undefined && d <= reach) continue;
      col.arrived.delete(c);
      if (d === undefined) this.cutOff(p, f, col, c, m);
      else this.put(col, c, m, 0);
    }
  }

  private put(col: Column, c: number, m: number, into: number): void {
    const had = col.carried.get(c) ?? 0;
    const q = ((col.prog.get(c) ?? 0) * had + into * m) / (had + m);
    col.carried.set(c, had + m);
    if (q > 0) col.prog.set(c, q);
    else col.prog.delete(c);
    col.changed();
  }

  private stand(col: Column, c: number, m: number): void {
    col.arrived.set(c, (col.arrived.get(c) ?? 0) + m);
  }

  /** No way to the front any more: they defend the spot. */
  private cutOff(
    p: Player,
    f: PlayerField,
    col: Column,
    c: number,
    m: number,
  ): void {
    this.af.setRest(f, c, (f.rest.get(c) ?? 0) + m);
    this.af.count(p, f, m);
    col.cut += m;
  }

  /** Those of `carried` already standing on the stretch are there. */
  private arrive(f: PlayerField, col: Column): void {
    this.way(f, col);
    const reach = reachOf(col);
    for (const [c, m] of [...col.carried]) {
      const d = col.dist!.get(c);
      if (d === undefined || d > reach) continue;
      col.carried.delete(c);
      col.prog.delete(c);
      col.next.delete(c);
      this.stand(col, c, m);
    }
    col.changed();
  }

  /**
   * Those at the front walk along it, one cell a step at most, until each
   * cell has as many: over a tree of the cells that touch, so nobody goes
   * further than needed.
   */
  private evenOut(col: Column): void {
    const { cw } = this.af;
    const { stretch, arrived } = col;
    const at = new Map<number, number>();
    stretch.forEach((c, i) => at.set(c, i));
    const parent = new Int32Array(stretch.length).fill(-2);
    for (let root = 0; root < stretch.length; root++) {
      if (parent[root] !== -2) continue;
      parent[root] = -1;
      const order = [root];
      let all = 0;
      for (let k = 0; k < order.length; k++) {
        const c = stretch[order[k]];
        all += arrived.get(c) ?? 0;
        for (let dy = -cw; dy <= cw; dy += cw) {
          for (let dx = -1; dx <= 1; dx++) {
            const n = at.get(c + dy + dx);
            if (n === undefined || parent[n] !== -2) continue;
            parent[n] = order[k];
            order.push(n);
          }
        }
      }
      if (order.length < 2 || !(all > 0)) continue;
      const mean = all / order.length;
      const surplus = new Map<number, number>();
      const can = new Map<number, number>();
      const now = new Map<number, number>();
      for (const i of order) {
        const m = arrived.get(stretch[i]) ?? 0;
        surplus.set(i, m - mean);
        can.set(i, m);
        now.set(i, m);
      }
      const move = (from: number, to: number, most: number) => {
        const n = Math.min(most, can.get(from)!);
        if (!(n > 1e-9)) return;
        can.set(from, can.get(from)! - n);
        now.set(from, now.get(from)! - n);
        now.set(to, now.get(to)! + n);
      };
      for (let k = order.length - 1; k > 0; k--) {
        const i = order[k];
        const up = parent[i];
        const s = surplus.get(i)!;
        surplus.set(up, surplus.get(up)! + s);
        if (s > 0) move(i, up, s);
        else move(up, i, -s);
      }
      for (const i of order) {
        const m = now.get(i)!;
        if (m > 1e-9) arrived.set(stretch[i], m);
        else arrived.delete(stretch[i]);
      }
    }
  }

  // ---- snapshot -------------------------------------------------------

  toState(f: PlayerField): ColumnSave[] {
    return f.columns.map((c) => ({
      id: c.id,
      target: c.target,
      front: c.front,
      attack: c.attack,
      stretch: [...c.stretch],
      looks: c.looks,
      gone: c.gone,
      cut: c.cut,
      trapped: c.trapped,
      cells: [...c.carried.keys()],
      mass: [...c.carried.values()],
      prog: [...c.carried.keys()].map((x) => c.prog.get(x) ?? 0),
      frontCells: [...c.arrived.keys()],
      frontMass: [...c.arrived.values()],
    }));
  }

  fromState(f: PlayerField, saved: readonly ColumnSave[]): void {
    f.columns = saved.map((s) => {
      const c = new Column(s.id, f.smallID, s.target, s.front, s.attack);
      c.stretch = [...s.stretch];
      c.looks = s.looks;
      c.gone = s.gone;
      c.cut = s.cut;
      c.trapped = s.trapped;
      s.cells.forEach((x, i) => {
        c.carried.set(x, s.mass[i]);
        if (s.prog[i] > 0) c.prog.set(x, s.prog[i]);
      });
      s.frontCells.forEach((x, i) => c.arrived.set(x, s.frontMass[i]));
      return c;
    });
  }
}

/** How near its stretch one takes part, in cells. */
function reachOf(col: Column): number {
  return col.target === 0 ? FREE_REACH : 0;
}
