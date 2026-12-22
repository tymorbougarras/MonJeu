import { describe, expect, it } from "vitest";
import {
  uploadFrameData,
  uploadSteps,
} from "../../../../src/client/render/frame/Upload";

/** Every call to the view, in order. */
function recorder() {
  const calls: string[] = [];
  const view = new Proxy({} as never, {
    get: (_, name) => () => void calls.push(String(name)),
  });
  return { calls, view };
}

const frame = {
  changedTiles: [1],
  trailDirtyRowMax: -1,
  spiralRibbons: [],
  railroadDirty: false,
  structuresDirty: true,
  relationsDirty: true,
  units: new Map(),
  tick: 7,
  events: {
    deadUnits: [{}],
    conquestEvents: [],
    bonusEvents: [],
    eliminations: [],
    victories: [],
  },
} as never;

describe("uploadSteps", () => {
  it("does in parts what uploadFrameData does at once", () => {
    const whole = recorder();
    uploadFrameData(whole.view, frame);
    const parts = recorder();
    for (const step of uploadSteps(parts.view, frame)) step();
    expect(parts.calls).toEqual(whole.calls);
    expect(whole.calls).toContain("updateStructures");
  });

  it("places the units before what goes by where they are", () => {
    const { calls, view } = recorder();
    uploadFrameData(view, frame);
    const at = (name: string) => calls.indexOf(name);
    expect(at("updateUnits")).toBeGreaterThan(at("uploadLiveDelta"));
    expect(at("followUnits")).toBeGreaterThan(at("updateUnits"));
    expect(at("applyDeadUnits")).toBeGreaterThan(at("followUnits"));
  });

  it("gives each part work of its own", () => {
    const { calls, view } = recorder();
    const sizes = uploadSteps(view, frame).map((step) => {
      const before = calls.length;
      step();
      return calls.length - before;
    });
    expect(Math.min(...sizes)).toBeGreaterThan(0);
  });
});
