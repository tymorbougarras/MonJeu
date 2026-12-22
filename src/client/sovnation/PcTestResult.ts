/**
 * What "Test my PC" (PcTest.ts) measured, and what to make of it.
 */

import type { MapQuality } from "../MapQuality";

export interface PcTestResult {
  /** Frames per second, on average and in the slowest twentieth. */
  readonly fps: number;
  readonly lowFps: number;
  /** The game's speed against what it should be: 1 when it keeps up. */
  readonly speed: number;
  /** What the map was drawn with, the game's own pick unless forced. */
  readonly quality: MapQuality;
  readonly graphicsCard: string;
  readonly processors: number;
  readonly screen: string;
}

export type PcVerdict = "smooth" | "fair" | "weak";

const SMOOTH = { fps: 50, speed: 0.9 };
/** 30 frames per second is what the game aims for late on a weak PC. */
const FAIR = { fps: 28, speed: 0.8 };

export function pcVerdict(
  result: Pick<PcTestResult, "fps" | "speed">,
): PcVerdict {
  const reaches = (least: typeof SMOOTH) =>
    result.fps >= least.fps && result.speed >= least.speed;
  if (reaches(SMOOTH)) return "smooth";
  return reaches(FAIR) ? "fair" : "weak";
}

/** Counts frames and engine ticks over the measured part of the test. */
export class PcTestMeter {
  private readonly gaps: number[] = [];
  private firstFrame: number | null = null;
  private lastFrame = 0;
  private ticks = 0;

  constructor(private readonly tickMs: number) {}

  frame(nowMs: number): void {
    if (this.firstFrame === null) this.firstFrame = nowMs;
    else this.gaps.push(nowMs - this.lastFrame);
    this.lastFrame = nowMs;
  }

  tick(): void {
    if (this.firstFrame !== null) this.ticks++;
  }

  read(): Pick<PcTestResult, "fps" | "lowFps" | "speed"> {
    const elapsed = this.lastFrame - (this.firstFrame ?? 0);
    if (this.gaps.length === 0 || elapsed <= 0) {
      return { fps: 0, lowFps: 0, speed: 0 };
    }
    const sorted = [...this.gaps].sort((a, b) => a - b);
    const slow = sorted[Math.floor(sorted.length * 0.95)];
    return {
      fps: Math.round((this.gaps.length * 1000) / elapsed),
      lowFps: Math.round(1000 / slow),
      speed: Math.min(1, (this.ticks * this.tickMs) / elapsed),
    };
  }
}

/**
 * The graphics card's name without what the browser wraps it in:
 * "ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0
 * ps_5_0, D3D11)" is "Intel(R) UHD Graphics 620".
 */
export function graphicsCardName(renderer: string): string {
  const inner = /^ANGLE \((.*)\)$/.exec(renderer)?.[1];
  if (inner === undefined) return renderer;
  const [vendor, card] = inner.split(/, (?=.)/);
  return (card ?? vendor)
    .replace(/^ANGLE Metal Renderer: /, "")
    .replace(/ \(0x[0-9a-f]+\)/i, "")
    .replace(/ (Direct3D|OpenGL|Vulkan).*$/, "")
    .trim();
}
