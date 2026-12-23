/**
 * How a ship is steered on the screen.
 *
 * The game moves a ship from tile to tile and may send it back the way it came
 * from one tick to the next. A real one is long and heavy: it gathers way,
 * only ever goes where its bow points, turns in a wide curve and slows down in
 * it, and comes to rest little by little. The ship that is drawn follows the
 * wake of the game's at a short distance, steering for a point of it a little
 * further on. It never turns on the spot, nor sails over land.
 */

import { SeaLanes } from "./SeaLanes";

/** What a kind of ship can do. */
export interface Hull {
  /** Tiles, as drawn from near. */
  length: number;
  width: number;
  /** Of its tightest turn, tiles. */
  radius: number;
  /** Full speed, tiles a tick, and the ticks it takes to reach it. */
  top: number;
  heavy: number;
  /** Tiles it keeps to the right of its way, for those that come across. */
  lane: number;
  /** Small craft, that slip past each other in a canal where two have no room
   *  to pass, and don't wait long for the others either. */
  isSmall: boolean;
}

/** Points kept of the way it follows, and of the way it was drawn. */
const TRAIL = 64;
const WAKE = 14;
/** The way it follows is the game's without the stairs of the pathfinder: a
 *  mean that is about this many tiles late, a share of the way to the game's
 *  place in each tick. */
const SMOOTH = 6.5;
const LEAST = 0.16;
const MOST = 0.5;
/** Places of the game's ship it remembers. */
const PAST = 6;
/** Ticks over which the speed of the game's ship is taken. */
const SPAN = 8;
/** Ticks it is behind the game's under way. */
const LAG = 3.5;
/** Tiles ahead it looks at the least: far enough not to see the stairs. */
const LOOKS = 8;
/** Points of its way that tell which way that goes. */
const LEG = 12;
/** Share of the way it is late or early by that its speed makes up a tick. */
const CATCH_UP = 0.1;
/** How much faster than the game's it goes then, at the most, and when a
 *  sudden turn has left it behind. */
const HURRY = 1.4;
const LEFT_BEHIND = 0.6;
/** The straight way to the game's place is this much shorter than its trail:
 *  that turned back, no use sailing to the bend. */
const SHORT_CUT = 0.6;
/** Radians off its way from which a turn is a turn back. */
const TURNS_BACK = 2;
/** Share of full rudder it takes more or less of in a tick. */
const RUDDER = 0.3;
/** Ticks before it is on its course that it eases the rudder. */
const EASES = 1.6;
/** Share of its speed a full turn costs. */
const TURN_COST = 0.3;
/** Tiles from its place at rest where it goes ahead or astern, and lets itself
 *  drift, rather than sail round to it. */
const BERTH = 3;
/** Share of the way left it makes in a tick then, and at the most, tiles:
 *  along its own axis, and sideways. */
const DRIFT = 0.13;
const ABEAM = 0.7;
const ASTERN = 0.7;
/** Tiles a tick under which it only changes places, and goes nowhere. */
const SHUFFLES = 0.4;
const SIDEWAYS = 0.3;
/** Towed, it points this many tiles ahead, and swings so much in a tick. */
const TOWED_LOOKS = 7;
const TOWED_SWING = 0.3;
/** A wake has a point every so many lengths of its ship. */
const WAKE_STEP = 0.3;

/** Another hull on its place, it lies this close to it at the most (tiles). */
const BESIDE = 12;
/** Tiles a tick two ships at rest on the same spot draw apart. */
const NUDGE = 0.2;
/** Ticks it waits for a way round another hull. After that, where two have no
 *  room to pass, it goes on all the same: the ships of a fleet hardly ever,
 *  small craft soon, or a canal would fill up. */
const PATIENCE = 200;
const PATIENCE_TIGHT = 12;
const PATIENCE_SMALL = 8;
/** Tiles a tick it moves aside at the most, to let another hull pass. */
const SIDLES = 0.6;
/** Ticks ahead it hails those that have to let it pass. */
const HAILS = 6;
/** Tiles a tick a greater ship can shove it aside. */
const SHOVED = 3;
/** What it tries when another hull is in its way: the share of its speed, how
 *  much it moves aside, and the share of its turn. */
