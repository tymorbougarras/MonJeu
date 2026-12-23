import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { CLIMATE_CELL } from "@sovnation/engine-lib/game/ClimateCells";
import {
  FLOOD_RANKS,
  Monsoon,
  riversOf,
} from "@sovnation/engine-lib/game/Rivers";
import {
  ClosedBy,
  eventCentre,
  FLOOD_RANK,
  scaledRadius,
  WORLD_EVENT_WARNING_TICKS,
  WORLD_EVENTS,
} from "@sovnation/engine-lib/game/WorldEvents";
import { CELL } from "./ArmyCells";
import { type ArmyField, OrderKind, type PlayerField } from "./ArmyField";
import { bridges } from "./Bridges";
import type { Game, Player } from "./Game";
import { worldEvents } from "./WorldEventState";

/**
 * SovNation: the ground soldiers keep away from while something happens there:
 * banks under water, a fire, the eye of a storm, the surroundings of a bomb
 * that has just exploded. One answer for each cell of the map, the same for
 * every army and for whoever sent the soldiers:
 * - where nobody STAYS, those who stand there go at once to the nearest safe
 *   land of theirs, and their army's line runs along it meanwhile;
 * - into a cell nobody ENTERS, those on the march don't walk: they go round it
 *   when their land has a way, else they wait in front of it.
 *
 * Those who land from the sea hold what they take all the same
 * (ArmyColumns.landed): they alone cross a flood.
 *
 * Nobody dies of it. Mud, snow and sandstorms are not here, they only slow
 * those who walk (ArmyField.stepCost). Nor does anyone wait for the end of a
 * monsoon, which lasts for months: with no way round, they wade.
 */
const NOBODY_STAYS = 1;
const NOBODY_ENTERS = 2;
const DEADLY = NOBODY_STAYS | NOBODY_ENTERS;

/** How long the surroundings of a bomb burn (ticks), and how far beyond its
 *  blast (tiles): those just around it scatter a cell or two. */
export const BLAST_TICKS = 60;
export const BLAST_MARGIN = 12;
/** Those who left a post are looked for so many cells around the place they
 *  were to wait at. */
const WAITING_CELLS = 2;
/** Ticks between two looks at where a storm is. */
const STORM_STEP = 10;

/** The cells whose middle is that near a tile. */
interface Zone {
  tile: TileRef;
  /** In tiles. */
  reach: number;
  peril: number;
  /** Of these, only those a flood covers. */
  banks: boolean;
}

/** What an army's own cells have to do with it. */
export interface Threat {
  /** ArmyPerils.version and PlayerField.cellVersion it was made at. */
  version: number;
  cellVersion: number;
  /** Its cells in peril, in order, and what each is worth. */
  readonly cells: readonly number[];
  readonly perils: readonly number[];
  /** By cell where nobody stays: the next one on the way to safe land. None:
   *  there is no such land, whoever stands there stays. */
  readonly out: ReadonlyMap<number, number>;
}
export const NO_THREAT: Threat = {
  version: 0,
  cellVersion: 0,
  cells: [],
  perils: [],
  out: new Map(),
};

export interface PerilsSave {
  /** Three numbers each: where, how far, until when. */
  blasts: number[];
  /** Four numbers each: Zone. */
  zones: number[];
  rains: number[];
  dry?: number[];
}

/** The monsoons, in the order of ArmyPerils.rains. */
const RAINS = [Monsoon.Asia, Monsoon.Amazon] as const;

