/**
 * The military bridge, pixel by pixel, for whatever way it crosses: a deck of
 * planks between two steel trusses, on concrete piers, a ramp at each end. It
 * is modelled like the buildings of place_kit.py and seen the same way: from
 * above, a little from the south, the sun up-left. A bridge may turn any way,
 * so it is worked out here rather than drawn into the atlas.
 */

import { material } from "./Paints";
import { PX } from "./PlaceAtlas";

/** What a bridge looks like right now. */
export interface BridgeLook {
  /** From its own bank to the other, in tiles. */
  dx: number;
  dy: number;
}

export interface BridgePicture {
  w: number;
  h: number;
  /** The middle of its own bank's tile, from the picture's top left corner. */
  foot: readonly [number, number];
  /** Material x 4 and light, a pixel, like the place atlas. */
  data: Uint8Array;
}

/** How high the deck lies over the water, and the trusses over the deck. */
const DECK = 6;
const TRUSS = 5;
/** Half the planks, the truss beside them, half a ramp's masonry. */
const PLANKS = 7;
const SIDE = 9;
const BANK = 11;
/** A ramp: from this far behind the middle of its bank to this far over. */
const RAMP = 10;
const LIP = 3;
/** From one pier, and one post of the truss, to the next. */
const PIERS = 18;
const POSTS = 6;
const HIGH = DECK + TRUSS + 1;

const SHADES = 7;
/** As place_kit.py: light on a roof, and on a south wall. */
const ROOF = 0.56;
const RIM = 0.16;
const FRONT = 0.4;

const M = {
  shadow: material("shadow"),
  main: material("main"),
  side: material("side"),
  concrete: material("concrete"),
  asphalt: material("asphalt"),
  wood: material("wood"),
  steel: material("steel"),
  white: material("white"),
  lamp: material("window"),
  hazard: material("hazard"),
};

/** What is there `s` pixels along, `t` across and `z` up; 0: nothing. */
function stuff(s: number, t: number, z: number, long: number): number {
  const a = Math.abs(t);
  if (a > BANK || z < 0 || z > HIGH) return 0;
  // Both ends are alike.
  const e = Math.min(s, long - s);
  if (e < -RAMP) return 0;
  if (e <= LIP) {
    // The ramp climbs between two low walls.
    const up = Math.min(DECK, Math.ceil(((e + RAMP) / (RAMP - 1)) * DECK));
    if (a <= PLANKS) {
      if (z >= up) return 0;
      return e > -3 && e <= -0.5 ? M.main : M.asphalt;
    }
    const wall = e > -3 ? DECK + 2 : up + 1;
    return z < wall ? M.concrete : 0;
  }
  if (z < DECK - 2) {
    if (a > SIDE - 1) return 0;
    const from = Math.abs(
      ((((s - long / 2) % PIERS) + PIERS * 1.5) % PIERS) - PIERS / 2,
    );
    return from < 1.5 ? M.concrete : 0;
  }
  if (z < DECK) {
    if (a > SIDE) return 0;
    return z === DECK - 1 && a <= PLANKS ? M.wood : M.steel;
  }
  if (a <= PLANKS || a > SIDE) return 0;
  // The truss: a low chord, a high one, posts and braces between them.
  const up = z - DECK;
  if (up === 0) return M.steel;
  const over = e - LIP;
  if (up === TRUSS) return over >= POSTS - 1 ? M.steel : 0;
  if (up > TRUSS) return 0;
  if (over < POSTS - 1) return Math.abs(over - up) < 1 ? M.steel : 0;
  const in_ = (((s - long / 2) % POSTS) + POSTS) % POSTS;
  return in_ < 1 ? M.steel : 0;
}

export function bridgePicture(look: BridgeLook): BridgePicture {
  const ex = look.dx * PX;
  const ey = look.dy * PX;
  const long = Math.hypot(ex, ey);
  const ux = ex / long;
  const uy = ey / long;
  const pad = BANK + RAMP + 3;
  const x0 = Math.floor(Math.min(0, ex) - pad);
  const y0 = Math.floor(Math.min(0, ey) - pad - HIGH);
  const w = Math.ceil(Math.max(0, ex) + pad + 5) - x0;
  const h = Math.ceil(Math.max(0, ey) + pad + 5) - y0;
  const at = (x: number, y: number, z: number) =>
    stuff(x * ux + y * uy, y * ux - x * uy, z, long);

  const mat = new Uint8Array(w * h);
  const lit = new Float32Array(w * h);
  const shade = new Uint8Array(w * h);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const x = col + x0 + 0.5;
      const y = row + y0 + 0.5;
      const i = row * w + col;
      // Down the line of sight, from above and the south.
      for (let z = HIGH; z >= 0; z--) {
        const m = at(x, y + z, z);
        if (m === 0) continue;
        mat[i] = m;
        // A step down of one, as on a ramp, is a slope and not a wall.
        lit[i] =
          at(x, y + z, z + 1) === 0 ||
          (at(x, y + z + 1, z) === 0 && at(x, y + z + 1, z - 1) !== 0)
            ? lightOn(at, x, y + z, z, m, x * ux + (y + z) * uy)
            : FRONT;
        break;
      }
      if (mat[i] !== 0) continue;
      for (let z = 1; z <= DECK; z += 0.5) {
        if (at(x - z * 0.55, y - z * 0.68, Math.floor(z)) !== 0) {
          shade[i] = 1;
          break;
        }
      }
    }
  }
  outline(mat, lit, w, h);

  const data = new Uint8Array(w * h * 2);
  for (let i = 0; i < w * h; i++) {
    if (mat[i] === 0) {
      if (shade[i] === 1) data[i * 2] = M.shadow * 4;
      continue;
    }
    data[i * 2] = mat[i] * 4;
    const k = Math.min(1, Math.max(0, lit[i]));
    data[i * 2 + 1] = Math.round((Math.round(k * SHADES) / SHADES) * 255);
  }
  return { w, h, foot: [-x0, -y0], data };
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
): number {
  let light = ROOF;
  // One plank is not the next.
  if (m === M.wood) return light + (Math.floor(s / 2) & 1 ? 0.06 : 0.2);
  if (m === M.asphalt || m === M.main) return light;
  if (at(x - 1, y, z) === 0 || at(x, y - 1, z) === 0) light += RIM;
  else if (at(x + 1, y, z) === 0 || at(x, y + 1, z) === 0) light -= RIM / 2;
  return light;
}

/** As place_kit.py: each edge is the darkest shade of what it borders. */
function outline(mat: Uint8Array, lit: Float32Array, w: number, h: number) {
  const was = mat.slice();
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (was[i] !== 0) continue;
      for (const [by, light] of [
        [-w, 0],
        [-1, 0],
        [1, 0.14],
        [w, 0.2],
      ]) {
        if (was[i + by] === 0) continue;
        mat[i] = was[i + by];
        lit[i] = light;
        break;
      }
    }
  }
}
