import { describe, expect, it } from "vitest";
import { StructurePass } from "../../../../src/client/render/gl/passes/StructurePass";

const config = { unitInfo: () => ({ constructionDuration: 20 }) };

describe("the pin of a building one has just ordered", () => {
  /** Whether it is on the map at that tick. */
  function follow(level = 1, ownerID = 1) {
    const pass = Object.create(StructurePass.prototype) as any;
    const float32 = new Float32Array(11);
    Object.assign(pass, {
      ...{ instanceBuf: { float32 }, config },
      ...{ outages: new Map(), fires: new Set(), localPlayerID: 1 },
      ...{ sites: new Map(), done: new Map(), under: () => undefined },
    });
    const unit: any = {
      ...{ id: 7, unitType: "City", ownerID, lastOwnerID: null, level },
      ...{ markedForDeletion: false, underConstruction: true },
      constructionStartTick: 100,
      missileTimerQueue: [],
    };
    return (tick: number, underConstruction: boolean) => {
      pass.dress({ ...unit, underConstruction }, 0, tick);
      return float32[5] >= 0;
    };
  }

  it("comes once the sign of the click is gone, and stays", () => {
    const seen = follow();
    expect([100, 103, 105].map((tick) => seen(tick, true))).not.toContain(true);
    expect(seen(106, true)).toBe(true);
    expect(seen(119, true)).toBe(true);
    // Built: nothing hides it again.
    for (const tick of [120, 121, 140, 200])
      expect(seen(tick, false)).toBe(true);
  });

  it("is there at once for a building that stands, or another's", () => {
    expect(follow()(100, false)).toBe(true);
    expect(follow(1, 2)(100, true)).toBe(true);
  });
});
