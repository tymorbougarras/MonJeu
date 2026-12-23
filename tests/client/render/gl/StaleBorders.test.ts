import {
  BORDER_SQUARE,
  FAR_SQUARES,
  StaleBorders,
} from "../../../../src/client/render/gl/utils/StaleBorders";
import type { TerrainRect } from "../../../../src/client/render/types";

const W = 1000;
const H = 600;
const ALL = { minX: 0, minY: 0, maxX: W, maxY: H };

/** Country 1 to the west of x = 300, 2 up to 640, 3 beyond; 4 is an island. */
function ownerAt(x: number, y: number): number {
  if (x >= 900 && y < 20) return 4;
  return x < 300 ? 1 : x < 640 ? 2 : x < 800 ? 3 : 0;
}

function map(): StaleBorders {
  const stale = new StaleBorders(W, H);
  stale.recount((y, into) => {
    for (let x = 0; x < W; x++) into[x] = ownerAt(x, y);
  });
  return stale;
}

const holds = (rects: TerrainRect[], x: number, y: number) =>
  rects.filter((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
    .length;
const area = (rects: TerrainRect[]) =>
  rects.reduce((sum, r) => sum + r.w * r.h, 0);

describe("the ground whose borders are worked out again", () => {
  it("is all of the map at first, each tile once", () => {
    const stale = map();
    expect(stale.isEmpty).toBe(true);
    stale.all();
    expect(stale.isAll).toBe(true);
    expect(area(stale.take(null))).toBe(W * H);
    expect(stale.isEmpty).toBe(true);
    expect(stale.take(null)).toEqual([]);
  });

  it("is the land of a country and little else", () => {
    const stale = map();
    stale.country(2);
    const rects = stale.take(null);
    for (let y = 0; y < H; y += 7) {
      for (let x = 300; x < 640; x++) expect(holds(rects, x, y)).toBe(1);
    }
    expect(area(rects)).toBeLessThanOrEqual((340 + 2 * BORDER_SQUARE) * H);
    stale.country(9);
    expect(stale.isEmpty).toBe(true);
  });

  it("is where two countries touch when they change their mind", () => {
    const stale = map();
    stale.between(2, 3);
    const rects = stale.take(null);
    for (let y = 0; y < H; y++) expect(holds(rects, 639, y)).toBe(1);
    expect(area(rects)).toBeLessThan(W * H * 0.3);

    stale.between(1, 3);
    stale.between(1, 4);
    stale.between(1, 9);
    expect(stale.isEmpty).toBe(true);
  });

  it("sees two countries that touch on the edge of a square", () => {
    const stale = new StaleBorders(W, H);
    stale.recount((_, into) => {
      for (let x = 0; x < W; x++) into[x] = x < BORDER_SQUARE ? 1 : 2;
    });
    stale.between(1, 2);
    expect(holds(stale.take(null), BORDER_SQUARE - 1, 300)).toBe(1);
    stale.between(2, 1);
    expect(holds(stale.take(null), BORDER_SQUARE, 300)).toBe(1);
  });

  it("follows the tiles that change hands", () => {
    const stale = map();
    stale.tileTaken(850, 500, 0, 4);
    stale.country(4);
    expect(holds(stale.take(null), 850, 500)).toBe(1);
    stale.tileTaken(850, 500, 4, 3);
    stale.country(4);
    expect(holds(stale.take(null), 850, 500)).toBe(0);
  });

  it("goes round a tile as far as asked, on the map only", () => {
    const stale = map();
    stale.around(BORDER_SQUARE, BORDER_SQUARE, 3);
    const rects = stale.take(null);
    expect(area(rects)).toBe((2 * BORDER_SQUARE) ** 2);
    expect(holds(rects, BORDER_SQUARE - 3, BORDER_SQUARE + 3)).toBe(1);
    stale.around(0, H - 1, 3);
    expect(holds(stale.take(null), 0, H - 1)).toBe(1);
  });

  it("comes first where it is on screen, the rest a few at a time", () => {
    const stale = new StaleBorders(4000, 2000);
    stale.all();
    const view = { minX: 1000, minY: 700, maxX: 2200, maxY: 1400 };
    const first = stale.take(view);
    for (let y = 700; y < 1400; y += 9) {
      for (let x = 1000; x < 2200; x += 9) expect(holds(first, x, y)).toBe(1);
    }
    let done = area(first);
    let frames = 1;
    while (!stale.isEmpty) {
      const more = area(stale.take(view));
      expect(more).toBeLessThanOrEqual(FAR_SQUARES * BORDER_SQUARE ** 2);
      done += more;
      frames++;
    }
    expect(done).toBe(4000 * 2000);
    expect(frames).toBeLessThan(20);
  });

  it("takes it all at once when all of the map is on screen", () => {
    const stale = map();
    stale.all();
    expect(area(stale.take(ALL))).toBe(W * H);
  });
});
