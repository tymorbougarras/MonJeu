/** The unit atlas is made by a Python script, read by a shader: what both
 *  must agree on. */

import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { UNIT_LOOKS } from "../../../../src/client/render/gl/units/UnitLooks";
import { ALL_UNIT_TYPES } from "../../../../src/client/render/types";

const read = (path: string) => readFileSync(path, "utf8");
const models = read("scripts/sovnation/unit_models.py");
const maker = read("scripts/sovnation/unit_atlas.py");
const pass = read("src/client/render/gl/passes/UnitPass.ts");
const frag = read("src/client/render/gl/shaders/unit/unit.frag.glsl");
const vert = read("src/client/render/gl/shaders/unit/unit.vert.glsl");

const number = (source: string, pattern: RegExp) =>
  Number(pattern.exec(source)?.[1]);

/** unit_models.py's names, in the order of the pass's own columns. */
const NAMES: Record<string, string> = {
  Transport: "transport",
  "Trade Ship": "trade",
  Warship: "warship",
  "Aircraft Carrier": "carrier",
  Submarine: "submarine",
  "Cargo Plane": "cargo",
  "Fighter Jet": "fighter",
  Bomber: "bomber",
  "Transport Plane": "airlift",
  "Atom Bomb": "atom",
  "Hydrogen Bomb": "hydrogen",
  MIRV: "mirv",
  "Cruise Missile": "cruise",
  "EMP Missile": "emp",
  SAMMissile: "sam",
  Shell: "shell",
  "MIRV Warhead": "warhead",
  Army: "army",
  TrainEngine: "engine",
  TrainCarriage: "carriage",
  TrainCarriageLoaded: "loaded",
};

describe("unit atlas", () => {
  it("has its columns in the pass's order", () => {
    const list = models.slice(models.indexOf("\nMODELS ="));
    const made = [...list.matchAll(/\("(\w+)", \w+, (\w+)\)/g)];
    expect(made.map((m) => m[1])).toEqual(
      Object.keys(UNIT_LOOKS).map((t) => NAMES[t]),
    );
    // A medal where the pass asks for one, and only there.
    expect(made.map((m) => m[2] !== "None")).toEqual(
      Object.values(UNIT_LOOKS).map((l) => l.medal > 0),
    );
  });

  it("has the size the shader reads", () => {
    const units = Object.keys(UNIT_LOOKS).length;
    const headings = number(maker, /^HEADINGS = (\d+)/m);
    const medal = number(maker, /^BADGE = (\d+)/m);
    expect(number(pass, /const HEADINGS = (\d+)/)).toBe(headings);
    expect(number(pass, /const MEDAL_CELL = (\d+)/)).toBe(medal);
    for (const side of [64, 32, 16]) expect(vert).toContain(`ivec3(${side},`);
    const png = readFileSync("resources/atlases/unit-atlas.png");
    expect(png.readUInt32BE(16)).toBe(units * (64 + 32 + 16));
    expect(png.readUInt32BE(20)).toBe(headings * 64);
  });

  it("paints as many materials as the models use", () => {
    const list = models.slice(models.indexOf("MATERIALS = ("));
    const used = list.slice(0, list.indexOf("\n)")).match(/\("\w+"/g) ?? [];
    expect(used.length).toBeGreaterThan(5);
    expect(number(frag, /PLAIN\[(\d+)\]/)).toBe(used.length + 1);
  });

  it("knows every unit that moves", () => {
    for (const type of Object.keys(UNIT_LOOKS)) {
      if (type.startsWith("Train")) continue;
      expect(ALL_UNIT_TYPES).toContain(type);
    }
  });
});
