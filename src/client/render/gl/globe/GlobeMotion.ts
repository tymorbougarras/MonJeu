/**
 * What the globe does, over time: the map curls up into a ball, the ball turns
 * under the hand or by itself, and a dive onto a country unrolls it back.
 *
 * One wheel notch past the whole flat map plays the whole change; no view is
 * ever left half way. Owned by TransformHandler, in CSS pixels; the renderer
 * gets a GlobePose each frame. No DOM, no WebGL, time is passed in.
 */

import {
  FLATTEST,
  LIMB,
  pickOnBall,
  type Placed,
  placeOnSheet,
  sheetAngles,
  type SheetPose,
} from "./GlobeShape";

export interface FlatCamera {
  /** Tile in the middle of the view. */
  x: number;
  y: number;
  /** Pixels per tile. */
  zoom: number;
}

export interface Plunge {
  /** 0 above the clouds, 1 below them. */
  through: number;
  /** The place aimed at, 0..1 across the map. */
  u: number;
  v: number;
  /** Other clouds at each dive. */
  seed: number;
}

export interface GlobePose extends SheetPose {
  /** How solid the sheet is over the flat frame drawn under it. */
  sheet: number;
  /** How much of space shows round it, 0..1. */
  space: number;
  /** The air, the clouds, the names and the war, 0..1. */
  air: number;
  clouds: number;
  names: number;
  /** The light that welds the two edges, 0..1. */
  seam: number;
  /** How much larger the clouds are drawn: past 1, we fall through them. */
  swell: number;
  /** The clouds a dive falls through; null outside of one. */
  plunge: Plunge | null;
  /** The flat map where the sheet now lies, for what is drawn under it. */
  flat: FlatCamera;
}

export interface GlobeRoom {
  viewW: number;
  viewH: number;
  mapW: number;
  mapH: number;
}

export type GlobePhase = "flat" | "entering" | "globe" | "leaving";