const WAYS_ROUND: ReadonlyArray<readonly [number, number, number]> = [
  [0.7, 1, 1],
  [0.7, 1, 0],
  [0.4, 1, 0],
  [0.4, 0, 1],
  [0.4, 0, 0],
  [0, 1, 0],
  [-0.2, 0, 0],
  [0, 0, 1],
];

const TAU = Math.PI * 2;

const wrapped = (angle: number) => angle - Math.round(angle / TAU) * TAU;

export class Helm {
  x = 0;
  y = 0;
  heading = 0;
  /** Tiles a tick. */
  speed = 0;
  /** Radians a tick. */
  yaw = 0;
  /** Where it was drawn, the latest last: a ring, `wakeN` points in all. */
  private readonly wakeX = new Float32Array(WAKE);
  private readonly wakeY = new Float32Array(WAKE);
  private wakeN = 0;
  /** Ticks another hull has been in its way. */
  private waited = 0;
  /** A ship that can't move for this one, and must go first. */
  private hailer: Helm | null = null;
  /** Of its last turn to move. */
  tick = -1;
  /** Steering clear of others, tiles to its right. */
  aside = 0;

  /** Not known yet: the first way it goes is taken at once. */
  private aimed = false;
  get isAimed(): boolean {
    return this.aimed;
  }
  /** The game's place, and the mean of the last ones. */
  private rawX = 0;
  private rawY = 0;
  private meanX = 0;
  private meanY = 0;
  /** The game's places before: a ring. */
  private readonly wasX = new Float32Array(PAST);
  private readonly wasY = new Float32Array(PAST);
  private wasAt = 0;
  /** The way of the game's ship and its length up to each point: rings. */
  private readonly trailX = new Float32Array(TRAIL);
  private readonly trailY = new Float32Array(TRAIL);
  private readonly trailS = new Float64Array(TRAIL);
  private last = 0;
  /** The point of it that it steers for. */
  private aim = 0;
  /** The length of that way at each of the last ticks. */
  private readonly gone = new Float64Array(SPAN);
  private goneAt = 0;
  private still = 0;

  constructor(
    readonly hull: Hull,
    private readonly lanes: SeaLanes,
  ) {}

  /** It is there, and was nowhere else. */
  rest(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.speed = this.yaw = this.aside = this.waited = 0;
    this.rawX = this.meanX = x;
    this.rawY = this.meanY = y;
    this.last = this.aim = 0;
    this.trailX[0] = x;
    this.trailY[0] = y;
    this.trailS[0] = 0;
    this.gone.fill(0);
    this.wasX.fill(x);
    this.wasY.fill(y);
    this.still = SPAN;
    this.wakeN = 0;
  }

  /** One tick more, that ends with the game's ship on (x, y). */
  steer(x: number, y: number, tick: number): void {
    const moved = this.rawX !== x || this.rawY !== y;
    this.giveWay();
    this.still = moved ? 0 : this.still + 1;
    if (
      this.still > SPAN &&
      this.speed === 0 &&
      Math.hypot(x - this.x, y - this.y) < BESIDE
    ) {
      this.makeRoom();
      this.lanes.add(this, tick);
      return;
    }
    if (!this.aimed && moved) {
      this.aimed = true;
      this.heading = Math.atan2(y - this.rawY, x - this.rawX);
    }
    this.rawX = x;
    this.rawY = y;
    this.follow();
    this.sail(tick);
    this.lanes.add(this, tick);
    this.leaveWake();
  }

