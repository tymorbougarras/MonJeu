import { buildRelationMatrix } from "../../../../../src/client/render/frame/derive/RelationMatrix";
import type { PlayerState } from "../../../../../src/client/render/types";

type Ties = { allies?: number[]; embargoes?: number[] };

function players(ties: Record<number, Ties>): Map<number, PlayerState> {
  return new Map(
    Object.entries(ties).map(([id, t]) => [
      Number(id),
      { smallID: Number(id), ...t } as unknown as PlayerState,
    ]),
  );
}

describe("who is whose friend", () => {
  it("is told both ways, an embargo over an alliance", () => {
    const { matrix, size } = buildRelationMatrix(
      players({ 1: { allies: [2, 3] }, 2: {}, 3: { embargoes: [1] }, 40: {} }),
    );
    const at = (a: number, b: number) => matrix[a * size + b];
    expect([at(1, 2), at(2, 1)]).toEqual([1, 1]);
    expect([at(1, 3), at(3, 1)]).toEqual([2, 2]);
    expect(at(2, 3)).toBe(0);
    expect(at(40, 1)).toBe(0);
  });

  it("is only as wide as the players in the game", () => {
    const few = buildRelationMatrix(players({ 1: {}, 109: { allies: [1] } }));
    expect(few.size).toBe(112);
    expect(few.matrix).toHaveLength(112 * 112);
    expect(few.matrix[109 * 112 + 1]).toBe(1);

    const teams = buildRelationMatrix(
      players({ 1: {} }),
      new Map([
        [1, "red"],
        [250, "red"],
      ]),
    );
    expect(teams.size).toBe(256);
    expect(teams.matrix[250 * 256 + 1]).toBe(1);
    // What it was before is gone.
    expect(teams.matrix.reduce((sum, v) => sum + v, 0)).toBe(2);
  });
});
