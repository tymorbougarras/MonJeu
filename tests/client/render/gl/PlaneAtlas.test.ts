/** The planes' atlas is made by a Python script, read by a shader: what both
 *  must agree on. */

import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  LEANS,
  PLANE_HEADINGS,
  PLANES,
} from "../../../../src/client/render/gl/passes/PlanePass";
import { UNIT_LOOKS } from "../../../../src/client/render/gl/units/UnitLooks";

const read = (path: string) => readFileSync(path, "utf8");
const maker = read("scripts/sovnation/plane_atlas.py");
const vert = read("src/client/render/gl/shaders/unit/plane.vert.glsl");
const list = (name: string) =>
  new RegExp(`^${name} = \\(([^)]*)\\)`, "m").exec(maker)![1].split(/,\s*/);

const NAMES: Record<string, string> = {
  "Cargo Plane": "cargo",
  "Fighter Jet": "fighter",
  Bomber: "bomber",
  "Transport Plane": "airlift",
};

describe("plane atlas", () => {
  it("has the pass's planes, in its order", () => {
    expect(list("PLANES")).toEqual(PLANES.map((p) => `"${NAMES[p]}"`));
    for (const p of PLANES) expect(UNIT_LOOKS[p].lift).toBeGreaterThan(0);
  });

  it("leans as much to either side, and not at all in the middle", () => {
    const leans = list("LEANS").map(Number);
    expect(leans).toHaveLength(LEANS);
    expect(leans[(LEANS - 1) / 2]).toBe(0);
    leans.forEach((a, i) => expect(a + leans[LEANS - 1 - i]).toBe(0));
    // To starboard last: a plane that turns right leans right.
    expect(leans[LEANS - 1]).toBeGreaterThan(0);
  });

  it("has the size the shader reads", () => {
    for (const side of [64, 32, 16]) expect(vert).toContain(`ivec3(${side},`);
    const png = readFileSync("resources/atlases/plane-atlas.png");
    expect(png.readUInt32BE(16)).toBe(PLANES.length * LEANS * (64 + 32));
    expect(png.readUInt32BE(20)).toBe(PLANE_HEADINGS * 64);
  });
});
