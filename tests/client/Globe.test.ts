import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ENTER_MS,
  GlobeMotion,
  LEAVE_MS,
} from "../../src/client/render/gl/globe/GlobeMotion";
import {
  onBall,
  pickOnBall,
  placeOnSheet,
  type SheetPose,
} from "../../src/client/render/gl/globe/GlobeShape";
import {
  GlobeChangeEvent,
  TransformHandler,
} from "../../src/client/TransformHandler";
import type { GameView } from "../../src/client/view";

const MAP = { w: 4120, h: 2060 };
const VIEW = { w: 1400, h: 800 };
/** Zoom at which the whole flat map fits. */
const FIT = VIEW.w / MAP.w;

describe("the sheet that curls into a ball", () => {
  it("is the flat map while it is flat", () => {
    const zoom = 0.3;
    const pose: SheetPose = {
      k: 0,
      spin: 0,
      tilt: 0,
      scale: (MAP.w * zoom) / (2 * Math.PI),
      x: 0,
      y: 0,
    };
    for (const [u, v] of [
      [0.5, 0.5],
      [0, 0],
      [0.13, 0.86],
      [1, 1],
    ]) {
      const p = placeOnSheet(pose, u, v);
      expect(p.x).toBeCloseTo((u - 0.5) * MAP.w * zoom, 0);
      expect(p.y).toBeCloseTo((v - 0.5) * MAP.h * zoom, 0);
      expect(p.front).toBe(true);
    }
  });

  it("joins its two edges once closed", () => {
    const ball: SheetPose = {
      k: 1,
      spin: 2,
      tilt: 0.3,
      scale: 300,
      x: 5,
      y: 9,
    };
    const west = placeOnSheet(ball, 0.0098, 0.4);
    const east = placeOnSheet(ball, 1 - 0.0098, 0.4);
    expect(west.x).toBeCloseTo(east.x, 6);
    expect(west.y).toBeCloseTo(east.y, 6);
  });

  it("finds back the place under the pointer, whatever its turn", () => {
    for (const [spin, tilt] of [
      [0, 0],
      [1.2, 0.7],
      [-2.9, -1.1],
    ]) {
      const ball: SheetPose = { k: 1, spin, tilt, scale: 340, x: 40, y: -20 };
      let seen = 0;
      for (let u = 0.03; u < 1; u += 0.07) {
        for (let v = 0.1; v < 0.95; v += 0.11) {
          const p = placeOnSheet(ball, u, v);
          if (!p.front) continue;
          seen++;
          const at = pickOnBall(ball, p.x, p.y);
          expect(at?.u).toBeCloseTo(u, 5);
          expect(at?.v).toBeCloseTo(v, 5);
        }
      }
      expect(seen).toBeGreaterThan(20);
      expect(pickOnBall(ball, 400, 300)).toBeNull();
    }
  });
});

