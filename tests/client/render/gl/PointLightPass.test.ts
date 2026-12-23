import { describe, expect, it, vi } from "vitest";
import {
  type Darkness,
  type Moving,
  PointLightPass,
} from "../../../../src/client/render/gl/passes/PointLightPass";
import type { UnitState } from "../../../../src/client/render/types";

const W = 100;
const FLOATS = 8;

/** What a tick with these units sends: [x, y, x a tick ago, y a tick ago]. */
function lights(
  units: Partial<UnitState>[],
  courseNow: Moving["courseNow"],
  darkness: Darkness | null = null,
  showsOf: Moving["showsOf"] = () => 1,
) {
  const pass = Object.create(PointLightPass.prototype) as PointLightPass;
  const inner = {
    gl: { ARRAY_BUFFER: 0, bindBuffer: vi.fn(), bufferSubData: vi.fn() },
    mapW: W,
    moving: { courseNow, showsOf, part: () => 0 },
    darkness: () => darkness,
    typeToIdx: new Map([
      ["City", 0],
      ["Warship", 1],
    ]),
    typeConfigs: [
      { r: 1, g: 1, b: 1 },
      { r: 1, g: 1, b: 1 },
    ],
    paletteData: new Float32Array(400),
    lightData: new Float32Array(200),
  };
  Object.assign(pass, inner);
  const all = units.map((u, id) => ({
    ...{ id, ownerID: 1, isActive: true, waitTicks: 0, level: 1 },
    ...u,
  }));
  pass.updateLights(
    new Map(all.map((u) => [u.id, u as unknown as UnitState])),
    10,
  );
  // Nothing is worked out before the night draws them.
  expect(inner.gl.bufferSubData).not.toHaveBeenCalled();
  (pass as unknown as { pack: () => void }).pack();
  return all.map((_, i) => {
    const d = inner.lightData.subarray(i * FLOATS, (i + 1) * FLOATS);
    return [d[0], d[1], d[6], d[7]];
  });
}

describe("PointLightPass", () => {
  it("lights no lamp of what is inside a building", () => {
    const course = {
      ...{ x: 8.5, y: 20, vx: 1, vy: 0, heading: 0, turn: 0 },
      ...{ lastX: 7.5, lastY: 20, lastVx: 1, lastVy: 0 },
      ...{ lastHeading: 0, lastTurn: 0 },
    };
    const lamps = lights(
      [
        { unitType: "Warship", pos: 20 * W + 10 },
        { unitType: "Warship", pos: 20 * W + 12 },
        { unitType: "City", pos: 30 * W + 40 },
      ],
      (id) => (id < 2 ? course : undefined),
      null,
      (id) => (id === 0 ? 0 : 1),
    );
    expect(lamps).toEqual([
      [8.5, 20, 7.5, 20],
      [40, 30, 40, 30],
      [0, 0, 0, 0],
    ]);
  });

  it("moves a ship's light with the ship as it is drawn", () => {
    const course = {
      ...{ x: 8.5, y: 20, vx: 1, vy: 0, heading: 0, turn: 0 },
      ...{ lastX: 7.5, lastY: 20, lastVx: 1, lastVy: 0 },
      ...{ lastHeading: 0, lastTurn: 0 },
    };
    const [ship, city] = lights(
      [
        { unitType: "Warship", pos: 20 * W + 10 },
        { unitType: "City", pos: 30 * W + 40 },
      ],
      (id) => (id === 0 ? course : undefined),
    );
    expect(ship).toEqual([8.5, 20, 7.5, 20]);
    expect(city).toEqual([40, 30, 40, 30]);
  });

  it("puts out the lamps of a country without power, not its ships", () => {
    const lamps = lights(
      [
        { unitType: "City", pos: 30 * W + 40 },
        { unitType: "Warship", pos: 20 * W + 10 },
        { unitType: "City", pos: 50 * W + 60, ownerID: 2 },
      ],
      () => undefined,
      (country) => country === 1,
    );
    expect(lamps).toEqual([
      [10, 20, 10, 20],
      [60, 50, 60, 50],
      [0, 0, 0, 0],
    ]);
  });
});
