/**
 * Roads — how the towns of a country find one another: a track first, a road
 * when they have grown, a highway in the end. Nobody orders them and the game
 * knows nothing of them. A road that is there stays, whoever holds its land,
 * for as long as both its towns; people only drive on it in peace.
 *
 * Each road takes the ones before it wherever they go its way (FindWay.ts),
 * so that what comes out is a net and not a bundle of threads.
 */

import { dice } from "./Dice";
import { findWay } from "./FindWay";
import { material } from "./Paints";
import { picture, PX } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  type Claim,
  type Claims,
  Grade,
  Held,
  isLandmark,
  type Land,
  type Rect,
  type Road,
  type Site,
  type Span,
  SpanKind,
  solid,
  Spare,
  State,
  type Thing,
} from "./Plan";
import { STYLES } from "./Styles";
import { type Ways, WAYS } from "./Ways";

/** Two towns farther apart than this have no road of their own, tiles. */
const FAR = 72;
/** Longer than this no bridge is built, tiles. */
const LONGEST = 11;
/** ...and from here on it hangs from towers. */
const HANGS = 6;
/** Below this zoom none of it would show. */
export const ROADS_FROM_ZOOM = 1.5;
/** Bundles of the roads belong to no building. */
const NOBODY = -3;
/** Seconds between two looks at a road in view. */
const LOOK = 3;
/** Between two looks at which towns there are. */
const RELINK = 1.5;
/** Before a road that found no way is tried again. */
const GIVE_UP = 60;
/** Before a piece that was torn up is laid again. */
const MENDING = 6;
/** Pieces laid at a time, and how long each takes, seconds. */
const AT_ONCE = 4;
const LAYING = 0.18;
/** Pixels from one tree along the road to the next. */
const ALONG = 40;
/** Pixels across, by Grade. */
const WIDE = [3, 3, 7];
/** Shown from this zoom on, by Grade. */
const LEAST = [2.8, 2, 1.5];
/** Seconds two towns have to be there, by Grade; as many again by chance. */
const AGE = [35, 260, 1050];
const LATER = [60, 200, 400];
/** The levels of both together. */
const LEVELS = [2, 3, 4];
/** Small towns get theirs too in the end, this many times later. */
const SMALL = [1, 3, 1.6];
/** ...though not all of them a highway. */
const LUCKY = 0.4;

type Point = readonly [x: number, y: number];

/** One stretch between two roads that were there, or two towns. */
interface Run {
  points: Point[];
  /** Whether the piece after each point runs over water. */
  wet: boolean[];
}

interface Chunk {
  bundle: Bundle;
  /** Laid again then, 0 when it lies there. */
  due: number;
}

interface Link {
  key: number;
  a: Site;
  b: Site;
  /** Still two neighbours, of one country. */
  open: boolean;
  /** Seconds of the game. */
  since: number;
  runs: Run[] | null;
  grade: Grade;
  chunks: Chunk[];
  /** The roads it runs along, and those that run along it. */
  uses: Set<Link>;
  users: Set<Link>;
  /** One of its towns is gone; others still need it. */
  dead: boolean;
  busy: number;
  due: number;
  /** When it was last in view. */
  seen: number;
}

/** Where the roads are laid and taken up (PlaceMap.ts). */
export interface Ground {
  readonly land: Land;
  readonly claims: Claims;
  put(bundle: Bundle, born: number): void;
  clear(bundle: Bundle, gone: number): void;
  /** Something that stands looks different now. */
  touch(at: { x: number; y: number }): void;
}

export class Roads {
  private readonly links = new Map<number, Link>();
  /** The tiles that have a road, and where its middle is. */
  private readonly paved = new Map<number, { at: Point; link: Link }>();
  private cities: Site[] = [];
  private known = "";
  private stale = false;
  private relinkAt = 0;
  private clock = 0;
  private first = true;

  constructor(
    private readonly on: Ground,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly long: number,
  ) {}

  /** The game goes on; seconds of it. */
  tick(clock: number): void {
    this.clock = clock;
  }

  /** Every town there is. */
  towns(cities: Site[]): void {
    const known = cities.map((c) => `${c.id},${c.owner},${c.level}`).join();
    if (known === this.known) return;
    this.known = known;
    this.cities = cities;
    this.stale = true;
  }

