import { Controller } from "../Controller";
import { playCue } from "../sound/CuePlayer";
import type { Ear } from "../sound/Ear";

/** A flash that has just been drawn: where, in tiles, and how strong, 0–1. */
export interface Flash {
  x: number;
  y: number;
  power: number;
}

export interface Lightning {
  /** Returns what stops it. */
  onLightning(listener: (flash: Flash) => void): () => void;
}

/** Tiles a flash lights up, and the level it keeps as long as it shows. */
const LIGHTS = 40;
const LEAST = 0.3;
/** Thunder follows its flash, later from the edge of the screen than from the
 *  middle: seconds. Any longer and nobody ties the two together. */
const SOON = 0.1;
const LATE = 0.8;
/** How much the distance dulls it there. */
const DULLED = 0.5;
/** One roll at a time: a flash within this many milliseconds of the last one
 *  heard stays a flash. */
const ROLLS_MS = 3500;

/** The thunder behind each flash of lightning that is seen. */
export class ThunderController implements Controller {
  private stop: (() => void) | null = null;
  private last = -Infinity;
  private coming: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly sky: Lightning,
    private readonly ear: Ear,
  ) {}

  init(): void {
    this.stop = this.sky.onLightning(this.onFlash);
  }

  dispose(): void {
    this.stop?.();
    this.stop = null;
    if (this.coming !== null) clearTimeout(this.coming);
    this.coming = null;
  }

  private onFlash = ({ x, y, power }: Flash): void => {
    const now = performance.now();
    if (now - this.last < ROLLS_MS) return;
    const heard = this.ear.atPoint(x, y, { size: LIGHTS, least: LEAST });
    if (heard === null) return;
    this.last = now;
    const { left, top, right, bottom } = this.ear.view();
    const across = Math.abs(((x - left) / Math.max(1, right - left)) * 2 - 1);
    const down = Math.abs(((y - top) / Math.max(1, bottom - top)) * 2 - 1);
    const off = Math.min(1, Math.max(across, down));
    const gain = heard.gain * (0.5 + 0.5 * power);
    this.coming = setTimeout(
      () => {
        this.coming = null;
        playCue("world/thunder", {
          gain,
          pan: heard.pan,
          far: off * DULLED,
        });
      },
      1000 * (SOON + (LATE - SOON) * off),
    );
  };
}
