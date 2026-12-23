import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MapRenderer } from "../../src/client/render/gl/MapRenderer";
import type { RenderSettings } from "../../src/client/render/gl/RenderSettings";
import type { RendererConfig } from "../../src/client/render/types";

const stub = vi.hoisted(() => ({
  constructed: 0,
  disposeArgs: [] as Array<{ releaseContext?: boolean } | undefined>,
  failConstruct: false,
  failLayers: false,
  seeAll: [] as boolean[],
  told: [] as string[],
  memory: { bytes: 0, peakBytes: 0, reset: () => {} },
}));

vi.mock("../../src/client/render/gl/Renderer", () => ({
  GPURenderer: class {
    constructor() {
      if (stub.failConstruct) throw new Error("software context");
      stub.constructed++;
    }
    gpu = { renderer: "Test GPU", maxTextureSize: 8192, memory: stub.memory };
    dispose(opts?: { releaseContext?: boolean }) {
      stub.disposeArgs.push(opts);
    }
    resize() {}
    setMapLayers() {
      if (stub.failLayers) throw new Error("layer program link failed");
    }
    setLayerVisible() {}
    setLayerAlpha() {}
    setLayerDestroyedMask() {}
    flushTileDrip() {}
    setPolarClimate() {}
    setWonders() {}
    setInfluences() {}
    setMemorials() {}
    setRavages() {}
    onLightning() {}
    setSeeAll(on: boolean) {
      stub.seeAll.push(on);
    }
    onceDrawn(then: (canvas: HTMLCanvasElement) => void) {
      const drawn = document.createElement("canvas");
      drawn.width = 1000;
      drawn.height = 500;
      then(drawn);
    }
    setArmyTint() {}
    setLights() {}
    setEffects() {}
    setFrontHover() {}
    setAltView(on: boolean) {
      stub.told.push(`alt ${on}`);
    }
    setHighlightOwner(id: number) {
      stub.told.push(`owner ${id}`);
    }
    setZones(layer: string, zones: unknown[]) {
      stub.told.push(`${layer} ${zones.length}`);
    }
  },
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function makeRenderer(): { view: MapRenderer; canvas: HTMLCanvasElement } {
  const canvas = document.createElement("canvas");
  const view = new MapRenderer(
    canvas,
    { players: [] } as unknown as RendererConfig,
    () => new Uint8Array(0),
    new Float32Array(0),
    {} as Config,
    {} as RenderSettings,
  );
  return { view, canvas };
}

describe("MapRenderer context loss", () => {
  beforeEach(() => {
    stub.constructed = 0;
    stub.disposeArgs = [];
    stub.failConstruct = false;
    stub.failLayers = false;
    stub.seeAll = [];
    stub.told = [];
    stub.memory.bytes = 0;
    stub.memory.peakBytes = 0;
  });

  // A GPU-process crash is a recoverable loss, but only while the page leaves
  // recovery to the browser: disposing the context with
  // WEBGL_lose_context.loseContext() re-loses it manually, Chromium then never
  // fires webglcontextrestored, and the map stays blank for the rest of the
  // session behind a HUD that keeps updating.
  it("keeps the context when disposing because the context was lost", () => {
    const { view, canvas } = makeRenderer();
    const lost = new Event("webglcontextlost", { cancelable: true });

    canvas.dispatchEvent(lost);

    expect(lost.defaultPrevented).toBe(true);
    expect(stub.disposeArgs).toEqual([{ releaseContext: false }]);
    view.dispose();
  });

  it("releases the context on ordinary teardown", () => {
    const { view } = makeRenderer();

    view.dispose();

    // No argument — dispose() releases the context by default, so repeated
    // game starts don't overflow the browser's context limit.
    expect(stub.disposeArgs).toEqual([undefined]);
  });

  it("delegates flushTileDrip to the underlying renderer", () => {
    const { view } = makeRenderer();
    const spy = vi.spyOn(view["renderer"]!, "flushTileDrip");
    view.flushTileDrip();
    expect(spy).toHaveBeenCalledOnce();
    view.dispose();
  });

  it("rebuilds the renderer and re-uploads state on restore", () => {
    const { view, canvas } = makeRenderer();
    const reupload = vi.fn();
    view.onContextRestored = reupload;

    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    canvas.dispatchEvent(new Event("webglcontextrestored"));

    expect(stub.constructed).toBe(2);
    expect(reupload).toHaveBeenCalledOnce();
    view.dispose();
  });

  it("keeps what the solo test panel shows, and takes no picture of a lost map", async () => {
    const { view, canvas } = makeRenderer();
    view.setSeeAll(true);
    const picture = await view.takePicture(640);
    expect([picture?.width, picture?.height]).toEqual([640, 320]);
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    expect(await view.takePicture(640)).toBeNull();
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(stub.seeAll).toEqual([false, true, true]);
    view.dispose();
  });

  it("gives the new renderer what stays on: the view, the circles, the country pointed at", () => {
    const { view, canvas } = makeRenderer();
    view.setAltView(true);
    view.setHighlightOwner(3);
    view.setHighlightOwner(7);
    view.setZones("aim", [{} as never]);
    view.setZones("eyes", []);
    stub.told = [];
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    // Told while there is no renderer: kept for the next one.
    view.setAltView(false);
    expect(stub.told).toEqual([]);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(stub.told).toEqual(["alt false", "owner 7", "aim 1", "eyes 0"]);
    view.dispose();
  });

  it("survives a restore that cannot get an accelerated context back", () => {
    const { view, canvas } = makeRenderer();
    const reupload = vi.fn();
    view.onContextRestored = reupload;

    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    stub.failConstruct = true;

    expect(() =>
      canvas.dispatchEvent(new Event("webglcontextrestored")),
    ).not.toThrow();
    expect(reupload).not.toHaveBeenCalled();
    view.dispose();
  });

  it("reports each loss and its restore with the memory the renderer held", () => {
    const { view, canvas } = makeRenderer();
    const events = vi.fn();
    view.onContextEvent = events;
    stub.memory.bytes = 300;
    stub.memory.peakBytes = 400;

    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));

    expect(events.mock.calls.map(([e]) => [e.kind, e.lossCount])).toEqual([
      ["lost", 1],
      ["restored", 1],
      ["lost", 2],
    ]);
    expect(events.mock.calls[0][0]).toMatchObject({
      gpuBytes: 300,
      gpuPeakBytes: 400,
    });
    expect(view.contextLossCount).toBe(2);
    // The lost renderer is gone, but the GPU it ran on is still known.
    expect(view.gpu?.renderer).toBe("Test GPU");
    view.dispose();
  });

  it("draws the map again when asked to, and tells the monitor nothing", () => {
    vi.useFakeTimers();
    const { view, canvas } = makeRenderer();
    const fire = (type: string) => () =>
      canvas.dispatchEvent(new Event(type, { cancelable: true }));
    const context = {
      loseContext: vi.fn(fire("webglcontextlost")),
      restoreContext: vi.fn(fire("webglcontextrestored")),
    };
    canvas.getContext = (() => ({
      getExtension: () => context,
    })) as unknown as typeof canvas.getContext;
    const events = vi.fn();
    const reupload = vi.fn();
    view.onContextEvent = events;
    view.onContextRestored = reupload;

    expect(view.refresh()).toBe(true);
    // Asked again before it is back: once is enough.
    expect(view.refresh()).toBe(false);
    vi.runAllTimers();
    vi.useRealTimers();

    expect(context.loseContext).toHaveBeenCalledOnce();
    expect(context.restoreContext).toHaveBeenCalledOnce();
    expect(stub.constructed).toBe(2);
    expect(reupload).toHaveBeenCalledOnce();
    expect(events).not.toHaveBeenCalled();
    expect(view.contextLossCount).toBe(0);

    // A real loss later is still one.
    fire("webglcontextlost")();
    expect(view.contextLossCount).toBe(1);
    view.dispose();
  });

  it("can't draw the map again where the browser won't let go of it", () => {
    const { view } = makeRenderer();
    expect(view.refresh()).toBe(false);
    expect(stub.constructed).toBe(1);
    view.dispose();
  });

  it("reports a failed restore with its error", () => {
    const { view, canvas } = makeRenderer();
    const events = vi.fn();
    view.onContextEvent = events;

    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    stub.failConstruct = true;
    canvas.dispatchEvent(new Event("webglcontextrestored"));

    expect(events).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: "restore_failed",
        lossCount: 1,
        error: expect.any(Error),
      }),
    );
    view.dispose();
  });

  it("keeps restoring when a context listener throws", () => {
    const { view, canvas } = makeRenderer();
    const reupload = vi.fn();
    view.onContextRestored = reupload;
    view.onContextEvent = () => {
      throw new Error("listener");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});

    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    canvas.dispatchEvent(new Event("webglcontextrestored"));

    expect(reupload).toHaveBeenCalledOnce();
    view.dispose();
  });

  it("counts a restore whose map layers fail as failed, and still re-uploads", () => {
    const { view, canvas } = makeRenderer();
    view.setMapLayers(
      [{ id: "layer" }] as never,
      new Map([["layer", {} as ImageBitmap]]),
    );
    const reupload = vi.fn();
    const events = vi.fn();
    view.onContextRestored = reupload;
    view.onContextEvent = events;
    vi.spyOn(console, "error").mockImplementation(() => {});

    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    stub.failLayers = true;
    canvas.dispatchEvent(new Event("webglcontextrestored"));

    expect(reupload).toHaveBeenCalledOnce();
    expect(events).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "restore_failed", lossCount: 1 }),
    );
    view.dispose();
  });
});
