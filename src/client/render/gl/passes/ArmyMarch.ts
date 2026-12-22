/**
 * ArmyMarch — SovNation key G, client side: the army on the move, as a crowd.
 * The engine only knows how many troops stand in each cell (ArmyField); here
 * they are seen: dark pixels, one a soldier, that leave their place, fall in
 * behind each other into columns, and pack together at the cursor, so that
 * the crowd there grows with every one that arrives. They leave where the
 * engine calls troops, walk its ways at its pace, and there are always as
 * many as the share of the army on the move calls for.
 *
 * Everything is in tiles and in game ticks: a paused game stands still.
 */

/** Side of a soldier: whole tiles, like the map's, never under this (CSS px). */
const MAN_PX = 1.9;
/** Soldiers for each pixel of my land when the whole army moves, and at most. */
const CROWD = 0.16;
const CROWD_FAR = 0.42;
export const CROWD_MAX = 2000;
const CROWD_MIN = 80;
const FEW = 0.75;
/**
 * Tiles a tick, per square root of the cells left to walk: the engine's own
 * law (ArmyPull's paces), where it doesn't tell.
 */
const PACE = 1.4;
const PACE_MIN = 0.45;
/** Tiles a tick once the attack is launched: they run at the front. */
const CHARGE_PACE = 2;
/** Ticks they press on it, some less, before the army there takes over. */
const CHARGE = 30;
const CHARGE_MORE = 60;
/** On my own land they melt into the army sooner. */
const REST = 0.4;
/**
 * They press in waves that run through the crowd up to the border: ticks
 * from one to the next, pixels between two, and how far each pushes.
 */
const WAVE = 14;
const WAVE_LONG = 24;
const WAVE_HIGH = 1.8;
/** How much darker the crest of a wave is. */
const WAVE_DARK = 0.28;
/** How far (tiles) they look for the border nearest them, and how finely. */
const SEEK = 56;
const SEEK_STEP = 4;
const SEEK_WAYS = 16;
/** How far (pixels) over the border a wave strikes, and how often. */
const STRIKE_FAR = 2;
const STRIKE = 0.6;

/** Places nobody takes in a packed crowd: it is made of people. */
const GAPS = 0.2;
/** Among how many free places an arriving soldier picks the nearest. */
const CHOICE = 28;
/** Columns: how far ahead (pixels) and how wide (rad) one looks for tracks. */
const LOOK = 5;
const LOOK_WIDE = 0.6;
/** How far (rad) it leaves its way for them, and how long (ticks) they last. */
const FOLLOW = 0.75;
const TRACK_LIFE = 16;
/** How long (ticks) the way of the last troops through a cell is good. */
const WAY_LIFE = 40;
/** Side of the grid of tracks, in pixels: it wraps around. */
const TRACKS = 256;

/** Troops on the move in a cell: heading (unit), tiles a tick, strength. */
export interface March {
  x: number;
  y: number;
  v: number;
  s: number;
}

/** What G does with the troops: all in tiles. */
export interface Gathering {
  /** Where they gather: under the cursor, or at the front or coast nearest. */
  x: number;
  y: number;
  /** The spot they would attack from there. */
  over: { x: number; y: number; theirs(x: number, y: number): boolean } | null;
  /** The share (0..1) of the army on the move. */
  share: number;
  /** How much land I have. */
  land: number;
  /** Troops that just left their place: [cell, troops] each. */
  called: readonly number[];
  /** Whether that spot is on my land. */
  mine(x: number, y: number): boolean;
}

interface Soldier {
  x: number;
  y: number;
  hx: number;
  hy: number;
  /** Its place in the crowd, -1 on the road. */
  slot: number;
  /** The side (1, -1) it passes a gulf on. */
  side: number;
  /** Tiles a tick now, and how it differs from the others. */
  pace: number;
  gait: number;
  /** A little lighter or darker than the others: a crowd, not a blot. */
  tone: number;
  /** It presses on a front: its heading there is (hx, hy). */
  fights: boolean;
  /** At the very border. */
  first: boolean;
  /** Ticks since it was let loose, and after how many it is gone. */
  loose: number;
  gone: number;
}

/** Scatters 0..1 over a grid. */
function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Places in the crowd, in soldiers, from the middle out: packed there, and
 * looser and looser towards a ragged edge.
 */
