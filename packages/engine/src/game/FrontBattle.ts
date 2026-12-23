import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerType,
  TerrainType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { MILITIA, PUSH_BACK_SECONDS } from "@sovnation/engine-lib/game/Balance";
import {
  contactLosses,
  contactRatio,
  garrisonOf,
  groundSlowness,
  groundWeight,
  lineSpeed,
} from "@sovnation/engine-lib/game/Contact";
import type { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import type { Column } from "./ArmyColumns";
import { type ArmyField, FIELD_STEP, type PlayerField } from "./ArmyField";
import type { Attack, Game, Player } from "./Game";

/**
 * SovNation: the battle of one attack, by the law of the front (Contact.ts).
 *
 * A PLACE is a cell with land of the defender's that touches the attack's
 * stretch. Every half second each place counts the soldiers of both sides
 * around it (WINDOW cells each way): those sent who have arrived against
 * everyone the defender has there. The more numerous take the other's land, a
 * tile now and then on every tick; both lose men. A defender only takes back
 * what this attack took, for as long as it lasts and PUSH_BACK_SECONDS more.
 */

/** A place counts the soldiers this many cells around it (24 tiles wide). */
const WINDOW = 1;
/** Tiles of a place that fall side by side, at the most. */
const PLACE_WIDTH = 8;
const TICKS_PER_SECOND = 10;
/** Ticks between two counts of a place. */
export const COUNT_EVERY = FIELD_STEP;
/** After the attack, the land it took is looked at again this often. */
const LOOK_AFTER = 20;
/** A piece of land no bigger than this is a foothold, not a country's. */
const FOOTHOLD_TILES = 300;
/** Tiles around a landing that are its foothold. */
const FOOTHOLD_REACH = 8;

interface Place {
  cell: number;
  /** On the attack's stretch. Else land it took elsewhere: it advances no
   *  further there, but can lose it. */
  open: boolean;
  /** The defender's tiles that touch ours there, and which goes first. */
  tiles: TileRef[];
  order: number[];
  /** What the line has moved and no tile has paid for yet. */
  credit: number;
  /** Tiles a second: the attacker's way, or back (below 0). */
  speed: number;
  /** Attackers for each defender, and the other way round. */
  ratio: number;
  back: number;
}

export interface BattleSave {
  looks: number;
  moved: number;
  closed: boolean;
  places: Place[];
  won: Uint32Array;
  taken: number[];
}

/** What it asks of the attack it belongs to. */
export interface BattleHost {
  /** Whether that land can't be entered for now. */
  isShut(tile: TileRef): boolean;
  /** A tile was taken, over a crossing from `over` if any. */
  took(tile: TileRef, over: TileRef | undefined): void;
}

export class FrontBattle {
  private places: Place[] = [];
  /** Those whose line moves, as last counted: one in three. */
  private moving: Place[] = [];
  /** The tiles this attack took, those taken back left out… */
  readonly won = new Set<TileRef>();
  /** …and how many in each cell. */
  private readonly wonIn = new Map<number, number>();
  /** Those of the last half second: they get their garrison. */
  private taken = new Map<number, number>();
  /** The last tick a tile changed hands, or that soldiers were on their way. */
  moved = 0;
  /** What both sides lost since last told. */
  lost = 0;
  killed = 0;
  /** Some of its front lies on ground closed to every attack. */
  private closed = false;
  /** Column.looks its places were gathered at. */
  private looks = -1;
  private readonly me: number;
  private readonly foe: number;
  private readonly nbuf: TileRef[] = [0, 0, 0, 0];
  private readonly around: TileRef[] = [];

  constructor(
    private readonly mg: Game,
    private readonly af: ArmyField,
    private readonly owner: Player,
    private readonly target: Player,
    private readonly random: PseudoRandom,
    private readonly host: BattleHost,
  ) {
    this.me = owner.smallID();
    this.foe = target.smallID();
  }

  /** Its whole front is on ground closed to every attack. */
  shut(): boolean {
    return this.closed && !this.places.some((p) => p.open);
  }

  /** The attack is over: it takes nothing more, it can only lose. */
  over(): void {
    for (const p of this.places) {
      p.open = false;
      if (p.speed > 0) p.speed = p.credit = 0;
    }
    this.moving = this.places.filter((p) => p.speed !== 0);
  }

  /**
   * A landing got no further than its beach: that foothold, and no land of
   * theirs one could walk to, counts as taken, for the defender to clear.
   */
  exposeBeach(landing: TileRef): void {
    const { af, mg } = this;
    const map = mg.map();
    if (map.ownerID(landing) !== this.me) return;
    const near = FOOTHOLD_REACH * FOOTHOLD_REACH;
    // A bridgehead (planes, a carrier) holds by its own rules.
    for (const { tile } of this.owner.bridgeheads) {
      if (mg.euclideanDistSquared(tile, landing) <= near) return;
    }
    const f = af.field(this.owner);
    const lands = af.components(f);
    const land = lands.get(af.cellOf(landing));
    let tiles = 0;
    for (const [c, n] of f.land) if (lands.get(c) === land) tiles += n;
    if (tiles > FOOTHOLD_TILES) return;
    const reach = FOOTHOLD_REACH;
    const x0 = map.x(landing);
    const y0 = map.y(landing);
    for (let y = y0 - reach; y <= y0 + reach; y++) {
      for (let x = x0 - reach; x <= x0 + reach; x++) {
        if (!map.isValidCoord(x, y)) continue;
        const t = map.ref(x, y);
        if (map.ownerID(t) === this.me && map.isLand(t)) this.keep(t);
      }
    }
    // To be gathered anew, with those tiles in it.
    this.looks = -1;
  }

  /** Whether `ticks` is one where its places are counted. */
  counts(ticks: number): boolean {
    return ticks % COUNT_EVERY === this.me % COUNT_EVERY;
  }

  // ---- the places -----------------------------------------------------

  /** Looks where the front runs: once its column has looked itself. */
  gather(attack: Attack, col: Column | null, ticks: number): void {
    if (col !== null) {
      if (this.looks === col.looks) return;
      this.looks = col.looks;
    } else if (ticks % LOOK_AFTER >= COUNT_EVERY && this.looks === -2) {
      return;
    } else {
      this.looks = -2;
    }
    const on = new Set(col?.stretch ?? []);
    const before = this.places;
    const orders = new Map<TileRef, number>();
    for (const p of before)
      p.tiles.forEach((t, i) => orders.set(t, p.order[i]));
    this.places = [];
    this.closed = false;
    attack.clearBorder();
    const { touch } = this.af.columns;
    const cells = [...new Set([...on, ...this.wonIn.keys()])];
    for (const c of cells.sort((a, b) => a - b)) {
      const open = on.has(c);
      const n = touch.read(c, this.me, this.foe);
      for (let i = 0; i < n; i++) {
        const t = touch.theirs[i];
        if (this.host.isShut(t)) this.closed ||= open;
        else this.add(attack, t, open, orders.get(t));
      }
    }
    for (const p of this.places) {
      const old = before.find((x) => x.cell === p.cell);
      if (old === undefined) continue;
      p.credit = old.credit;
      p.speed = old.speed;
    }
  }

  private placeAt(cell: number, open: boolean): Place {
    let i = 0;
    while (i < this.places.length && this.places[i].cell < cell) i++;
    const p = this.places[i];
    if (p?.cell === cell) {
      p.open ||= open;
      return p;
    }
    const fresh: Place = {
      cell,
      open,
      tiles: [],
      order: [],
      credit: 0,
      speed: 0,
      ratio: 0,
      back: 0,
    };
    this.places.splice(i, 0, fresh);
    return fresh;
  }

  /** `tile`, the defender's and next to ours, is part of the front. */
  private add(
    attack: Attack,
    tile: TileRef,
    open: boolean,
    known?: number,
  ): void {
    const place = this.placeAt(this.af.cellOf(tile), open);
    const order = known ?? this.orderOf(tile);
    const at = place.tiles.indexOf(tile);
    if (at >= 0) {
      place.order[at] = Math.min(place.order[at], order);
      return;
    }
    place.tiles.push(tile);
    place.order.push(order);
    attack.addBorderTile(tile);
  }

  /** Low ground and tiles we hold on several sides go first. */
  private orderOf(tile: TileRef): number {
    const map = this.mg.map();
    const n = map.neighbors4(tile, this.nbuf);
    let ours = 0;
    for (let i = 0; i < n; i++) {
      if (map.ownerID(this.nbuf[i]) === this.me) ours++;
    }
    const mag = TERRAIN_ORDER[map.terrainType(tile)] ?? 0;
    return (
      (this.random.nextInt(0, 7) + 10) * (1 - ours * 0.5 + mag / 2) +
      this.mg.ticks()
    );
  }

  /** Our tile `tile` touches, over a crossing if need be (-1: none). */
  private touching(tile: TileRef): { mine: TileRef; over: boolean } | null {
    const map = this.mg.map();
    const n = map.neighbors4(tile, this.nbuf);
    for (let i = 0; i < n; i++) {
      if (map.ownerID(this.nbuf[i]) === this.me) {
        return { mine: this.nbuf[i], over: false };
      }
    }
    for (const near of map.frontsAcross(tile)) {
      if (map.ownerID(near) === this.me) return { mine: near, over: true };
    }
    return null;
  }

  /** The place's next tile, those that no longer count left out. */
  private first(
    attack: Attack,
    place: Place,
  ): { i: number; mine: TileRef; over: boolean } | null {
    const map = this.mg.map();
    while (place.tiles.length > 0) {
      let i = 0;
      for (let k = 1; k < place.order.length; k++) {
        if (place.order[k] < place.order[i]) i = k;
      }
      const t = place.tiles[i];
      let by: ReturnType<FrontBattle["touching"]> = null;
      if (
        map.ownerID(t) === this.foe &&
        map.isLand(t) &&
        !map.isImpassable(t)
      ) {
        if (this.host.isShut(t)) this.closed ||= place.open;
        else by = this.touching(t);
      }
      if (by !== null) return { i, ...by };
      this.remove(attack, place, i);
    }
    return null;
  }

  private remove(attack: Attack, place: Place, i: number): void {
    attack.removeBorderTile(place.tiles[i]);
    place.tiles.splice(i, 1);
    place.order.splice(i, 1);
  }

  // ---- every half second: who is there, who dies ------------------------

  count(attack: Attack, col: Column | null, ticks: number): void {
    this.gather(attack, col, ticks);
    if (col !== null) this.garrison(col);
    this.taken.clear();
    const { af } = this;
    const fronts: { p: Place; tile: TileRef; mine: TileRef }[] = [];
    for (const p of [...this.places]) {
      const next = this.first(attack, p);
      if (next === null) {
        this.places.splice(this.places.indexOf(p), 1);
        continue;
      }
      fronts.push({ p, tile: p.tiles[next.i], mine: next.mine });
    }
    const fights: number[] = [];
    if (col !== null) col.fights = fights;
    this.moving = [];
    if (fronts.length === 0) return;
    const mine = af.field(this.owner);
    const theirs = af.field(this.target);
    const banks = fronts.map(({ p }) => this.standingFor(p.cell, col));
    const box = boxOf(af, [...fronts.map(({ p }) => p.cell), ...banks]);
    const us = countIn(af, mine, box, 0);
    const them = countIn(af, theirs, box, 1);
    // Every column against that country counts, not only this one.
    const sent = col === null ? null : sentIn(af, col, box);
    const own = scratch(5, box.size);
    if (col !== null) put(own, box, col.arrived);
    const ourLands = af.components(mine);
    const theirLands = af.components(theirs);
    // Nobody defends the land of a friend who left the game.
    const left =
      this.target.isDisconnected() && this.owner.isOnSameTeam(this.target);
    const live: {
      at: number;
      /** Where its attackers are counted. */
      from: number;
      land: number;
      ours: number;
      a: number;
      /** Of `a`, those of this column. */
      part: number;
      d: number;
    }[] = [];
    const losses: { attacker: number; defender: number }[] = [];
    let sentAll = 0;
    let facing = 0;
    for (let k = 0; k < fronts.length; k++) {
      const { p, tile, mine: from } = fronts[k];
      const at = box.at(p.cell);
      const bank = box.at(banks[k]);
      const land = theirLands.get(p.cell) ?? -1;
      const ours = ourLands.get(af.cellOf(from)) ?? -1;
      let a = 0;
      let part = 0;
      let x = 0;
      let d = 0;
      let tiles = 0;
      let n = box.window(bank);
      for (let k = 0; k < n; k++) {
        if (ourLands.at(nearX[k], nearY[k]) !== ours) continue;
        const i = near[k];
        x += us[i];
        part += own[i];
        if (sent !== null) a += sent[i];
      }
      n = box.window(at);
      for (let k = 0; k < n; k++) {
        const i = near[k];
        if (theirLands.at(nearX[k], nearY[k]) === land) {
          d += them[i];
          tiles += theirs.land.get(nearY[k] * af.cw + nearX[k]) ?? 0;
        }
      }
      const militia = left ? 0 : MILITIA * tiles;
      if (left) d = 0;
      const weight = this.weightOf(tile, this.target);
      const before = p.speed;
      p.ratio = contactRatio(a, weight, d + militia);
      p.back = contactRatio(d, this.weightOf(from, this.owner), x);
      // Two attacks on one place: each moves the line for its share.
      p.speed = p.open && a > 0 ? (lineSpeed(p.ratio) * part) / a : 0;
      if (p.speed === 0 && this.wonAround(p.cell)) {
        p.speed = -lineSpeed(p.back);
      }
      if (p.speed === 0 || p.speed * before < 0) p.credit = 0;
      if (p.speed !== 0) this.moving.push(p);
      fights.push(p.cell, p.ratio, p.back);
      if (!(part > 0)) continue;
      sentAll += a;
      facing += weight * (d + militia);
      live.push({ at, from: bank, land, ours, a, part, d });
      losses.push(contactLosses(a, d, militia, weight));
    }
    if (col !== null) {
      col.way = this.way();
      col.strong = contactRatio(sentAll, 1, facing);
    }
    if (live.length === 0 || col === null || sent === null) return;
    // All the places first, then the dead of all of them: a soldier who
    // stands in the windows of several is hit by a share of each.
    const ourDead = scratch(2, box.size);
    const theirDead = scratch(3, box.size);
    const here = scratch(6, box.size);
    for (const l of live) here[l.at] = 1;
    for (let k = 0; k < live.length; k++) {
      const { at, from, land, ours, a, part, d } = live[k];
      let n = box.window(at);
      let shared = 0;
      for (let w = 0; w < n; w++) shared += here[near[w]];
      const time = COUNT_EVERY / TICKS_PER_SECOND / shared;
      const mine = (losses[k].attacker * time) / a;
      const his = d > 0 ? (losses[k].defender * time * part) / a / d : 0;
      for (let w = 0; w < n; w++) {
        if (theirLands.at(nearX[w], nearY[w]) === land) {
          theirDead[near[w]] += his;
        }
      }
      n = box.window(from);
      for (let w = 0; w < n; w++) {
        if (ourLands.at(nearX[w], nearY[w]) === ours) ourDead[near[w]] += mine;
      }
    }
    this.kill(col, theirs, box, ourDead, theirDead);
  }

  /**
   * The cell around which the attackers of a place are counted: its own, or
   * the one next to its window where they stand, when nobody is in it. Over
   * a bridge or the ice they wait on their own bank, and their first tiles
   * across are held from there.
   */
  private standingFor(cell: number, col: Column | null): number {
    if (col === null) return cell;
    const { af } = this;
    let near = false;
    let best = cell;
    let most = 0;
    af.forCellsAround(cell, WINDOW + 1, (c) => {
      const m = col.arrived.get(c) ?? 0;
      if (!(m > 0)) return;
      if (af.cheb(c, cell) <= WINDOW) near = true;
      else if (m > most) {
        most = m;
        best = c;
      }
    });
    return near ? cell : best;
  }

  private kill(
    col: Column,
    theirs: PlayerField,
    box: Box,
    ourDead: Float64Array,
    theirDead: Float64Array,
  ): void {
    const { af } = this;
    const hit = (cells: Map<number, number>, dead: Float64Array): number => {
      let n = 0;
      for (const [c, m] of cells) {
        const i = box.at(c);
        if (i < 0 || !(dead[i] > 0)) continue;
        const lost = m * Math.min(1, dead[i]);
        n += lost;
        if (m - lost > 1e-9) cells.set(c, m - lost);
        else cells.delete(c);
      }
      return n;
    };
    const lost = hit(col.arrived, ourDead);
    col.dead += lost;
    col.changed();
    let guard = 0;
    for (let i = 0; i < box.size; i++) {
      if (!(theirDead[i] > 0)) continue;
      const c = box.cell(i);
      const m = theirs.rest.get(c);
      if (m === undefined) continue;
      const dead = m * Math.min(1, theirDead[i]);
      guard += dead;
      af.setRest(theirs, c, m - dead);
    }
    for (const o of theirs.orders) guard += hit(o.carried, theirDead);
    let killed = guard;
    for (const other of theirs.columns) {
      const n = hit(other.arrived, theirDead) + hit(other.carried, theirDead);
      if (n > 0) other.changed();
      other.dead += n;
      killed += n;
    }
    af.count(this.target, theirs, -guard);
    this.lost += lost;
    this.killed += killed;
  }

  /** On each tile just taken, some of those who took it stay. */
  private garrison(col: Column): void {
    if (this.taken.size === 0) return;
    const { af, owner } = this;
    const f = af.field(owner);
    let all = owner.troops();
    for (const c of f.columns) all += c.total();
    const each = garrisonOf(
      all,
      owner.numTilesOwned(),
      this.target.type() === PlayerType.Bot,
    );
    let staying = 0;
    for (const [cell, tiles] of this.taken) {
      if (!f.land.has(cell)) continue;
      const near: number[] = [];
      let there = 0;
      // The first tile over a bridge: those behind it are on the other bank.
      for (let r = WINDOW; r <= WINDOW + 1 && there === 0; r++) {
        af.forCellsAround(cell, r, (c) => {
          const m = col.arrived.get(c) ?? 0;
          if (!(m > 0)) return;
          near.push(c);
          there += m;
        });
      }
      const n = Math.min(there, tiles * each);
      if (!(n > 0)) continue;
      for (const c of near) {
        const m = col.arrived.get(c)! * (1 - n / there);
        if (m > 1e-9) col.arrived.set(c, m);
        else col.arrived.delete(c);
      }
      af.setRest(f, cell, (f.rest.get(cell) ?? 0) + n);
      staying += n;
    }
    col.changed();
    af.count(owner, f, staying);
  }

  /** What each soldier of `holder` on that tile is worth. */
  private weightOf(tile: TileRef, holder: Player): number {
    const { mg } = this;
    const config = mg.config();
    return groundWeight({
      terrain: mg.terrainType(tile),
      post: mg.hasUnitNearby(
        tile,
        config.defensePostRange(),
        UnitType.DefensePost,
        holder.id(),
      ),
      ground: config.groundAt(mg.map(), tile, mg.ticks()),
      fallout: this.falloutAt(tile),
      traitor: holder.isTraitor() ? config.traitorDefenseDebuff() : 1,
    });
  }

  private falloutAt(tile: TileRef): number {
    const { mg } = this;
    if (!mg.hasFallout(tile)) return 1;
    return mg
      .config()
      .falloutDefenseModifier(mg.numTilesWithFallout() / mg.numLandTiles());
  }

  private slownessOf(tile: TileRef): number {
    const { mg } = this;
    return groundSlowness(
      mg.terrainType(tile),
      mg.config().groundAt(mg.map(), tile, mg.ticks()),
      this.falloutAt(tile),
    );
  }

  private keep(tile: TileRef): void {
    if (this.won.has(tile)) return;
    this.won.add(tile);
    const cell = this.af.cellOf(tile);
    this.wonIn.set(cell, (this.wonIn.get(cell) ?? 0) + 1);
  }

  private wonAround(cell: number): boolean {
    if (this.won.size === 0) return false;
    let some = false;
    this.af.forCellsAround(cell, WINDOW, (c) => {
      if (this.wonIn.has(c)) some = true;
    });
    return some;
  }

  // ---- every tick: the land -------------------------------------------

  /** The line moves where it does. False: the defender is no more. */
  advance(attack: Attack): void {
    for (const p of this.moving) {
      const width = Math.min(p.tiles.length, PLACE_WIDTH);
      p.credit += (width * Math.abs(p.speed)) / TICKS_PER_SECOND;
      const done =
        p.speed > 0 ? this.take(attack, p) : this.giveBack(attack, p);
      if (!done) return;
    }
  }

  private take(attack: Attack, p: Place): boolean {
    const map = this.mg.map();
    for (;;) {
      const next = this.first(attack, p);
      if (next === null) {
        p.credit = 0;
        return true;
      }
      const tile = p.tiles[next.i];
      const cost = this.slownessOf(tile);
      if (p.credit < cost) return true;
      // What a narrow place can't use isn't kept for later.
      p.credit = Math.min(p.credit, PLACE_WIDTH) - cost;
      this.remove(attack, p, next.i);
      this.owner.conquer(tile);
      const cell = this.af.cellOf(tile);
      this.keep(tile);
      this.taken.set(cell, (this.taken.get(cell) ?? 0) + 1);
      this.moved = this.mg.ticks();
      const { around } = this;
      around.length = map.neighbors4(tile, around);
      for (const far of map.crossings(tile)) around.push(far);
      for (const t of around) {
        if (
          map.ownerID(t) === this.foe &&
          map.isLand(t) &&
          !map.isImpassable(t) &&
          !this.host.isShut(t)
        ) {
          this.add(attack, t, true);
        }
      }
      this.host.took(tile, next.over ? next.mine : undefined);
      if (this.target.numTilesOwned() === 0) return false;
    }
  }

  /** The defender takes back a tile of those this attack took. */
  private giveBack(attack: Attack, p: Place): boolean {
    const map = this.mg.map();
    for (;;) {
      let best = -1;
      let most = 0;
      for (const t of p.tiles) {
        if (map.ownerID(t) !== this.foe) continue;
        const n = map.neighbors4(t, this.around);
        for (let j = 0; j < n; j++) {
          const mine = this.around[j];
          if (map.ownerID(mine) !== this.me) continue;
          if (!this.won.has(mine)) continue;
          // Those he holds on several sides first, then in order.
          let his = 0;
          const k = map.neighbors4(mine, this.nbuf);
          for (let i = 0; i < k; i++) {
            if (map.ownerID(this.nbuf[i]) === this.foe) his++;
          }
          if (his > most || (his === most && mine < best)) {
            best = mine;
            most = his;
          }
        }
      }
      if (best < 0) {
        p.credit = 0;
        return true;
      }
      const cost = this.slownessOf(best);
      if (p.credit < cost) return true;
      p.credit = Math.min(p.credit, PLACE_WIDTH) - cost;
      this.target.conquer(best);
      this.won.delete(best);
      const cell = this.af.cellOf(best);
      const left = this.wonIn.get(cell)! - 1;
      if (left > 0) this.wonIn.set(cell, left);
      else this.wonIn.delete(cell);
      this.moved = this.mg.ticks();
      if (this.touching(best) !== null) this.add(attack, best, p.open);
      if (this.owner.numTilesOwned() === 0) return false;
    }
  }

  /** Column.way. */
  private way(): number {
    let back = 0;
    for (const p of this.places) {
      if (p.speed > 0) return 1;
      if (p.speed < 0) back = -1;
    }
    return back;
  }

  // ---- snapshot -------------------------------------------------------

  toState(): BattleSave {
    return {
      looks: this.looks,
      moved: this.moved,
      closed: this.closed,
      places: this.places.map((p) => ({
        ...p,
        tiles: [...p.tiles],
        order: [...p.order],
      })),
      won: Uint32Array.from(this.won).sort(),
      taken: [...this.taken].flat(),
    };
  }

  fromState(s: BattleSave): void {
    this.looks = s.looks;
    this.moved = s.moved;
    this.closed = s.closed;
    this.places = s.places.map((p) => ({
      ...p,
      tiles: [...p.tiles],
      order: [...p.order],
    }));
    this.moving = this.places.filter((p) => p.speed !== 0);
    for (const t of s.won) this.keep(t);
    for (let i = 0; i < s.taken.length; i += 2) {
      this.taken.set(s.taken[i], s.taken[i + 1]);
    }
  }
}

/** Ticks the defender still has to take his land back once it is over. */
export const PUSH_BACK_TICKS = PUSH_BACK_SECONDS * TICKS_PER_SECOND;

const TERRAIN_ORDER: Partial<Record<TerrainType, number>> = {
  [TerrainType.Plains]: 1,
  [TerrainType.Highland]: 1.5,
  [TerrainType.Mountain]: 2,
};

/** What Box.window() found. */
const near = new Int32Array((2 * WINDOW + 1) ** 2);
const nearX = new Int32Array(near.length);
const nearY = new Int32Array(near.length);

/** The cells around some places, numbered row by row. */
class Box {
  readonly size: number;

  constructor(
    private readonly cw: number,
    private readonly x0: number,
    private readonly y0: number,
    private readonly w: number,
    h: number,
  ) {
    this.size = w * h;
  }

  /** The number of a cell, -1 outside. */
  at(cell: number): number {
    const x = (cell % this.cw) - this.x0;
    const y = Math.floor(cell / this.cw) - this.y0;
    const i = y * this.w + x;
    return x < 0 || y < 0 || x >= this.w || i >= this.size ? -1 : i;
  }

  cell(i: number): number {
    const x = i % this.w;
    return (this.y0 + (i - x) / this.w) * this.cw + this.x0 + x;
  }

  /** The cells around one: their numbers in `near`, where they are in
   *  `nearX` and `nearY`. How many. */
  window(at: number): number {
    let n = 0;
    const x = at % this.w;
    const y = (at - x) / this.w;
    for (let j = y - WINDOW; j <= y + WINDOW; j++) {
      const row = j * this.w;
      if (row < 0 || row >= this.size) continue;
      for (let i = x - WINDOW; i <= x + WINDOW; i++) {
        if (i < 0 || i >= this.w) continue;
        near[n] = row + i;
        nearX[n] = this.x0 + i;
        nearY[n++] = this.y0 + j;
      }
    }
    return n;
  }

  /** The guard of an army, cell by cell. */
  guard(f: PlayerField, into: Float64Array): void {
    let i = 0;
    let row = this.y0 * this.cw + this.x0;
    for (; i < this.size; row += this.cw) {
      for (let x = 0; x < this.w; x++) into[i++] = f.rest.get(row + x) ?? 0;
    }
  }
}

function boxOf(af: ArmyField, cells: readonly number[]): Box {
  let x0 = af.cw;
  let y0 = af.ch;
  let x1 = 0;
  let y1 = 0;
  for (const c of cells) {
    x0 = Math.min(x0, af.cellX(c));
    x1 = Math.max(x1, af.cellX(c));
    y0 = Math.min(y0, af.cellY(c));
    y1 = Math.max(y1, af.cellY(c));
  }
  x0 = Math.max(0, x0 - WINDOW);
  y0 = Math.max(0, y0 - WINDOW);
  x1 = Math.min(af.cw - 1, x1 + WINDOW);
  y1 = Math.min(af.ch - 1, y1 + WINDOW);
  return new Box(af.cw, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

const sheets: Float64Array[] = [];

/** Sheet `k` of numbers, blank: several are used at once. */
function scratch(k: number, size: number): Float64Array {
  if (sheets[k] === undefined || sheets[k].length < size) {
    sheets[k] = new Float64Array(2 * size);
  } else {
    sheets[k].fill(0, 0, size);
  }
  return sheets[k];
}

function put(
  into: Float64Array,
  box: Box,
  cells: ReadonlyMap<number, number>,
): void {
  if (cells.size > box.size) {
    for (let i = 0; i < box.size; i++) into[i] += cells.get(box.cell(i)) ?? 0;
    return;
  }
  for (const [c, m] of cells) {
    const i = box.at(c);
    if (i >= 0) into[i] += m;
  }
}

/** Every soldier of an army, whatever they do, in each cell of a box. */
function countIn(
  af: ArmyField,
  f: PlayerField,
  box: Box,
  k: number,
): Float64Array {
  const n = scratch(k, box.size);
  box.guard(f, n);
  for (const o of f.orders) put(n, box, o.carried);
  for (const col of f.columns) {
    put(n, box, col.arrived);
    put(n, box, col.carried);
  }
  return n;
}

/** Those of every column against the same country who have arrived. */
function sentIn(af: ArmyField, col: Column, box: Box): Float64Array {
  const n = scratch(4, box.size);
  const f = af.fieldBySmallID(col.owner)!;
  for (const other of f.columns) {
    if (other.target === col.target) put(n, box, other.arrived);
  }
  return n;
}
