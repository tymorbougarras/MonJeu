/**
 * Storms — the season's great weather that crosses a stretch of the map:
 * hurricanes, storms at sea, sandstorms, cold waves, and the smoke that hangs
 * over a forest on fire. Unlike the everyday sky
 * (sky/Weather.ts) the engine decides them and they hurt, so what is drawn is
 * where and when it says. No WebGL here.
 */

import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { Dice } from "../places/Dice";
import type { Strike } from "../sky/Weather";

export type StormKind = "hurricane" | "sea" | "sand" | "cold";

export interface Storm {
  id: number;
  /** One of the storms, or the smoke over the land a forest fire closes: it
   *  is drawn like them, but it is none of them. */
  kind: StormKind | "smoke";
  /** Where it strikes and where it is when it ends, tiles. */
  x: number;
  y: number;
  toX: number;
  toY: number;
  /** Of what it touches, tiles. */
  radius: number;
  /** The way it turns: 1 in the north of the Earth, -1 in the south. */
  turn: 1 | -1;
  /** Seconds of the game: when it is announced, strikes and is over. */
  announced: number;
  strikes: number;
  over: number;
}

/** How far ahead of its middle the front of a storm at sea is, in radii: its
 *  clouds go round the edge of what it touches. */
export const FRONT = 0.88;
/** Seconds it takes to go once it is over. */
const GOES = 4;
/** Seconds from one flash to the next at the least, and at the most. */
const FLASHES: Readonly<
  Partial<Record<Storm["kind"], readonly [number, number]>>
> = { hurricane: [2.2, 5], sea: [1.6, 4] };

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
export function strengthOf(
  s: Pick<Storm, "announced" | "strikes" | "over">,
  second: number,
): number {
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
  // As the smoke of each flame (laid.glsl, WIND).
  if (s.kind === "smoke") return [0.86, -0.51];
  const far = Math.hypot(s.toX - s.x, s.toY - s.y);
  if (far < 1) return s.kind === "cold" ? [0.45, 0.89] : [0.96, 0.28];
  return [(s.toX - s.x) / far, (s.toY - s.y) / far];
}

/** 0..1, its own: two storms are no twins. */
export function seedOf(s: Storm): number {
  return (s.id * 0.618) % 1;
}

/** The way a storm turns there. */
export function turnOf(y: number, mapH: number): 1 | -1 {
  return y < mapH * 0.5146 ? 1 : -1;
}

/** Somewhere round the eye of a hurricane, in radii from it. */
function roundEye(d: Dice): [number, number] {
  const a = d.next() * Math.PI * 2;
  const far = 0.22 + 0.4 * d.next();
  return [Math.cos(a) * far, Math.sin(a) * far];
}

/** Somewhere in the thick of the bank of a storm at sea, in radii from its
 *  middle: its spine, as the shader bends it (cyclone.frag.glsl, comma()). */
function inBank(s: Storm, d: Dice): [number, number] {
  const [wx, wy] = wayOf(s);
  const side = wx < 0 ? -s.turn : s.turn;
  const y = d.next() * 0.75 - 0.45;
  const wide = 0.16 + 0.34 * Math.min(1, Math.max(0, 0.64 - y * 0.9));
  const x = FRONT - (0.75 * y + (seedOf(s) - 0.5) * 0.4) * y - wide;
  return [wx * x - wy * side * y, wy * x + wx * side * y];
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
    const [dx, dy] = s.kind === "sea" ? inBank(s, d) : roundEye(d);
    out.push({
      second,
      x: at.x + dx * s.radius,
      y: at.y + dy * s.radius,
      power: 0.6 + 0.4 * d.next(),
      shape: Math.floor(d.next() * 64),
    });
  }
  return out;
}