const SLOTS: readonly (readonly [number, number])[] = (() => {
  const out: [number, number, number][] = [];
  const half = Math.ceil(Math.sqrt(CROWD_MAX * 4)) >> 1;
  for (let j = -half; j <= half; j++) {
    for (let i = -half; i <= half; i++) {
      const far = Math.hypot(i, j);
      if (far > half || hash(i + 97, j + 31) < GAPS) continue;
      out.push([i, j, far * (0.75 + 0.65 * hash(i, j))]);
    }
  }
  return out.sort((a, b) => a[2] - b[2]).map(([i, j]) => [i, j]);
})();

export class ArmyMarch {
  private crowd: Soldier[] = [];
  /** How many are on each pixel. */
  private on = new Map<number, number>();
  private block = 1;
  private free = new Set<number>();
  /** Where they rush once let loose: a heading. */
  private charge: { x: number; y: number } | null = null;
  private theirs: (x: number, y: number) => boolean = () => false;
  /** The way to the border nearest each block of SEEK_STEP tiles. */
  private fronts = new Map<number, { x: number; y: number }>();
  /** How far out the crowd goes (tiles). */
  private reach = 0;
  /** The last way known through each cell, for those behind the others. */
  private ways = new Map<number, { x: number; y: number; at: number }>();
  private mine: Gathering["mine"] = () => true;
  /** Tracks left on the ground, and when: they fade. */
  private tracks = new Float32Array(TRACKS * TRACKS);
  private trackAt = new Float32Array(TRACKS * TRACKS);
  private now = 0;
  /** x, y, heading x, y (as long as it walks fast), shade: per soldier. */
  readonly data = new Float32Array(CROWD_MAX * 5);
  private drawn = 0;

  constructor(
    private readonly cw: number,
    private readonly cell: number,
    private readonly random: () => number = Math.random,
  ) {}

  get count(): number {
    return this.crowd.length;
  }

  /** How many of `data` to draw. */
  get seen(): number {
    return this.drawn;
  }

  /** Side of a soldier, in tiles, at the last zoom. */
  get man(): number {
    return this.block;
  }

  /**
   * Walks everyone on by `ticks`. `roads`: the cells with troops on the move;
   * `to`: what G does with them, null once they are let loose (the attack is
   * launched, or G is over); `zoom`: CSS px in a tile.
   */
  advance(
    ticks: number,
    roads: ReadonlyMap<number, March>,
    to: Gathering | null,
    zoom: number,
  ): void {
    this.block = Math.max(1, Math.ceil(MAN_PX / zoom - 0.01));
    if (ticks > 0 && (to !== null || this.crowd.length > 0)) {
      this.now += ticks;
      this.learn(roads, to);
      this.lay(to);
      for (const s of this.crowd) {
        if (s.slot >= 0 && !this.free.delete(s.slot)) s.slot = -1;
      }
      for (const s of this.crowd) this.walk(s, ticks, to);
      this.crowd = this.crowd.filter((s) => s.loose < s.gone);
      if (to !== null) this.muster(ticks, roads, to);
    }
    this.show();
  }

  private crowdOn(): void {
    this.on.clear();
    for (const s of this.crowd) {
      const at = this.spot(s.x, s.y);
      this.on.set(at, (this.on.get(at) ?? 0) + 1);
    }
  }

  /** One pixel each, darker where several are. */
  private show(): void {
    this.crowdOn();
    let i = 0;
    for (const s of this.crowd) {
      const at = this.spot(s.x, s.y);
      const n = this.on.get(at) ?? 0;
      if (n <= 0) continue;
      // Drawn: nobody else on that pixel is.
      this.on.set(at, -n);
      const v = s.pace / this.block;
      const wave = s.fights ? this.wave(s) : 0;
      const push = WAVE_HIGH * wave;
      const over = s.first && push > 0;
      const far = (over ? Math.min(STRIKE_FAR, push) : push) * this.block;
      this.data[i++] = s.x + s.hx * far;
      this.data[i++] = s.y + s.hy * far;
      this.data[i++] = s.hx * v;
      this.data[i++] = s.hy * v;
      this.data[i++] =
        (n > 1 ? 1.12 : 1) * s.tone * (1 + WAVE_DARK * wave) * (over ? -1 : 1);
    }
    this.drawn = i / 5;
  }

  /** How far (-1.5..0.6) forward the waves carry `s` now. */
  private wave(s: Soldier): number {
    const deep = (s.x * s.hx + s.y * s.hy) / this.block;
    const along = (s.y * s.hx - s.x * s.hy) / this.block;
    const a =
      2 * Math.PI * (this.now / WAVE - deep / WAVE_LONG) +
      1.4 * Math.sin(along / 13);
    // A slow draw back, then a rush.
    const w = Math.sin(a + 0.6 * Math.sin(a));
    const ease = Math.min(1, s.loose / 10, (s.gone - s.loose) / 10);
    return ease * (w - 0.45);
  }