export class ArmyPerils {
  /** By cell: NOBODY_STAYS, NOBODY_ENTERS. */
  private readonly at: Uint8Array;
  /** The cells with either, in order. */
  private cells: number[] = [];
  /** Bumped when they change. */
  private version = 0;
  /** Bombs that have just exploded, the oldest first. */
  private blasts: { tile: TileRef; reach: number; until: number }[] = [];
  /** What `cells` was made from: where something happens, and how high each
   *  monsoon has risen (Season.flood). */
  private zones: Zone[] = [];
  private rains: number[] = RAINS.map(() => 0);
  /** Not stored: the cells the monsoons drown, and from which height on. */
  private banks: { cell: number; rain: number; rank: number }[] | null = null;
  /** The cells an open bridge keeps a way dry in, in order. */
  private dry: ReadonlySet<number> = new Set();
  /** Not stored: the GameMap.crossingVersion they were looked for at. */
  private dryAt = -1;

  constructor(
    private readonly mg: Game,
    private readonly af: ArmyField,
  ) {
    this.at = new Uint8Array(af.cw * af.ch);
  }

  // ---- what happens where -----------------------------------------------

  /** A bomb has exploded there: it burns everything this far (tiles). */
  blast(tile: TileRef, reach: number): void {
    this.blasts.push({
      tile,
      reach: reach + BLAST_MARGIN,
      until: this.mg.ticks() + BLAST_TICKS,
    });
  }

  /** Looks at the sky and at the calendar, at the start of a tick: floods and
   *  fires count from the moment they are announced. */
  look(): void {
    const { mg } = this;
    const map = mg.map();
    const tick = mg.ticks();
    if (this.blasts.length > 0) {
      this.blasts = this.blasts.filter((b) => b.until > tick);
    }
    const zones: Zone[] = this.blasts.map(({ tile, reach }) => ({
      tile,
      reach,
      peril: DEADLY,
      banks: false,
    }));
    for (const e of worldEvents(mg)) {
      const { closes, eye } = WORLD_EVENTS[e.kind];
      if (tick >= e.endAt) continue;
      if (eye !== undefined && tick >= e.startAt) {
        zones.push({
          tile: eventCentre(map, e, tick - (tick % STORM_STEP)),
          reach: scaledRadius(map, eye),
          peril: NOBODY_ENTERS,
          banks: false,
        });
      } else if (closes === ClosedBy.Flood || closes === ClosedBy.Fire) {
        zones.push({
          tile: e.tile,
          reach: e.radius,
          peril: DEADLY,
          banks: closes === ClosedBy.Flood,
        });
      }
    }
    const now = mg.config().seasonAt(tick)?.flood;
    const soon = mg.config().seasonAt(tick + WORLD_EVENT_WARNING_TICKS)?.flood;
    const rains = RAINS.map((m) => Math.max(now?.[m] ?? 0, soon?.[m] ?? 0));
    if (
      !this.lookAtBridges() &&
      sameZones(zones, this.zones) &&
      rains.join() === this.rains.join()
    ) {
      return;
    }
    this.zones = zones;
    this.rains = rains;
    this.mark();
  }

  /** Whether the ways that bridges keep dry have changed. */
  private lookAtBridges(): boolean {
    const version = this.mg.map().crossingVersion();
    if (this.dryAt === version) return false;
    this.dryAt = version;
    const dry = new Set<number>();
    for (const way of bridges(this.mg).dryLand()) {
      for (const tile of way) dry.add(this.af.cellOf(tile));
    }
    const cells = [...dry].sort((a, b) => a - b);
    if (same(cells, [...this.dry])) return false;
    this.dry = new Set(cells);
    return true;
  }

  private mark(): void {
    const { at, af, dry } = this;
    for (const c of this.cells) at[c] = 0;
    const cells: number[] = [];
    const add = (c: number, peril: number) => {
      if (at[c] === 0) cells.push(c);
      at[c] |= peril;
    };
    const map = this.mg.map();
    for (const { tile, reach, peril, banks } of this.zones) {
      const x = map.x(tile);
      const y = map.y(tile);
      af.forCellsAround(af.cellOf(tile), Math.ceil(reach / CELL), (c) => {
        const dx = (af.cellX(c) + 0.5) * CELL - x;
        const dy = (af.cellY(c) + 0.5) * CELL - y;
        if (dx * dx + dy * dy > reach * reach) return;
        if (banks) {
          const { rank } = this.bankOf(c);
          if (dry.has(c) || rank === 0 || rank > FLOOD_RANK) return;
        }
        add(c, peril);
      });
    }
    if (this.rains.some((rank) => rank > 0)) {
      this.banks ??= this.findBanks();
      for (const { cell, rain, rank } of this.banks) {
        if (rank <= this.rains[rain] && !dry.has(cell)) add(cell, NOBODY_STAYS);
      }
    }
    this.cells = cells.sort((a, b) => a - b);
    this.version++;
  }

