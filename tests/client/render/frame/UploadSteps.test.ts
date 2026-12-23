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
    for (const [, run] of uploadSteps(parts.view, frame)) run();
    expect(parts.calls).toEqual(whole.calls);
    expect(whole.calls).toContain("updateStructures");
  });

  it("places the units before what goes by where they are", () => {
    const { calls, view } = recorder();
    uploadFrameData(view, frame);
    const at = (name: string) => calls.indexOf(name);
    expect(at("planTraffic")).toBeGreaterThan(at("uploadLiveDelta"));
    expect(at("updateUnits")).toBeGreaterThan(at("planTraffic"));
    expect(at("leaveThreads")).toBeGreaterThan(at("updateUnits"));
    expect(at("playEffects")).toBeGreaterThan(at("updateUnits"));
    expect(at("followUnits")).toBeGreaterThan(at("playEffects"));
  });

  it("shows how a unit ends in the picture it is gone in", () => {
    const { calls, view } = recorder();
    for (const [name, run] of uploadSteps(view, frame)) {
      if (name === "units") run();
    }
    expect(calls).toEqual(["updateUnits", "applyDeadUnits"]);
  });

  it("leaves the buildings alone when none changed", () => {
    const { calls, view } = recorder();
    uploadFrameData(view, {
      ...(frame as object),
      structuresDirty: false,
    } as never);
    expect(calls).not.toContain("updateStructures");
    expect(calls).not.toContain("updatePlaces");
  });

  it("has a name of its own for each part", () => {
    const names = uploadSteps(recorder().view, frame).map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives each part work of its own", () => {
    const { calls, view } = recorder();
    const sizes = uploadSteps(view, frame).map(([, run]) => {
      const before = calls.length;
      run();
      return calls.length - before;
    });
    expect(Math.min(...sizes)).toBeGreaterThan(0);
  });
});
