import {
  areaOf,
  crowdOf,
  type CrossingNews,
  halfWidth,
  IceMarches,
  PACE,
  TRACKS_LAST,
  walked,
} from "../../../../../src/client/render/gl/effects/iceMarch";

const W = 1000;
const at = (x: number, y: number) => y * W + x;
const news = (more: Partial<CrossingNews> = {}): CrossingNews => ({
  attack: "a",
  owner: 3,
  from: at(100, 50),
  to: at(108, 50),
  troops: 200_000,
  open: true,
  broke: false,
  ...more,
});

describe("armies that cross the ice", () => {
  test("a column goes from bank to bank at a walk, the way the game says", () => {
    const marches = new IceMarches(W);
    expect(marches.empty).toBe(true);
    marches.tell(news(), 10);
    marches.tell(news({ attack: "b", to: at(100, 45) }), 10);
    const [east, north] = marches.shown(11);
    expect([east.x, east.y, east.long]).toEqual([100.5, 50.5, 8]);
    expect([east.wayX, east.wayY]).toEqual([1, 0]);
    expect([north.wayX, north.wayY, north.long]).toEqual([0, -1, 5]);
    expect(walked(east, 11)).toEqual({ head: PACE, shut: null });
    const { minX, maxX, minY, maxY } = areaOf(east);
    expect(minX).toBeLessThan(100.5 - halfWidth(east));
    expect(maxX).toBeGreaterThan(108.5 + halfWidth(east));
    expect(maxY - minY).toBeGreaterThan(2 * halfWidth(east));
  });

  test("the more they are, the wider and thicker the column", () => {
    expect(crowdOf(0)).toBeGreaterThan(0);
    expect(crowdOf(50_000)).toBeGreaterThan(crowdOf(5_000));
    expect(crowdOf(1e9)).toBe(1);
    const marches = new IceMarches(W);
    marches.tell(news({ troops: 10_000 }), 0);
    const before = halfWidth(marches.shown(0)[0]);
    marches.tell(news({ troops: 900_000 }), 2);
    expect(marches.shown(2)).toHaveLength(1);
    expect(halfWidth(marches.shown(2)[0])).toBeGreaterThan(before);
    expect(marches.shown(2)[0].openAt).toBe(0);
  });

  test("when it ends the last ones finish the way, and their tracks fade", () => {
    const marches = new IceMarches(W);
    marches.tell(news(), 0);
    expect(marches.tell(news({ open: false }), 4)).toBeNull();
    const [c] = marches.shown(5);
    expect(walked(c, 5)).toEqual({ head: 5 * PACE, shut: 4 * PACE });
    expect(marches.shown(4 + TRACKS_LAST)).toHaveLength(1);
    expect(marches.shown(4.1 + TRACKS_LAST)).toHaveLength(0);
    expect(marches.empty).toBe(true);
  });

  test("when the ice breaks they stop where they are, once", () => {
    const marches = new IceMarches(W);
    marches.tell(news(), 0);
    const lost = marches.tell(news({ open: false, broke: true }), 3);
    expect(lost?.broke).toBe(true);
    expect(walked(lost!, 9)).toEqual({ head: 3 * PACE, shut: 3 * PACE });
    expect(marches.tell(news({ open: false, broke: true }), 3.1)).toBeNull();
    // The end of one that was never seen to start says nothing.
    const other = news({ attack: "z", open: false, broke: true });
    expect(marches.tell(other, 4)).toBeNull();
  });

  test("nothing goes on for ever: no news, or a game taken back", () => {
    const marches = new IceMarches(W);
    marches.tell(news(), 100);
    expect(marches.shown(104)[0].shutAt).toBeNull();
    expect(marches.shown(106)[0].shutAt).toBe(106);
    marches.tell(news(), 200);
    expect(marches.shown(200)[0].shutAt).toBeNull();
    expect(marches.shown(50)).toHaveLength(0);
  });
});