  /** How many soldiers show the troops on the move. */
  private wanted(to: Gathering): number {
    // From afar a country has few pixels: more of them are soldiers.
    const all =
      (to.land / (this.block * this.block)) *
      Math.min(CROWD_FAR, CROWD * this.block);
    const army = Math.min(CROWD_MAX, Math.max(CROWD_MIN, all));
    // More of them at first, or a small share would go unseen.
    return Math.ceil(army * Math.min(1, Math.max(0, to.share)) ** FEW);
  }

  private learn(roads: ReadonlyMap<number, March>, to: Gathering | null): void {
    if (to === null || this.crowd.some((s) => s.loose > 0)) this.crowdOn();
    if (to === null) {
      this.ways.clear();
      return;
    }
    this.mine = to.mine;
    this.charge = null;
    if (to.over !== null) {
      const x = to.over.x - to.x;
      const y = to.over.y - to.y;
      const long = Math.max(1e-6, Math.hypot(x, y));
      this.charge = { x: x / long, y: y / long };
      this.theirs = to.over.theirs;
      this.fronts.clear();
    }
    for (const [c, m] of roads) {
      if (m.s > 0.05) this.ways.set(c, { x: m.x, y: m.y, at: this.now });
    }
  }

  /** The way from (x, y), between those of the cells around, into `out`. */
  private way(x: number, y: number, to: Gathering, out: number[]): void {
    const cx = x / this.cell - 0.5;
    const cy = y / this.cell - 0.5;
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    let hx = 0;
    let hy = 0;
    for (let k = 0; k < 4; k++) {
      const i = x0 + (k & 1);
      const j = y0 + (k >> 1);
      const w = this.ways.get(j * this.cw + i);
      if (w === undefined || this.now - w.at > WAY_LIFE) continue;
      const near = (1 - Math.abs(cx - i)) * (1 - Math.abs(cy - j));
      hx += w.x * near;
      hy += w.y * near;
    }
    let long = Math.hypot(hx, hy);
    if (long < 0.05) {
      hx = to.x - x;
      hy = to.y - y;
      long = Math.max(1e-6, Math.hypot(hx, hy));
    }
    out[0] = hx / long;
    out[1] = hy / long;
  }

  /** The free places in the crowd, from the middle out. */
  private lay(to: Gathering | null): void {
    this.free.clear();
    this.reach = 0;
    if (to === null) return;
    const wanted = this.wanted(to);
    for (let n = 0; n < SLOTS.length && this.free.size < wanted; n++) {
      const x = SLOTS[n][0] * this.block;
      const y = SLOTS[n][1] * this.block;
      if (!to.mine(to.x + x, to.y + y)) continue;
      this.free.add(n);
      this.reach = Math.max(this.reach, Math.hypot(x, y));
    }
  }

  private heading = [0, 0];

  private walk(s: Soldier, ticks: number, to: Gathering | null): void {
    // Those let loose stay at it, whatever G gathers next.
    if (to === null || s.loose > 0) {
      this.rush(s, ticks);
      return;
    }
    const off = Math.hypot(to.x - s.x, to.y - s.y);
    if (s.slot < 0 && off < this.reach + this.block * 6) this.pick(s, to);
    if (s.slot >= 0 && this.toPlace(s, to, ticks)) return;
    const v =
      Math.max(PACE_MIN, PACE * Math.sqrt(Math.max(1, off / this.cell))) *
      s.gait;
    s.pace += (v - s.pace) * Math.min(1, 0.3 * ticks);
    this.way(s.x, s.y, to, this.heading);
    this.fallIn(s, off, this.heading);
    // At the water's edge they turn at once, not in a wide bend.
    const now = this.skirt(s, to, this.heading) ? 1 : 0.4 * ticks;
    this.turn(s, this.heading[0], this.heading[1], now);
    const far = Math.min(off, s.pace * ticks);
    s.x += s.hx * far;
    s.y += s.hy * far;
    this.tread(s, ticks);
  }

