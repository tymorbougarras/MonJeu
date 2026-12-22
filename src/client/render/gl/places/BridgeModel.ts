/**
 * The military bridge, pixel by pixel, for whatever way it crosses: a deck of
 * planks between two steel trusses, on concrete piers, a ramp at each end. It
 * is modelled like the buildings of place_kit.py and seen the same way: from
 * above, a little from the south, the sun up-left. A bridge may turn any way,
 * and comes in pieces, so it is worked out here rather than drawn into the
 * atlas.
 */

import { PLANKS } from "../effects/bridgeTimes";
import { material } from "./Paints";
import { PX } from "./PlaceAtlas";

/** What stands of it right now. */
export interface BridgeLook {
  /** From its own bank to the other, in tiles. */
  dx: number;
  dy: number;
  /** Piers that stand, from its own bank, and how much of the next. */
  piers: number;
  /** How far the steel has come from its own bank, atlas pixels. */
  steel: number;
  /** Planks laid, of PLANKS. */
  planks: number;
  /** Planks blown out by a strike, not laid again yet. */
  holes: number;
  /** 0 whole, 1 snapped, 2 sagging, 3 its middle is in the water. */
  broken: number;
  /** Whether the far ramp is there. */
  across: boolean;
}

/** A bridge that is done and open. */
export function wholeBridge(dx: number, dy: number): BridgeLook {
  return {
    dx,
    dy,
    piers: Infinity,
    steel: Infinity,
    planks: PLANKS,
    holes: 0,
    broken: 0,
    across: true,
  };
}

/** Where things are on a bridge's picture, atlas pixels. */
export interface BridgeRoom {
  w: number;
  h: number;
  /** The middle of its own bank's tile, from the picture's top left corner. */
  foot: readonly [number, number];
  /** From bank to bank: how long, and which way. */
  long: number;
  ux: number;
  uy: number;
}

export interface BridgePicture extends BridgeRoom {
  /** What each pixel is made of (Paints.ts), 0 nothing. */
  mat: Uint8Array;
  /** The light on it, 0..1. */
  lit: Float32Array;
  /** How far south stands what is seen there: hides what is behind. */
  south: Float32Array;
}

/** How high the deck lies over the water, and the trusses over the deck. */
export const DECK = 8;
const TRUSS = 5;
/** Half the planks and the dark rail beside them, the truss, half a ramp. */
export const LANE = 6;
const RAIL = 7;
const SIDE = 9;
const BANK = 13;
/** A ramp: from this far behind the middle of its bank to this far over. */
export const RAMP = 10;
const LIP = 3;
/** From one pier to the next, at most, and from one post to the next. */
const PIERS = 32;
const PIER_THICK = 2.5;
const POSTS = 6;
const HIGH = DECK + TRUSS + 1;
/** Fire licks so far from where it was hit, pixels. */
const CHAR = 9;

const SHADES = 7;
/** As place_kit.py: light on a roof, and on a south wall. */
const ROOF = 0.56;
const RIM = 0.16;
const FRONT = 0.4;

const M = {
  shadow: material("shadow"),
  concrete: material("concrete"),
  asphalt: material("asphalt"),
  wood: material("wood"),
  steel: material("steel"),
  hazard: material("hazard"),
  // What fire leaves of them.
  soot: material("black"),
  scorched: material("door"),
  rust: material("rust"),
};
/** The two bands: the colours of whoever holds each bank (bridge.frag.glsl). */
export const OWN = 64;
export const NEAR = 0;
export const FAR = 1;
export const ONE = 2;
export const OTHER = 3;

/** Where the piers stand, from its own bank. */
export function piersOf(long: number): number[] {
  const open = long - 2 * LIP;
  const n = open < 16 ? 0 : Math.max(1, Math.round(open / PIERS));
  return Array.from({ length: n }, (_, i) => LIP + ((i + 1) * open) / (n + 1));
}

/** How high the way lies `s` pixels along a whole bridge. */
export function wayUp(s: number, long: number): number {
  const e = Math.min(s, long - s);
  if (e >= -1) return DECK;
  return Math.max(1, Math.ceil(((e + RAMP) / (RAMP - 1)) * DECK));
}

export function bridgeRoom(dx: number, dy: number): BridgeRoom {
  const ex = dx * PX;
  const ey = dy * PX;
  const long = Math.hypot(ex, ey);
  const pad = Math.ceil(Math.hypot(RAMP, BANK)) + 2;
  const x0 = Math.floor(Math.min(0, ex) - pad);
  const y0 = Math.floor(Math.min(0, ey) - pad - HIGH - 2);
  return {
    w: Math.ceil(Math.max(0, ex) + pad + 5) - x0,
    h: Math.ceil(Math.max(0, ey) + pad + 6) - y0,
    foot: [-x0, -y0],
    long,
    ux: ex / long,
    uy: ey / long,
  };
}

/** Its parts, for one look. */
class Model {
  private readonly piers: readonly number[];
  /** The middle hangs down between these two, once it breaks. */
  private readonly cut: number;
  private readonly bay: number;
  /** The first of the sections of planks that are gone, and the one after
   *  the last. */
  private readonly gone: readonly [number, number];

