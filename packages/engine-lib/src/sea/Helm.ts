/**
 * How a ship is steered.
 *
 * What it does, it does from tile to tile, and it may be sent back the way it
 * came from one tick to the next. A real ship is long and heavy: it gathers
 * way, only ever goes where its bow points, turns in a wide curve and slows
 * down in it, and comes to rest little by little. So it has a pilot, who goes
 * ahead of it along the tiles, and it follows the pilot's way at a short
 * distance, steering for a point of it a little further on. It never turns on
 * the spot, nor sails over land.
 *
 * The ships of a fleet are steered by the game (engine/game/SeaTraffic.ts),
 * and are where they are seen. Those of the trade, and landing craft, are only
 * drawn so: for the game they are where their pilot is.
 */

import { z } from "zod";
import { atan2, cos, hypot, PI, sin } from "../DetMath";
import { zFinite, zRef } from "../snapshot/SnapshotType";
import { type Bars, SeaLanes } from "./SeaLanes";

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
/** The way it follows is the pilot's without the stairs of the pathfinder: a
 *  mean that is about this many tiles late, a share of the way to the pilot's
 *  place in each tick. */
const SMOOTH = 6.5;
const LEAST = 0.16;
const MOST = 0.5;
/** Places of the pilot it remembers. */
const PAST = 6;
/** A pilot who is suddenly further than this has not gone there (tiles). */
const LEAPS = 8;
/** Ticks over which the speed of the pilot is taken. */
const SPAN = 8;
/** Ticks it is behind the pilot under way. */
const LAG = 3.5;
/** Tiles ahead it looks at the least: far enough not to see the stairs. */
const LOOKS = 8;
/** Points of its way that tell which way that goes. */
const LEG = 12;
/** Share of the way it is late or early by that its speed makes up a tick. */
const CATCH_UP = 0.1;
/** How much faster than the pilot it goes then, at the most, and when a
 *  sudden turn has left it behind. */
const HURRY = 1.4;
const LEFT_BEHIND = 0.6;
/** The straight way to the pilot's place is this much shorter than its trail:
 *  that turned back, no use sailing to the bend. */
const SHORT_CUT = 0.6;
/** How much faster than their leader the ships that wheel with her may turn. */
const WHEELS_FASTER = 1.3;
/** Tiles ahead a ship in company looks at, to get back abreast of its place. */
const KEEPS_LOOKS = 14;
/** Radians off its way from which a turn is a turn back. */
const TURNS_BACK = 2;
/** Radians off its way from which a ship comes about, and her fleet wheels with
 *  her, until so many are left. */
const COMES_ABOUT = 0.6;
const HAS_COME_ABOUT = 0.25;
/** Radians off her heading up to which the ships of a fleet wheel with her. */
const ALIGNED = 0.8;
/** Share of the radius of its turn it needs with hardly any way on: its
 *  screws turn it. */
const SPINS = 0.35;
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
const LIES = 0.4;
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
/** It has waited that long for others (ticks): they are in its way. */
const HELD_UP = 15;
/** It goes astern then, that long, and again after so many more (ticks). */
const BACKS = 16;
/** At rest, it swings by that much a tick (radians). */
const SWINGS = 0.03;
const BACKS_AGAIN = 45;
const CRAWLS = 0.4;
/** With that far to go by itself, it lies as it comes (tiles). */
const FAR_OFF = 60;

/** Off its course by less than that (radians), it doesn't touch the wheel. */
const HOLDS = 0.03;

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

const TAU = PI * 2;

const wrapped = (angle: number) => angle - Math.round(angle / TAU) * TAU;