describe("the globe's motion", () => {
  const room = { viewW: VIEW.w, viewH: VIEW.h, mapW: MAP.w, mapH: MAP.h };
  const flat = { x: 2060, y: 1030, zoom: FIT * 0.92 };
  const home = { x: 2120, y: 470 };

  function globe(): GlobeMotion {
    const g = new GlobeMotion();
    g.setRoom(room);
    return g;
  }

  it("goes from the flat map to the ball in one go, home in front", () => {
    const g = globe();
    expect(g.pose(0)).toBeNull();
    g.enter(flat, home, 1000);
    const first = g.pose(1000)!;
    expect(first.k).toBe(0);
    expect(first.sheet).toBe(0);
    let was = 0;
    for (let t = 1000; t <= 1000 + ENTER_MS; t += 16) {
      const { k } = g.pose(t)!;
      expect(k).toBeGreaterThanOrEqual(was);
      was = k;
    }
    const whole = g.pose(1000 + ENTER_MS)!;
    expect(whole.k).toBe(1);
    expect(g.phase).toBe("globe");
    const at = g.locate(home.x, home.y, 1000 + ENTER_MS)!;
    expect(at.front).toBe(true);
    expect(Math.hypot(at.x - VIEW.w / 2, at.y - VIEW.h / 2)).toBeLessThan(110);
  });

  it("never jumps, up or down", () => {
    const g = globe();
    g.enter(flat, home, 0);
    const steps = (from: number, to: number) => {
      let last = g.pose(from)!;
      for (let t = from + 8; t < to; t += 8) {
        const p = g.pose(t)!;
        expect(Math.abs(p.k - last.k)).toBeLessThan(0.02);
        expect(Math.abs(p.spin - last.spin)).toBeLessThan(0.1);
        expect(Math.abs(p.tilt - last.tilt)).toBeLessThan(0.05);
        expect(Math.abs(p.scale / last.scale - 1)).toBeLessThan(0.08);
        last = p;
      }
    };
    steps(0, ENTER_MS + 400);
    g.leave({ x: 900, y: 1500, zoom: 1.4 }, ENTER_MS + 400);
    steps(ENTER_MS + 400, ENTER_MS + 400 + LEAVE_MS);
  });

  it("dives onto a place and hands over to the flat map there", () => {
    const g = globe();
    g.enter(flat, home, 0);
    g.pose(ENTER_MS);
    const to = { x: 900, y: 1500, zoom: 1.4 };
    g.leave(to, ENTER_MS);
    const end = ENTER_MS + LEAVE_MS;
    const last = g.pose(end - 1)!;
    expect(last.k).toBeCloseTo(0, 2);
    expect(last.sheet).toBeLessThan(0.05);
    // The place is in the middle of the view, and a tile measures 1.4 pixels.
    const p = placeOnSheet(last, to.x / MAP.w, to.y / MAP.h);
    expect(Math.hypot(p.x, p.y)).toBeLessThan(2);
    const beside = placeOnSheet(last, (to.x + 100) / MAP.w, to.y / MAP.h);
    expect(beside.x - p.x).toBeCloseTo(140, 0);
    expect(g.pose(end)).toBeNull();
    expect(g.active).toBe(false);
  });

  it("turns with the hand, then by itself, never over the poles", () => {
    const g = globe();
    g.enter(flat, home, 0);
    let t = ENTER_MS;
    const start = g.pose(t)!.spin;
    for (let i = 0; i < 30; i++) g.drag(10, 40, (t += 16));
    const thrown = g.pose(t)!;
    expect(thrown.spin).toBeGreaterThan(start + 0.8);
    expect(thrown.tilt).toBeLessThanOrEqual(1.35);
    for (let i = 0; i < 200; i++) g.pose((t += 16));
    const still = g.pose(t)!.spin;
    for (let i = 0; i < 60; i++) g.pose((t += 16));
    expect(g.pose(t)!.spin).toBeCloseTo(still, 2);
    for (let i = 0; i < 800; i++) g.pose((t += 16));
    expect(g.pose(t)!.spin).toBeGreaterThan(still + 0.05);
  });
});

