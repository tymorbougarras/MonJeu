import { describe, expect, it, vi } from "vitest";
import { HeatManager } from "../../../../src/client/render/gl/utils/HeatManager";

function makeHeat() {
  const drawArrays = vi.fn();
  const gl = new Proxy(
    { drawArrays },
    {
      get: (target, prop) =>
        prop in target
          ? target[prop as keyof typeof target]
          : () => ({}) as unknown,
    },
  ) as unknown as WebGL2RenderingContext;
  const tex = {} as WebGLTexture;
  const heat = new HeatManager(gl, 8, 8, tex, tex, tex, {
    falloutBloom: { heatDecayPerTick: 100 },
  } as never);
  return { heat, drawArrays };
}

describe("HeatManager", () => {
  it("does nothing for a game that starts with its fallout already cold", () => {
    const { heat, drawArrays } = makeHeat();
    heat.flipped(3, 3); // the whole state has just been replaced
    heat.updateHeat();
    expect(heat.isHeatActive).toBe(false);
    heat.decayHeat();
    heat.updateHeat();
    expect(drawArrays).not.toHaveBeenCalled();
  });

  it("goes over the map once per tick, not once per frame", () => {
    const { heat, drawArrays } = makeHeat();
    heat.updateHeat();
    // A bomb: seen on the very next frame.
    heat.flipped(3, 3);
    heat.updateHeat();
    expect(drawArrays).toHaveBeenCalledTimes(1);
    for (let frame = 0; frame < 6; frame++) heat.updateHeat();
    expect(drawArrays).toHaveBeenCalledTimes(1);
    for (let tick = 1; tick <= 3; tick++) {
      expect(heat.isHeatActive).toBe(true);
      heat.decayHeat();
      for (let frame = 0; frame < 6; frame++) heat.updateHeat();
      expect(drawArrays).toHaveBeenCalledTimes(1 + tick);
    }
    // 300 of decay: all of it is cold. Once more, for the picture the heat is
    // kept in by turns.
    heat.decayHeat();
    heat.updateHeat();
    expect(drawArrays).toHaveBeenCalledTimes(5);
    expect(heat.isHeatActive).toBe(false);
    heat.decayHeat();
    heat.updateHeat();
    expect(drawArrays).toHaveBeenCalledTimes(5);
  });
});