  /** At rest, two on the same spot draw apart. */
  private makeRoom(): void {
    const other = this.lanes.touched(this);
    if (other === null || other.hull.length < this.hull.length) return;
    let dx = this.x - other.x;
    let dy = this.y - other.y;
    if (Math.hypot(dx, dy) < 0.1) {
      dx = -Math.sin(this.heading);
      dy = Math.cos(this.heading);
    }
    const far = Math.hypot(dx, dy);
    const x = this.x + (dx / far) * NUDGE;
    const y = this.y + (dy / far) * NUDGE;
    if (!this.lanes.isWater(x, y)) return;
    if (!this.lanes.isFree(this, x, y, this.heading)) return;
    this.x = x;
    this.y = y;
  }

  /** The game's ship has gone on. */
  private follow(): void {
    const { trailX, trailY, trailS } = this;
    const at = this.last % TRAIL;
    const pace = this.pace();
    const k =
      this.still > 2 ? MOST : Math.max(LEAST, Math.min(MOST, pace / SMOOTH));
    this.meanX += (this.rawX - this.meanX) * k;
    this.meanY += (this.rawY - this.meanY) * k;
    if (this.still > SPAN) {
      this.meanX = this.rawX;
      this.meanY = this.rawY;
    } else if (!this.lanes.isWater(this.meanX, this.meanY)) {
      // It cuts a corner over land: the game's place, as late as the mean.
      const late = Math.min(PAST, Math.round((1 - k) / k));
      const then = (this.wasAt + PAST - late) % PAST;
      this.meanX = this.wasX[then];
      this.meanY = this.wasY[then];
    }
    this.wasX[this.wasAt] = this.rawX;
    this.wasY[this.wasAt] = this.rawY;
    this.wasAt = (this.wasAt + 1) % PAST;
    const mx = this.meanX;
    const my = this.meanY;
    const step = Math.hypot(mx - trailX[at], my - trailY[at]);
    const length = trailS[at] + step;
    if (step > 0) {
      this.last++;
      const next = this.last % TRAIL;
      trailX[next] = mx;
      trailY[next] = my;
      trailS[next] = length;
      if (this.last - this.aim >= TRAIL) this.aim = this.last - TRAIL + 1;
    }
    this.gone[this.goneAt] = length;
    this.goneAt = (this.goneAt + 1) % SPAN;
  }

  /** Tiles a tick the game's ship makes, over the last ticks. */
  private pace(): number {
    const end = this.trailS[this.last % TRAIL];
    return (end - this.gone[this.goneAt]) / (SPAN - 1);
  }