  /** Tracks were laid or taken up: what grew beside a road gives way. */
  railsLaid(crossed: (c: Claim) => boolean, now: number): void {
    for (const { chunks } of this.links.values()) {
      for (const { bundle } of chunks) {
        if (bundle.standing && bundle.claims.some(crossed)) {
          this.on.clear(bundle, now);
        }
      }
    }
  }

  /**
   * Lays what is missing in view (tiles). True while there may be more to do
   * at once.
   */
  work(
    view: { minX: number; minY: number; maxX: number; maxY: number },
    now: number,
    until: number,
  ): boolean {
    if (this.stale && now >= this.relinkAt) {
      this.stale = false;
      this.relinkAt = now + RELINK;
      this.relink(now);
    }
    for (const link of this.links.values()) {
      if (link.due > now) continue;
      const { a, b } = link;
      if (
        Math.max(a.x, b.x) < view.minX ||
        Math.min(a.x, b.x) > view.maxX ||
        Math.max(a.y, b.y) < view.minY ||
        Math.min(a.y, b.y) > view.maxY
      ) {
        continue;
      }
      this.tend(link, now);
      link.seen = now;
      if (performance.now() > until) return true;
    }
    return false;
  }

  // --------------------------------------------------------------- the net

  /** Which towns are neighbours: none lies nearer to both of them. */
  private relink(now: number): void {
    const square = (v: number) => Math.floor(v / FAR);
    const squares = new Map<number, Site[]>();
    const at = (x: number, y: number) => y * 4096 + x;
    const byId = new Map<number, Site>();
    for (const c of this.cities) {
      byId.set(c.id, c);
      const key = at(square(c.x), square(c.y));
      const list = squares.get(key);
      if (list === undefined) squares.set(key, [c]);
      else list.push(c);
    }
    const wanted = new Set<number>();
    for (const a of this.cities) {
      const near: { c: Site; d: number }[] = [];
      for (let j = square(a.y) - 1; j <= square(a.y) + 1; j++) {
        for (let i = square(a.x) - 1; i <= square(a.x) + 1; i++) {
          for (const c of squares.get(at(i, j)) ?? []) {
            const d = Math.hypot(c.x - a.x, c.y - a.y);
            if (c !== a && c.owner === a.owner && d < FAR) near.push({ c, d });
          }
        }
      }
      for (const { c: b, d } of near) {
        if (b.id < a.id) continue;
        const between = near.some(
          ({ c, d: e }) =>
            c !== b && e < d && Math.hypot(c.x - b.x, c.y - b.y) < d,
        );
        if (between) continue;
        const key = a.id * 1e7 + b.id;
        wanted.add(key);
        if (this.links.has(key)) continue;
        this.links.set(key, {
          key,
          a,
          b,
          open: true,
          since: this.first ? 0 : this.clock,
          runs: null,
          grade: Grade.None,
          chunks: [],
          uses: new Set(),
          users: new Set(),
          dead: false,
          busy: 0,
          due: 0,
          seen: -1,
        });
      }
    }
    this.first = false;
    for (const link of [...this.links.values()]) {
      const a = byId.get(link.a.id);
      const b = byId.get(link.b.id);
      if (a === undefined || b === undefined) {
        link.dead = true;
        link.open = false;
        this.drop(link, now);
        continue;
      }
      link.a = a;
      link.b = b;
      link.open = a.owner === b.owner;
      link.due = 0;
      if (link.grade === Grade.None && !wanted.has(link.key)) {
        this.links.delete(link.key);
      }
    }
  }

  /** Taken up, once nobody needs it. */
  private drop(link: Link, now: number): void {
    if (link.users.size > 0 || !this.links.has(link.key)) return;
    this.links.delete(link.key);
    this.unlay(link, now);
    for (const other of link.uses) {
      other.users.delete(link);
      other.due = 0;
      if (other.dead) this.drop(other, now);
    }
  }

  private unlay(link: Link, now: number): void {
    link.chunks.forEach(({ bundle }, i) => {
      if (bundle.standing) this.on.clear(bundle, now + (i % 10) * 0.1);
    });
    link.chunks = [];
    link.grade = Grade.None;
  }

