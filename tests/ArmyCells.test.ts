import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  CellDistances,
  CellLandmasses,
  CellMap,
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

  test("a way goes round some cells, and through them when there is no other", () => {
    // Ten cells by five, and a wall in the middle with a gap at the bottom.
    const held = new HeldCells();
    for (let x = 0; x < 10; x++) for (let y = 0; y < 5; y++) held.add(x, y);
    const wall = [0, 1, 2, 3].map((y) => y * ACROSS + 5);
    const round = CellDistances.from(held, [9], ACROSS, wall);
    expect(CellDistances.from(held, [9], ACROSS).get(4)).toBe(5);
    expect(round.get(4)).toBe(8);
    // Those in the wall get out of it.
    expect(round.get(5)).toBe(4);
    const closed = CellDistances.from(held, [9], ACROSS, [
      ...wall,
      4 * ACROSS + 5,
    ]);
    expect(closed.get(4)).toBe(5);
    expect(closed.get(0)).toBe(9);
  });

  test("distances for some walkers: as in the whole, as far as they are", () => {
    const random = new PseudoRandom(19);
    let short = 0;
    for (let round = 0; round < 60; round++) {
      const held = new HeldCells();
      const land = new Set<number>();
      const cells = Array.from({ length: ACROSS * DOWN }, (_, c) => c);
      random.shuffleArray(cells);
      for (const c of cells.slice(0, random.nextInt(300, 900))) {
        held.add(c % ACROSS, Math.floor(c / ACROSS));
        land.add(c);
      }
      const goals = cells.slice(0, 2);
      // Some of them may be cut off from the goals: then it is whole.
      const walkers = cells.slice(10, random.nextInt(11, 14));
      const dist = CellDistances.from(held, goals, ACROSS, [], walkers);
      const want = reference(land, goals);
      let farthest = 0;
      for (const c of walkers) farthest = Math.max(farthest, want.get(c) ?? 0);
      for (let c = 0; c < ACROSS * DOWN; c++) {
        const d = want.get(c);
        if (dist.whole || (d !== undefined && d <= farthest)) {
          expect(dist.get(c)).toBe(d);
        }
      }
      if (walkers.some((c) => !want.has(c))) expect(dist.whole).toBe(true);
      if (!dist.whole) short++;
    }
    expect(short).toBeGreaterThan(10);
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

  test("numbers by cell come and go as in a Map, their order too", () => {
    const random = new PseudoRandom(17);
    for (let round = 0; round < 20; round++) {
      const cells = new CellMap(ACROSS);
      const want = new Map<number, number>();
      // Many deletions in some rounds: the lists are packed on the way.
      const drop = random.nextInt(2, 5);
      for (let i = 0; i < 2000; i++) {
        const c = random.nextInt(0, ACROSS * DOWN);
        if (random.chance(drop)) {
          expect(cells.delete(c)).toBe(want.delete(c));
        } else {
          cells.set(c, i / 7);
          want.set(c, i / 7);
        }
        if (random.chance(700)) {
          cells.clear();
          want.clear();
        }
        expect(cells.size).toBe(want.size);
      }
      expect([...cells]).toEqual([...want]);
      expect([...cells.keys()]).toEqual([...want.keys()]);
      expect([...cells.values()]).toEqual([...want.values()]);
      for (let c = -3; c < ACROSS * DOWN + 3; c++) {
        expect(cells.get(c)).toBe(want.get(c));
        expect(cells.has(c)).toBe(want.has(c));
      }
    }
  });

  test("what a cell and those around it have, at the edges of the map too", () => {
    const random = new PseudoRandom(23);
    const cells = new CellMap(ACROSS);
    expect(cells.around(5)).toBe(0);
    for (let i = 0; i < 300; i++) {
      cells.set(random.nextInt(0, ACROSS * DOWN), random.nextInt(1, 100));
    }
    for (let c = 0; c < ACROSS * DOWN; c++) {
      const cx = c % ACROSS;
      const cy = Math.floor(c / ACROSS);
      let sum = 0;
      for (const [n, v] of cells) {
        const far = Math.max(
          Math.abs((n % ACROSS) - cx),
          Math.abs(Math.floor(n / ACROSS) - cy),
        );
        if (far <= 1) sum += v;
      }
      expect(cells.around(c)).toBe(sum);
    }
  });

  test("a loop over them sees what it changes on its way", () => {
    const walk = (m: CellMap | Map<number, number>) => {
      const seen: number[] = [];
      for (let c = 0; c < 9; c++) m.set(c * 7, c);
      for (const [c, v] of m) {
        seen.push(c, v);
        // Cells that go and come back, behind and ahead, and new ones.
        m.delete(c);
        if (c % 2 === 0 && seen.length < 200) m.set(c, v + 1);
        if (seen.length < 100) m.set(c + 1, v);
      }
      m.set(500, 1);
      m.set(501, 2);
      // Left before its end.
      for (const c of m.keys()) {
        seen.push(c);
        break;
      }
      m.forEach((v, c) => {
        seen.push(c, v);
        m.delete(501);
      });
      return [...seen, ...m.keys()];
    };
    const seen = walk(new CellMap(ACROSS));
    expect(seen).toEqual(walk(new Map()));
    expect(seen.length).toBeGreaterThan(200);
  });
});
