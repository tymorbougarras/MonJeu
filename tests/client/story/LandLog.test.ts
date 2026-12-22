import { BinaryReader } from "../../../src/client/replay/codec/BinaryReader";
import { BinaryWriter } from "../../../src/client/replay/codec/BinaryWriter";
import {
  LAND_COLS,
  LAND_ROWS,
  LandLog,
  MOST_STEPS,
  readStep,
} from "../../../src/client/story/LandLog";

const W = 4120;
const H = 2060;

/** The map as its steps tell it. */
function replay(log: LandLog, until = Infinity): Uint16Array {
  const land = new Uint16Array(log.now.length);
  for (const { tick, bytes } of log.steps) {
    if (tick > until) break;
    readStep(bytes, land.length, (from, to, owner) => {
      land.fill(owner, from, to);
    });
  }
  return land;
}

/** toEqual looks at the cells one by one: seconds for a whole map. */
function same(a: Uint16Array, b: Uint16Array): boolean {
  return a.length === b.length && a.every((owner, cell) => owner === b[cell]);
}

function written(log: LandLog): Uint8Array {
  const w = new BinaryWriter(1024);
  log.write(w);
  return w.finish().slice();
}

describe("LandLog", () => {
  it("has one tile of the map for each of its cells", () => {
    const log = new LandLog(W, H);
    const seen = new Set<number>();
    for (let tile = 0; tile < W * H; tile++) {
      const cell = log.cellAt(tile);
      if (cell >= 0) seen.add(cell);
    }
    expect(seen.size).toBe(LAND_COLS * LAND_ROWS);
    // The whole map is read at the same tiles as the changes are.
    let same = true;
    const asked: number[] = [];
    log.seeAll((tile) => (asked.push(tile), 0));
    asked.forEach((tile, cell) => (same &&= log.cellAt(tile) === cell));
    expect(same).toBe(true);
  });

  it("tells who had the land, and only what changed", () => {
    const log = new LandLog(W, H);
    expect(log.see(10, 3)).toBe(0);
    expect(log.see(11, 3)).toBe(0);
    expect(log.see(11, 3)).toBe(-1);
    log.step(50);
    // Taken and taken back between two steps: nothing to tell.
    expect(log.see(10, 7)).toBe(3);
    log.see(10, 3);
    log.step(100);
    expect(log.steps).toHaveLength(1);
    log.see(500, 4000);
    log.step(150);
    expect([...replay(log, 50).slice(9, 13)]).toEqual([0, 3, 3, 0]);
    expect(replay(log)[500]).toBe(4000);
    expect(same(replay(log), log.now)).toBe(true);
  });

  it("keeps a long game in no more steps than that, and its end exact", () => {
    const log = new LandLog(W, H);
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let at = 0;
    for (let t = 50; t < 50 * (MOST_STEPS * 2.5); t += 50) {
      for (let i = 0; i < 4; i++) log.see((at = random(5000)), random(9));
      log.see(at, 9 + (t % 3));
      log.step(t);
    }
    expect(log.steps.length).toBeLessThanOrEqual(MOST_STEPS + 1);
    expect(same(replay(log), log.now)).toBe(true);
    const ticks = log.steps.map((s) => s.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
  });

  it("never writes a step before the last one", () => {
    const log = new LandLog(W, H);
    log.see(1, 1);
    log.step(100);
    log.see(2, 1);
    log.step(40);
    expect(log.steps.map((s) => s.tick)).toEqual([100, 100]);
    expect(() =>
      LandLog.read(new BinaryReader(written(log)), W, H),
    ).not.toThrow();
  });

  it("knows the past of a cell, asked early or late", () => {
    // The middle of the tenth cell.
    const [x, y] = [(9.5 * W) / LAND_COLS, 0];
    const turns: [owner: number, tick: number][] = [
      [3, 50],
      [4, 100],
      [0, 150],
      [4, 200],
      [0, 250],
      [3, 300],
    ];
    const [early, late] = [new LandLog(W, H), new LandLog(W, H)];
    expect(early.past(x, y)).toEqual({
      cell: 9,
      owner: 0,
      since: 0,
      first: 0,
      taken: 0,
    });
    for (const log of [early, late]) {
      for (const [owner, tick] of turns) {
        log.see(9, owner);
        log.see(500, 7);
        log.step(tick);
      }
      log.step(900);
    }
    // Lost to nobody and taken back: that is no other country.
    const said = { cell: 9, owner: 3, since: 300, first: 3, taken: 2 };
    expect(early.past(x, y)).toEqual(said);
    expect(late.past(x, y)).toEqual(said);
    const back = LandLog.read(new BinaryReader(written(late)), W, H);
    expect(back.past(x, y)).toEqual(said);
  });

  it("comes back from a save as it was, and goes on", () => {
    const log = new LandLog(W, H);
    log.see(1, 1);
    log.step(10);
    log.see(2, 2);
    log.step(20);
    const back = LandLog.read(new BinaryReader(written(log)), W, H);
    expect(back.steps).toEqual(log.steps);
    expect(back.now).toEqual(log.now);
    back.seeAll((tile) => log.now[log.cellAt(tile)]);
    back.step(30);
    expect(back.steps).toHaveLength(2);
    back.see(2, 5);
    back.step(40);
    expect(replay(back)[2]).toBe(5);
  });

  it("refuses bytes that make no sense", () => {
    const log = new LandLog(W, H);
    log.see(1, 1);
    log.step(10);
    const bytes = written(log);
    const read = (b: Uint8Array) => () =>
      LandLog.read(new BinaryReader(b), W, H);
    expect(read(bytes.slice(0, bytes.length - 2))).toThrow();
    expect(read(Uint8Array.of(1, 1, 0))).toThrow(/land log/);
    const wild = new BinaryWriter(16);
    // One owner, one run, which begins off the map.
    for (const n of [1, 1, 1, LAND_COLS * LAND_ROWS, 4]) wild.writeVarUint(n);
    expect(() =>
      readStep(wild.finish(), LAND_COLS * LAND_ROWS, () => undefined),
    ).toThrow(/cell/);
  });
});
