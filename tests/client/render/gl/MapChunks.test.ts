import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { describe, expect, it } from "vitest";
import {
  CHUNK_TILES,
  MapChunks,
} from "../../../../src/client/render/gl/utils/MapChunks";

const W = 150;
const H = 110;

/** Every tile the rectangles cover, and how many times. */
function covered(rects: number[]): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let i = 0; i < rects.length; i += 4) {
    const [x0, y0, x1, y1] = rects.slice(i, i + 4);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) out[y * W + x]++;
    }
  }
  return out;
}

/** What must be covered: the squares within `margin` of any tile. */
function wanted(state: Uint8Array, margin: number): Uint8Array {
  const out = new Uint8Array(W * H);
  const inUse = (cx: number, cy: number): boolean => {
    for (let v = cy - margin; v < cy + CHUNK_TILES + margin; v++) {
      for (let u = cx - margin; u < cx + CHUNK_TILES + margin; u++) {
        if (u < 0 || v < 0 || u >= W || v >= H) continue;
        if (state[v * W + u] !== 0) return true;
      }
    }
    return false;
  };
  for (let cy = 0; cy < H; cy += CHUNK_TILES) {
    for (let cx = 0; cx < W; cx += CHUNK_TILES) {
      if (!inUse(cx, cy)) continue;
      const right = Math.min(W, cx + CHUNK_TILES);
      for (let y = cy; y < Math.min(H, cy + CHUNK_TILES); y++) {
        out.fill(1, y * W + cx, y * W + right);
      }
    }
  }
  return out;
}

describe("MapChunks", () => {
  it.each([0, 1])("covers just the squares in use (margin %i)", (margin) => {
    const random = new PseudoRandom(5);
    const marked = new MapChunks(W, H, margin);
    const read = new MapChunks(W, H, margin);
    const state = new Uint8Array(W * H);
    for (let step = 0; step < 12; step++) {
      let from = H;
      let to = -1;
      for (let i = 0; i < 4; i++) {
        const x = random.nextInt(0, W);
        const y = random.nextInt(0, H);
        const gone = random.chance(3);
        state[y * W + x] = gone ? 0 : 1;
        if (!gone) marked.mark(x, y);
        from = Math.min(from, y);
        to = Math.max(to, y);
      }
      // A few of the older ones go too.
      for (let i = 0; i < W * H; i++) {
        if (state[i] === 0 || !random.chance(4)) continue;
        state[i] = 0;
        from = Math.min(from, Math.floor(i / W));
        to = Math.max(to, Math.floor(i / W));
      }
      read.readRows(state, from, to);
      marked.prune(state);
      const want = wanted(state, margin);
      expect(Buffer.compare(covered(read.rects()), want)).toBe(0);
      expect(Buffer.compare(covered(marked.rects()), want)).toBe(0);
    }
  });

  it("covers the whole map once when anything may be anywhere", () => {
    const chunks = new MapChunks(W, H);
    expect(chunks.rects()).toEqual([]);
    chunks.markAll();
    expect(covered(chunks.rects())).toEqual(new Uint8Array(W * H).fill(1));
  });

  it("changes its version only when what it covers changes", () => {
    const chunks = new MapChunks(W, H);
    chunks.mark(3, 3);
    const { version } = chunks;
    chunks.mark(4, 4);
    expect(chunks.version).toBe(version);
    chunks.mark(140, 100);
    expect(chunks.version).not.toBe(version);
  });
});