  /** Something was built in its way: another one is found, for all it bears. */
  private reroute(link: Link, now: number): void {
    if (link.runs === null) return;
    this.unlay(link, now);
    link.runs = null;
    link.due = 0;
    for (const [tile, { link: of }] of this.paved) {
      if (of === link) this.paved.delete(tile);
    }
    for (const other of link.uses) other.users.delete(link);
    link.uses.clear();
    for (const user of [...link.users]) this.reroute(user, now);
    if (link.dead) this.links.delete(link.key);
  }

  // ------------------------------------------------------------- one road

  private tend(link: Link, now: number): void {
    link.due = now + LOOK * (0.7 + 0.6 * dice(link.a.id, link.b.id));
    const grade = this.gradeOf(link);
    if (grade === Grade.None) return;
    if (link.runs === null) {
      if (!link.open) return;
      link.runs = this.survey(link);
      if (link.runs === null) {
        link.due = now + GIVE_UP;
        return;
      }
    }
    const busy = this.busyOf(link);
    if (grade > link.grade) {
      this.lay(link, grade, busy, now);
      return;
    }
    if (busy !== link.busy) {
      link.busy = busy;
      for (const { bundle } of link.chunks) {
        for (const s of bundle.spans) s.busy = busy;
        if (bundle.standing && bundle.spans.length > 0) {
          this.on.touch(middleOf(bundle.spans[0]));
        }
      }
    }
    this.mend(link, now);
  }

  /** The greatest anyone needs it to be; never less than it was. */
  private gradeOf(link: Link): Grade {
    let grade = link.grade;
    if (link.open) {
      const { a, b } = link;
      const age = this.clock - link.since;
      const luck = dice(a.id, b.id, 3);
      const levels = Math.max(1, a.level) + Math.max(1, b.level);
      for (const next of [Grade.Track, Grade.Road, Grade.Highway]) {
        const due = AGE[next] + LATER[next] * luck;
        if (age < due) break;
        if (levels < LEVELS[next]) {
          if (age < due * SMALL[next]) break;
          if (next === Grade.Highway && dice(a.id, b.id, 4) > LUCKY) break;
        }
        if (next > grade) grade = next;
      }
    }
    for (const user of link.users) if (user.grade > grade) grade = user.grade;
    return grade;
  }

  private busyOf(link: Link): number {
    const own = (l: Link) =>
      l.open ? Math.max(1, l.a.level) + Math.max(1, l.b.level) : 0;
    let busy = own(link);
    for (const user of link.users) busy += own(user) * 0.5;
    return Math.min(15, Math.round(busy));
  }

  /** Finds its way; null when there is none. */
  private survey(link: Link): Run[] | null {
    const { land, claims } = this.on;
    const { a, b } = link;
    const cells = findWay(
      land,
      claims,
      this.mapW,
      this.mapH,
      a.owner,
      a,
      b,
      this.paved,
    );
    if (cells === null) return null;
    // It ends where the streets of its towns begin.
    let from = 0;
    let to = cells.length - 1;
    for (let i = 0; i < cells.length; i++) {
      if (this.inTown(cells[i], a.id)) from = i;
      if (this.inTown(cells[i], b.id)) {
        to = i;
        break;
      }
    }
    const way = cells.slice(from, to + 1);
    if (way.length < 3) return [];
    let over = 0;
    for (const [x, y] of way) {
      over = land.isLand(x, y) ? 0 : over + 1;
      if (over > LONGEST) return null;
    }
    return this.cut(link, way);
  }

  private inTown([x, y]: Point, id: number): boolean {
    const tile: Rect = { x: x * PX + 1, y: y * PX + 1, w: PX - 2, h: PX - 2 };
    return this.on.claims.hits(tile).some((c) => c.bundle.site === id);
  }

  /** Only what no other road covers is laid, from one to the next. */
  private cut(link: Link, way: Point[]): Run[] {
    const tileOf = ([x, y]: Point) => y * this.mapW + x;
    const mid = ([x, y]: Point): Point => [(x + 0.5) * PX, (y + 0.5) * PX];
    const runs: Run[] = [];
    let cells: Point[] = [];
    let start: Point | null = null;
    const end = (last: Point | null) => {
      // A step aside from a road and back to it is no road.
      const lone = start !== null && last !== null && cells.length < 4;
      if (cells.length > 0 && !lone) {
        const run = this.shape(cells, start ?? undefined, last ?? undefined);
        if (run.points.length > 1) runs.push(run);
        for (const cell of run.points.length > 1 ? cells : []) {
          const at = nearest(run.points, mid(cell));
          this.paved.set(tileOf(cell), { at, link });
        }
      }
      cells = [];
    };
    for (const cell of way) {
      const there = this.paved.get(tileOf(cell));
      if (there === undefined || there.link === link) {
        cells.push(cell);
        continue;
      }
      if (there.link !== link) {
        link.uses.add(there.link);
        there.link.users.add(link);
        there.link.due = 0;
      }
      end(there.at);
      start = there.at;
    }
    end(null);
    return runs;
  }