describe("the camera and the globe", () => {
  let now = 0;
  beforeEach(() => {
    now = 5000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => void vi.restoreAllMocks());

  const player = {
    isPlayer: () => true,
    nameLocation: () => ({ x: 2120, y: 470, size: 10 }),
    numTilesOwned: () => 20000,
  };

  function camera(earth = true, bus = new EventBus()): TransformHandler {
    const canvas = document.createElement("div");
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: VIEW.w, height: VIEW.h }) as DOMRect;
    const handler = new TransformHandler(
      {
        width: () => MAP.w,
        height: () => MAP.h,
        myPlayer: () => player,
        isValidCoord: (x: number, y: number) =>
          x >= 0 && y >= 0 && x < MAP.w && y < MAP.h,
        ref: (x: number, y: number) => y * MAP.w + x,
        owner: () => player,
      } as unknown as GameView,
      bus,
      canvas as unknown as HTMLCanvasElement,
    );
    if (earth) handler.enableGlobe();
    return handler;
  }

  const wheel = (delta: number, x = 700, y = 370) => ({ x, y, delta }) as never;

  /** Steps the clock and the frames. */
  function wait(handler: TransformHandler, ms: number): void {
    for (const end = now + ms; now < end; now += 16) handler.globePose();
  }

  it("stops at the whole flat map, and one more notch leaves the ground", () => {
    const handler = camera();
    handler.lookAt(900, 300, 0.33);
    handler.onZoom(wheel(100));
    expect(handler.onGlobe()).toBe(false);
    expect(handler.scale).toBeCloseTo(FIT * 0.92, 5);
    handler.onZoom(wheel(100));
    expect(handler.onGlobe()).toBe(true);
    expect(handler.globePose()!.k).toBe(0);
    wait(handler, ENTER_MS + 50);
    expect(handler.globePose()!.k).toBe(1);
  });

  it("says when it starts to rise, and to dive, once each", () => {
    const bus = new EventBus();
    const said: string[] = [];
    bus.on(GlobeChangeEvent, (e) => said.push(e.to));
    const handler = camera(true, bus);
    handler.lookAt(2060, 1030, FIT * 0.92);
    expect(said).toEqual([]);
    handler.onZoom(wheel(100));
    handler.onZoom(wheel(100));
    wait(handler, ENTER_MS + 50);
    expect(said).toEqual(["globe"]);
    handler.dive(900, 300);
    handler.dive(900, 300);
    wait(handler, LEAVE_MS + 50);
    expect(said).toEqual(["globe", "map"]);
  });

  it("isn't carried up by the last breath of a swipe", () => {
    const handler = camera();
    handler.lookAt(2060, 1030, FIT * 0.92);
    for (let i = 0; i < 9; i++) handler.onZoom(wheel(5));
    expect(handler.onGlobe()).toBe(false);
    now += 1000;
    for (let i = 0; i < 9; i++) handler.onZoom(wheel(5));
    expect(handler.onGlobe()).toBe(false);
    for (let i = 0; i < 9; i++) handler.onZoom(wheel(5));
    expect(handler.onGlobe()).toBe(true);
  });

  it("reads the map under the pointer, and nothing beside the ball", () => {
    const handler = camera();
    handler.lookAt(2060, 1030, FIT * 0.92);
    handler.onZoom(wheel(100));
    wait(handler, ENTER_MS + 50);
    const s = handler.worldToScreenCoordinates({ x: 2200, y: 500 } as never);
    const back = handler.screenToWorldCoordinatesFloat(s.x, s.y);
    expect(back.x).toBeCloseTo(2200, 1);
    expect(back.y).toBeCloseTo(500, 1);
    expect(handler.screenToWorldCoordinates(20, 20).x).toBe(-1);
  });

  it("puts the far side off screen, on the side to turn to", () => {
    const handler = camera();
    handler.lookAt(2060, 1030, FIT * 0.92);
    handler.onZoom(wheel(100));
    wait(handler, ENTER_MS + 50);
    const at = (x: number) =>
      handler.worldToScreenCoordinates({ x, y: 700 } as never);
    // Home (x 2120) is in front; both of these are behind the edge.
    const quarter = MAP.w / 4;
    expect(at(2120 + quarter * 1.5).x).toBeGreaterThan(VIEW.w * 10);
    expect(at(2120 - quarter * 1.5).x).toBeLessThan(-VIEW.w * 10);
    // Right behind, straight away from us: off screen all the same.
    const behind = at((2120 + quarter * 2) % MAP.w);
    expect(Math.hypot(behind.x, behind.y)).toBeGreaterThan(VIEW.w * 10);
  });

  it("dives onto the country clicked, and the flat map is there", () => {
    const handler = camera();
    handler.lookAt(2060, 1030, FIT * 0.92);
    handler.onZoom(wheel(100));
    wait(handler, ENTER_MS + 50);
    const s = handler.worldToScreenCoordinates({ x: 2160, y: 500 } as never);
    handler.diveOnClick(s.x, s.y);
    wait(handler, LEAVE_MS + 50);
    expect(handler.onGlobe()).toBe(false);
    const middle = handler.screenToWorldCoordinatesFloat(
      VIEW.w / 2,
      VIEW.h / 2,
    );
    expect(middle.x).toBeCloseTo(2120, 3);
    expect(middle.y).toBeCloseTo(470, 3);
    expect(handler.scale).toBeGreaterThan(1);
  });

  it("rises on demand from wherever the flat map stands, once", () => {
    const handler = camera();
    handler.lookAt(900, 300, 3);
    expect(handler.hasGlobe()).toBe(true);
    handler.riseToGlobe();
    wait(handler, ENTER_MS + 50);
    handler.riseToGlobe();
    expect(handler.globePose()!.k).toBe(1);
    expect(handler.flatCamera()).toMatchObject({ x: 900, y: 300, zoom: 3 });
  });

  it("comes down under the wheel", () => {
    const handler = camera();
    handler.lookAt(2060, 1030, FIT * 0.92);
    handler.onZoom(wheel(100));
    wait(handler, ENTER_MS + 50);
    const under = handler.screenToWorldCoordinatesFloat(760, 300);
    handler.onZoom(wheel(-100, 760, 300));
    wait(handler, LEAVE_MS + 50);
    const middle = handler.screenToWorldCoordinatesFloat(
      VIEW.w / 2,
      VIEW.h / 2,
    );
    expect(middle.x).toBeCloseTo(under.x, 3);
    expect(middle.y).toBeCloseTo(under.y, 3);
  });

  it("stays flat on maps that aren't the Earth", () => {
    const handler = camera(false);
    handler.lookAt(2060, 1030, 0.2);
    for (let i = 0; i < 40; i++) handler.onZoom(wheel(100));
    expect(handler.onGlobe()).toBe(false);
    expect(handler.scale).toBeCloseTo(0.2, 5);
    handler.riseToGlobe();
    expect(handler.hasGlobe()).toBe(false);
    expect(handler.onGlobe()).toBe(false);
  });
});

it("onBall points at the viewer from the middle of the map", () => {
  expect(onBall(0, 0)).toEqual([0, 0, 1]);
});
