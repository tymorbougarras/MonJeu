import {
  climateOf,
  NO_FROST,
  seasonAt,
} from "@sovnation/engine-lib/game/Seasons";
import { describe, expect, it } from "vitest";
import { mudAt } from "../../../../src/client/render/gl/passes/SeasonsPass";
import {
  COMES,
  GOING,
  KEPT,
  Laid,
  SETTLED,
  Soil,
  SQUARE,
} from "../../../../src/client/render/gl/seasons/Soil";

const EARTH = { width: () => 1030, height: () => 515 };
const climate = climateOf(EARTH);
const soil = (hasLand = (_x: number, _y: number) => true) =>
  new Soil(climate, hasLand);
const cell = (x: number, y: number) => y * climate.width + x;

describe("Soil", () => {
  it("finds the squares that thaw, and none when nothing does", () => {
    const s = soil();
    expect(s.between([100, 100], [100, 100])).toEqual([]);
    // The land is read a few rows at a time.
    expect(s.chart(climate.height - 1)).toBe(false);
    expect(s.between([140, 90], [175, 90])).toEqual([]);
    expect(s.chart(8)).toBe(true);
    expect(s.chart(8)).toBe(false);
    const found = new Set(s.between([140, 90], [175, 90]));
    expect(found.size).toBeGreaterThan(0);
    // The same as looking at each cell of the north.
    const wanted = new Set<number>();
    for (let y = 0; y < climate.equator; y++) {
      for (let x = 0; x < climate.width; x++) {
        const f = climate.frost[cell(x, y)];
        if (f === NO_FROST || f <= 140 || f > 175) continue;
        wanted.add(Math.floor(y / SQUARE) * s.across + Math.floor(x / SQUARE));
      }
    }
    for (const n of wanted) expect(found.has(n)).toBe(true);
    expect(found.size).toBe(wanted.size);
  });

  it("has no mud at sea", () => {
    expect(soil(() => false).between([0, 0], [250, 250])).toEqual([]);
  });

  it("keeps what is laid until it is lifted, then forgets it", () => {
    const s = soil();
    expect(s.cells).toBeNull();
    const c = cell(40, 40);
    s.lay(Laid.Flood, [c], 10.4);
    expect(s.at(c)).toBe(Laid.Flood);
    expect([...s.cells!.subarray(c * 2, c * 2 + 2)]).toEqual([Laid.Flood, 10]);
    expect(s.held.size).toBeGreaterThan(0);
    s.settle(10 + COMES + 1);
    expect(s.cells![c * 2] & SETTLED).toBeTruthy();
    // Laying it again changes nothing.
    s.changed = null;
    s.lay(Laid.Flood, [c], 60);
    expect(s.changed).toBeNull();
    s.lift([c], 100);
    expect(s.at(c)).toBe(Laid.None);
    expect(s.cells![c * 2] & GOING).toBeTruthy();
    s.settle(100 + COMES + 1);
    expect(s.cells![c * 2]).toBe(0);
    expect(s.held.size).toBe(0);
  });

  it("holds the squares its softened edge reaches", () => {
    const s = soil();
    s.lay(Laid.Dry, [cell(SQUARE, SQUARE)], 0);
    expect(s.held.size).toBe(4);
    s.lay(Laid.Dry, [cell(SQUARE + 5, SQUARE + 5)], 0);
    expect(s.held.get(s.across + 1)?.[Laid.Dry]).toBe(2);
  });

  it("counts a cell once when one thing takes the place of another", () => {
    const s = soil();
    const c = cell(SQUARE + 5, SQUARE + 5);
    s.lay(Laid.Flood, [c], 0);
    s.lay(Laid.Dry, [c], 30);
    s.lift([c], 60);
    s.lay(Laid.Fire, [c], 62);
    expect(s.held.get(s.across + 1)?.[Laid.Fire]).toBe(1);
    expect(s.kindsOf(s.across + 1)).toBe(1 << Laid.Fire);
    expect(s.at(c)).toBe(Laid.Fire);
  });

  it("keeps the way of a bridge out of the water, while it stands", () => {
    const s = soil();
    const [way, beside] = [cell(40, 40), cell(44, 40)];
    s.keep(new Set([way]));
    s.lay(Laid.Flood, [way, beside], 10);
    expect([s.at(way), s.at(beside)]).toEqual([Laid.None, Laid.Flood]);
    expect(s.cells![way * 2] & KEPT).toBeTruthy();
    s.settle(10 + COMES + 1);
    // The bridge breaks: the water closes, and nothing else is sent again.
    s.changed = null;
    s.keep(new Set());
    expect(s.at(way)).toBe(Laid.Flood);
    expect(s.changed).toEqual([40, 40, 41, 41]);
    // Another is thrown beside it, then the water goes.
    s.keep(new Set([beside]));
    expect([s.at(way), s.at(beside)]).toEqual([Laid.Flood, Laid.None]);
    s.lift([way, beside], 100);
    s.settle(100 + COMES + 1);
    expect(s.held.size).toBe(0);
    // A fire is no flood.
    s.lay(Laid.Fire, [beside], 120, () => 1);
    expect(s.at(beside)).toBe(Laid.Fire);
    s.keep(new Set());
    expect(s.cells![beside * 2]).toBe(Laid.Fire | (1 << 5));
  });

  it("knows where it burns, for a while", () => {
    const s = soil();
    s.lay(Laid.Flood, [cell(3, 3)], 250);
    s.lay(Laid.Fire, [cell(SQUARE + 5, 5)], 250);
    // The clock of a cell comes round after 256 seconds.
    expect([...s.burning(260, 24)]).toEqual([1]);
    expect(s.burning(290, 24).size).toBe(0);
  });

  it("sends only what changed", () => {
    const s = soil();
    s.lay(Laid.Flood, [cell(3, 7), cell(9, 4)], 0);
    expect(s.changed).toEqual([3, 4, 10, 8]);
  });
});

describe("mudAt", () => {
  it("covers all the engine's mud, and never jumps", () => {
    let last = mudAt(0);
    for (let t = 0; t < 12_000; t += 5) {
      const mud = mudAt(t);
      const rule = seasonAt(t).mud;
      for (const half of [0, 1] as const) {
        expect(mud[half]).toBeGreaterThanOrEqual(rule[half] - 1e-9);
        // The north gets its first winter only half a year in.
        if (t < 1000) continue;
        expect(Math.abs(mud[half] - last[half])).toBeLessThan(2);
      }
      last = mud;
    }
  });
});
