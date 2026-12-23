/**
 * ArmyDrift — SovNation living army: the picture that gives the body of an
 * army its shapes (army-body.glsl).
 */

import { createTexture2D } from "../utils/GlUtils";

/** Its side. */
const DRIFT = 64;

export function armyDrift(gl: WebGL2RenderingContext): WebGLTexture {
  return createTexture2D(gl, {
    width: DRIFT,
    height: DRIFT,
    internalFormat: gl.RG8,
    format: gl.RG,
    type: gl.UNSIGNED_BYTE,
    data: drift(),
    filter: gl.LINEAR,
    wrap: gl.REPEAT,
  });
}

/**
 * Hills and hollows that repeat without a seam, two pictures of them: slid
 * over each other they make shapes that part, meet and change. As much of
 * each height as of any other.
 */
function drift(): Uint8Array<ArrayBuffer> {
  const n = DRIFT * DRIFT;
  const out = new Uint8Array(n * 2);
  let seed = 20261223;
  const dice = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const channel of [0, 1]) {
    const high = new Float32Array(n);
    for (const [step, much] of [
      [8, 1],
      [4, 0.45],
    ]) {
      const side = DRIFT / step;
      const knots = Float32Array.from({ length: side * side }, dice);
      const knot = (x: number, y: number) =>
        knots[(y % side) * side + (x % side)];
      for (let y = 0; y < DRIFT; y++) {
        for (let x = 0; x < DRIFT; x++) {
          const i = Math.floor(x / step);
          const j = Math.floor(y / step);
          const u = ease(x / step - i);
          const v = ease(y / step - j);
          const top = knot(i, j) * (1 - u) + knot(i + 1, j) * u;
          const low = knot(i, j + 1) * (1 - u) + knot(i + 1, j + 1) * u;
          high[y * DRIFT + x] += much * (top * (1 - v) + low * v);
        }
      }
    }
    const order = Array.from(high.keys()).sort((a, b) => high[a] - high[b]);
    order.forEach((k, rank) => (out[k * 2 + channel] = (rank * 256) / n));
  }
  return out;
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}
