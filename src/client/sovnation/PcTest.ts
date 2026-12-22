/**
 * "Test my PC" on the homepage: a real late game (a save of a solo game at
 * its fiftieth minute, some eighty nations and thousands of units about) runs
 * for a minute under a moving camera, and the player reads whether their PC
 * is up to it. Nothing of it is kept but the map quality the game settles on.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import type { EventBus } from "@sovnation/shared/EventBus";
import { unzipped } from "@sovnation/shared/FetchGameMapLoader";
import { TickMetricsEvent } from "../InputHandler";
import type { MapQuality } from "../MapQuality";
import type { TransformHandler } from "../TransformHandler";
import { PauseGameIntentEvent } from "../Transport";
import { SovPcTest } from "./PcTestPanel";
import {
  graphicsCardName,
  type PcTestResult,
  PcTestMeter,
} from "./PcTestResult";

const LATE_GAME = "pc-test/late-game.snap.gz";
/** Every solo game plays ten ticks a second. */
const TICK_MS = 100;

/** Left out of the figures: the map quality needs this long to settle. */
export const PC_TEST_WARMUP_MS = 30_000;
export const PC_TEST_MEASURE_MS = 30_000;
const LENGTH_MS = PC_TEST_WARMUP_MS + PC_TEST_MEASURE_MS;

/** The late game to test with, ready for the engine. */
export async function loadPcTestGame(): Promise<Uint8Array> {
  const response = await fetch(assetUrl(LATE_GAME));
  if (!response.ok) throw new Error(`late game: HTTP ${response.status}`);
  return unzipped(new Uint8Array(await response.arrayBuffer()));
}

/**
 * Where the camera is after this long: what a player does, over the busiest
 * part of the map. Tiles, and screen pixels per tile.
 */
export function pcTestView(elapsedMs: number): {
  x: number;
  y: number;
  scale: number;
} {
  const turn = (elapsedMs / 15_000) * 2 * Math.PI;
  return {
    x: 2150 + 260 * Math.cos(turn),
    y: 600 + 110 * Math.sin(turn),
    // From a few countries across to Europe and the Mediterranean.
    scale: 2.6 + 1.4 * Math.sin(turn / 2),
  };
}

interface PcTestGame {
  eventBus: EventBus;
  camera: Pick<TransformHandler, "lookAt">;
  quality: () => MapQuality;
  renderer: () => string;
}

/** One run over the game that has just been loaded. */
export class PcTest {
  private readonly panel = new SovPcTest();
  private startedAt: number | null = null;
  private meter = new PcTestMeter(TICK_MS);
  private running = false;
  private done = false;

  constructor(private readonly game: PcTestGame) {}

  start(): void {
    this.game.eventBus.on(TickMetricsEvent, this.onTick);
    document.addEventListener("visibilitychange", this.onVisibility);
    document.body.appendChild(this.panel);
  }

  stop(): void {
    this.game.eventBus.off(TickMetricsEvent, this.onTick);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.panel.remove();
  }

  /** To call at each frame drawn. */
  frame(nowMs: number): void {
    if (!this.running || this.done) return;
    this.startedAt ??= nowMs;
    const elapsed = nowMs - this.startedAt;
    const view = pcTestView(elapsed);
    this.game.camera.lookAt(view.x, view.y, view.scale);
    this.panel.secondsLeft = Math.max(
      0,
      Math.ceil((LENGTH_MS - elapsed) / 1000),
    );
    if (elapsed >= PC_TEST_WARMUP_MS) this.meter.frame(nowMs);
    if (elapsed >= LENGTH_MS) this.finish();
  }

  private readonly onTick = (): void => {
    if (this.running) {
      this.meter.tick();
      return;
    }
    // A resumed game opens paused: its first tick says that it is loaded.
    this.running = true;
    this.game.eventBus.emit(new PauseGameIntentEvent(false));
  };

  /** A hidden tab is slowed down by the browser: back to the beginning. */
  private readonly onVisibility = (): void => {
    if (this.done) return;
    this.startedAt = null;
    this.meter = new PcTestMeter(TICK_MS);
  };

  private finish(): void {
    this.done = true;
    this.game.eventBus.emit(new PauseGameIntentEvent(true));
    const ratio = window.devicePixelRatio;
    const pixels = (length: number) => Math.round(length * ratio);
    this.panel.result = {
      ...this.meter.read(),
      quality: this.game.quality(),
      graphicsCard: graphicsCardName(this.game.renderer()),
      processors: navigator.hardwareConcurrency,
      screen: `${pixels(window.innerWidth)} × ${pixels(window.innerHeight)}`,
    } satisfies PcTestResult;
  }
}
