import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GOTO_INTERVAL_MS,
  GoToPositionEvent,
  TransformHandler,
} from "../../src/client/TransformHandler";
import type { GameView } from "../../src/client/view";

function makeHandler() {
  const game = {
    width: () => 400,
    height: () => 400,
    myPlayer: () => null,
  } as unknown as GameView;
  const eventBus = new EventBus();
  const handler = new TransformHandler(
    game,
    eventBus,
    document.createElement("canvas"),
  );
  return { handler, eventBus };
}

describe("TransformHandler", () => {
  it("re-measures the canvas when it resizes, without a window resize", () => {
    let notify: ResizeObserverCallback = () => {};
    const observed: Element[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          notify = callback;
        }
        observe(el: Element) {
          observed.push(el);
        }
        disconnect = disconnect;
      },
    );
    try {
      const canvas = document.createElement("div");
      let rect = { left: 0, top: 0, width: 390, height: 844 };
      canvas.getBoundingClientRect = () => rect as DOMRect;
      const handler = new TransformHandler(
        { width: () => 400, height: () => 400 } as unknown as GameView,
        new EventBus(),
        canvas,
      );
      const observer = handler.observeCanvasSize();
      expect(observed).toEqual([canvas]);

      // An iPhone rotated to landscape: the canvas changes size.
      rect = { left: 0, top: 0, width: 844, height: 390 };
      notify([], observer);
      expect(handler.boundingRect()).toMatchObject({ width: 844, height: 390 });

      // Panning up now goes until the map's bottom edge reaches mid-screen.
      handler.override(0, 0, 1);
      handler.onMove({ deltaX: 0, deltaY: -100000 } as any);
      expect(handler.screenToWorldCoordinatesFloat(422, 195).y).toBe(400);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("starts with the default camera and no pending changes", () => {
    const { handler } = makeHandler();
    expect(handler.scale).toBe(1.8);
    expect(handler.hasChanged()).toBe(false);
  });

  describe("go-to animation", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("lands on the target, at the zoom asked for, and says so", async () => {
      const { handler } = makeHandler();
      let landed = false;
      void handler.glideTo(120, 80, 6).then(() => (landed = true));
      await vi.advanceTimersByTimeAsync(3000);
      const view = handler.flatCamera();
      expect(view.x).toBeCloseTo(120, 3);
      expect(view.y).toBeCloseTo(80, 3);
      expect(view.zoom).toBeCloseTo(6, 6);
      expect(landed).toBe(true);
    });

    it("lets go at once when a hand takes the map", async () => {
      const { handler } = makeHandler();
      let landed = false;
      void handler.glideTo(120, 80, 6).then(() => (landed = true));
      await vi.advanceTimersByTimeAsync(GOTO_INTERVAL_MS * 3);
      handler.onMove({ deltaX: 5, deltaY: 0 } as any);
      const x = handler.offsetX;
      await vi.advanceTimersByTimeAsync(500);
      expect(handler.offsetX).toBe(x);
      expect(landed).toBe(true);
    });

    it("pans toward the target each tick until manual control clears it", () => {
      const { handler, eventBus } = makeHandler();
      const startX = handler.offsetX;

      eventBus.emit(new GoToPositionEvent(500, 500));
      vi.advanceTimersByTime(GOTO_INTERVAL_MS);
      expect(handler.offsetX).not.toBe(startX);
      expect(handler.hasChanged()).toBe(true);

      // Taking manual control stops the pending go-to interval.
      handler.override(10, 20, 1);
      const [x, y] = [handler.offsetX, handler.offsetY];
      vi.advanceTimersByTime(GOTO_INTERVAL_MS * 5);
      expect(handler.offsetX).toBe(x);
      expect(handler.offsetY).toBe(y);
    });
  });
});
