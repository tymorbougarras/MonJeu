import { beforeEach, describe, expect, it, vi } from "vitest";
import { GpuClock } from "../../../src/client/render/gl/utils/GpuClock";

let ready: boolean;
let disjoint: boolean;
let ns: number;
let gl: WebGL2RenderingContext;

function context(ext: object | null) {
  return {
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    getExtension: () => ext,
    createQuery: vi.fn(() => ({})),
    deleteQuery: vi.fn(),
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    getQueryParameter: (_: unknown, what: number) => (what === 1 ? ready : ns),
    getParameter: () => disjoint,
  } as unknown as WebGL2RenderingContext;
}

function frames(clock: GpuClock, count: number) {
  for (let i = 0; i < count; i++) {
    clock.begin();
    clock.end();
  }
}

describe("GpuClock", () => {
  beforeEach(() => {
    ready = true;
    disjoint = false;
    ns = 5_000_000;
    gl = context({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 });
  });

  it("times nothing until someone reads it", () => {
    const clock = new GpuClock(gl);
    frames(clock, 50);
    expect(gl.beginQuery).not.toHaveBeenCalled();
    expect(clock.read()).toBeNull();
    frames(clock, 20);
    expect(clock.read()).toBe(5);
  });

  it("stops some time after the last reading", () => {
    const clock = new GpuClock(gl);
    clock.read();
    frames(clock, 2000);
    const asked = vi.mocked(gl.beginQuery).mock.calls.length;
    frames(clock, 200);
    expect(gl.beginQuery).toHaveBeenCalledTimes(asked);
    // What it knew is old by now.
    expect(clock.read()).toBeNull();
  });

  it("waits for an answer before the next question", () => {
    ready = false;
    const clock = new GpuClock(gl);
    clock.read();
    frames(clock, 100);
    expect(gl.beginQuery).toHaveBeenCalledTimes(1);
    expect(gl.endQuery).toHaveBeenCalledTimes(1);
    expect(clock.read()).toBeNull();
  });

  it("leaves out a measure the card disturbed, or gave as nothing", () => {
    disjoint = true;
    const clock = new GpuClock(gl);
    clock.read();
    frames(clock, 100);
    expect(clock.read()).toBeNull();
    disjoint = false;
    ns = 0;
    frames(clock, 100);
    expect(clock.read()).toBeNull();
  });

  it("does nothing where the browser doesn't tell", () => {
    gl = context(null);
    const clock = new GpuClock(gl);
    clock.read();
    frames(clock, 100);
    expect(gl.createQuery).not.toHaveBeenCalled();
    expect(clock.read()).toBeNull();
  });
});