  private sail(tick: number): void {
    const { hull, lanes, trailX, trailY, trailS } = this;
    const end = this.last % TRAIL;
    const pace = this.pace();
    const ahead = Math.max(LOOKS, hull.radius * 0.75, this.speed * LAG);

    // The point it steers for: the first of its way far enough ahead, as long
    // as nothing but water lies between.
    while (this.aim < this.last) {
      const here = this.aim % TRAIL;
      const next = (this.aim + 1) % TRAIL;
      const d = Math.hypot(trailX[here] - this.x, trailY[here] - this.y);
      if (d >= ahead) break;
      const isClose = d < 2 || this.last - this.aim > TRAIL / 2;
      if (
        !isClose &&
        !lanes.isClear(this.x, this.y, trailX[next], trailY[next])
      )
        break;
      this.aim++;
    }
    const restX = trailX[end] - this.x;
    const restY = trailY[end] - this.y;
    const rest = Math.hypot(restX, restY);
    if (
      rest < (trailS[end] - trailS[this.aim % TRAIL]) * SHORT_CUT &&
      lanes.isClear(this.x, this.y, trailX[end], trailY[end])
    ) {
      this.aim = this.last;
    }
    const aim = this.aim % TRAIL;
    let toX = trailX[aim];
    let toY = trailY[aim];
    const left =
      Math.hypot(toX - this.x, toY - this.y) + trailS[end] - trailS[aim];
    const stops = pace < 0.12;

    // Its place is close by and not ahead: not worth sailing round to it.
    const bearing = wrapped(Math.atan2(restY, restX) - this.heading);
    const isAside = Math.abs(bearing) > ABEAM;
    if (
      (stops && (rest < BERTH || (isAside && rest < hull.radius * 1.6))) ||
      (isAside && rest < hull.radius * 0.8 && pace < SHUFFLES)
    ) {
      this.aim = this.last;
      this.berth(restX, restY);
      return;
    }

    // To the right of its way, and clear of the others, in open water.
    const room = lanes.room(this, tick);
    this.aside += (room.right - this.aside) * 0.25;
    const aside = this.aside + (stops ? 0 : hull.lane * Math.min(1, left / 12));
    if (Math.abs(aside) > 0.1) {
      const back = Math.max(this.aim - LEG, this.last - TRAIL + 1, 0) % TRAIL;
      let wayX = toX - trailX[back];
      let wayY = toY - trailY[back];
      let way = Math.hypot(wayX, wayY);
      if (way < 1) {
        wayX = Math.cos(this.heading);
        wayY = Math.sin(this.heading);
        way = 1;
      }
      const sideX = toX - (wayY / way) * aside;
      const sideY = toY + (wayX / way) * aside;
      if (lanes.isClear(toX, toY, sideX, sideY)) {
        toX = sideX;
        toY = sideY;
      }
    }

    // Left behind by a sudden turn, it goes faster and turns tighter.
    const strain = Math.min(
      LEFT_BEHIND,
      Math.max(0, left / (hull.radius * 2.2) - 1),
    );
    const wanted = pace * LAG;
    const top = Math.max(pace * (HURRY + strain), hull.top * (0.6 + strain));
    const speed = Math.min(
      stops ? left * DRIFT : Math.max(0, pace + (left - wanted) * CATCH_UP),
      top,
      left < hull.radius * 4 ? room.most : Infinity,
    );
    const gain = (Math.max(pace, hull.top * 0.4) * (1 + strain)) / hull.heavy;
    this.speed += Math.max(-gain * 1.8, Math.min(gain, speed - this.speed));

    const dx = toX - this.x;
    const dy = toY - this.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    let off = wrapped(Math.atan2(dy, dx) - this.heading - this.yaw * EASES);
    if (Math.abs(off) > TURNS_BACK && !hull.isSmall) {
      // Right round: the side it is already turning to, or that of the others.
      const side =
        Math.abs(this.yaw) > 0.02 ? this.yaw : lanes.turning(this) || off;
      if (side * off < 0) off -= Math.sign(off) * TAU;
    }
    // The slower, the tighter.
    const radius =
      hull.radius * (0.5 + 0.5 * Math.min(1, this.speed / hull.top));
    const most = (this.speed * (1 + strain)) / radius;
    const sharp =
      Math.abs(off) > Math.PI / 2
        ? Math.sign(off) * most
        : (2 * Math.sin(off) * this.speed) / d;
    const turn = Math.max(-most, Math.min(most, sharp));
    const rudder = most * RUDDER;
    this.yaw += Math.max(-rudder, Math.min(rudder, turn - this.yaw));
    this.yaw = Math.max(-most, Math.min(most, this.yaw));
    this.heading += this.yaw;
    const made =
      this.speed * (1 - (most > 0 ? Math.abs(this.yaw) / most : 0) * TURN_COST);
    const x = this.x + Math.cos(this.heading) * made;
    const y = this.y + Math.sin(this.heading) * made;
    if (!hull.isSmall) this.hailAhead(made);
    if (lanes.isWater(x, y)) {
      this.goTo(x, y);
      return;
    }
    this.towed(made);
  }

