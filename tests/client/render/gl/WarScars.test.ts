import { beforeEach, describe, expect, it } from "vitest";
import {
  CELL,
  type Stretch,
} from "../../../../src/client/render/gl/effects/FrontLines";
import { TracesPass } from "../../../../src/client/render/gl/passes/TracesPass";
import {
  Mark,
  markOf,
  rankOf,
  SLOTS,
  TILES,
  WarScars,
} from "../../../../src/client/render/gl/traces/WarScars";

/** Country 1 to the left of `line`, 2 to the right, the sea from y = 100. */
let line = 60;
const SEA = 100;
const ownerAt = (x: number, y: number) =>
  x < 0 || y < 0 || y >= SEA ? 0 : x < line ? 1 : 2;

const front = (cy: number, heat: number, x = line) =>
  ({
    key: cy,
    taker: 2,
    loser: 1,
    x,
    y: cy * CELL + 4,
    heat,
    pace: 0,
    back: 0,
  }) as Stretch;
/** The whole line from y = 32 to the sea. */
const war = (heat: number) =>
  [4, 5, 6, 7, 8, 9, 10, 11, 12].map((cy) => front(cy, heat));

/** The marks to be seen: where, what. */
function seen(scars: WarScars) {
  const all: { x: number; y: number; mark: Mark }[] = [];
  for (const { x, y, slot, worn } of scars.scars.values()) {
    for (let i = 0; i < TILES; i++) {
      const b = scars.marks[slot * TILES + i];
      if (b === 0 || worn * 16 <= rankOf(b)) continue;
      all.push({
        x: x + (i % CELL),
        y: y + Math.floor(i / CELL),
        mark: markOf(b),
      });
    }
  }
  return all;
}

describe("WarScars", () => {
  let scars: WarScars;
  let now: number;
  const fight = (ticks: number, heat: number) => {
    for (const end = now + ticks; now < end; now += 5) {
      scars.tick(now, heat === 0 ? [] : war(heat));
    }
  };

  beforeEach(() => {
    line = 60;
    now = 0;
    scars = new WarScars(ownerAt);
  });

  it("leaves nothing behind an army that walks in or takes free land", () => {
    fight(600, 0.03);
    for (let t = 0; t < 600; t += 5) {
      scars.tick(now + t, [{ ...front(5, 0.8), loser: 0 }]);
    }
    expect(scars.scars.size).toBe(0);
  });

  it("tells what lies on a tile, and whether they still fight there", () => {
    fight(900, 0.4);
    const marks = seen(scars);
    const pit = marks.find((m) => m.mark === Mark.Pit)!;
    expect(scars.markAt(pit.x, pit.y)).toMatchObject({
      mark: "crater",
      fresh: true,
    });
    const trench = marks.find((m) => m.mark === Mark.Trench)!;
    expect(scars.markAt(trench.x, trench.y)?.mark).toBe("trench");
    expect(scars.markAt(5, 5)).toBeNull();
    expect(scars.markAt(-1, 5)).toBeNull();
    const last = now;
    fight(400, 0);
    const old = scars.markAt(pit.x, pit.y)!;
    expect(old.fresh).toBe(false);
    expect(last - old.since).toBeLessThanOrEqual(5);
  });

  it("leaves almost nothing where the line rushes through", () => {
    // Two tiles a second, a hard fight all along.
    for (; now < 300; now += 5) {
      line = 60 - Math.floor(now / 5);
      scars.tick(now, war(0.4));
    }
    const rushed = seen(scars).length;
    line = 60;
    now = 0;
    scars = new WarScars(ownerAt);
    fight(900, 0.4);
    expect(rushed).toBeLessThan(seen(scars).length / 4);
  });

  it("digs on both sides of a line that has held, a few tiles behind it", () => {
    fight(150, 0.2);
    expect(seen(scars).filter((m) => m.mark === Mark.Trench)).toEqual([]);
    fight(900, 0.2);
    const dug = seen(scars).filter((m) => m.mark === Mark.Trench);
    const left = dug.filter((m) => m.x < line);
    expect(left.length).toBeGreaterThan(20);
    expect(dug.length - left.length).toBeGreaterThan(20);
    for (const { x } of dug) {
      const far = x < line ? line - x : x - line + 1;
      expect(far === 3 || far === 4).toBe(true);
    }
  });

  it("stays along the line and off the water", () => {
    fight(1200, 1);
    const marks = seen(scars);
    expect(marks.length).toBeGreaterThan(200);
    for (const { x, y } of marks) {
      expect(Math.abs(x + 0.5 - line)).toBeLessThan(5);
      expect(y).toBeLessThan(SEA);
    }
  });

  it("shows a line, not all the ground it goes back and forth over", () => {
    // Ten tiles every half minute.
    for (let n = 0; n < 6; n++) {
      line = 60 - n * 10;
      fight(300, 0.3);
    }
    fight(200, 0.3);
    for (const { x, y } of seen(scars)) {
      if (y >= 4 * CELL) expect(Math.abs(x + 0.5 - line)).toBeLessThan(5);
    }
  });

  it("starts over when one side gains ground, not when they trade it", () => {
    const at = (pace: number, back: number) => {
      const s = new WarScars(ownerAt);
      for (let t = 0; t < 900; t += 5) {
        s.tick(t, [{ ...front(5, 0.3), pace, back }]);
      }
      return Math.max(...[...s.scars.values()].map(({ worn }) => worn));
    };
    expect(at(6, 6)).toBeCloseTo(at(0, 0));
    expect(at(6, 0)).toBeLessThan(at(0, 0) / 2);
  });

  it("keeps clear of what is built, and a tile around it", () => {
    const house = { x: 57, y: 50, w: 2, h: 2 };
    scars = new WarScars(ownerAt, () => [house]);
    fight(900, 1);
    const marks = seen(scars);
    expect(marks.length).toBeGreaterThan(100);
    const against = marks.filter(
      ({ x, y }) => x > 55 && x < 60 && y > 48 && y < 53,
    );
    expect(against).toEqual([]);
  });

  it("wears the ground more in a great war than in a small one", () => {
    fight(1200, 0.08);
    const small = seen(scars).length;
    scars = new WarScars(ownerAt);
    fight(1200, 0.6);
    expect(small).toBeGreaterThan(50);
    expect(seen(scars).length).toBeGreaterThan(small * 1.3);
  });

  it("fills up what the line has left, and heals slowly in peace", () => {
    fight(900, 0.3);
    const before = seen(scars).length;
    line = 57;
    fight(1000, 0.3);
    const right = seen(scars).filter((m) => m.x > line + 9);
    expect(right).toEqual([]);

    fight(600, 0);
    const healing = seen(scars).length;
    expect(healing).toBeGreaterThan(0);
    expect(healing).toBeLessThan(before);
    fight(3000, 0);
    expect(scars.scars.size).toBe(0);
  });

  it("lays the same marks again without sending them again", () => {
    fight(900, 0.3);
    scars.changed.clear();
    fight(300, 0.3);
    expect(scars.changed.size).toBe(0);
  });

  it("begins anew when the game goes back in time", () => {
    fight(900, 0.3);
    scars.tick(10, []);
    expect(scars.scars.size).toBe(0);
  });

  it("makes room when the whole world is at war", () => {
    const wide = new WarScars(() => 1);
    const everywhere = Array.from({ length: SLOTS + 500 }, (_, i) => ({
      ...front(0, 0.5, (i % 500) * CELL),
      y: Math.floor(i / 500) * CELL,
    })) as Stretch[];
    for (let t = 0; t < 60; t += 5) wide.tick(t, everywhere);
    expect(wide.scars.size).toBeLessThanOrEqual(SLOTS);
    const slots = [...wide.scars.values()].map((s) => s.slot);
    expect(new Set(slots).size).toBe(slots.length);
  });
});

