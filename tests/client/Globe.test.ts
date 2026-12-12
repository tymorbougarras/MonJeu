import { EventBus } from "@sovnation/shared/EventBus";
import { describe, expect, it } from "vitest";
import {
  globeAmount,
  minGlobeZoom,
} from "../../src/client/render/gl/utils/Globe";
import { TransformHandler } from "../../src/client/TransformHandler";
import type { GameView } from "../../src/client/view";

describe("globe view", () => {
  // A 4120 x 2060 Earth in a 1400 x 800 view: the flat map fits at 0.34.
  const view = [1400, 800, 4120, 2060] as const;

  it("is flat at the zooms players play at", () => {
    for (const z of [0.34, 0.5, 1, 5, 20]) {
      expect(globeAmount(z, ...view)).toBe(0);
    }
  });

  it("rolls up below the whole flat map, whole at the zoom floor", () => {
    const floor = minGlobeZoom(...view);
    expect(globeAmount(floor, ...view)).toBe(1);
    const mid = globeAmount(0.24, ...view);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
  });

  it("lets the camera zoom out to the globe and centres it", () => {
    const canvas = document.createElement("div");
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1400, height: 800 }) as DOMRect;
    const handler = new TransformHandler(
      {
        width: () => 4120,
        height: () => 2060,
        myPlayer: () => null,
      } as unknown as GameView,
      new EventBus(),
      canvas as unknown as HTMLCanvasElement,
    );
    handler.override(900, 300, 1);
    for (let i = 0; i < 80; i++) {
      handler.onZoom({ x: 100, y: 100, delta: 40 } as never);
    }
    expect(handler.scale).toBeCloseTo(minGlobeZoom(...view), 5);
    expect(handler.globeAmount()).toBe(1);
    // Centred on the map, whatever was under the cursor.
    expect(handler.offsetX).toBeCloseTo(-(1400 - 4120) / (2 * handler.scale));
    expect(handler.offsetY).toBeCloseTo(-(800 - 2060) / (2 * handler.scale));
  });
});
