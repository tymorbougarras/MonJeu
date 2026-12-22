/**
 * Storms — the season's great weather that crosses a stretch of the map:
 * hurricanes, storms at sea, sandstorms, cold waves. Unlike the everyday sky
 * (sky/Weather.ts) the engine decides them and they hurt, so what is drawn is
 * where and when it says. No WebGL here.
 */

import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { Dice } from "../places/Dice";
import type { Strike } from "../sky/Weather";

export type StormKind = "hurricane" | "sea" | "sand" | "cold";

export interface Storm {
  id: number;
  kind: StormKind;
  /** Where it strikes and where it is when it ends, tiles. */
  x: number;
  y: number;
  toX: number;
  toY: number;
  /** Of what it touches, tiles. */
  radius: number;
  /** Seconds of the game: when it is announced, strikes and is over. */
  announced: number;
  strikes: number;
  over: number;
}

/** Seconds it takes to go once it is over. */
const GOES = 4;
/** Seconds from one flash to the next at the least, and at the most. */
const FLASHES: Readonly<Partial<Record<StormKind, readonly [number, number]>>> =
  { hurricane: [2.2, 5], sea: [1.6, 4] };

/** Which of the world's events are storms. */
export function stormOf(kind: number): StormKind | null {
  switch (kind as WorldEventKind) {
    case WorldEventKind.Hurricane:
      return "hurricane";
    case WorldEventKind.SeaStorm:
      return "sea";
    case WorldEventKind.Sandstorm:
      return "sand";
    case WorldEventKind.SeaIce:
    case WorldEventKind.GreatCold:
      return "cold";
    default:
      return null;
  }
}

/** Whether the season's own pictures show it (storms, floods, dry rivers,
 *  fires): the common look of the world's events stays out. */
export function isSeasons(kind: number): boolean {
  return (
    stormOf(kind) !== null ||
    kind === WorldEventKind.Flood ||
    kind === WorldEventKind.Drought ||
    kind === WorldEventKind.ForestFire
  );
}

/** Where its middle is. It gathers in one place, then sets off. */
export function placeOf(s: Storm, second: number): { x: number; y: number } {
  const long = Math.max(0.1, s.over - s.strikes);
  const t = Math.min(1, Math.max(0, (second - s.strikes) / long));
  return { x: s.x + (s.toX - s.x) * t, y: s.y + (s.toY - s.y) * t };
}

/** 0..1: it gathers from the warning on, is whole when it strikes, and goes
 *  once it is over. */
export function strengthOf(s: Storm, second: number): number {
  const comes = (second - s.announced) / Math.max(0.1, s.strikes - s.announced);
  const goes = 1 - (second - s.over) / GOES;
  const v = Math.min(1, Math.max(0, Math.min(comes, goes)));
  return v * v * (3 - 2 * v);
}

/** Whether nothing of it is left. */
export function gone(s: Storm, second: number): boolean {
  return second >= s.over + GOES;
}

/** The way it goes, a unit vector: with the wind when it stands still. */
export function wayOf(s: Storm): readonly [number, number] {
  const far = Math.hypot(s.toX - s.x, s.toY - s.y);
  if (far < 1) return s.kind === "cold" ? [0.45, 0.89] : [0.96, 0.28];
  return [(s.toX - s.x) / far, (s.toY - s.y) / far];
}

/** Its lightning after `from`, up to `to`: the same on every screen. */
export function flashesOf(s: Storm, from: number, to: number): Strike[] {
  const beat = FLASHES[s.kind];
  if (beat === undefined) return [];
  const every = beat[0] + new Dice(s.id, 961).next() * (beat[1] - beat[0]);
  const out: Strike[] = [];
  for (let n = Math.floor(from / every); n * every <= to; n++) {
    const d = new Dice(s.id * 7919 + n, 962);
    const second = (n + d.next() * 0.8) * every;
    if (second <= from || second > to || strengthOf(s, second) < 0.6) continue;
    const at = placeOf(s, second);
    const a = d.next() * Math.PI * 2;
    // Round the eye of a hurricane, anywhere in the thick of another.
    const far = s.kind === "hurricane" ? 0.22 + 0.4 * d.next() : d.next() * 0.6;
    out.push({
      second,
      x: at.x + Math.cos(a) * far * s.radius,
      y: at.y + Math.sin(a) * far * s.radius,
      power: 0.6 + 0.4 * d.next(),
      shape: Math.floor(d.next() * 64),
    });
  }
  return out;
}
