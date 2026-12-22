import { describe, expect, it } from "vitest";
import { FAR, sealAt } from "../../../../src/client/render/gl/influence/seal";

const embargo = { from: 100, to: 190 };

describe("the tape along the coast of a country under embargo", () => {
  it("runs along the coast, then stays round the port only", () => {
    expect(sealAt(embargo, 99.9)).toBeNull();
    const early = sealAt(embargo, 100.5)!;
    const later = sealAt(embargo, 101.5)!;
    expect(later.reach).toBeGreaterThan(early.reach);
    expect(sealAt(embargo, 103)).toMatchObject({ reach: FAR, left: 1 });
    expect(sealAt(embargo, 105)!.left).toBeLessThan(1);
    const { reach, stays } = sealAt(embargo, 150)!;
    expect(reach).toBe(stays);
    expect(stays).toBeLessThan(FAR / 2);
  });

  it("rolls up when it is over", () => {
    const { reach, stays } = sealAt(embargo, 190.6)!;
    expect(reach).toBeGreaterThan(0);
    expect(reach).toBeLessThan(stays);
    expect(sealAt(embargo, 192)).toBeNull();
  });

  it("does not run when nothing should move", () => {
    const { reach, stays } = sealAt(embargo, 101, true)!;
    expect(reach).toBe(stays);
    expect(sealAt(embargo, 190.6, true)).toBeNull();
  });
});