/** Milliseconds from the flat map to the ball, and back. */
export const ENTER_MS = 2400;
export const LEAVE_MS = 1700;
/** The ball's radius, as a share of the view's smaller side. */
const RADIUS = 0.385;
/** It sits a little above the middle, clear of the panel at the bottom. */
const LIFT = 0.038;
/** A country at rest sits a little above the ball's middle. */
const REST_TILT = -0.12;
/** The farthest the ball tilts toward a pole. */
const MAX_TILT = 1.35;
/** Left alone this long, it starts to turn by itself. */
const IDLE_MS = 7000;
const IDLE_TURN_S = 240;
/** Share of its speed a thrown ball keeps after a second. */
const GLIDE = 0.05;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** Slow, fast, slow. */
const ease = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** Fast, then settles. */
const settle = (x: number) => 1 - (1 - clamp01(x)) ** 2.4;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class GlobeMotion {
  phase: GlobePhase = "flat";
  private room: GlobeRoom = { viewW: 1, viewH: 1, mapW: 2, mapH: 1 };
  private since = 0;
  /** The view a change starts from, and the one it goes to. */
  private from: FlatCamera = { x: 0, y: 0, zoom: 1 };
  private to: FlatCamera = { x: 0, y: 0, zoom: 1 };
  private start: SheetPose | null = null;
  private spin = 0;
  private tilt = 0;
  private spinSpeed = 0;
  private tiltSpeed = 0;
  private draggedAt = 0;
  private touchedAt = 0;
  private lastMs = 0;
  private pointerX = NaN;
  private pointerY = NaN;

  setRoom(room: GlobeRoom): void {
    this.room = room;
  }

  get active(): boolean {
    return this.phase !== "flat";
  }

  /** Curls the flat map seen by `from` into a ball facing `home` (tiles). */
  enter(from: FlatCamera, home: { x: number; y: number }, now: number): void {
    const { lon, lat } = this.angles(home.x, home.y);
    this.phase = "entering";
    this.since = now;
    this.lastMs = now;
    this.touchedAt = now + ENTER_MS;
    this.from = from;
    // A whole turn behind: the swing brings it round without a jump.
    this.spin = -lon - 2 * Math.PI;
    this.tilt = Math.max(-0.9, Math.min(0.9, lat + REST_TILT));
    this.spinSpeed = 0;
    this.tiltSpeed = 0;
  }

  /** The ball at once, without the change (reduced motion). */
  appear(home: { x: number; y: number }, now: number): void {
    this.enter(this.from, home, now);
    this.phase = "globe";
    this.touchedAt = now;
  }

  /** Dives onto the flat view `to`, from wherever the ball is. */
  leave(to: FlatCamera, now: number): void {
    if (!this.active) return;
    this.start = this.pose(now);
    if (this.start === null) return;
    this.phase = "leaving";
    this.since = now;
    this.to = to;
  }

  /** Back to the flat map at once. */
  stop(): void {
    this.phase = "flat";
    this.start = null;
  }

  /** The hand turns the ball by that many pixels. */
  drag(dx: number, dy: number, now: number): void {
    if (this.phase !== "globe") return;
    const perPixel = 1 / this.radius();
    const dt = Math.max(1, Math.min(60, now - this.draggedAt)) / 1000;
    const turned = dx * perPixel;
    const tilted = dy * perPixel;
    this.spin += turned;
    this.tilt = this.keepTilt(this.tilt + tilted);
    this.spinSpeed = mix(this.spinSpeed, turned / dt, 0.4);
    this.tiltSpeed = mix(this.tiltSpeed, tilted / dt, 0.4);
    this.draggedAt = now;
    this.touchedAt = now;
  }

  touch(now: number): void {
    this.touchedAt = Math.max(this.touchedAt, now);
  }

  /** The place under a point of the view (from its top left), 0..1 across. */
  pick(
    x: number,
    y: number,
    now: number,
  ): {
    u: number;
    v: number;
  } | null {
    if (x !== this.pointerX || y !== this.pointerY) {
      this.pointerX = x;
      this.pointerY = y;
      this.touch(now);
    }
    if (this.phase !== "globe") return null;
    const { viewW, viewH } = this.room;
    return pickOnBall(this.ball(), x - viewW / 2, y - viewH / 2);
  }

  /** Where a tile shows, from the view's top left corner. */
  locate(x: number, y: number, now: number): Placed | null {
    const pose = this.pose(now);
    if (pose === null) return null;
    const { viewW, viewH, mapW, mapH } = this.room;
    const p = placeOnSheet(pose, x / mapW, y / mapH);
    return { x: p.x + viewW / 2, y: p.y + viewH / 2, front: p.front };
  }

  /** The sheet now; null when the flat map alone shows. */
  pose(now: number): GlobePose | null {
    switch (this.phase) {
      case "flat":
        return null;
      case "entering": {
        const p = (now - this.since) / ENTER_MS;
        if (p < 1) return this.entering(clamp01(p));
        this.phase = "globe";
        this.lastMs = now;
        return this.whole();
      }
      case "globe":
        this.live(now);
        return this.whole();
      case "leaving": {
        const p = (now - this.since) / LEAVE_MS;
        if (p < 1 && this.start !== null) {
          return this.leaving(this.start, clamp01(p));
        }
        this.stop();
        return null;
      }
    }
  }

  /** The sheet laid flat, just as `cam` shows the map. */
  private flatPose(cam: FlatCamera): SheetPose {
    const { mapW, mapH } = this.room;
    return {
      k: 0,
      spin: 0,
      tilt: 0,
      scale: (mapW * cam.zoom) / (2 * Math.PI),
      x: (mapW / 2 - cam.x) * cam.zoom,
      y: (mapH / 2 - cam.y) * cam.zoom,
    };
  }

  private flatUnder(pose: SheetPose): FlatCamera {
    const { mapW, mapH } = this.room;
    const zoom = (pose.scale * 2 * Math.PI) / mapW;
    return { x: mapW / 2 - pose.x / zoom, y: mapH / 2 - pose.y / zoom, zoom };
  }

  private radius(): number {
    return Math.min(this.room.viewW, this.room.viewH) * RADIUS;
  }

  private ball(): SheetPose {
    return {
      k: 1,
      spin: this.spin,
      tilt: this.tilt,
      scale: this.radius() / LIMB,
      x: 0,
      y: -LIFT * this.room.viewH,
    };
  }

  private whole(): GlobePose {
    const ball = this.ball();
    return {
      ...ball,
      flat: this.flatUnder(ball),
      sheet: 1,
      space: 1,
      air: 1,
      clouds: 1,
      names: 1,
      seam: 0,
      swell: 1,
      plunge: null,
    };
  }

  /** The ball lives: a throw dies down, then it turns by itself. */
  private live(now: number): void {
    const dt = Math.max(0, Math.min(0.1, (now - this.lastMs) / 1000));
    this.lastMs = now;
    if (now - this.draggedAt > 40) {
      const keep = GLIDE ** dt;
      this.spin += this.spinSpeed * dt;
      this.tilt = this.keepTilt(this.tilt + this.tiltSpeed * dt);
      this.spinSpeed *= keep;
      this.tiltSpeed *= keep;
    }
    const idle = clamp01((now - this.touchedAt - IDLE_MS) / 2000);
    this.spin += (idle * dt * 2 * Math.PI) / IDLE_TURN_S;
  }

  private entering(p: number): GlobePose {
    const flat = this.flatPose(this.from);
    const ball = this.ball();
    // It closes in the first part, while it turns its back to the viewer, so
    // the two edges meet in plain sight; then it swings round to the player's
    // country.
    const k = ease((p - 0.03) / 0.59);
    const swing =
      Math.PI * ease((p - 0.15) / 0.45) + Math.PI * settle((p - 0.55) / 0.45);
    const lean = 0.3 * Math.sin(Math.PI * clamp01(p / 0.92));
    const moved = ease(p / 0.62);
    const pose: SheetPose = {
      k,
      spin: -swing + (ball.spin + 2 * Math.PI) * ease((p - 0.15) / 0.85),
      tilt: ball.tilt * k * ease(p) + lean,
      scale: mix(flat.scale, ball.scale, moved),
      x: mix(flat.x, ball.x, moved),
      y: mix(flat.y, ball.y, moved),
    };
    return {
      ...pose,
      flat: this.flatUnder(pose),
      sheet: ease(p / 0.06),
      space: ease((p - 0.05) / 0.35),
      air: ease((p - 0.6) / 0.25),
      clouds: ease((p - 0.7) / 0.25),
      names: ease((p - 0.88) / 0.12),
      seam: Math.max(0, 1 - Math.abs(p - 0.62) / 0.1),
      swell: 1,
      plunge: null,
    };
  }

  private leaving(start: SheetPose, p: number): GlobePose {
    const { mapW, mapH } = this.room;
    const flat = this.flatPose(this.to);
    const u = this.to.x / mapW;
    const v = this.to.y / mapH;
    // First the ball brings the place in front, then it opens round it; the
    // last of the fall is the flat map's own, with all that stands on it.
    const aim = ease(p / 0.5);
    const k = start.k * (1 - ease((p - 0.16) / 0.54));
    const { lon, lat } = sheetAngles(u, v, Math.max(FLATTEST, k));
    // The whole turns made so far stay, for the sky not to jump.
    const turns = 2 * Math.PI * Math.round((start.spin + lon) / 2 / Math.PI);
    const pose: SheetPose = {
      k,
      spin: mix(start.spin, turns - lon * k, aim),
      tilt: mix(start.tilt, lat * k, aim),
      scale: Math.exp(
        mix(Math.log(start.scale), Math.log(flat.scale), ease(p ** 0.8)),
      ),
      x: 0,
      y: 0,
    };
    // The place itself glides to where the flat view will show it: the middle.
    const at = placeOnSheet(pose, u, v);
    pose.x = mix(start.x, 0, aim) - at.x * aim;
    pose.y = mix(start.y, 0, aim) - at.y * aim;
    return {
      ...pose,
      flat: this.flatUnder(pose),
      sheet: 1 - ease((p - 0.67) / 0.13),
      space: 1 - ease((p - 0.4) / 0.24),
      air: 1 - ease((p - 0.2) / 0.3),
      clouds: 1 - ease((p - 0.3) / 0.32),
      names: 1 - ease(p / 0.15),
      seam: 0,
      swell: 1 + 1.6 * ease(p / 0.62) ** 2,
      plunge: {
        through: clamp01((p - 0.2) / 0.55),
        u,
        v,
        seed: (this.since / 1000) % 64,
      },
    };
  }

  private angles(x: number, y: number): { lon: number; lat: number } {
    return sheetAngles(x / this.room.mapW, y / this.room.mapH, 1);
  }

  private keepTilt(t: number): number {
    return Math.max(-MAX_TILT, Math.min(MAX_TILT, t));
  }
}
