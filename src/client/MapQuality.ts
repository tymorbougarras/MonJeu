/**
 * How finely the map is drawn. The player picks a quality or leaves it to the
 * game, which then follows how fluid it is on this PC (AutoQuality.ts).
 */

import { AutoQuality } from "./AutoQuality";
import type { MapDrawQuality, MapRenderer } from "./render/gl/MapRenderer";

export type MapQuality = "high" | "medium" | "low";
export type MapQualityChoice = "auto" | MapQuality;

/** Best first: AutoQuality's level is the place in this list. */
export const MAP_QUALITIES: readonly MapQuality[] = ["high", "medium", "low"];

const DRAWN: Record<MapQuality, MapDrawQuality> = {
  high: { scale: 1, lights: true, effects: "full" },
  medium: { scale: 0.75, lights: true, effects: "light" },
  low: { scale: 0.55, lights: false, effects: "least" },
};

const CHOICE_KEY = "sovnation:map-quality";
/** The last quality the game picked by itself, where the next one starts. */
const AUTO_KEY = "sovnation:map-quality-auto";
const CHANGED_EVENT = "sovnation:map-quality-changed";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage off or full: the choice lasts as long as the page.
  }
}

function isMapQuality(value: string | null): value is MapQuality {
  return (MAP_QUALITIES as readonly (string | null)[]).includes(value);
}

export function mapQualityChoice(): MapQualityChoice {
  const value = read(CHOICE_KEY);
  return isMapQuality(value) ? value : "auto";
}

export function setMapQualityChoice(choice: MapQualityChoice): void {
  write(CHOICE_KEY, choice);
  // Asked for again: start over from the best.
  if (choice === "auto") write(AUTO_KEY, MAP_QUALITIES[0]);
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: choice }));
}

/** Whether the map is drawn, or will be, without day and night. */
export function mapWithoutLights(): boolean {
  const choice = mapQualityChoice();
  const quality = choice === "auto" ? read(AUTO_KEY) : choice;
  return isMapQuality(quality) && !DRAWN[quality].lights;
}

/** Tells when the player chooses another quality. Returns what stops it. */
export function onMapQualityChoice(changed: () => void): () => void {
  window.addEventListener(CHANGED_EVENT, changed);
  return () => window.removeEventListener(CHANGED_EVENT, changed);
}

/** Keeps one game's map at the quality chosen. */
export class MapQualityControl {
  private auto: AutoQuality | null = null;
  private quality: MapQuality = MAP_QUALITIES[0];

  constructor(private readonly view: Pick<MapRenderer, "setQuality">) {
    this.choose(mapQualityChoice());
    window.addEventListener(CHANGED_EVENT, this.onChanged);
  }

  /** The quality on screen. */
  get current(): MapQuality {
    return this.quality;
  }

  /** Whether the game can still lighten the map by itself. */
  canLighten(nowMs: number): boolean {
    return this.auto?.canDrop(nowMs) === true;
  }

  /** To call at each frame, just before it is drawn. */
  frame(nowMs: number): void {
    if (this.auto?.frame(nowMs) !== true) return;
    this.show(MAP_QUALITIES[this.auto.level]);
    write(AUTO_KEY, this.quality);
  }

  stop(): void {
    window.removeEventListener(CHANGED_EVENT, this.onChanged);
  }

  private readonly onChanged = (e: Event): void => {
    this.choose((e as CustomEvent<MapQualityChoice>).detail);
  };

  private choose(choice: MapQualityChoice): void {
    if (choice !== "auto") {
      this.auto = null;
      this.show(choice);
      return;
    }
    const last = read(AUTO_KEY);
    const start = isMapQuality(last) ? last : MAP_QUALITIES[0];
    this.auto = new AutoQuality(
      MAP_QUALITIES.indexOf(start),
      MAP_QUALITIES.length - 1,
      performance.now(),
    );
    this.show(start);
  }

  private show(quality: MapQuality): void {
    this.quality = quality;
    this.view.setQuality(DRAWN[quality]);
  }
}
