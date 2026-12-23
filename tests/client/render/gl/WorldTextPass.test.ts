import { describe, expect, it } from "vitest";
import { CHAR_RANGE } from "../../../../src/client/render/gl/passes/name-pass/Types";
import { WorldTextPass } from "../../../../src/client/render/gl/passes/WorldTextPass";

function createWorldTextPass() {
  const pass = Object.create(WorldTextPass.prototype) as any;
  pass.glyph = {
    advance: new Float32Array(CHAR_RANGE).fill(10),
    xOffset: new Float32Array(CHAR_RANGE).fill(0),
    visW: new Float32Array(CHAR_RANGE).fill(10),
  };
  pass.kernTable = new Int8Array(CHAR_RANGE * CHAR_RANGE);
  pass.charCodes = new Uint16Array(64);
  pass.cursors = new Float32Array(64);
  pass.maxInstances = 256;
  pass.instanceData = new Float32Array(256 * 10);
  pass.active = [];
  pass.attackTroopLabels = [];
  pass.ghostCostLabel = null;
  pass.titles = [];
  pass.shipName = null;
  pass.timeFn = () => 0;
  pass.settings = {
    ghostCost: {
      screenScale: 1,
      screenYOffset: 0,
    },
  };
  return pass;
}

/** The figure beside a front, right on it. */
const figure = (x: number, y: number, text: string) => ({
  ...{ x, y, text, small: "", sideX: 0, sideY: 0 },
  ...{ colorR: 1, colorG: 1, colorB: 1 },
});
/** Each letter is drawn four times in dark around itself, then in its colour. */
const COPIES = 5;

describe("WorldTextPass bounds culling", () => {
  it("culls attack troop labels that are completely outside the camera bounds", () => {
    const pass = createWorldTextPass();
    pass.attackTroopLabels = [figure(50, 50, "100"), figure(500, 500, "999")];

    // Bounds only covering [0, 100] in both dimensions
    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    pass.tick(1.0, bounds);

    // Only label 1 ("100") should have instances generated (3 characters)
    expect(pass.instanceCount).toBe(3 * COPIES);
  });

  it("retains attack troop labels whose screen extent overlaps the bounds boundary", () => {
    const pass = createWorldTextPass();
    // Label center is at 105, just outside bounds maxX=100, but text extends into viewport
    pass.attackTroopLabels = [figure(105, 50, "5000")];

    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    pass.tick(1.0, bounds);

    expect(pass.instanceCount).toBe(4 * COPIES);
  });

  it("culls the same text label when positioned completely beyond the extent margin", () => {
    const pass = createWorldTextPass();
    // Same text "5000", but placed at x: 250, well past the extent margin for bounds maxX=100
    pass.attackTroopLabels = [figure(250, 50, "5000")];

    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    pass.tick(1.0, bounds);

    expect(pass.instanceCount).toBe(0);
  });

  it("scales culling extent inversely with zoom when zoomed out below 1.0", () => {
    const pass = createWorldTextPass();
    // Set fixed device pixel ratio for deterministic calculations.
    window.devicePixelRatio = 1;
    // With dpr = 1, text "5000" (len 4) has halfW = 2.9 * attackScale.
    // At zoom 1.0, attackScale = 17, halfW = 49.3. Label at x: 160 has left edge at 110.7 > maxX 100 (culled).
    // At zoom 0.5, attackScale = 34, halfW = 98.6. Label at x: 160 has left edge at 61.4 <= maxX 100 (retained).
    pass.attackTroopLabels = [figure(160, 50, "5000")];

    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

    // Culled at zoom 1.0
    pass.tick(1.0, bounds);
    expect(pass.instanceCount).toBe(0);

    // Retained at zoom 0.5
    pass.tick(0.5, bounds);
    expect(pass.instanceCount).toBe(4 * COPIES);
  });

  it("culls popups that are completely outside viewport bounds", () => {
    const pass = createWorldTextPass();
    pass.active = [
      {
        x: 50,
        y: 50,
        text: "+10",
        scale: 1,
        colorR: 1,
        colorG: 1,
        colorB: 1,
        outlineWidth: 1,
        startMs: 0,
        lifetimeMs: 1000,
        riseSpeed: 0,
      },
      {
        x: 1000,
        y: 1000,
        text: "+50",
        scale: 1,
        colorR: 1,
        colorG: 1,
        colorB: 1,
        outlineWidth: 1,
        startMs: 0,
        lifetimeMs: 1000,
        riseSpeed: 0,
      },
    ];

    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    pass.tick(1.0, bounds);

    // Only "+10" (3 characters)
    expect(pass.instanceCount).toBe(3);
  });
});

describe("the name of a battle", () => {
  const title = {
    x: 50,
    y: 60,
    lift: -52,
    small: "BATAILLE DE",
    great: "ŒUF",
    px: 26,
    color: [1, 0.8, 0.5] as const,
    seconds: 5,
    calm: false,
  };
  const everywhere = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

  function named(of: Partial<typeof title> = {}) {
    window.devicePixelRatio = 1;
    const pass = createWorldTextPass();
    let now = 0;
    pass.timeFn = () => now;
    pass.now = () => now;
    pass.showTitle({ ...title, ...of });
    const at = (ms: number, zoom = 1) => {
      now = ms;
      pass.tick(zoom, everywhere);
      return pass.instanceCount as number;
    };
    return { pass, at };
  }

  it("comes line by line, stays, and goes for good", () => {
    const { pass, at } = named();
    expect(at(100)).toBe(0);
    expect(at(2000)).toBe(title.small.length + title.great.length);
    expect(at(6100)).toBeGreaterThan(0);
    expect(at(6300)).toBe(0);
    expect(pass.titles).toHaveLength(0);
  });

  it("knows the letters past the first two hundred and fifty-six", () => {
    const { pass, at } = named({ small: "" });
    at(2000);
    expect(pass.instanceData[3]).toBe("Œ".charCodeAt(0));
  });

  it("is as tall on the screen from near and from far", () => {
    const { pass, at } = named({ small: "" });
    at(2000, 1);
    const [near, up] = [pass.instanceData[8], 60 - pass.instanceData[1]];
    at(2000, 4);
    expect(pass.instanceData[8]).toBeCloseTo(near / 4);
    expect(60 - pass.instanceData[1]).toBeCloseTo(up / 4);
  });

  it("makes place for the next one", () => {
    const { pass, at } = named();
    pass.showTitle({ ...title, great: "KIEV", small: "" });
    expect(at(2000)).toBe(4);
  });
});