export class Helm {
  x = 0;
  y = 0;
  private angle = 0;
  /** Of its heading. */
  cosine = 1;
  sine = sin(0);
  get heading(): number {
    return this.angle;
  }
  set heading(angle: number) {
    if (angle === this.angle) return;
    this.angle = angle;
    this.cosine = cos(angle);
    this.sine = sin(angle);
  }
  /** Tiles a tick. */
  speed = 0;
  /** Radians a tick. */
  yaw = 0;
  /** Its speed, were nothing in its way: those it leads go on so, and clear
   *  the way for it. */
  private wish = 0;
  /** Tiles a tick it makes at that speed: a little less in a turn. */
  private made = 0;
  /** Where it was drawn, the latest last: a ring, `wakeN` points in all. */
  private readonly wakeX = new Float32Array(WAKE);
  private readonly wakeY = new Float32Array(WAKE);
  private wakeN = 0;
  /** Sunk, or out of the game: nobody makes way for it any more. */
  isGone = false;
  /** Ticks another hull has been in its way. */
  private waited = 0;
  /** The way those it came with head: at rest, it comes to lie like them. */
  private face: number | null = null;
  /** Ticks it still goes astern. */
  private astern = 0;
  /** A ship that can't move for this one, and must go first. */
  private hailer: Helm | null = null;
  /** Of its last turn to move. */
  tick = -1;
  /** Steering clear of others, tiles to its right. */
  aside = 0;
  /** The ship it keeps its place beside. */
  leader: Helm | null = null;
  /** Water it doesn't cut a corner through, as its pilot went round it. */
  bars: Bars | null = null;
  /** Far off its way, it turns: those it leads turn with it. */
  private comesAbout = false;
  /** Where it steers for in this tick (radians). */
  private course = 0;

  /** Not known yet: the first way it goes is taken at once. */
  private aimed = false;
  get isAimed(): boolean {
    return this.aimed;
  }
  /** It has hardly any way on, and its pilot is not going anywhere. */
  get isLying(): boolean {
    return this.still > SPAN && Math.abs(this.speed) < LIES;
  }
  /** The pilot's place, and the mean of the last ones. */
  private rawX = 0;
  private rawY = 0;
  private meanX = 0;
  private meanY = 0;
  /** The pilot's places before: a ring. */
  private readonly wasX = new Float32Array(PAST);
  private readonly wasY = new Float32Array(PAST);
  private wasAt = 0;
  /** The way of the pilot and its length up to each point: rings. */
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

  private isOpen(x: number, y: number): boolean {
    return this.lanes.isWater(x, y) && !this.bars?.(x, y);
  }

  private isClear(x: number, y: number): boolean {
    return this.lanes.isClear(this.x, this.y, x, y, this.bars);
  }

