import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { BorderSquares } from "../../../../src/client/render/gl/utils/BorderSquares";

const W = 210;
const H = 130;

/** How many of the rectangles hold the tile at (x, y). */
function cover(rects: number[], x: number, y: number): number {
  let times = 0;
  for (let i = 0; i < rects.length; i += 4) {
    const [x0, y0, x1, y1] = rects.slice(i, i + 4);
    if (x >= x0 && x < x1 && y >= y0 && y < y1) times++;
  }
  return times;
}

/** Two countries, a lake in the first, the sea to the east. */
function world(): Uint16Array {
  const tiles = new Uint16Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < 150; x++) tiles[y * W + x] = x < 70 ? 1 : 2;
  }
  for (let y = 60; y < 64; y++) tiles.fill(0, y * W + 30, y * W + 34);
  return tiles;
}

/** The tiles a border of that depth is drawn on, and those beside them. */
function drawn(tiles: Uint16Array, depth: number): [number, number][] {
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= W || y >= H ? 0 : tiles[y * W + x] & 0xfff;
  const out: [number, number][] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const owner = at(x, y);
      if (owner === 0) continue;
      let near = false;
      for (let j = -depth; j <= depth && !near; j++) {
        for (let i = -depth; i <= depth && !near; i++) {
          near = at(x + i, y + j) !== owner;
        }
      }
      if (near) out.push([x, y]);
    }
  }
  return out;
}

function expectAllDrawn(squares: BorderSquares, tiles: Uint16Array, d: number) {
  const rects = squares.chunks.rects();
  for (const [x, y] of drawn(tiles, d)) {
    expect(cover(rects, x, y)).toBe(1);
    // From afar the pixel next to it may be the one that shows it.
    if (x + 1 < W) expect(cover(rects, x + 1, y)).toBe(1);
    if (y > 0) expect(cover(rects, x, y - 1)).toBe(1);
  }
}

const area = (rects: number[]) => {
  let sum = 0;
  for (let i = 0; i < rects.length; i += 4) {
    sum += (rects[i + 2] - rects[i]) * (rects[i + 3] - rects[i + 1]);
  }
  return sum;
};

describe("the squares a border goes through", () => {
  it.each([1, 3])("hold every border, %i tiles deep", (depth) => {
    const tiles = world();
    const squares = new BorderSquares(W, H, () => tiles, depth);
    squares.recount();
    expectAllDrawn(squares, tiles, depth);
    // Neither the open sea nor the heart of a country.
    const rects = squares.chunks.rects();
    expect(cover(rects, 190, 60)).toBe(0);
    expect(cover(rects, 110, 60)).toBe(0);
    expect(area(rects)).toBeLessThan(W * H * 0.6);
  });

  it("follow the land that changes hands, and leave what is behind", () => {
    const tiles = world();
    const squares = new BorderSquares(W, H, () => tiles, 1);
    squares.recount();
    const random = new PseudoRandom(3);
    for (let i = 0; i < 400; i++) {
      const x = random.nextInt(60, 160);
      const y = random.nextInt(0, H);
      tiles[y * W + x] = random.nextInt(0, 4);
      squares.tileTaken(x, y);
      squares.tidy();
    }
    expectAllDrawn(squares, tiles, 1);

    // One country alone, on the same shores.
    for (let y = 0; y < H; y++) tiles.fill(1, y * W, y * W + 150);
    for (let i = 0; i < 60; i++) squares.tidy();
    expect(cover(squares.chunks.rects(), 100, 60)).toBe(0);
    expectAllDrawn(squares, tiles, 1);
  });

  it("are looked for again when borders get deeper", () => {
    const tiles = world();
    const squares = new BorderSquares(W, H, () => tiles, 1);
    squares.recount();
    const before = squares.chunks.version;
    squares.setDepth(4);
    expect(squares.chunks.version).toBeGreaterThan(before);
    expectAllDrawn(squares, tiles, 4);
  });
});