  constructor(
    private readonly look: BridgeLook,
    private readonly long: number,
  ) {
    this.piers = piersOf(long);
    this.cut = [0, 1.5, 2.5, Math.max(4, long * 0.15)][look.broken];
    this.bay = (long - 2 * LIP) / PLANKS;
    const mid = Math.floor(PLANKS / 2);
    const { holes } = look;
    this.gone = [mid - ((holes - 1) >> 1), mid + (holes >> 1) + 1];
  }

  /** What is there `s` pixels along, `t` across and `z` up; 0: nothing. */
  at(s: number, t: number, z: number): number {
    const a = Math.abs(t);
    if (a > BANK || z < 0 || z > HIGH) return 0;
    const { long } = this;
    const e = Math.min(s, long - s);
    if (e < -RAMP) return 0;
    if (e <= LIP) return this.ramp(s, a, z, e);
    if (z < DECK - 2) {
      const pier = this.pier(s, a, z);
      if (pier !== 0 || this.look.broken < 2) return pier;
    }
    const m = this.span(s, t, z + this.sunk(s), e);
    if (m === 0) return this.look.broken === 3 ? this.adrift(s, t, z) : 0;
    return this.burnt(m, s, t);
  }

  /** How far from the edge of what was blown out of it, pixels. */
  private fromHit(s: number): number {
    if (this.look.broken > 0) return Math.abs(s - this.long / 2) - this.cut;
    if (this.look.holes === 0) return Infinity;
    const [from, to] = this.gone;
    const at = s - LIP;
    return Math.max(from * this.bay - at, at - to * this.bay);
  }

  /** The same thing where fire has been. */
  private burnt(m: number, s: number, t: number): number {
    const far = this.fromHit(s);
    if (far > CHAR) return m;
    const rough = dice(Math.floor(s / 2), Math.floor(t / 2));
    if (far > CHAR * rough) return m;
    if (m === M.wood) return far > CHAR * 0.4 ? M.scorched : M.soot;
    return m === M.steel ? (rough > 0.75 ? M.rust : M.soot) : m;
  }

  /** Planks and scraps on the water, where its middle was. */
  private adrift(s: number, t: number, z: number): number {
    if (z > 0 || Math.abs(s - this.long / 2) > this.cut + 2) return 0;
    const [i, j] = [Math.floor(s / 6), Math.floor(t / 5)];
    const luck = dice(i + 31, j + 17);
    if (luck > 0.45) return 0;
    const [x, y] = [s - i * 6, t - j * 5];
    const lies = luck < 0.25 ? x < 5 && y < 2 : x < 2 && y < 4;
    if (!lies) return 0;
    return luck < 0.12 ? M.soot : luck < 0.34 ? M.wood : M.scorched;
  }

  /** How far the deck hangs down there. */
  private sunk(s: number): number {
    const { broken } = this.look;
    if (broken < 2) return 0;
    const off = Math.abs(s - this.long / 2);
    // What is left of each half leans from its bank into the water.
    const from = this.long / 2 - LIP;
    const lean = 1 - (off - this.cut) / Math.max(1, from - this.cut);
    if (broken === 2) return Math.round(3 * Math.max(0, 1 - off / from));
    return Math.round((DECK - 1) * Math.max(0, lean) ** 1.6);
  }

  private ramp(s: number, a: number, z: number, e: number): number {
    if (s > this.long / 2 && !this.look.across) return 0;
    // The way climbs between two low walls, under a band of colour.
    const up = wayUp(s, this.long);
    if (a <= RAIL) {
      if (z >= up) return 0;
      const band = e > -3 && e <= 0.5;
      const end = s < this.long / 2 ? NEAR : FAR;
      return band ? OWN + end * 4 : M.asphalt;
    }
    const wall = e > -4 ? DECK + 2 : up + 1;
    return z < wall ? M.concrete : 0;
  }

  private pier(s: number, a: number, z: number): number {
    if (a > SIDE) return 0;
    for (let i = 0; i < this.piers.length; i++) {
      const off = Math.abs(s - this.piers[i]);
      if (off > PIER_THICK + 1) continue;
      // Of a broken bridge's only some rubble is left.
      if (this.look.broken === 3) {
        const luck = dice(Math.floor(s / 3), Math.floor(a / 3) + 50);
        return z < luck * 5 - 2.5 ? M.concrete : 0;
      }
      const built = (this.look.piers - i) * (DECK - 2);
      // A wider foot, in the water.
      if (off > PIER_THICK && z > 0) return 0;
      return z < built ? M.concrete : 0;
    }
    return 0;
  }