  /** It is there, and was nowhere else. */
  rest(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.speed = this.yaw = this.aside = this.waited = this.astern = 0;
    this.wish = this.made = 0;
    this.comesAbout = false;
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

  /** That is the way it points, as it is first seen. */
  point(heading: number): void {
    this.aimed = true;
    this.heading = heading;
  }

  /** First seen at (x, y), already under way: its pilot `came` that way. */
  cameAlong(
    came: readonly (readonly [number, number])[],
    x: number,
    y: number,
  ): void {
    this.rest(...came[0]);
    for (const [px, py] of came) {
      this.still = px !== this.rawX || py !== this.rawY ? 0 : this.still + 1;
      this.rawX = px;
      this.rawY = py;
      this.follow();
    }
    this.x = x;
    this.y = y;
    const pace = this.pace();
    if (pace < SHUFFLES) return;
    const { trailX, trailY } = this;
    const far = (i: number) =>
      hypot(trailX[i % TRAIL] - x, trailY[i % TRAIL] - y);
    this.aim = this.last;
    for (let i = this.last - 1; i >= 0 && i > this.last - TRAIL; i--) {
      if (far(i) < far(this.aim)) this.aim = i;
    }
    while (this.aim < this.last && far(this.aim) < LOOKS) this.aim++;
    const to = this.aim % TRAIL;
    this.point(atan2(trailY[to] - y, trailX[to] - x));
    this.speed = this.wish = pace;
  }

  /**
   * One tick more, that ends with the pilot on (x, y). One who only `waits`
   * for the ship there will go on as fast as before.
   */
  steer(x: number, y: number, tick: number, waits = false): void {
    const moved = this.rawX !== x || this.rawY !== y;
    this.giveWay();
    if (Math.abs(x - this.rawX) + Math.abs(y - this.rawY) > LEAPS) {
      this.leap(x, y);
    }
    if (waits && !moved && this.aimed) {
      this.still = 0;
      this.sail(tick);
      this.lanes.add(this, tick);
      this.leaveWake();
      return;
    }
    this.still = moved ? 0 : Math.min(this.still + 1, SPAN + 1);
    if (
      this.still > SPAN &&
      this.speed === 0 &&
      hypot(x - this.x, y - this.y) < BESIDE
    ) {
      this.makeRoom();
      this.swing();
      this.lanes.add(this, tick);
      return;
    }
    if (!this.aimed && moved) {
      this.aimed = true;
      this.heading = atan2(y - this.rawY, x - this.rawX);
    }
    this.rawX = x;
    this.rawY = y;
    this.follow();
    this.sail(tick);
    this.lanes.add(this, tick);
    this.leaveWake();
  }

  /** The pilot is elsewhere at once: there is no way between. */
  private leap(x: number, y: number): void {
    this.rawX = this.meanX = x;
    this.rawY = this.meanY = y;
    this.wasX.fill(x);
    this.wasY.fill(y);
    const length = this.trailS[this.last % TRAIL];
    const at = ++this.last % TRAIL;
    this.trailX[at] = x;
    this.trailY[at] = y;
    this.trailS[at] = length;
    this.aim = this.last;
  }

  /** At rest, it swings to the heading of those it came with. */
  private swing(): void {
    if (this.face === null) return;
    const off = wrapped(this.face - this.heading);
    const to = this.heading + Math.max(-SWINGS, Math.min(SWINGS, off));
    if (Math.abs(off) < 0.01) this.face = null;
    else if (this.lanes.isFree(this, this.x, this.y, to)) this.heading = to;
  }

  /** At rest, two on the same spot draw apart. */
  private makeRoom(): void {
    const other = this.lanes.touched(this);
    if (other === null || other.hull.length < this.hull.length) return;
    let dx = this.x - other.x;
    let dy = this.y - other.y;
    if (hypot(dx, dy) < 0.1) {
      dx = -this.sine;
      dy = this.cosine;
    }
    const far = hypot(dx, dy);
    const x = this.x + (dx / far) * NUDGE;
    const y = this.y + (dy / far) * NUDGE;
    if (!this.isOpen(x, y)) return;
    if (!this.lanes.isFree(this, x, y, this.heading)) return;
    this.x = x;
    this.y = y;
  }

  /** The pilot has gone on. */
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
    } else if (!this.isOpen(this.meanX, this.meanY)) {
      // It cuts a corner over land, or worse: the pilot's place, as late as the mean.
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
    const step = hypot(mx - trailX[at], my - trailY[at]);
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

  /** Tiles a tick the pilot makes, over the last ticks. */
  private pace(): number {
    const end = this.trailS[this.last % TRAIL];
    return (end - this.gone[this.goneAt]) / (SPAN - 1);
  }

  /**
   * In company it keeps its place beside its leader: as far from her as its
   * pilot is from hers. Ahead of it, it slows down rather than turn back.
   */
  private keep(leader: Helm, tick: number): void {
    const { hull } = this;
    this.aim = this.last;
    const dx = leader.x + this.rawX - leader.rawX - this.x;
    const dy = leader.y + this.rawY - leader.rawY - this.y;
    const ahead = dx * leader.cosine + dy * leader.sine;
    const room = this.lanes.room(this, tick);
    this.aside += (room.right - this.aside) * 0.25;
    const across = dy * leader.cosine - dx * leader.sine + this.aside;
    const speed = Math.min(
      room.most,
      hull.top,
      Math.max(leader.wish * 0.3, leader.wish + ahead * CATCH_UP),
    );
    const gain = hull.top / hull.heavy;
    this.speed += Math.max(-gain * 1.8, Math.min(gain, speed - this.speed));
    this.wish = this.speed;
    this.face = leader.heading;
    const course = leader.heading + atan2(across, Math.max(KEEPS_LOOKS, ahead));
    const most = this.mostYaw();
    const off = wrapped(course - this.heading - this.yaw * EASES);
    const rudder = most * RUDDER;
    this.yaw += Math.max(-rudder, Math.min(rudder, off * 0.3 - this.yaw));
    this.yaw = Math.max(-most, Math.min(most, this.yaw));
    this.heading += this.yaw;
    this.goOn(
      this.speed * (1 - (most > 0 ? Math.abs(this.yaw) / most : 0) * TURN_COST),
    );
  }

  /**
   * She comes about: it does as she does, and the ships stay where they were
   * from each other.
   */
  private wheel(leader: Helm): void {
    this.aim = this.last;
    this.aside = 0;
    const gain = leader.hull.top / leader.hull.heavy;
    this.speed += Math.max(-gain, Math.min(gain, leader.wish - this.speed));
    this.wish = this.speed;
    let off = wrapped(leader.heading - this.heading);
    let most = Math.abs(leader.yaw) * WHEELS_FASTER;
    if (Math.abs(off) > ALIGNED) {
      // Not aligned with her yet, it takes the short way to her next course.
      off = wrapped(leader.course - this.heading);
      most = this.mostYaw();
    }
    this.yaw = Math.max(-most, Math.min(most, off));
    this.heading += this.yaw;
    this.goOn(leader.wish > 0 ? (this.speed * leader.made) / leader.wish : 0);
  }

  /** Radians a tick with full rudder: the slower, the tighter it turns. */
  private mostYaw(): number {
    const { hull, speed } = this;
    const way = Math.min(1, speed / hull.top);
    return speed / (hull.radius * (SPINS + (1 - SPINS) * way));
  }

  /** So many tiles on, the way it heads now. */
  private goOn(made: number): void {
    this.made = made;
    const x = this.x + this.cosine * made;
    const y = this.y + this.sine * made;
    if (!this.hull.isSmall) this.hailAhead(made);
    if (this.isOpen(x, y)) this.goTo(x, y);
    else this.towed(made);
  }

  private sail(tick: number): void {
    const { leader } = this;
    if (this.astern > 0 && this.back()) return;
    if (leader !== null) {
      if (leader.comesAbout) this.wheel(leader);
      else this.keep(leader, tick);
      return;
    }
    const { hull, lanes, trailX, trailY, trailS } = this;
    const end = this.last % TRAIL;
    const pace = this.pace();
    const ahead = Math.max(LOOKS, hull.radius * 0.75, this.speed * LAG);

    // The point it steers for: the first of its way far enough ahead, as long
    // as nothing but water lies between.
    while (this.aim < this.last) {
      const here = this.aim % TRAIL;
      const next = (this.aim + 1) % TRAIL;
      const d = hypot(trailX[here] - this.x, trailY[here] - this.y);
      if (d >= ahead) break;
      const isClose = d < 2 || this.last - this.aim > TRAIL / 2;
      if (!isClose && !this.isClear(trailX[next], trailY[next])) break;
      this.aim++;
    }
    const restX = trailX[end] - this.x;
    const restY = trailY[end] - this.y;
    const rest = hypot(restX, restY);
    if (
      rest < (trailS[end] - trailS[this.aim % TRAIL]) * SHORT_CUT &&
      this.isClear(trailX[end], trailY[end])
    ) {
      this.aim = this.last;
    }
    const aim = this.aim % TRAIL;
    let toX = trailX[aim];
    let toY = trailY[aim];
    const left = hypot(toX - this.x, toY - this.y) + trailS[end] - trailS[aim];
    const stops = pace < 0.12;
    if (left > FAR_OFF) this.face = null;

    // Its place is close by and not ahead: not worth sailing round to it.
    const bearing = wrapped(atan2(restY, restX) - this.heading);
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
      let way = hypot(wayX, wayY);
      if (way < 1) {
        wayX = this.cosine;
        wayY = this.sine;
        way = 1;
      }
      const sideX = toX - (wayY / way) * aside;
      const sideY = toY + (wayX / way) * aside;
      if (lanes.isClear(toX, toY, sideX, sideY, this.bars)) {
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
    const slows = gain * 1.8;
    this.speed += Math.max(-slows, Math.min(gain, speed - this.speed));
    this.wish += Math.max(-slows, Math.min(gain, speed - this.wish));

    const dx = toX - this.x;
    const dy = toY - this.y;
    const d = Math.max(1, hypot(dx, dy));
    this.course = atan2(dy, dx);
    let off = wrapped(this.course - this.heading - this.yaw * EASES);
    this.comesAbout =
      Math.abs(off) > (this.comesAbout ? HAS_COME_ABOUT : COMES_ABOUT);
    if (Math.abs(off) > TURNS_BACK && !hull.isSmall) {
      // Right round: the side it is already turning to, or that of the others.
      const fleet = lanes.turning(this);
      const side =
        Math.abs(this.yaw) > 0.02 ? this.yaw : fleet === 0 ? off : fleet;
      if (side * off < 0) off -= Math.sign(off) * TAU;
    }
    const most = this.mostYaw() * (1 + strain);
    // A hair off its course, it holds the wheel: no swinging to and fro.
    const held = Math.max(-HOLDS, Math.min(HOLDS, off));
    const sharp =
      Math.abs(off) > PI / 2
        ? Math.sign(off) * most
        : (2 * sin(off - held) * this.speed) / d;
    const turn = Math.max(-most, Math.min(most, sharp));
    const rudder = most * RUDDER;
    this.yaw += Math.max(-rudder, Math.min(rudder, turn - this.yaw));
    this.yaw = Math.max(-most, Math.min(most, this.yaw));
    this.heading += this.yaw;
    const made =
      this.speed * (1 - (most > 0 ? Math.abs(this.yaw) / most : 0) * TURN_COST);
    this.goOn(made);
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
    const { cosine, sine } = this;
    // Away from the other's side, and on, the more the smaller it is.
    if (++this.waited % BACKS_AGAIN === HELD_UP && other.speed < CRAWLS) {
      this.astern = BACKS;
    }
    if (this.goesBefore(other)) other.hailer = this;
    const across = (other.y - this.y) * cosine - (other.x - this.x) * sine;
    const side = across > 0 ? -1 : 1;
    const gives = Math.min(
      SIDLES,
      (SIDLES * other.hull.length) / (hull.length + 1),
    );
    for (const [on, aside, turned] of WAYS_ROUND) {
      const heading = was + this.yaw * turned;
      const nx =
        this.x + cosine * this.speed * on - sine * side * gives * aside;
      const ny =
        this.y + sine * this.speed * on + cosine * side * gives * aside;
      if (!this.isOpen(nx, ny)) continue;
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

  /** Bow to bow with another that waits as well, it goes astern, then round. */
  private back(): boolean {
    this.astern--;
    const x = this.x - this.cosine * ASTERN;
    const y = this.y - this.sine * ASTERN;
    if (!this.isOpen(x, y) || !this.lanes.isFree(this, x, y, this.heading)) {
      this.astern = 0;
      return false;
    }
    this.x = x;
    this.y = y;
    this.speed = this.yaw = this.made = 0;
    return true;
  }

  /** Whether others have kept it from its place for a while. */
  get isHeldUp(): boolean {
    return this.waited >= HELD_UP;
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
    const x = this.x + cos(heading) * on;
    const y = this.y + sin(heading) * on;
    const other = this.lanes.blocker(this, x, y, heading);
    if (other !== null && this.goesBefore(other)) other.hailer = this;
  }

  /** Hailed by a ship that must go first, it draws away from her. */
  private giveWay(): void {
    const { hailer } = this;
    this.hailer = null;
    if (hailer === null || hailer.isGone) return;
    const d = Math.max(0.1, hypot(this.x - hailer.x, this.y - hailer.y));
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
    const far = hypot(dx, dy);
    const most = other.hull.length > this.hull.length ? SHOVED : SIDLES;
    return far <= most && this.drift(dx, dy, depth);
  }

  /** It moves aside, and so do those behind it. */
  private drift(dx: number, dy: number, depth: number): boolean {
    const { lanes, heading } = this;
    const x = this.x + dx;
    const y = this.y + dy;
    if (!this.isOpen(x, y)) return false;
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
   * the pilot went, as if towed.
   */
  private towed(made: number): void {
    const { trailX, trailY } = this;
    let { x, y } = this;
    let near = this.aim;
    const far = (i: number) =>
      hypot(trailX[i % TRAIL] - x, trailY[i % TRAIL] - y);
    const first = Math.max(this.last - TRAIL + 1, this.aim - LEG * 2, 0);
    for (let i = this.aim - 1; i >= first; i--) {
      if (far(i) < far(near)) near = i;
    }
    let go = Math.max(made, 0.4);
    let at = near;
    // Back to that way first, then along it: from there, or from as far
    // towards the next point as it is already.
    let backX = trailX[near % TRAIL];
    let backY = trailY[near % TRAIL];
    if (near < this.last) {
      const legX = trailX[(near + 1) % TRAIL] - backX;
      const legY = trailY[(near + 1) % TRAIL] - backY;
      const along = (x - backX) * legX + (y - backY) * legY;
      const long = legX * legX + legY * legY;
      const k = long === 0 ? 0 : Math.max(0, Math.min(1, along / long));
      backX += legX * k;
      backY += legY * k;
    }
    const off = hypot(backX - x, backY - y);
    if (off > go) {
      const k = go / off;
      x += (backX - x) * k;
      y += (backY - y) * k;
    } else {
      go -= off;
      x = backX;
      y = backY;
      while (go > 0 && at < this.last) {
        at++;
        const d = far(at);
        const k = d <= go ? 1 : go / d;
        x += (trailX[at % TRAIL] - x) * k;
        y += (trailY[at % TRAIL] - y) * k;
        go -= Math.max(d, 1e-3);
      }
    }
    if (!this.isOpen(x, y)) {
      // Between two points of it there may be a corner of the shore.
      x = trailX[at % TRAIL];
      y = trailY[at % TRAIL];
    }
    let to = at;
    while (to < this.last && far(to) < TOWED_LOOKS) to++;
    let swing = 0;
    if (far(to) >= 1) {
      const bearing = atan2(trailY[to % TRAIL] - y, trailX[to % TRAIL] - x);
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
    const { cosine, sine } = this;
    const ahead = (dx * cosine + dy * sine) * DRIFT;
    const aside = (dy * cosine - dx * sine) * DRIFT;
    const go = Math.max(-ASTERN, ahead);
    this.speed +=
      (Math.min(go, Math.max(this.speed, ASTERN)) - this.speed) * 0.4;
    this.wish = this.made = 0;
    this.comesAbout = false;
    const drift = Math.max(-SIDEWAYS, Math.min(SIDEWAYS, aside));
    let x = this.x + cosine * this.speed - sine * drift;
    let y = this.y + sine * this.speed + cosine * drift;
    if (!this.isOpen(x, y)) {
      this.towed(ASTERN);
      return;
    }
    this.yaw *= 0.7;
    this.heading += this.yaw;
    this.aside = 0;
    const isThere = this.still > SPAN && hypot(dx, dy) <= 0.1;
    if (isThere) {
      x = this.x + dx;
      y = this.y + dy;
    }
    if (this.goTo(x, y) && isThere) this.speed = this.yaw = 0;
  }

  /** It is there and heads that way: a ship steered elsewhere, by the game. */
  put(x: number, y: number, heading: number, tick: number): void {
    if (this.aimed) {
      const dx = x - this.x;
      const dy = y - this.y;
      this.yaw = wrapped(heading - this.angle);
      this.heading += this.yaw;
      this.speed = dx * this.cosine + dy * this.sine;
    } else {
      this.aimed = true;
      this.heading = heading;
    }
    this.x = x;
    this.y = y;
    this.lanes.add(this, tick);
    this.leaveWake();
  }

  /** All there is to know to go on from here; `idOf` names its hailer. */
  state(idOf: (ship: Helm) => number | null): HelmState {
    const from = Math.max(this.last - TRAIL + 1, this.aim - LEG * 2, 0);
    const trail: number[] = [];
    for (let i = from; i <= this.last; i++) {
      const at = i % TRAIL;
      trail.push(this.trailX[at], this.trailY[at], this.trailS[at]);
    }
    return {
      place: [
        this.x,
        this.y,
        this.angle,
        this.speed,
        this.yaw,
        this.aside,
        this.made,
        this.wish,
      ],
      pilot: [this.rawX, this.rawY, this.meanX, this.meanY],
      was: [
        ...ringFrom(this.wasX, this.wasAt),
        ...ringFrom(this.wasY, this.wasAt),
      ],
      gone: [...ringFrom(this.gone, this.goneAt)],
      trail,
      from,
      aim: this.aim,
      still: this.still,
      waited: this.waited,
      astern: this.astern,
      face: this.face,
      aimed: this.aimed,
      comesAbout: this.comesAbout,
      hailer: this.hailer === null ? null : idOf(this.hailer),
    };
  }

  restore(s: HelmState, shipOf: (id: number) => Helm | null): void {
    [this.x, this.y, this.heading, this.speed, this.yaw] = s.place;
    [this.aside, this.made, this.wish] = s.place.slice(5);
    [this.rawX, this.rawY, this.meanX, this.meanY] = s.pilot;
    this.wasX.set(s.was.slice(0, PAST));
    this.wasY.set(s.was.slice(PAST));
    this.wasAt = 0;
    this.gone.set(s.gone);
    this.goneAt = 0;
    this.last = s.from - 1;
    for (let i = 0; i + 2 < s.trail.length; i += 3) {
      const at = ++this.last % TRAIL;
      this.trailX[at] = s.trail[i];
      this.trailY[at] = s.trail[i + 1];
      this.trailS[at] = s.trail[i + 2];
    }
    this.aim = s.aim;
    this.still = s.still;
    this.waited = s.waited;
    this.astern = s.astern;
    this.face = s.face;
    this.aimed = s.aimed;
    this.comesAbout = s.comesAbout;
    this.hailer = s.hailer === null ? null : shipOf(s.hailer);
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
      hypot(this.x - wakeX[at], this.y - wakeY[at]) < hull.length * WAKE_STEP
    ) {
      return;
    }
    const next = this.wakeN % WAKE;
    wakeX[next] = this.x;
    wakeY[next] = this.y;
    this.wakeN++;
  }
}

/** A ring from its oldest number on. */
function* ringFrom(ring: Float32Array | Float64Array, at: number) {
  for (let i = 0; i < ring.length; i++) yield ring[(at + i) % ring.length];
}

/** Numbers only, in fixed order: a hundred ships are in every save. */
export const HelmStateSchema = z.object({
  /** x, y, heading, speed, yaw, aside, made, wish. */
  place: z.array(zFinite()).length(8),
  /** x, y, and the mean of the last ones. */
  pilot: z.array(zFinite()).length(4),
  was: z.array(zFinite()).length(PAST * 2),
  gone: z.array(zFinite()).length(SPAN),
  /** x, y and length, point by point, from the number `from` on. */
  trail: z
    .array(zFinite())
    .min(3)
    .max(TRAIL * 3),
  from: zRef(),
  aim: zRef(),
  still: zRef(),
  waited: zRef(),
  astern: zRef(),
  face: zFinite().nullable(),
  aimed: z.boolean(),
  comesAbout: z.boolean(),
  hailer: zRef().nullable(),
});
export type HelmState = z.infer<typeof HelmStateSchema>;