  private findBanks(): { cell: number; rain: number; rank: number }[] {
    const rivers = riversOf(this.mg.map());
    const side = CELL / CLIMATE_CELL;
    const near = new Set<number>();
    for (let y = 0, c = 0; y < rivers.height; y++) {
      const row = Math.floor(y / side) * this.af.cw;
      for (let x = 0; x < rivers.width; x++, c++) {
        if (rivers.monsoon(c) === Monsoon.None) continue;
        near.add(row + Math.floor(x / side));
      }
    }
    const out: { cell: number; rain: number; rank: number }[] = [];
    for (const cell of near) {
      const { rank, monsoon } = this.bankOf(cell);
      if (rank === 0 || monsoon === Monsoon.None) continue;
      out.push({ cell, rain: RAINS.indexOf(monsoon), rank });
    }
    return out;
  }

  /** How high a flood must rise to leave less land dry than wet in a cell (0:
   *  it never does), and the monsoon that does it, if any. */
  private bankOf(cell: number): { rank: number; monsoon: Monsoon } {
    const rivers = riversOf(this.mg.map());
    const side = CELL / CLIMATE_CELL;
    const x0 = this.af.cellX(cell) * side;
    const y0 = this.af.cellY(cell) * side;
    const banks = new Array<number>(FLOOD_RANKS + 1).fill(0);
    let monsoon: Monsoon = Monsoon.None;
    let dry = 0;
    for (let y = y0; y < Math.min(rivers.height, y0 + side); y++) {
      for (let x = x0; x < Math.min(rivers.width, x0 + side); x++) {
        const c = y * rivers.width + x;
        const rank = rivers.rank(c);
        banks[rank]++;
        if (rank > 0) monsoon = rivers.monsoon(c);
        // (The rivers never change, unlike the land: the sea counts as dry.)
        if (rank > 0 || !rivers.isRiver(c)) dry++;
      }
    }
    let wet = 0;
    for (let rank = 1; rank <= FLOOD_RANKS; rank++) {
      wet += banks[rank];
      dry -= banks[rank];
      if (wet > dry) return { rank, monsoon };
    }
    return { rank: 0, monsoon: Monsoon.None };
  }

  // ---- what an army makes of it -----------------------------------------

  /** Which of its cells are in peril, as of now. */
  threat(f: PlayerField): Threat {
    const { version } = this;
    const { cellVersion, threat: known } = f;
    if (known.version === version && known.cellVersion === cellVersion) {
      return known;
    }
    const cells: number[] = [];
    const perils: number[] = [];
    for (const c of this.cells) {
      if (!f.land.has(c)) continue;
      cells.push(c);
      perils.push(this.at[c]);
    }
    if (same(cells, known.cells) && same(perils, known.perils)) {
      const out = cells.length > 0 ? this.wayOut(f, cells) : known.out;
      return (f.threat = { ...known, version, cellVersion, out });
    }
    // Every way over its land is to be looked for again.
    f.lossVersion++;
    const out = this.wayOut(f, cells);
    return (f.threat = { version, cellVersion, cells, perils, out });
  }