  /**
   * There, with the heading it has now, unless another hull is in the way: it
   * steers clear of it, or waits. Whether it is there.
   */
  private goTo(x: number, y: number): boolean {
    const { lanes, hull } = this;
    const to = this.heading;
    const was = to - this.yaw;
    this.heading = was;
    let other = lanes.blocker(this, x, y, to);
    for (let i = 0; i < 4 && other !== null; i++) {
      if (!this.goesBefore(other) || !other.makeWay(this, x, y, to, 0)) break;
      other = lanes.blocker(this, x, y, to);
    }
    if (other === null || this.waited > this.patience(other)) {
      if (other === null) this.waited = Math.max(0, this.waited - 2);
      this.x = x;
      this.y = y;
      this.heading = to;
      return true;
    }
    const cos = Math.cos(was);
    const sin = Math.sin(was);
    // Away from the other's side, and on, the more the smaller it is.
    this.waited++;
    if (this.goesBefore(other)) other.hailer = this;
    const across = (other.y - this.y) * cos - (other.x - this.x) * sin;
    const side = across > 0 ? -1 : 1;
    const gives = Math.min(
      SIDLES,
      (SIDLES * other.hull.length) / (hull.length + 1),
    );
    for (const [on, aside, turned] of WAYS_ROUND) {
      const heading = was + this.yaw * turned;
      const nx = this.x + cos * this.speed * on - sin * side * gives * aside;
      const ny = this.y + sin * this.speed * on + cos * side * gives * aside;
      if (!lanes.isWater(nx, ny)) continue;
      if (!lanes.isFree(this, nx, ny, heading)) continue;
      this.x = nx;
      this.y = ny;
      this.heading = heading;
      this.yaw *= turned;
      this.speed *= Math.max(on, 0.6);
      return false;
    }
    this.yaw = 0;
    this.speed *= 0.6;
    return false;
  }

  /** The greater first, then the one that has waited longer. */
  private goesBefore(other: Helm): boolean {
    return (
      this.hull.length > other.hull.length ||
      (this.hull.length === other.hull.length && this.waited > other.waited)
    );
  }

  /** Those that will be in its way in a moment and must let it go first. */
  private hailAhead(made: number): void {
    const heading = this.heading + this.yaw * HAILS;
    const on = Math.max(made, 0.5) * HAILS;
    const x = this.x + Math.cos(heading) * on;
    const y = this.y + Math.sin(heading) * on;
    const other = this.lanes.blocker(this, x, y, heading);
    if (other !== null && this.goesBefore(other)) other.hailer = this;
  }

  /** Hailed by a ship that must go first, it draws away from her. */
  private giveWay(): void {
    const { hailer } = this;
    if (hailer === null) return;
    this.hailer = null;
    const d = Math.max(0.1, Math.hypot(this.x - hailer.x, this.y - hailer.y));
    this.drift(
      ((this.x - hailer.x) / d) * SIDLES,
      ((this.y - hailer.y) / d) * SIDLES,
      1,
    );
  }

  /**
   * Out of the way of `other`, that comes to (x, y) in this tick, before it is
   * this ship's turn to move. Whether it could.
   */
  makeWay(
    other: Helm,
    x: number,
    y: number,
    heading: number,
    depth: number,
  ): boolean {
    if (this.lanes.hasMoved(this)) return false;
    const { dx, dy } = this.lanes.wayOut(this, other, x, y, heading);
    const far = Math.hypot(dx, dy);
    const most = other.hull.length > this.hull.length ? SHOVED : SIDLES;
    return far <= most && this.drift(dx, dy, depth);
  }

  /** It moves aside, and so do those behind it. */
  private drift(dx: number, dy: number, depth: number): boolean {
    const { lanes, heading } = this;
    const x = this.x + dx;
    const y = this.y + dy;
    if (!lanes.isWater(x, y)) return false;
    for (let i = 0; ; i++) {
      const next = lanes.blocker(this, x, y, heading);
      if (next === null) break;
      const yields = i < 2 && depth < 3 && next.hull.length <= this.hull.length;
      if (!yields || !next.makeWay(this, x, y, heading, depth + 1)) {
        return false;
      }
    }
    this.x = x;
    this.y = y;
    return true;
  }

  private patience(other: Helm): number {
    if (this.hull.isSmall || other.hull.isSmall) return PATIENCE_SMALL;
    return this.lanes.isTight(this.x, this.y) ? PATIENCE_TIGHT : PATIENCE;
  }

