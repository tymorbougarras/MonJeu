import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TickMetricsEvent } from "../../src/client/InputHandler";
import {
  PC_TEST_MEASURE_MS,
  PC_TEST_WARMUP_MS,
  PcTest,
  pcTestView,
} from "../../src/client/sovnation/PcTest";
import type { SovPcTest } from "../../src/client/sovnation/PcTestPanel";
import {
  graphicsCardName,
  PcTestMeter,
  pcVerdict,
} from "../../src/client/sovnation/PcTestResult";
import { PauseGameIntentEvent } from "../../src/client/Transport";

vi.mock("../../src/client/Utils", async (original) => ({
  ...(await original<object>()),
  translateText: (key: string) => key,
  exitGame: vi.fn(),
}));

describe("pcVerdict", () => {
  it.each([
    [60, 1, "smooth"],
    [50, 0.9, "smooth"],
    [60, 0.89, "fair"],
    [30, 1, "fair"],
    [27, 1, "weak"],
    [60, 0.6, "weak"],
  ])("%i fps at %f of the speed is %s", (fps, speed, verdict) => {
    expect(pcVerdict({ fps, speed })).toBe(verdict);
  });
});

describe("PcTestMeter", () => {
  it("reads the rate, the slow frames and the game's speed", () => {
    const meter = new PcTestMeter(100);
    meter.tick();
    let now = 0;
    for (let i = 0; i <= 1000; i++) {
      meter.frame(now);
      if (i % 6 === 5) meter.tick();
      now += i % 10 === 0 ? 40 : 15;
    }
    const { fps, lowFps, speed } = meter.read();
    expect(fps).toBe(57);
    expect(lowFps).toBe(25);
    expect(speed).toBeCloseTo(0.95, 2);
  });

  it("reads nothing out of nothing", () => {
    expect(new PcTestMeter(100).read()).toEqual({
      fps: 0,
      lowFps: 0,
      speed: 0,
    });
  });
});

it("graphicsCardName drops what the browser adds", () => {
  const names = [
    "ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)",
    "ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1050/PCIe/SSE2, OpenGL 4.5.0)",
    "Mali-G78",
  ].map(graphicsCardName);
  expect(names).toEqual([
    "Intel(R) UHD Graphics 620",
    "Apple M1",
    "NVIDIA GeForce GTX 1050/PCIe/SSE2",
    "Mali-G78",
  ]);
});

describe("PcTest", () => {
  const eventBus = new EventBus();
  const pauses: boolean[] = [];
  const lookAt = vi.fn();
  let test: PcTest;
  let now = 0;
  const panel = () => document.querySelector("sov-pc-test") as SovPcTest;

  beforeEach(() => {
    now = 0;
    pauses.length = 0;
    eventBus.on(PauseGameIntentEvent, (e) => pauses.push(e.paused));
    test = new PcTest({
      eventBus,
      camera: { lookAt },
      quality: () => "medium",
      renderer: () => "Mali-G78",
    });
    test.start();
  });
  afterEach(() => {
    test.stop();
    expect(panel()).toBeNull();
  });

  /** Sixty frames and ten ticks a second. */
  const play = (ms: number) => {
    for (const end = now + ms; now < end; now += 100) {
      for (let i = 0; i < 6; i++) test.frame(now + (i * 100) / 6);
      eventBus.emit(new TickMetricsEvent(20));
    }
  };

  it("waits for the game, plays it for a minute and says what it saw", async () => {
    test.frame(0);
    expect(lookAt).not.toHaveBeenCalled();
    eventBus.emit(new TickMetricsEvent(20));
    expect(pauses).toEqual([false]);

    play(PC_TEST_WARMUP_MS + PC_TEST_MEASURE_MS - 1000);
    expect(panel().result).toBeNull();
    expect(panel().secondsLeft).toBeLessThanOrEqual(2);
    play(1500);
    expect(pauses).toEqual([false, true]);
    expect(panel().result).toMatchObject({
      fps: 60,
      quality: "medium",
      graphicsCard: "Mali-G78",
    });
    expect(panel().result!.speed).toBeGreaterThan(0.98);
    await panel().updateComplete;
    expect(panel().querySelector("[data-verdict=smooth]")).not.toBeNull();
  });

  it("starts over when the tab was hidden", () => {
    eventBus.emit(new TickMetricsEvent(20));
    play(PC_TEST_WARMUP_MS + PC_TEST_MEASURE_MS - 5000);
    document.dispatchEvent(new Event("visibilitychange"));
    play(10_000);
    expect(panel().result).toBeNull();
    expect(panel().secondsLeft).toBeGreaterThan(45);
  });
});

it("keeps the camera over the map, at zooms a player uses", () => {
  for (let ms = 0; ms <= PC_TEST_WARMUP_MS + PC_TEST_MEASURE_MS; ms += 250) {
    const { x, y, scale } = pcTestView(ms);
    expect(x > 1500 && x < 2700 && y > 300 && y < 900).toBe(true);
    expect(scale >= 1 && scale <= 5).toBe(true);
  }
});
