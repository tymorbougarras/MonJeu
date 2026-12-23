/** The trains' atlas is made by Python scripts, read by a shader: what both
 *  must agree on, and what a train is made of. */

import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  TRAIN_HEADINGS,
  TRAIN_SPAN,
} from "../../../../src/client/render/gl/passes/TrainPass";
import type { Stage } from "../../../../src/client/render/gl/places/Stages";
import {
  Age,
  CARS,
  composed,
} from "../../../../src/client/render/gl/units/Trains";

const read = (path: string) => readFileSync(path, "utf8");
const maker = read("scripts/sovnation/train_atlas.py");
const models = read("scripts/sovnation/train_models.py");
const vert = read("src/client/render/gl/shaders/unit/train.vert.glsl");
const frag = read("src/client/render/gl/shaders/unit/unit.frag.glsl");
const SIDES = [48, 24, 12];

describe("train atlas", () => {
  it("has the pass's cars, in its order, as long as they are", () => {
    const list = /^MODELS = \(\n([\s\S]*?)^\)/m.exec(models)![1];
    const made = [...list.matchAll(/\("(\w+)", \w+, ([\d.]+)\)/g)];
    expect(made.map(([, name, long]) => [name, Number(long)])).toEqual(
      CARS.map(([name, long]) => [name, long]),
    );
  });

  it("has the size the shader reads", () => {
    expect(maker).toContain(`\nHEADINGS = ${TRAIN_HEADINGS}\n`);
    expect(maker).toContain(`\nSPAN = ${TRAIN_SPAN}\n`);
    expect(maker).toContain(`\nLODS = (${SIDES.join(", ")})\n`);
    for (const side of SIDES) expect(vert).toContain(`ivec3(${side},`);
    const png = readFileSync("resources/atlases/train-atlas.png");
    const across = SIDES.reduce((a, b) => a + b, 0);
    expect(png.readUInt32BE(16)).toBe(CARS.length * across);
    expect(png.readUInt32BE(20)).toBe(TRAIN_HEADINGS * SIDES[0]);
  });

  it("has a colour for each of its materials, and one for nothing", () => {
    const list = /^MATERIALS = \(\n([\s\S]*?)^\)/m.exec(models)![1];
    const n = [...list.matchAll(/^ {4}\("/gm)].length;
    expect(n).toBeGreaterThan(10);
    expect(frag).toContain(`vec3 STOCK[${n + 1}]`);
  });
});

describe("a train", () => {
  const SOON = 1_000;
  const LATE = 20_000;
  const names = (stage: Stage, tick: number, train: number, n = 7) =>
    composed(stage, tick, train, n).cars.map(({ model }) => CARS[model][0]);

  it("is as modern as its station, and more so late in a game", () => {
    const age = (stage: Stage, tick: number) => composed(stage, tick, 3, 7).age;
    expect([1, 2, 3].map((s) => age(s as Stage, SOON))).toEqual([
      ...[Age.Steam, Age.Diesel, Age.Electric],
    ]);
    expect([1, 2, 3].map((s) => age(s as Stage, LATE))).toEqual([
      ...[Age.Diesel, Age.Electric, Age.Fast],
    ]);
  });

  it("has as many cars as it has vehicles, each right behind the other", () => {
    for (const stage of [1, 2, 3] as const) {
      for (const tick of [SOON, LATE]) {
        for (let train = 0; train < 12; train++) {
          for (const n of [1, 2, 3, 7]) {
            const { cars } = composed(stage, tick, train, n);
            expect(cars).toHaveLength(n);
            expect(cars[0].behind).toBe(0);
            for (let i = 1; i < n; i++) {
              const gap = cars[i].behind - cars[i - 1].behind;
              expect(gap).toBeCloseTo((cars[i].long + cars[i - 1].long) / 2);
            }
          }
        }
      }
    }
  });

  it("carries people one time in three, or goods, and always the same", () => {
    expect(names(1, SOON, 3)).toEqual([
      ...["steam", "tender", "saloon", "saloon", "saloon", "saloon"],
      "saloon",
    ]);
    const goods = names(2, SOON, 4);
    expect(goods[0]).toBe("diesel");
    expect(goods).not.toContain("coach");
    expect(new Set(goods.slice(1)).size).toBeGreaterThan(1);
    expect(names(2, SOON, 4)).toEqual(goods);
  });

  it("has an engine at each end when it is fast, and it carries no goods", () => {
    const { cars } = composed(3, LATE, 3, 7);
    expect(names(3, LATE, 3)[6]).toBe("bullet");
    expect(cars.map(({ reversed }) => reversed)).toEqual([
      ...[false, false, false, false, false, false],
      true,
    ]);
    expect(names(3, LATE, 4)[0]).toBe("electric");
  });
});
