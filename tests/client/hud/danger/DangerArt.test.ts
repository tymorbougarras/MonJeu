import { describe, expect, it } from "vitest";
import {
  type Danger,
  type DangerKind,
  edgePoint,
  edgeToward,
  LASTS,
  nearness,
  paintDanger,
  wayRound,
} from "../../../../src/client/hud/danger/DangerArt";

const W = 480;
const H = 270;
const KINDS = Object.keys(LASTS) as DangerKind[];

function painted(kind: DangerKind, t: number, at = W + H / 2, w = W, h = H) {
  const cells = new Uint32Array(w * h);
  const danger: Danger = { kind, color: [60, 90, 200], at };
  paintDanger({ cells, width: w, height: h }, danger, t);
  return cells;
}

const count = (cells: Uint32Array, inside: (x: number, y: number) => boolean) =>
  cells.reduce(
    (n, c, i) => n + (c !== 0 && inside(i % W, Math.floor(i / W)) ? 1 : 0),
    0,
  );

describe("where a danger shows", () => {
  it("finds the edge toward each side", () => {
    expect(edgeToward(0, -1, W, H)).toBe(W / 2);
    expect(edgeToward(1, 0, W, H)).toBe(W + H / 2);
    expect(edgeToward(0, 1, W, H)).toBe(W + H + W / 2);
    expect(edgeToward(-1, 0, W, H)).toBe(2 * W + H + H / 2);
    expect(edgeToward(0, 0, W, H)).toBe(W / 2);
  });

  it("keeps every place of the edge on the screen", () => {
    for (let s = -5; s < wayRound(W, H) + 5; s++) {
      const { x, y } = edgePoint(s, 3, W, H);
      expect(x >= 0 && x < W && y >= 0 && y < H, `${s}`).toBe(true);
    }
  });

  it("is thickest where it comes from, the short way round too", () => {
    const round = wayRound(W, H);
    expect(nearness(10, 10, round)).toBe(1);
    expect(nearness(round - 5, 5, round)).toBe(1);
    expect(nearness(10 + round / 2, 10, round)).toBe(0);
  });
});

describe.each(KINDS)("the %s signal", (kind) => {
  const middle = LASTS[kind] / 2;

  it("is heavier on the side it comes from", () => {
    const cells = painted(kind, middle);
    const right = count(cells, (x) => x > W - 60);
    const left = count(cells, (x) => x < 60);
    expect(right).toBeGreaterThan(left * 1.5);
    expect(right).toBeGreaterThan(400);
  });

  it("leaves the middle of the screen alone, from any side", () => {
    for (const at of [W / 2, W + H / 2, W + H + W / 2, 2 * W + H + H / 2]) {
      const cells = painted(kind, middle, at);
      const inside = count(
        cells,
        (x, y) => x > 70 && x < W - 70 && y > 70 && y < H - 70,
      );
      expect(inside, `${at}`).toBe(0);
    }
  });

  it("moves, and is gone when its time is over", () => {
    expect(painted(kind, middle)).not.toEqual(painted(kind, middle + 0.2));
    expect(count(painted(kind, LASTS[kind]), () => true)).toBe(0);
    expect(count(painted(kind, -0.1), () => true)).toBe(0);
  });

  it("fits a tiny window", () => {
    expect(() => painted(kind, middle, 5, 9, 7)).not.toThrow();
  });
});

it("draws no two dangers alike", () => {
  const seen = KINDS.map((k) => painted(k, 1.6));
  for (let a = 0; a < seen.length; a++) {
    for (let b = a + 1; b < seen.length; b++) {
      let other = 0;
      let drawn = 0;
      for (let i = 0; i < seen[a].length; i++) {
        if (seen[a][i] === 0 && seen[b][i] === 0) continue;
        drawn++;
        if (seen[a][i] !== seen[b][i]) other++;
      }
      expect(other / drawn, `${KINDS[a]} / ${KINDS[b]}`).toBeGreaterThan(0.3);
    }
  }
});