  /**
   * Let loose. On my own land they melt into the army at rest where they
   * are. Else they run at the front and press on it: they go no further than
   * the border does, one behind the other.
   */
  private rush(s: Soldier, ticks: number): void {
    if (s.loose === 0 && this.charge !== null) {
      s.fights = true;
      const h = this.frontFrom(s.x, s.y, this.charge);
      s.hx = h.x;
      s.hy = h.y;
    }
    if (!s.fights) {
      s.pace = 0;
      s.loose += ticks / REST;
      return;
    }
    s.loose += ticks;
    s.first = false;
    s.pace = CHARGE_PACE * s.gait;
    let left = s.pace * ticks;
    while (left > 0) {
      const far = Math.min(left, this.block);
      left -= far;
      if (this.press(s, far)) continue;
      s.pace = 0;
      return;
    }
  }

  /** The way straight to the border of those attacked, `ahead` if far. */
  private frontFrom(
    x: number,
    y: number,
    ahead: { x: number; y: number },
  ): { x: number; y: number } {
    const i = Math.floor(x / SEEK_STEP);
    const j = Math.floor(y / SEEK_STEP);
    const key = j * 65536 + i;
    const known = this.fronts.get(key);
    if (known !== undefined) return known;
    let way = ahead;
    const x0 = (i + 0.5) * SEEK_STEP;
    const y0 = (j + 0.5) * SEEK_STEP;
    for (let d = SEEK_STEP; d <= SEEK; d += SEEK_STEP) {
      let hx = 0;
      let hy = 0;
      for (let k = 0; k < SEEK_WAYS; k++) {
        const a = (2 * Math.PI * k) / SEEK_WAYS;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        if (!this.theirs(x0 + cos * d, y0 + sin * d)) continue;
        hx += cos;
        hy += sin;
      }
      const long = Math.hypot(hx, hy);
      if (long < 0.1) continue;
      way = { x: hx / long, y: hy / long };
      break;
    }
    this.fronts.set(key, way);
    return way;
  }

  /** A step forward, straight on or slanting. False: there is no room. */
  private press(s: Soldier, far: number): boolean {
    const was = this.spot(s.x, s.y);
    for (const slant of [0, s.side, -s.side]) {
      const x = s.x + (s.hx - s.hy * slant) * far;
      const y = s.y + (s.hy + s.hx * slant) * far;
      if (!this.mine(x, y)) {
        if (slant === 0) s.first = this.random() < STRIKE;
        continue;
      }
      const at = this.spot(x, y);
      if (at !== was) {
        if (this.on.get(at) || this.gap(x, y)) continue;
        this.on.set(was, (this.on.get(was) ?? 1) - 1);
        this.on.set(at, 1);
      }
      s.x = x;
      s.y = y;
      return true;
    }
    return false;
  }

  /** Turns `h` along the coast or the border it would run out of. */
  private skirt(s: Soldier, to: Gathering, h: number[]): boolean {
    const [x, y] = h;
    // A river doesn't stop them.
    const open = (dx: number, dy: number) =>
      to.mine(s.x + dx * 3, s.y + dy * 3) ||
      to.mine(s.x + dx * 6, s.y + dy * 6);
    if (open(x, y)) return false;
    for (let k = 0; k < 10; k++) {
      // All of the side it already took first, or it would dither there.
      const side = k < 5 ? s.side : -s.side;
      const a = side * ((k % 5) + 1) * 0.5;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const dx = x * cos - y * sin;
      const dy = x * sin + y * cos;
      if (!open(dx, dy)) continue;
      s.side = side;
      h[0] = dx;
      h[1] = dy;
      return true;
    }
    return false;
  }

  /** Bends `h` towards the tracks of those who went before. */
  private fallIn(s: Soldier, off: number, h: number[]): void {
    const near = Math.min(1, (off - this.reach) / (this.block * 16));
    if (!(near > 0)) return;
    const far = LOOK * this.block;
    const c = Math.cos(LOOK_WIDE) * far;
    const d = Math.sin(LOOK_WIDE) * far;
    const [x, y] = h;
    const left = this.trackOn(s.x + x * c + y * d, s.y + y * c - x * d);
    const right = this.trackOn(s.x + x * c - y * d, s.y + y * c + x * d);
    const front = this.trackOn(s.x + x * far, s.y + y * far);
    const a = (near * FOLLOW * (right - left)) / (left + right + front + 0.6);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    h[0] = x * cos - y * sin;
    h[1] = x * sin + y * cos;
  }

  private trackIndex(x: number, y: number): number {
    const i = Math.floor(x / this.block) & (TRACKS - 1);
    const j = Math.floor(y / this.block) & (TRACKS - 1);
    return j * TRACKS + i;
  }

  private trackOn(x: number, y: number): number {
    const i = this.trackIndex(x, y);
    const age = this.now - this.trackAt[i];
    return age < TRACK_LIFE ? this.tracks[i] * (1 - age / TRACK_LIFE) : 0;
  }

