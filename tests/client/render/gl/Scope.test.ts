/** Only what is in view, and around it, is worked out. */

import { describe, expect, it } from "vitest";
import { Scope } from "../../../../src/client/render/gl/units/Scope";

const view = { minX: 1000, minY: 500, maxX: 1300, maxY: 600 };

describe("what moves is worked out", () => {
  it("everywhere, until someone looks", () => {
    const scope = new Scope();
    expect(scope.covers(view)).toBe(true);
    expect(scope.has(-1e6, 1e6)).toBe(true);
  });

  it("in the view and some way around it", () => {
    const scope = new Scope();
    scope.around(view);
    // A share of the view, but never less than so many tiles.
    expect(scope.has(1000 - 59, 550)).toBe(true);
    expect(scope.has(1000 - 61, 550)).toBe(false);
    expect(scope.has(1100, 600 + 39)).toBe(true);
    expect(scope.has(1100, 600 + 41)).toBe(false);
    // What is long counts from further away.
    expect(scope.has(1100, 600 + 41, 5)).toBe(true);
  });

  it("again once the view goes past that", () => {
    const scope = new Scope();
    scope.around(view);
    const moved = (by: number) => ({
      ...view,
      ...{ minX: view.minX + by, maxX: view.maxX + by },
    });
    expect(scope.covers(moved(50))).toBe(true);
    expect(scope.covers(moved(70))).toBe(false);
    scope.around(moved(70));
    expect(scope.covers(moved(70))).toBe(true);
  });
});
