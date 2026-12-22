/**
 * GlobePowers — which countries have their name written on the globe, where
 * and how large: the greatest ones, and always the player's, never one over
 * another. They fade in and out and glide with their country. No WebGL.
 */

import type { NameEntry, PlayerState, PlayerStatic } from "../../types";
import { sheetAngles } from "./GlobeShape";

/** Rows of the texture their names are written in. */
export const MOST_POWERS = 16;
/** Tiles under which a country is not a power (the player's always is). */
const LEAST_TILES = 1500;
/** Height of the letters, radians on the ball: from its tiles, within. */
const LETTERS = { byRoot: 0.00026, least: 0.04, most: 0.1 };
/** Seconds to appear or to go, and to glide to a new place. */
const FADE_S = 0.7;
const GLIDE_S = 0.8;

export interface Power {
  readonly smallID: number;
  readonly mine: boolean;
  name: string;
  /** Row of the texture it is written in. */
  readonly row: number;
  /** Where on the ball, radians. */
  lon: number;
  lat: number;
  /** Half its height, radians. */
  half: number;
  shown: number;
  /** Where it goes, or that it goes away. */
  toLon: number;
  toLat: number;
  toHalf: number;
  leaving: boolean;
}

export interface PowerSource {
  names: ReadonlyMap<string, NameEntry>;
  players: ReadonlyMap<number, PlayerState>;
  statics: ReadonlyMap<string, PlayerStatic>;
  mine: number;
}

/** Radians between two places of the ball. */
function apart(a: Place, b: Place): { across: number; up: number } {
  let d = Math.abs(a.toLon - b.toLon);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return {
    across: d * Math.cos((a.toLat + b.toLat) / 2),
    up: Math.abs(a.toLat - b.toLat),
  };
}

type Place = Pick<Power, "toLon" | "toLat" | "toHalf">;

export class GlobePowers {
  readonly powers = new Map<number, Power>();
  private last = 0;

  constructor(
    private readonly mapW: number,
    private readonly mapH: number,
    /** Width of a name for a height of 1. */
    private readonly wide: (name: string) => number,
  ) {}

  /** Chooses again (every second or two is plenty). */
  choose(from: PowerSource): void {
    const wanted: (Place & { id: number; name: string })[] = [];
    const greatest = [...from.names.values()]
      .map((at) => ({ at, who: from.statics.get(at.playerID) }))
      .map(({ at, who }) => ({
        at,
        name: who?.displayName ?? "",
        id: who?.smallID ?? 0,
        tiles: from.players.get(who?.smallID ?? 0)?.tilesOwned ?? 0,
      }))
      .filter((p) => p.id > 0 && p.name !== "" && p.tiles > 0)
      .filter((p) => p.tiles >= LEAST_TILES || p.id === from.mine)
      .sort(
        (a, b) =>
          Number(b.id === from.mine) - Number(a.id === from.mine) ||
          b.tiles - a.tiles,
      );
    for (const p of greatest) {
      if (wanted.length >= MOST_POWERS - 2) break;
      const { lon, lat } = sheetAngles(
        p.at.x / this.mapW,
        p.at.y / this.mapH,
        1,
      );
      const size = Math.min(
        LETTERS.most,
        Math.max(LETTERS.least, Math.sqrt(p.tiles) * LETTERS.byRoot),
      );
      const one = {
        id: p.id,
        name: p.name,
        toLon: lon,
        toLat: lat,
        toHalf: size / 2,
      };
      const crowded = wanted.some((o) => {
        const d = apart(one, o);
        return (
          d.across <
            one.toHalf * this.wide(one.name) +
              o.toHalf * this.wide(o.name) +
              0.02 && d.up < one.toHalf + o.toHalf + 0.015
        );
      });
      if (!crowded) wanted.push(one);
    }
    for (const p of this.powers.values()) p.leaving = true;
    for (const w of wanted) {
      const old = this.powers.get(w.id);
      if (old !== undefined) {
        old.leaving = false;
        old.name = w.name;
        old.toLon = w.toLon;
        old.toLat = w.toLat;
        old.toHalf = w.toHalf;
        continue;
      }
      const row = this.freeRow();
      if (row === null) continue;
      this.powers.set(w.id, {
        smallID: w.id,
        mine: w.id === from.mine,
        name: w.name,
        row,
        lon: w.toLon,
        lat: w.toLat,
        half: w.toHalf,
        shown: 0,
        toLon: w.toLon,
        toLat: w.toLat,
        toHalf: w.toHalf,
        leaving: false,
      });
    }
  }

  /** Fades and glides. `now`: seconds. */
  move(now: number): void {
    const dt = Math.min(0.1, Math.max(0, now - this.last));
    this.last = now;
    const near = 1 - Math.exp(-dt / GLIDE_S);
    for (const p of this.powers.values()) {
      p.shown = Math.min(
        1,
        Math.max(0, p.shown + ((p.leaving ? -1 : 1) * dt) / FADE_S),
      );
      if (p.leaving && p.shown === 0) {
        this.powers.delete(p.smallID);
        continue;
      }
      const d = p.toLon - p.lon;
      p.lon += Math.atan2(Math.sin(d), Math.cos(d)) * near;
      p.lat += (p.toLat - p.lat) * near;
      p.half += (p.toHalf - p.half) * near;
    }
  }

  private freeRow(): number | null {
    const used = new Set([...this.powers.values()].map((p) => p.row));
    for (let i = 0; i < MOST_POWERS; i++) if (!used.has(i)) return i;
    return null;
  }
}