  private span(s: number, t: number, z: number, e: number): number {
    const { look, long } = this;
    const a = Math.abs(t);
    if (a > SIDE || z < DECK - 2 || s > look.steel) return 0;
    if (look.broken > 0) {
      // Torn, not cut: each plank and each rail gave way somewhere else.
      const torn = dice(Math.floor(t / 2), s < long / 2 ? 3 : 5) - 0.2;
      if (this.fromHit(s) < torn * 2 * look.broken) return 0;
    }
    // Its head, while it is pushed over the water.
    const steel = s > look.steel - 3 ? M.hazard : M.steel;
    if (z < DECK) {
      if (a > RAIL) return steel;
      const bay = Math.min(PLANKS - 1, Math.floor((s - LIP) / this.bay));
      const [from, to] = this.gone;
      const laid =
        bay < look.planks && (look.holes === 0 || bay < from || bay >= to);
      if (laid) return a > LANE ? M.steel : z === DECK - 1 ? M.wood : steel;
      // Only the beams it will lie on.
      const beam = (((s - LIP) % POSTS) + POSTS) % POSTS;
      return beam < 1.6 && z === DECK - 2 ? steel : 0;
    }
    if (a <= RAIL) return 0;
    // The truss: a low chord, a high one, posts and braces between them.
    const up = z - DECK;
    const over = e - LIP;
    if (up === 0) return steel;
    if (up === TRUSS) return over >= POSTS - 1 ? steel : 0;
    if (up > TRUSS) return 0;
    if (over < POSTS - 1) return Math.abs(over - up) < 1 ? steel : 0;
    const in_ = (((s - long / 2) % POSTS) + POSTS) % POSTS;
    return in_ < 1 ? steel : 0;
  }
}

/** Draws it: the same look always gives the same pixels. */
export function bridgePicture(look: BridgeLook): BridgePicture {
  const room = bridgeRoom(look.dx, look.dy);
  const { w, h, foot, long, ux, uy } = room;
  const model = new Model(look, long);
  const at = (x: number, y: number, z: number) =>
    model.at(x * ux + y * uy, y * ux - x * uy, z);

  const mat = new Uint8Array(w * h);
  const lit = new Float32Array(w * h);
  const south = new Float32Array(w * h).fill(-1e6);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const x = col - foot[0] + 0.5;
      const y = row - foot[1] + 0.5;
      const i = row * w + col;
      // Down the line of sight, from above and the south.
      for (let z = HIGH; z >= 0; z--) {
        const m = at(x, y + z, z);
        if (m === 0) continue;
        mat[i] = m;
        south[i] = y + z;
        // A step down of one, as on a ramp, is a slope and not a wall.
        lit[i] =
          at(x, y + z, z + 1) === 0 ||
          (at(x, y + z + 1, z) === 0 && at(x, y + z + 1, z - 1) !== 0)
            ? lightOn(
                at,
                x,
                y + z,
                z,
                m,
                x * ux + (y + z) * uy,
                y * ux - x * uy,
              )
            : FRONT;
        break;
      }
      if (mat[i] !== 0) continue;
      for (let z = 1; z <= DECK; z += 0.5) {
        if (at(x - z * 0.55, y - z * 0.68, Math.floor(z)) === 0) continue;
        mat[i] = M.shadow;
        break;
      }
    }
  }
  outline(mat, lit, w, h);
  for (let i = 0; i < w * h; i++) {
    const k = Math.min(1, Math.max(0, lit[i]));
    lit[i] = Math.round(k * SHADES) / SHADES;
  }
  return { ...room, mat, lit, south };
}

type At = (x: number, y: number, z: number) => number;

/** What looks up, brighter along the edges that face the sun. */
function lightOn(
  at: At,
  x: number,
  y: number,
  z: number,
  m: number,
  s: number,
  t: number,
): number {
  if (m === M.wood) {
    // No two planks weathered alike.
    const plank = Math.floor(s / 2.5);
    return ROOF + 0.05 + 0.2 * (((plank * 37 + plank * plank * 11) % 7) / 6);
  }
  if (m === M.asphalt || m >= OWN) return ROOF;
  if (m === M.steel) {
    // The rails along the planks are dark, the trusses catch the sun.
    if (z < DECK && Math.abs(t) < SIDE - 1) return 0.18;
    return z > DECK ? ROOF + RIM : ROOF - 0.04;
  }
  let light = ROOF;
  if (at(x - 1, y, z) === 0 || at(x, y - 1, z) === 0) light += RIM;
  else if (at(x + 1, y, z) === 0 || at(x, y + 1, z) === 0) light -= RIM / 2;
  return light;
}

/** As place_kit.py: each edge is the darkest shade of what it borders. */
function outline(mat: Uint8Array, lit: Float32Array, w: number, h: number) {
  const was = mat.slice();
  const solid = (i: number) => was[i] !== 0 && was[i] !== M.shadow;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (solid(i)) continue;
      for (const [by, light] of [
        [-w, 0],
        [-1, 0],
        [1, 0.14],
        [w, 0.2],
      ]) {
        if (!solid(i + by)) continue;
        mat[i] = was[i + by];
        lit[i] = light;
        break;
      }
    }
  }
}

/** 0..1, always the same for the same two. */
export function dice(a: number, b: number): number {
  let h = Math.imul(a + 7919, 0x9e3779b1) ^ Math.imul(b + 104729, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 8) / 16777216;
}
