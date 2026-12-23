import type { Config } from "@sovnation/engine-lib/configuration/Config";
import {
  Ring,
  ringOf,
  Under,
} from "src/client/render/gl/passes/StructureRings";
import {
  ATLAS_COLS,
  atlasColumns,
  PIN_POINT,
  STRUCTURE_ORDER,
  tokenBox,
  type TokenOf,
  WEIGHTS,
} from "src/client/render/gl/passes/StructureTokens";
import settings from "src/client/render/gl/render-settings.json";
import { STRUCTURE_TYPES, type UnitState } from "src/client/render/types";
import { describe, expect, it } from "vitest";

const TICK = 1000;
const config = {
  unitInfo: () => ({ constructionDuration: 100 }),
  deletionMarkDuration: () => 100,
  SAMCooldown: () => 100,
  SiloCooldown: () => 200,
} as unknown as Config;

function building(of: Partial<UnitState> = {}): UnitState {
  return {
    unitType: "City",
    level: 1,
    markedForDeletion: false,
    underConstruction: false,
    constructionStartTick: null,
    missileTimerQueue: [],
    ...of,
  } as UnitState;
}

const ring = (of: Partial<UnitState>) => {
  const code = ringOf(building(of), TICK, config);
  return [Math.floor(code), Number((code % 1).toFixed(2))];
};

describe("the tokens", () => {
  it("have a column, a rank and a size for every structure", () => {
    expect(new Set(STRUCTURE_ORDER)).toEqual(STRUCTURE_TYPES);
    expect([...WEIGHTS].sort((a, b) => a - b)).toEqual(
      Array.from({ length: ATLAS_COLS }, (_, i) => i),
    );
    expect(atlasColumns(["City", "Warship"])).toEqual(new Map([["City", 0]]));
  });

  it("make what matters most the greatest", () => {
    const size = (type: keyof typeof settings.structure.shapes) =>
      settings.structure.shapes[type].scale;
    expect(size("City")).toBeGreaterThan(size("Port"));
    expect(size("Airport")).toBeGreaterThan(size("Farm"));
    expect(size("Port")).toBeGreaterThan(size("Defense Post"));
  });
});

describe("the token of a port", () => {
  const MINE = 3;
  const box = (zoom: number, of: Partial<TokenOf> = {}) =>
    tokenBox(
      settings.structure,
      { zoom, mine: MINE, hovered: 0, every: false },
      {
        column: STRUCTURE_ORDER.indexOf("Port"),
        owner: MINE,
        level: 1,
        room: 1,
        hang: { x: 1, y: 4 },
        ...of,
      },
    );

  it("shows its icon sooner when it is mine", () => {
    expect(box(2).size).toBeGreaterThan(14);
    expect(box(2, { owner: 5 }).size).toBeLessThan(12);
    // From close up nobody's is larger than another's.
    expect(box(4).size).toBe(box(4, { owner: 5 }).size);
  });

  it("is over the building from afar, beside it as a pin", () => {
    expect(box(0.5)).toMatchObject({ across: 0, down: 0 });
    const { size, across, down } = box(4);
    expect(across).toBe(1);
    // Its point touches the building, its head is clear of it.
    expect(down).toBeCloseTo(4 + (size * (0.5 + PIN_POINT)) / 4);
    // Above it when that is where there is room.
    expect(box(4, { hang: { x: 0, y: -5 } }).down).toBeLessThan(-5);
  });

  it("grows from afar with the stages of its building, no other level", () => {
    const at = (level: number) => box(0.5, { level }).size;
    expect(at(3) / at(1)).toBeGreaterThan(1.25);
    expect(at(6) / at(3)).toBeGreaterThan(1.15);
    expect(at(2) / at(1)).toBeLessThan(1.05);
  });

  it("stands out while it is new, from any distance, room or not", () => {
    for (const zoom of [1, 2, 4.5]) {
      expect(box(zoom).shown).toBe(false);
      const fresh = box(zoom, { level: 1.99 });
      expect(fresh.shown).toBe(true);
      expect(fresh.size).toBeGreaterThan(20);
      // Then it is the size of the others.
      expect(box(zoom, { level: 2 }).size).toBeLessThan(18);
    }
  });
});

describe("the ring round a token", () => {
  it("is not there when nothing is going on", () => {
    expect(ring({})).toEqual([Ring.None, 0]);
  });

  it("fills while a building goes up", () => {
    const at = { underConstruction: true, constructionStartTick: TICK - 25 };
    expect(ring(at)).toEqual([Ring.Building, 0.25]);
    // Late by a tick or two: still a building site, not something else.
    expect(ring({ ...at, constructionStartTick: TICK - 130 })[0]).toBe(
      Ring.Building,
    );
  });

  it("runs out with an outage, and goes at its end by itself", () => {
    const at = { disabledStart: TICK - 100, disabledEnd: TICK + 200 };
    expect(ring(at)).toEqual([Ring.Outage, 0.67]);
    expect(ring({ ...at, disabledEnd: TICK - 10 })).toEqual([Ring.None, 0]);
  });

  it("is not on each building of a country that is off as a whole", () => {
    const u = building({ disabledStart: TICK - 100, disabledEnd: TICK + 200 });
    expect(ringOf(u, TICK, config, Under.NoPower)).toBe(Ring.PowerCut);
    expect(ringOf(building(), TICK, config, Under.NoPower)).toBe(Ring.None);
  });

  it("bars the ports and airports of a country under embargo, no other", () => {
    const code = (unitType: string) =>
      ringOf(building({ unitType }), TICK, config, Under.Embargo);
    expect(code("Port")).toBe(Ring.Closed);
    expect(code("Airport")).toBe(Ring.Closed);
    expect(code("City")).toBe(Ring.None);
  });

  it("flickers as the power goes and as it comes back", () => {
    const seen = (disabledStart: number, disabledEnd: number, from: number) =>
      Array.from({ length: 6 }, (_, i) => {
        const u = building({ disabledStart, disabledEnd });
        return Math.floor(ringOf(u, from + i, config)) === Ring.Outage;
      });
    // Nothing before the spark.
    expect(seen(TICK, TICK + 300, TICK).slice(0, 2)).toEqual([false, false]);
    for (const flicker of [
      seen(TICK, TICK + 300, TICK + 4),
      seen(TICK - 300, TICK, TICK),
    ]) {
      expect(new Set(flicker)).toEqual(new Set([true, false]));
    }
    expect(seen(TICK, TICK + 300, TICK + 20)).not.toContain(false);
  });

  it("counts the missiles that are ready", () => {
    const silo = { unitType: "Missile Silo", level: 2 };
    expect(ring(silo)).toEqual([Ring.None, 0]);
    expect(ring({ ...silo, missileTimerQueue: [TICK - 100] })).toEqual([
      Ring.Reloading,
      0.75,
    ]);
  });

  it("runs out before a demolition, whatever else goes on", () => {
    expect(
      ring({ markedForDeletion: TICK + 40, underConstruction: true }),
    ).toEqual([Ring.Demolition, 0.4]);
  });
});