  private tread(s: Soldier, ticks: number): void {
    const i = this.trackIndex(s.x, s.y);
    this.tracks[i] = Math.min(4, this.trackOn(s.x, s.y) + ticks);
    this.trackAt[i] = this.now;
  }

  /** Takes the free place nearest to it, among those farthest in. */
  private pick(s: Soldier, to: Gathering): void {
    let best = -1;
    let bestD = Infinity;
    let seen = 0;
    for (const n of this.free) {
      const dx = to.x + SLOTS[n][0] * this.block - s.x;
      const dy = to.y + SLOTS[n][1] * this.block - s.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = n;
      }
      if (++seen >= CHOICE) break;
    }
    if (best < 0) return;
    this.free.delete(best);
    s.slot = best;
  }

  /** Walks to its place in the crowd. False: it has to take the road there. */
  private toPlace(s: Soldier, to: Gathering, ticks: number): boolean {
    const x = to.x + SLOTS[s.slot][0] * this.block;
    const y = to.y + SLOTS[s.slot][1] * this.block;
    const d = Math.hypot(x - s.x, y - s.y);
    if (d > this.reach * 2 + 24) {
      this.free.add(s.slot);
      s.slot = -1;
      return false;
    }
    if (d < 1e-3) {
      s.x = x;
      s.y = y;
      s.pace = 0;
      return true;
    }
    s.pace = Math.max(PACE_MIN, PACE * Math.sqrt(d / this.cell)) * s.gait;
    s.hx = (x - s.x) / d;
    s.hy = (y - s.y) / d;
    const far = s.pace * ticks;
    s.x = far < d ? s.x + s.hx * far : x;
    s.y = far < d ? s.y + s.hy * far : y;
    return true;
  }

  private turn(s: Soldier, x: number, y: number, by: number): void {
    const k = Math.min(1, by);
    const hx = s.hx + (x - s.hx) * k;
    const hy = s.hy + (y - s.hy) * k;
    const long = Math.hypot(hx, hy);
    // Right about turn: at once.
    s.hx = long < 0.05 ? x : hx / long;
    s.hy = long < 0.05 ? y : hy / long;
  }

  private gap(x: number, y: number): boolean {
    const i = Math.floor(x / this.block);
    return hash(i, Math.floor(y / this.block)) < GAPS;
  }

  private spot(x: number, y: number): number {
    return Math.floor(y / this.block) * 65536 + Math.floor(x / this.block);
  }

  /** More of them leave their place, where the engine calls troops. */
  private muster(
    ticks: number,
    roads: ReadonlyMap<number, March>,
    to: Gathering,
  ): void {
    let there = 0;
    for (const s of this.crowd) if (s.loose === 0) there++;
    const missing = this.wanted(to) - there;
    if (missing <= 0) return;
    const n = Math.min(
      CROWD_MAX - this.crowd.length,
      Math.ceil(missing * Math.min(1, 0.5 * ticks)),
    );
    const from: [cell: number, weight: number][] = [];
    for (let i = 0; i + 1 < to.called.length; i += 2) {
      from.push([to.called[i], to.called[i + 1]]);
    }
    if (from.length === 0) for (const [c, m] of roads) from.push([c, m.s]);
    let weight = 0;
    for (const x of from) weight += x[1];
    if (!(weight > 0)) {
      // They stand right there already.
      for (let i = 0; i < n; i++) this.enlist(to.x, to.y, to);
      return;
    }
    // Spread over the cells by weight, in one go.
    const each = weight / n;
    let next = this.random() * each;
    let sum = 0;
    for (const [cell, w] of from) {
      sum += w;
      for (; next < sum; next += each) {
        this.enlist(
          ((cell % this.cw) + this.random()) * this.cell,
          (Math.floor(cell / this.cw) + this.random()) * this.cell,
          to,
        );
      }
    }
  }

  private enlist(x: number, y: number, to: Gathering): void {
    if (this.crowd.length >= CROWD_MAX) return;
    this.way(x, y, to, this.heading);
    this.crowd.push({
      x,
      y,
      hx: this.heading[0],
      hy: this.heading[1],
      slot: -1,
      side: this.random() < 0.5 ? 1 : -1,
      pace: 0,
      gait: 0.85 + 0.3 * this.random(),
      tone: 0.88 + 0.2 * this.random(),
      fights: false,
      first: false,
      loose: 0,
      gone: CHARGE + CHARGE_MORE * this.random(),
    });
  }
}
