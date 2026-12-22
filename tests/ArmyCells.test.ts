import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  CellDistances,
  CellLandmasses,
  HeldCells,
} from "@sovnation/engine/game/ArmyCells";
import { describe, expect, test } from "vitest";

/** A small map of army cells, its edges included. */
const ACROSS = 40;
const DOWN = 24;

/** The same search over hash maps, as the army did it before its grids. */
function reference(land: Set<number>, goals: number[]): Map<number, number> {
  const dist = new Map<number, number>();
  let layer = goals.filter((g) => land.has(g));
  for (const g of layer) dist.set(g, 0);
  for (let d = 1; layer.length > 0; d++) {
    const next: number[] = [];
    for (const c of layer) {
      const cx = c % ACROSS;
      const cy = Math.floor(c / ACROSS);
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (let x = cx - 1; x <= cx + 1; x++) {
          if (x < 0 || y < 0 || x >= ACROSS || y >= DOWN) continue;
          const n = y * ACROSS + x;
          if (!land.has(n) || dist.has(n)) continue;
          dist.set(n, d);
          next.push(n);
        }
      }
    }
    layer = next;
  }
  return dist;
}

function expectSame(dist: CellDistances, want: Map<number, number>) {
  const wrong: number[] = [];
  for (let c = 0; c < ACROSS * DOWN; c++) {
    const d = want.get(c);
    if (
      dist.get(c) !== d ||
      dist.has(c) !== want.has(c) ||
      dist.at(c % ACROSS, Math.floor(c / ACROSS)) !== (d ?? -1)
    ) {
      wrong.push(c);
    }
  }
  expect(wrong).toEqual([]);
}

describe("army cells", () => {
  test("a country's cells, gained and lost anywhere on the map", () => {
    const random = new PseudoRandom(7);
    const held = new HeldCells();
    const want = new Set<number>();
    expect(held.has(0, 0)).toBe(false);
    held.delete(3, 3);
    for (let i = 0; i < 3000; i++) {
      // It starts in a corner and spreads: the grid grows on the way.
      const x = random.nextInt(0, Math.min(ACROSS, 2 + i / 20));
      const y = random.nextInt(0, Math.min(DOWN, 2 + i / 40));
      if (random.chance(3)) {
        held.delete(x, y);
        want.delete(y * ACROSS + x);
      } else {
        held.add(x, y);
        want.add(y * ACROSS + x);
      }
    }
    for (let y = -2; y < DOWN + 2; y++) {
      for (let x = -2; x < ACROSS + 2; x++) {
        const inside = x >= 0 && y >= 0 && x < ACROSS && y < DOWN;
        expect(held.has(x, y)).toBe(inside && want.has(y * ACROSS + x));
      }
    }
    held.clear();
    expect(held.has(0, 0)).toBe(false);
  });

  test("distances over any land, then over the land gained since", () => {
    const random = new PseudoRandom(11);
    for (let round = 0; round < 30; round++) {
      const held = new HeldCells();
      const land = new Set<number>();
      const add = (c: number) => {
        held.add(c % ACROSS, Math.floor(c / ACROSS));
        land.add(c);
      };
      // Loose land: islands, dead ends, both edges of the map.
      const cells = Array.from({ length: ACROSS * DOWN }, (_, c) => c);
      random.shuffleArray(cells);
      const first = random.nextInt(1, 500);
      for (const c of cells.slice(0, first)) add(c);
      // Goals off the land, or named twice, count for nothing.
      const goals = [cells[0], cells[0], cells[first], cells[first >> 1]];
      const dist = CellDistances.from(held, goals, ACROSS);
      expectSame(dist, reference(land, goals));

      const reached = goals.filter((g) => land.has(g));
      for (let step = 0; step < 4; step++) {
        const from = first + step * 60;
        const gained = cells.slice(from, from + 60);
        for (const c of gained) add(c);
        // In any order: it carries on until nothing joins any more, as
        // from() would (a gain between two others may come before both).
        dist.extend(held, gained);
        expectSame(dist, reference(land, reached));
      }
    }
  });

  test("landmasses, numbered in the order of their first cell", () => {
    const random = new PseudoRandom(13);
    for (let round = 0; round < 30; round++) {
      const held = new HeldCells();
      const land = new Set<number>();
      const count = random.nextInt(1, 500);
      for (let i = 0; i < count; i++) {
        const c = random.nextInt(0, ACROSS * DOWN);
        held.add(c % ACROSS, Math.floor(c / ACROSS));
        land.add(c);
      }
      const masses = new CellLandmasses(held, ACROSS);
      const want = new Map<number, number>();
      let next = 0;
      for (const c of [...land].sort((a, b) => a - b)) {
        if (want.has(c)) continue;
        for (const joined of reference(land, [c]).keys())
          want.set(joined, next);
        next++;
      }
      const wrong: number[] = [];
      for (let c = 0; c < ACROSS * DOWN; c++) {
        if (masses.get(c) !== want.get(c)) wrong.push(c);
      }
      expect(wrong).toEqual([]);
    }
  });

  test("two searches in a row leave each other alone", () => {
    const held = new HeldCells();
    for (let x = 0; x < 10; x++) held.add(x, 0);
    const a = CellDistances.from(held, [0], ACROSS);
    const b = CellDistances.from(held, [9], ACROSS);
    expect(a.get(9)).toBe(9);
    expect(b.get(9)).toBe(0);
    expect(b.get(0)).toBe(9);
    expect(a.get(0)).toBe(0);
  });
});