  /** Threat.out: from the cells beside safe land inwards. */
  private wayOut(
    f: PlayerField,
    cells: readonly number[],
  ): Map<number, number> {
    const { af, at } = this;
    const inside = cells.filter((c) => (at[c] & NOBODY_STAYS) !== 0);
    const out = new Map<number, number>();
    for (const c of inside) {
      const safe = af
        .cellsBeside(c)
        .find((n) => f.land.has(n) && (at[n] & NOBODY_STAYS) === 0);
      if (safe !== undefined) out.set(c, safe);
    }
    for (const c of out.keys()) {
      for (const n of af.cellsBeside(c)) {
        if ((at[n] & NOBODY_STAYS) === 0 || out.has(n)) continue;
        if (f.land.has(n)) out.set(n, c);
      }
    }
    return out;
  }

  /** The nearest cell to `c` where one can stay, `c` itself if need be. */
  behind(f: PlayerField, c: number): number {
    const { out } = this.threat(f);
    let at = c;
    for (let n = out.get(at); n !== undefined; n = out.get(at)) at = n;
    return at;
  }

  /** Those of `cells` where one can stay, else the nearest behind them. */
  safe(f: PlayerField, cells: readonly number[]): readonly number[] {
    const { out } = this.threat(f);
    if (out.size === 0) return cells;
    const safe = cells.filter((c) => !out.has(c));
    if (safe.length > 0) return safe;
    return [...new Set(cells.map((c) => this.behind(f, c)))];
  }

  /** Whether those on `c` leave it before anything else. */
  flees(f: PlayerField, c: number): boolean {
    return this.at[c] === DEADLY && this.threat(f).out.has(c);
  }

  /** The cell those on `c` walk into, when their way leads to `n`. */
  towards(f: PlayerField, c: number, n: number): number {
    return this.at[c] === DEADLY ? (this.threat(f).out.get(c) ?? n) : n;
  }

  /**
   * Whether those on `c` wait there instead of walking into `n`. Not those who
   * stand where nobody stays: they get out of it, or all their land is in it
   * and nothing holds them back any more.
   */
  waits(c: number, n: number): boolean {
    const { at } = this;
    return at[c] !== DEADLY && ((at[c] | at[n]) & NOBODY_ENTERS) !== 0;
  }

  /** Whether another way than through `c` is better. */
  shuns(c: number): boolean {
    return this.at[c] !== 0;
  }

  // ---- those who stand there --------------------------------------------

  /** Those who stand where nobody stays set off; those a hand had posted there
   *  go back once it is over. The guard sees to the others (ArmyField). */
  step(p: Player, f: PlayerField): void {
    const { out } = this.threat(f);
    if (out.size > 0) this.leave(p, f, out);
    if (f.posts.size > 0) this.goBack(f);
  }

  private leave(
    p: Player,
    f: PlayerField,
    out: ReadonlyMap<number, number>,
  ): void {
    const { af } = this;
    const guards = new Map<number, number>();
    const posted = new Map<number, number>();
    for (const c of out.keys()) {
      const m = f.rest.get(c) ?? 0;
      if (m < 1) continue;
      // A tribe has no guard to bring its soldiers back.
      const n = p.type() === PlayerType.Bot ? m : (f.stay.get(c) ?? 0);
      if (n >= 1) {
        posted.set(c, n);
        this.post(f, c, n);
      }
      if (n < m) guards.set(c, m - n);
      af.setRest(f, c, 0);
    }
    if (guards.size === 0 && posted.size === 0) return;
    const goals = [...new Set([...out.keys()].map((c) => this.behind(f, c)))];
    goals.sort((a, b) => a - b);
    const go = (kind: OrderKind, who: Map<number, number>) => {
      const o = af.newOrder(kind, af.cellCentre(goals[0]), goals, false, who);
      af.addOrder(f, o);
    };
    if (posted.size > 0) go(OrderKind.Move, posted);
    if (guards.size === 0) return;
    // Those who come too late follow the others.
    const line = f.orders.filter((o) => o.kind === OrderKind.Line).pop();
    if (line === undefined || !same(line.goals, goals)) {
      go(OrderKind.Line, guards);
    } else for (const [c, m] of guards) af.join(line, c, m);
  }