  /** Smooth over land, straight over water. */
  private shape(cells: Point[], start?: Point, last?: Point): Run {
    const { land } = this.on;
    const mid = ([x, y]: Point): Point => [(x + 0.5) * PX, (y + 0.5) * PX];
    const points: Point[] = [];
    const wet: boolean[] = [];
    let dry: Point[] = start === undefined ? [] : [start];
    const flush = (over: boolean) => {
      const line = smoothed(dry);
      // The last point of one part is the first of the next.
      if (points.length > 0) {
        points.pop();
        wet.pop();
      }
      line.forEach((p, i) => {
        points.push(p);
        wet.push(i === line.length - 1 && over);
      });
    };
    let over = false;
    for (const cell of cells) {
      const isLand = land.isLand(cell[0], cell[1]);
      if (isLand && over) {
        // From bank to bank in one go.
        points.push(mid(cell));
        wet.push(false);
        dry = [mid(cell)];
      } else if (isLand) dry.push(mid(cell));
      else if (!over && dry.length > 0) flush(true);
      over = !isLand;
    }
    if (last !== undefined && !over) dry.push(last);
    if (!over && dry.length > 0) flush(false);
    if (over) {
      // It ends in the water: at a road on another bridge.
      if (last !== undefined) points.push(last);
      wet.push(false);
      wet.length = points.length;
    }
    return { points, wet };
  }

  // ------------------------------------------------------------- the laying

  private lay(link: Link, grade: Grade, busy: number, now: number): void {
    const fresh = link.seen >= 0 && now - link.seen < 3 * LOOK;
    const old = link.chunks;
    link.grade = grade;
    link.busy = busy;
    link.chunks = [];
    for (const user of link.uses) user.due = 0;
    for (const run of link.runs!) this.layRun(link, run);
    link.chunks.forEach(({ bundle }, i) => {
      this.on.put(bundle, fresh ? now + i * LAYING : this.long);
    });
    old.forEach(({ bundle }, i) => {
      if (!bundle.standing) return;
      const gone = fresh ? now + (i + 1) * LAYING : this.long + 0.1;
      this.on.clear(bundle, gone);
    });
  }

  private layRun(link: Link, { points, wet }: Run): void {
    const { a, b, grade, busy } = link;
    const seed = Math.floor(dice(a.id, b.id, 7) * 256);
    const n = points.length;
    let along = seed * 7;
    let next = ALONG * 0.5;
    let bundle = bundleOf(NOBODY);
    const road: Road = { spans: [] };
    const turn = (i: number) =>
      Math.atan2(
        points[i + 1][1] - points[i][1],
        points[i + 1][0] - points[i][0],
      );
    for (let i = 0; i + 1 < n; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[i + 1];
      const style = this.on.land.styleAt(
        Math.floor((ax + bx) / 2 / PX),
        Math.floor((ay + by) / 2 / PX),
      );
      const ways = WAYS[STYLES[style].name];
      const way = turn(i);
      const before = i > 0 ? turn(i - 1) : way;
      const after = i + 2 < n ? turn(i + 1) : way;
      const bridge = wet[i];
      const made = bridge
        ? ways.bridges[grade === Grade.Highway ? 1 : 0]
        : grade === Grade.Highway
          ? "asphalt"
          : grade === Grade.Road
            ? ways.road
            : ways.track;
      const span: Span = {
        kind: bridge ? SpanKind.Bridge : SpanKind.Road,
        ax,
        ay,
        bx,
        by,
        cutA: between(before, way),
        cutB: between(way, after),
        along,
        grade,
        wide: WIDE[grade],
        material: material(made),
        style,
        left: ways.left === true,
        busy,
        seed,
        least: LEAST[grade],
        born: 0,
        gone: 0,
        road,
      };
      road.spans.push(span);
      bundle.spans.push(span);
      this.claim(bundle, span);
      const long = Math.hypot(bx - ax, by - ay);
      if (bridge && grade === Grade.Highway && long >= HANGS * PX) {
        this.hang(bundle, span, long);
      }
      // One tree here, one there, on either side.
      for (; !bridge && next < along - seed * 7 + long; next += ALONG) {
        if (grade === Grade.Track) continue;
        const t = (next - along + seed * 7) / long;
        this.beside(bundle, link, ways, span, t, next);
      }
      along += long;
      if (bundle.spans.length === AT_ONCE || i + 2 === n) {
        link.chunks.push({ bundle, due: 0 });
        bundle = bundleOf(NOBODY);
      }
    }
  }