/** A context that draws nothing and counts what it is asked. */
function fakeGl() {
  const calls: Record<string, number> = {};
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_, name: string) {
      if (name === name.toUpperCase()) return name;
      return () => {
        calls[name] = (calls[name] ?? 0) + 1;
        return /^get.*Parameter$/.test(name) ? true : {};
      };
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}

describe("TracesPass", () => {
  const DAY = { sun: { mode: "off" }, ambient: 1, night: 0.42 } as const;
  const camera = new Float32Array(9);
  let gl: ReturnType<typeof fakeGl>;
  let pass: TracesPass;
  const drawn = () => gl.calls.drawArraysInstanced ?? 0;
  const run = (heat: number) => {
    for (let t = 0; t < 300; t += 5) pass.tick(t, war(heat));
  };

  beforeEach(() => {
    line = 60;
    gl = fakeGl();
    pass = new TracesPass(gl.gl, 4120, 2060, {} as WebGLTexture, ownerAt);
  });

  it("draws the traces of a war in one call, not from very far", () => {
    run(0.3);
    pass.draw(camera, 2, 300, DAY);
    expect(drawn()).toBe(1);
    pass.draw(camera, 0.5, 300, DAY);
    expect(drawn()).toBe(1);
  });

  it("draws and sends nothing in a world at peace or on a small PC", () => {
    const { bufferData } = gl.calls;
    run(0);
    pass.draw(camera, 2, 300, DAY);
    pass.setLevel("least");
    run(0.3);
    pass.draw(camera, 2, 300, DAY);
    expect(drawn()).toBe(0);
    expect(gl.calls.bufferData).toBe(bufferData);
  });

  it("gives everything back", () => {
    pass.dispose();
    for (const what of ["Program", "Texture", "Buffer", "VertexArray"]) {
      expect(gl.calls[`delete${what}`]).toBe(gl.calls[`create${what}`]);
    }
  });
});
