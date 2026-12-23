/**
 * ArmyTint — SovNation living army, client side: what is drawn of the armies.
 * Where they are and what they do is in ArmyPlaces; this adds what is mine,
 * the light on my army after G or H, and the dust where troops land.
 */
import { ArmyPlaces } from "./ArmyPlaces";

export class ArmyTintState {
  readonly places: ArmyPlaces;
  /** My smallID (0: none). */
  mine = 0;
  /** My army lights up (eased in and out, see focus()). */
  private focusOn = false;
  private focusFrom = 0;
  private focusAt = 0;
  private impacts: Impact[] = [];

  constructor(mapW: number, mapH: number, cell: number) {
    this.places = new ArmyPlaces(mapW, mapH, cell);
  }

  /** Troops landed at (x, y), in tiles: a ring of dust runs out from there. */
  addImpact(x: number, y: number, troops: number, nowMs: number): void {
    this.impacts.push({
      x,
      y,
      at: nowMs,
      reach: 6 + 3 * Math.log10(1 + troops),
    });
    if (this.impacts.length > IMPACT_MAX) this.impacts.shift();
  }

  /** The rings running now: x, y, radius (tiles) and strength each. */
  rings(nowMs: number, tilesAtLeast: number): number[] {
    this.impacts = this.impacts.filter((i) => nowMs - i.at < IMPACT_MS);
    const out: number[] = [];
    for (const i of this.impacts) {
      const t = (nowMs - i.at) / IMPACT_MS;
      const e = 1 - (1 - t) * (1 - t);
      out.push(i.x, i.y, Math.max(i.reach, tilesAtLeast) * e, 1 - t);
    }
    return out;
  }

  /** G held down (or let go): my army lights up, eased over 160 ms. */
  setFocus(mine: number, on: boolean, nowMs: number): void {
    this.mine = mine;
    if (on === this.focusOn) return;
    this.focusFrom = this.focus(nowMs);
    this.focusOn = on;
    this.focusAt = nowMs;
  }

  /** How lit (0..1) my army is now. */
  focus(nowMs: number): number {
    const t = Math.min(1, Math.max(0, (nowMs - this.focusAt) / 160));
    const e = t * t * (3 - 2 * t);
    const to = this.focusOn ? 1 : 0;
    return this.focusFrom + (to - this.focusFrom) * e;
  }
}

interface Impact {
  x: number;
  y: number;
  at: number;
  /** How far its ring runs, in tiles. */
  reach: number;
}

/** A landing's ring of dust: how long it runs (ms), and how many at once. */
const IMPACT_MS = 650;
export const IMPACT_MAX = 4;
