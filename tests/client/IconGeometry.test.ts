import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { DAS } from "../../src/client/sovnation/Da";

/**
 * An icon looks out of line when its drawing is not in the middle of its
 * square, however well the square is placed. Every drawing is measured here,
 * in units of its 48 x 48 square (at 20 px, 2.4 units are one pixel).
 */
const IMAGES = path.join(__dirname, "../../resources/images");

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The icons are one path of straight steps: `M x y l dx dy ... z`. */
function measure(file: string): Box {
  const svg = fs.readFileSync(file, "utf8");
  expect(svg, file).toContain('viewBox="0 0 480 480"');
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) {
    expect(d, file).toMatch(/^[Mlz\d\s-]*$/);
    for (const loop of d.split("z")) {
      const n = (loop.match(/-?\d+/g) ?? []).map(Number);
      let [x, y] = [0, 0];
      for (let i = 0; i + 1 < n.length; i += 2) {
        x += n[i];
        y += n[i + 1];
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
  }
  return {
    left: x0 / 10,
    right: 48 - x1 / 10,
    top: y0 / 10,
    bottom: 48 - y1 / 10,
  };
}

const list = (folder: string) =>
  fs
    .readdirSync(path.join(IMAGES, folder))
    .filter((file) => file.endsWith(".svg"))
    .map((file) => ({
      name: path.basename(file, ".svg"),
      file: path.join(IMAGES, folder, file),
    }));

/** A triangle that points looks centred when its box is not: how far. */
const LEAN: Record<string, number> = {
  play: 1.8,
  "fast-forward": 0.8,
  step: 0.6,
};
/** The first of the family, kept as they were drawn: a little larger. */
const KEPT = /^(inf-|cat-influence$|military-bridge$|emp-missile$)/;

function check(name: string, box: Box, widest: number): void {
  const { left, right, top, bottom } = box;
  const across = (left - right) / 2 - (LEAN[name] ?? 0);
  const down = (top - bottom) / 2;
  expect(Math.abs(across), `${name}: off centre, across`).toBeLessThan(0.11);
  expect(Math.abs(down), `${name}: off centre, down`).toBeLessThan(0.11);
  const size = Math.max(48 - left - right, 48 - top - bottom);
  const limit = KEPT.test(name) ? 48 : widest;
  expect(size, `${name}: too large`).toBeLessThanOrEqual(limit);
  expect(Math.min(left, right, top, bottom), name).toBeGreaterThanOrEqual(0);
}

describe("icon drawings", () => {
  it("are in the middle of their square: units, buildings, attacks", () => {
    for (const { name, file } of list("sov")) {
      const box = measure(file);
      check(name, box, 46.1);
      // A small drawing among large ones looks like a mistake.
      const size = Math.max(
        48 - box.left - box.right,
        48 - box.top - box.bottom,
      );
      expect(size, `${name}: too small`).toBeGreaterThanOrEqual(41.9);
    }
  });

  it.each(DAS)("are in the middle of their square: interface, %s", (da) => {
    for (const { name, file } of list(`ui/${da}`)) {
      check(name, measure(file), 44.1);
    }
  });
});