  /** Remembers that `n` posted on `c` leave it. */
  private post(f: PlayerField, c: number, n: number): void {
    const at = this.behind(f, c);
    let theirs = n;
    // Those who had already come here from elsewhere still belong there.
    for (const post of f.posts.values()) {
      if (post.at !== c) continue;
      post.at = at;
      theirs -= post.soldiers;
    }
    if (theirs < 1) return;
    const soldiers = theirs + (f.posts.get(c)?.soldiers ?? 0);
    f.posts.set(c, { at, soldiers });
  }

  /** A hand has just posted soldiers on these cells: whoever waited there has
   *  a new post. */
  forget(f: PlayerField, cells: Iterable<number>): void {
    for (const c of cells) {
      for (const [home, { at }] of f.posts) {
        if (this.af.cheb(at, c) <= WAITING_CELLS) f.posts.delete(home);
      }
    }
  }

  private goBack(f: PlayerField): void {
    const { af, at } = this;
    const homes: number[] = [];
    const waiting = new Set<number>();
    let gone = 0;
    for (const [home, { at: from, soldiers }] of [...f.posts]) {
      if ((at[home] & NOBODY_STAYS) !== 0) continue;
      const leaving = (o: { kind: OrderKind; goals: number[] }) =>
        o.kind === OrderKind.Move && o.goals.includes(from);
      if (f.orders.some(leaving)) continue;
      f.posts.delete(home);
      if (!f.land.has(home)) continue;
      homes.push(home);
      gone += soldiers;
      af.forCellsAround(from, WAITING_CELLS, (c) => {
        if (f.stay.has(c)) waiting.add(c);
      });
    }
    let posted = 0;
    for (const c of waiting) posted += f.stay.get(c)!;
    if (!(posted > 0)) return;
    // Those still posted there: some may have been sent elsewhere since.
    const share = Math.min(1, gone / posted);
    const who = new Map<number, number>();
    for (const c of waiting) {
      const stay = f.stay.get(c)!;
      who.set(c, stay * share);
      af.setStay(f, c, stay * (1 - share));
      af.setRest(f, c, f.rest.get(c)! - stay * share);
    }
    const middle = af.cellCentre(homes[homes.length >> 1]);
    af.addOrder(f, af.newOrder(OrderKind.Move, middle, homes, true, who));
  }

  // ---- snapshot -----------------------------------------------------------

  toState(): PerilsSave {
    return {
      blasts: this.blasts.flatMap((b) => [b.tile, b.reach, b.until]),
      zones: this.zones.flatMap((z) => [
        z.tile,
        z.reach,
        z.peril,
        z.banks ? 1 : 0,
      ]),
      rains: [...this.rains],
      dry: [...this.dry],
    };
  }

  fromState(s: PerilsSave | undefined): void {
    this.blasts = [];
    this.zones = [];
    for (let i = 0; i < (s?.blasts.length ?? 0); i += 3) {
      const [tile, reach, until] = s!.blasts.slice(i, i + 3);
      this.blasts.push({ tile, reach, until });
    }
    for (let i = 0; i < (s?.zones.length ?? 0); i += 4) {
      const [tile, reach, peril, banks] = s!.zones.slice(i, i + 4);
      this.zones.push({ tile, reach, peril, banks: banks === 1 });
    }
    this.rains = s?.rains.slice() ?? RAINS.map(() => 0);
    this.dry = new Set(s?.dry);
    this.dryAt = -1;
    this.mark();
  }
}

function same(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

function sameZones(a: readonly Zone[], b: readonly Zone[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (z, i) =>
        z.tile === b[i].tile &&
        z.reach === b[i].reach &&
        z.peril === b[i].peril &&
        z.banks === b[i].banks,
    )
  );
}