  /**
   * Up a river or along a shore, where it has no room to turn: exactly the way
   * the game's ship went, as if towed.
   */
  private towed(made: number): void {
    const { trailX, trailY } = this;
    let { x, y } = this;
    let near = this.aim;
    const far = (i: number) =>
      Math.hypot(trailX[i % TRAIL] - x, trailY[i % TRAIL] - y);
    const first = Math.max(this.last - TRAIL + 1, this.aim - LEG * 2, 0);
    for (let i = this.aim - 1; i >= first; i--) {
      if (far(i) < far(near)) near = i;
    }
    let go = Math.max(made, 0.4);
    let at = near;
    // Back to that way first, then along it.
    const off = far(near);
    if (off > go) {
      const k = go / off;
      x += (trailX[near % TRAIL] - x) * k;
      y += (trailY[near % TRAIL] - y) * k;
    } else {
      go -= off;
      x = trailX[near % TRAIL];
      y = trailY[near % TRAIL];
      while (go > 0 && at < this.last) {
        at++;
        const d = far(at);
        const k = d <= go ? 1 : go / d;
        x += (trailX[at % TRAIL] - x) * k;
        y += (trailY[at % TRAIL] - y) * k;
        go -= Math.max(d, 1e-3);
      }
    }
    let to = at;
    while (to < this.last && far(to) < TOWED_LOOKS) to++;
    let swing = 0;
    if (far(to) >= 1) {
      const bearing = Math.atan2(
        trailY[to % TRAIL] - y,
        trailX[to % TRAIL] - x,
      );
      swing = wrapped(bearing - this.heading) * 0.35;
      this.yaw = Math.max(-TOWED_SWING, Math.min(TOWED_SWING, swing));
      this.heading += this.yaw;
    } else {
      this.yaw = 0;
    }
    if (this.goTo(x, y)) this.aim = Math.max(this.aim, at);
  }

  /** The last tiles to its place, `dx` and `dy` away: without a turn. */
  private berth(dx: number, dy: number): void {
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    const ahead = (dx * cos + dy * sin) * DRIFT;
    const aside = (dy * cos - dx * sin) * DRIFT;
    const go = Math.max(-ASTERN, ahead);
    this.speed +=
      (Math.min(go, Math.max(this.speed, ASTERN)) - this.speed) * 0.4;
    const drift = Math.max(-SIDEWAYS, Math.min(SIDEWAYS, aside));
    let x = this.x + cos * this.speed - sin * drift;
    let y = this.y + sin * this.speed + cos * drift;
    if (!this.lanes.isWater(x, y)) {
      this.towed(ASTERN);
      return;
    }
    this.yaw *= 0.7;
    this.heading += this.yaw;
    this.aside = 0;
    const isThere = this.still > SPAN && Math.hypot(dx, dy) <= 0.1;
    if (isThere) {
      x = this.x + dx;
      y = this.y + dy;
    }
    if (this.goTo(x, y) && isThere) this.speed = this.yaw = 0;
  }

  /** Where it was, the latest first: x, y, x, y... */
  wake(): number[] {
    const path: number[] = [];
    const { wakeN, wakeX, wakeY } = this;
    for (let i = wakeN - 1; i >= Math.max(0, wakeN - WAKE); i--) {
      path.push(wakeX[i % WAKE], wakeY[i % WAKE]);
    }
    return path;
  }

  private leaveWake(): void {
    const { wakeX, wakeY, hull } = this;
    const at = (this.wakeN + WAKE - 1) % WAKE;
    if (
      this.wakeN > 0 &&
      Math.hypot(this.x - wakeX[at], this.y - wakeY[at]) <
        hull.length * WAKE_STEP
    ) {
      return;
    }
    const next = this.wakeN % WAKE;
    wakeX[next] = this.x;
    wakeY[next] = this.y;
    this.wakeN++;
  }
}