  private claim(b: Bundle, { ax, ay, bx, by, wide }: Span): void {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 4));
    const size = wide + 1;
    for (let i = 0; i < n; i++) {
      b.claims.push({
        x: ax + ((bx - ax) * (i + 0.5)) / n - size / 2,
        y: ay + ((by - ay) * (i + 0.5)) / n - size / 2,
        w: size,
        h: size,
        held: Held.Street,
        bundle: b,
      });
    }
  }

  /** What grows beside the road, or serves those on it. */
  private beside(
    b: Bundle,
    { grade, a, b: to }: Link,
    { along }: Ways,
    { ax, ay, bx, by, wide, style, seed }: Span,
    t: number,
    far: number,
  ): void {
    const { land, claims } = this.on;
    const n = Math.round(far / ALONG);
    const rest = grade === Grade.Highway && n % 9 === 5;
    if (along.length === 0 && !rest) return;
    const p = picture(
      rest ? "station" : along[Math.floor(dice(a.id, to.id, n) * along.length)],
    );
    const [w, d] = p.plot;
    const long = Math.hypot(bx - ax, by - ay);
    const side = n % 2 === 0 ? 1 : -1;
    const nx = (-(by - ay) / long) * side;
    const ny = ((bx - ax) / long) * side;
    const off = wide / 2 + 2 + (Math.abs(nx) * w + Math.abs(ny) * d) / 2;
    const x = Math.round(ax + (bx - ax) * t + nx * off);
    const y = Math.round(ay + (by - ay) * t + ny * off + d / 2);
    const foot: Rect = { x: x - w / 2, y: y - d, w, h: d };
    if (!solid(land, foot) || !claims.free(foot)) return;
    if (b.claims.some((c) => c.x < x && c.x + c.w > x && c.y < y && c.y > y)) {
      return;
    }
    b.things.push(standing(p.name, x, y, (seed + n) & 255, style, 3.2));
    b.claims.push({ ...foot, held: Held.Tree, bundle: b });
  }

  /** The towers and cables of a great bridge. */
  private hang(b: Bundle, span: Span, long: number): void {
    const { ax, ay, bx, by, seed, style } = span;
    const at = (t: number, up: number): Point => [
      ax + (bx - ax) * t,
      ay + (by - ay) * t - up,
    ];
    const { rise } = picture("bridgetower");
    const inner = Math.min(0.3, 26 / long);
    const tops = [at(inner, rise), at(1 - inner, rise)];
    for (const [x, y] of tops) {
      const foot = Math.round(y + rise + 3);
      b.things.push(
        standing("bridgetower", Math.round(x), foot, seed, style, 2.2, true),
      );
    }
    const ends = [at(0, 1), tops[0], tops[1], at(1, 1)];
    for (let i = 0; i < 3; i++) {
      const [p, q] = [ends[i], ends[i + 1]];
      b.spans.push(wireOf(p, q, i === 1 ? 5 : 1, span));
    }
  }

  /** What a bomb or a new house tore up comes back, or goes round it. */
  private mend(link: Link, now: number): void {
    const { land } = this.on;
    for (const chunk of link.chunks) {
      if (chunk.bundle.standing) continue;
      if (chunk.due === 0) {
        chunk.due = now + MENDING;
        link.due = Math.min(link.due, chunk.due);
        continue;
      }
      if (now < chunk.due) continue;
      const burnt = chunk.bundle.spans.some((span) => {
        const { x, y } = middleOf(span);
        const [tx, ty] = [Math.floor(x / PX), Math.floor(y / PX)];
        return land.isLand(tx, ty) && land.ownerAt(tx, ty) === 0;
      });
      if (burnt) {
        // Nobody mends a road in the ashes.
        chunk.due = now + GIVE_UP / 4;
        continue;
      }
      const blocked = chunk.bundle.claims.some(
        (c) =>
          c.held === Held.Street &&
          this.on.claims
            .hits(c)
            .some(
              (o) =>
                (o.held === Held.Core && !isLandmark(o)) ||
                o.held === Held.Part,
            ),
      );
      if (blocked) {
        this.reroute(link, now);
        return;
      }
      chunk.due = 0;
      for (const s of chunk.bundle.spans) s.gone = 0;
      for (const t of chunk.bundle.things) t.gone = 0;
      const { claims } = chunk.bundle;
      if (claims.some((c) => c.held === Held.Tree && !solid(land, c))) {
        // Tracks run where its trees were.
        chunk.bundle.things = [];
        chunk.bundle.claims = claims.filter((c) => c.held !== Held.Tree);
      }
      this.on.put(chunk.bundle, now);
    }
  }
}

