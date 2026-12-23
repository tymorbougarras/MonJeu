import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StructurePass } from "../../../../src/client/render/gl/passes/StructurePass";

const FLOATS = 11;
const ME = 1;
const THEM = 2;

describe("when the room of each building is worked out", () => {
  let pass: any;
  /** Every building there is: its id, its owner, where it stands. */
  let land: [id: number, owner: number, x: number][];

  /** One tick of the game: what changed, then the room of each. */
  function tick() {
    const d = pass.instanceBuf.float32;
    land.forEach(([id, owner, x], slot) => {
      pass.ids[slot] = id;
      d.set([x, 10, owner, 0, 0, 0, 1], slot * FLOATS);
    });
    pass.instanceCount = land.length;
    pass.makeRoom();
    pass.spread();
    vi.advanceTimersByTime(100);
  }

  const ticks = (n: number) => Array.from({ length: n }).forEach(tick);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(5000);
    pass = Object.create(StructurePass.prototype);
    Object.assign(pass, {
      ...{ instanceBuf: { float32: new Float32Array(FLOATS * 9) }, ids: [] },
      ...{ instanceCount: 0, localPlayerID: ME, roomsKnown: 0, order: [] },
      ...{ pipRooms: new Map(), pinRooms: new Map(), pins: null },
      ...{ roomsOf: "", roomsOfMine: 0, pipsAt: 0, pinsAt: 0, spreadAt: 0 },
      ...{ placesMoved: false, pinsMoved: false },
      pinOf: (b: object) => b,
    });
    land = [
      [1, ME, 10],
      [2, THEM, 90],
    ];
    ticks(9);
  });

  afterEach(() => vi.useRealTimers());

  it("finds room for the player's own on the spot", () => {
    land.push([3, THEM, 130]);
    tick();
    land.push([4, ME, 50]);
    tick();
    expect(pass.roomOf(4)).toBeGreaterThan(0);
  });

  it("looks twice a second while the others go on building", () => {
    const before = pass.roomsKnown;
    for (let i = 0; i < 30; i++) {
      land[1] = [100 + i, THEM, 90 + i];
      tick();
    }
    // Three seconds: six looks at the pips, three at the pins, no more.
    expect(pass.roomsKnown - before).toBeLessThanOrEqual(10);
    expect(pass.roomsKnown - before).toBeGreaterThanOrEqual(5);
  });

  it("forgets none of the others' for all that", () => {
    land.push([5, THEM, 50]);
    ticks(1);
    land.push([6, THEM, 130]);
    ticks(9);
    expect(pass.roomOf(5)).toBeGreaterThan(0);
    expect(pass.roomOf(6)).toBeGreaterThan(0);
  });
});
