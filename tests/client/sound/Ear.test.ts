import { Ear, OTHERS_LEVEL, span } from "../../../src/client/sound/Ear";
import type { TransformHandler } from "../../../src/client/TransformHandler";
import type { GameView } from "../../../src/client/view";

/** A window of 200 by 100 tiles whose corner is at 100, 100. */
function earAt(scale: number): Ear {
  return new Ear(
    {
      scale,
      globePose: () => null,
      screenBoundingRect: () => [
        { x: 100, y: 100 },
        { x: 300, y: 200 },
      ],
    } as unknown as TransformHandler,
    {
      x: (t: number) => t % 1000,
      y: (t: number) => Math.floor(t / 1000),
      width: () => 4120,
    } as unknown as GameView,
  );
}

describe("Ear", () => {
  const near = earAt(3);
  const big = { size: 40 };

  it("hears the middle of the screen in full, straight ahead", () => {
    expect(near.atPoint(200, 150, big)).toEqual({ gain: 1, pan: 0 });
    expect(near.at(150 * 1000 + 200, big)).toEqual({ gain: 1, pan: 0 });
  });

  it("makes a murmur of what others do, only right above it", () => {
    const theirs = { ...big, others: true, least: 0.9, always: 0.9 };
    const middle = (scale: number) => earAt(scale).atPoint(200, 150, theirs);
    expect(middle(12)).toMatchObject({ gain: OTHERS_LEVEL, others: true });
    // Muffled too.
    expect(middle(12)!.far).toBeGreaterThan(0.3);
    expect(middle(8)!.gain).toBeLessThan(OTHERS_LEVEL * 0.6);
    // A country and its neighbours on screen: nothing of theirs is left.
    for (const scale of [5, 2.5, 1, NaN]) expect(middle(scale)).toBeNull();
    expect(earAt(12).atPoint(400, 150, { ...theirs, carries: 900 })).toBeNull();
    expect(earAt(12).others()).toBe(OTHERS_LEVEL);
    expect(earAt(4).others()).toBe(0);
  });

  it("hears nothing through a camera that has no size yet", () => {
    expect(earAt(NaN).atPoint(200, 150, big)).toBeNull();
    expect(earAt(NaN).atPoint(200, 150, { always: 0.5 })).toBeNull();
  });

  it("puts things on their side, never all the way", () => {
    expect(near.atPoint(100, 150)!.pan).toBeCloseTo(-0.65);
    expect(near.atPoint(300, 150)!.pan).toBeCloseTo(0.65);
  });

  it("hears nothing of what is out of view", () => {
    for (const [x, y] of [
      [320, 150],
      [80, 150],
      [200, 90],
      [200, 210],
      [9000, 150],
    ]) {
      expect(near.atPoint(x, y)).toBeNull();
      // Not even what is mine.
      expect(near.atPoint(x, y, { least: 0.9 })).toBeNull();
    }
  });

  it("still hears a great blast whose rim shows", () => {
    const gains = [300, 310, 330].map((x) => near.atPoint(x, 150, big)!.gain);
    expect(gains[0]).toBeCloseTo(0.75);
    expect(gains[1]).toBeLessThan(gains[0]);
    expect(gains[2]).toBeLessThan(gains[1]);
    expect(near.atPoint(345, 150, big)).toBeNull();
  });

  it("hears what shakes the world past the edge, less and less", () => {
    const bomb = { size: 40, carries: 1000, least: 0.8 };
    // Its rim shows: it is here, as clear as ever.
    expect(near.atPoint(310, 150, bomb)!.far).toBeUndefined();
    const away = [350, 500, 700, 900].map((x) => near.atPoint(x, 150, bomb)!);
    for (let i = 1; i < away.length; i++) {
      expect(away[i].gain).toBeLessThan(away[i - 1].gain);
      expect(away[i].far!).toBeGreaterThan(away[i - 1].far!);
    }
    expect(away[0].gain).toBeLessThan(0.75);
    // Beyond an ocean, nothing.
    expect(near.atPoint(1400, 150, bomb)).toBeNull();
  });

  it("always answers an order", () => {
    expect(near.atPoint(900, 150, { always: 0.4 })!.gain).toBe(0.4);
    expect(near.atPoint(900, 150, { always: 0.4 })!.pan).toBeCloseTo(0.65);
  });

  it("doesn't hear what is too small to be made out", () => {
    const above = earAt(0.5);
    expect(above.atPoint(200, 150, { size: 3 })).toBeNull();
    expect(above.atPoint(200, 150, { size: 20 })!.gain).toBeGreaterThan(0.2);
    // What is mine has a badge that never shrinks.
    expect(above.atPoint(200, 150, { size: 3, least: 0.5 })!.gain).toBe(0.5);
    expect(earAt(12).atPoint(200, 150, { size: 3 })!.gain).toBe(1);
  });

  it("is further from the ground when the whole Earth is in view", () => {
    const blast = { size: 200 };
    expect(earAt(0.2).atPoint(200, 150, blast)!.gain).toBeCloseTo(0.5);
    expect(earAt(1).atPoint(200, 150, blast)!.gain).toBeGreaterThan(0.6);
  });

  it("counts each doubling of the zoom the same", () => {
    expect(span(1, 1, 4)).toBe(0);
    expect(span(2, 1, 4)).toBeCloseTo(0.5);
    expect(span(4, 1, 4)).toBe(1);
    expect(span(9, 1, 4)).toBe(1);
  });

  describe("from space", () => {
    /** A globe in the middle of a window 1000 pixels wide: what is east of
     *  tile 1000 is on its far side. */
    const above = new Ear(
      {
        scale: 0.2,
        globePose: () => ({ space: 0.5, flat: { zoom: 0.6 } }),
        boundingRect: () => ({ width: 1000 }),
        worldToCanvasCoordinates: ({ x }: { x: number }) =>
          x < 1000 ? { x, y: 300 } : { x: -1e5, y: -1e5 },
      } as unknown as TransformHandler,
      { width: () => 4120 } as unknown as GameView,
    );
    const bomb = { size: 90, carries: 900 };

    it("says how much of space there is", () => {
      expect(above.space()).toBe(0.5);
      expect(near.space()).toBeNull();
    });

    it("hears only what shakes the world, muffled, on its side", () => {
      const west = above.atPoint(250, 150, bomb)!;
      expect(west.gain).toBeCloseTo(0.6);
      expect(west.far).toBeGreaterThan(0);
      expect(west.pan).toBeLessThan(0);
      expect(above.atPoint(750, 150, bomb)!.pan).toBeCloseTo(-west.pan);
      // Neither ship nor town shows from there, not even mine.
      expect(above.atPoint(500, 150, { size: 90, least: 0.8 })).toBeNull();
    });

    it("hears nothing of the far side of the Earth", () => {
      expect(above.atPoint(1500, 150, bomb)).toBeNull();
    });

    it("still answers an order", () => {
      expect(above.atPoint(1500, 150, { always: 1 })).toEqual({
        gain: 1,
        pan: 0,
      });
    });
  });
});