// ----------------------------------------------------------------- the lines

/** The way halfway between two, across. */
function between(a: number, b: number): number {
  return (
    Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b)) +
    Math.PI / 2
  );
}

/** A cable from `a` to `b` that hangs `sag` pixels deep. */
export function wireOf(
  [ax, ay]: Point,
  [bx, by]: Point,
  sag: number,
  { style, seed, least }: { style: number; seed: number; least: number },
): Span {
  const across = Math.atan2(by - ay, bx - ax) + Math.PI / 2;
  return {
    kind: SpanKind.Wire,
    ax,
    ay,
    bx,
    by,
    cutA: across,
    cutB: across,
    along: 0,
    grade: Grade.Track,
    wide: Math.min(7, sag),
    material: material("ink"),
    style,
    left: false,
    busy: 0,
    seed,
    least: Math.max(3, least),
    born: 0,
    gone: 0,
  };
}

function standing(
  name: string,
  x: number,
  y: number,
  seed: number,
  style: number,
  least: number,
  wild = false,
): Thing {
  return {
    picture: picture(name),
    x,
    y,
    seed,
    style,
    least,
    afloat: 0,
    state: State.Well,
    born: 0,
    gone: 0,
    wild,
    spare: Spare.Late,
  };
}

export const middleOf = ({ ax, ay, bx, by }: Span) => ({
  x: (ax + bx) / 2,
  y: (ay + by) / 2,
});

/** The point of a line that is nearest to `p`. */
function nearest(line: Point[], [px, py]: Point): Point {
  let best = line[0];
  let least = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i];
    const dx = line[i + 1][0] - ax;
    const dy = line[i + 1][1] - ay;
    const all = dx * dx + dy * dy || 1;
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / all));
    const at: Point = [ax + dx * t, ay + dy * t];
    const d = Math.hypot(at[0] - px, at[1] - py);
    if (d < least) {
      least = d;
      best = at;
    }
  }
  return best;
}

/** The stairs of the tiles made into one bending line. */
function smoothed(line: Point[]): Point[] {
  let out = fewer(line, 4);
  for (let round = 0; round < 2; round++) {
    if (out.length < 3) break;
    const next: Point[] = [out[0]];
    for (let i = 0; i + 1 < out.length; i++) {
      const [ax, ay] = out[i];
      const [bx, by] = out[i + 1];
      const at = (t: number): Point => [ax + (bx - ax) * t, ay + (by - ay) * t];
      if (i > 0) next.push(at(0.25));
      if (i + 2 < out.length) next.push(at(0.75));
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return fewer(out, 0.5);
}

/** Without the points that lie less than `off` from the line without them. */
function fewer(line: Point[], off: number): Point[] {
  if (line.length < 3) return line;
  const [ax, ay] = line[0];
  const [bx, by] = line[line.length - 1];
  const long = Math.hypot(bx - ax, by - ay) || 1;
  let far = 0;
  let at = 0;
  for (let i = 1; i + 1 < line.length; i++) {
    const [x, y] = line[i];
    const d = Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / long;
    if (d > far) {
      far = d;
      at = i;
    }
  }
  if (far <= off) return [line[0], line[line.length - 1]];
  return [
    ...fewer(line.slice(0, at + 1), off).slice(0, -1),
    ...fewer(line.slice(at), off),
  ];
}
