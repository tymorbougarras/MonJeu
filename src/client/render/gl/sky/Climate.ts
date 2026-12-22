/**
 * Where it rains on the Earth, and when. Broad strokes: the belts of the sky
 * (the rains of the equator that follow the sun, the lows of the fifties) and
 * the regions known for more or for less. For the eye only: no rule of the
 * game reads it.
 */

import { winterAt } from "../utils/Season";

export type Sky = "rain" | "snow" | "storm";

/** A region: its middle and how far it reaches, degrees. */
interface Region {
  lat: number;
  lon: number;
  tall: number;
  wide: number;
}

const DRY: readonly Region[] = [
  { lat: 22, lon: 8, tall: 9, wide: 27 }, // Sahara
  { lat: 23, lon: 47, tall: 9, wide: 13 }, // Arabia
  { lat: 38, lon: 60, tall: 8, wide: 13 }, // Karakum, Iran
  { lat: 42, lon: 98, tall: 7, wide: 17 }, // Gobi, Takla Makan
  { lat: 33, lon: 88, tall: 4, wide: 10 }, // Tibet
  { lat: 27, lon: 71, tall: 4, wide: 5 }, // Thar
  { lat: 33, lon: -112, tall: 7, wide: 9 }, // Sonora, Mojave
  { lat: -23, lon: -70, tall: 9, wide: 4 }, // Atacama
  { lat: -46, lon: -69, tall: 6, wide: 4 }, // Patagonia
  { lat: -23, lon: 18, tall: 7, wide: 9 }, // Namib, Kalahari
  { lat: -26, lon: 131, tall: 8, wide: 14 }, // the outback
  { lat: 74, lon: -40, tall: 8, wide: 16 }, // Greenland's ice
  { lat: -82, lon: 0, tall: 12, wide: 180 }, // Antarctica
];

/** Wetter than their belt; from..to: the part of the year, all of it without. */
const WET: readonly (Region & {
  more: number;
  from?: number;
  to?: number;
})[] = [
  // The monsoon, June to September.
  { lat: 21, lon: 84, tall: 11, wide: 18, more: 1, from: 0.42, to: 0.76 },
  { lat: 14, lon: 104, tall: 8, wide: 12, more: 0.7, from: 0.4, to: 0.82 },
  // The plum rains of China and Japan, May to July.
  { lat: 31, lon: 122, tall: 6, wide: 18, more: 0.6, from: 0.36, to: 0.58 },
  { lat: 9, lon: 4, tall: 5, wide: 22, more: 0.4, from: 0.42, to: 0.78 },
  // The Mediterranean has its rain in winter.
  { lat: 38, lon: 15, tall: 6, wide: 22, more: 0.5, from: 0.8, to: 0.25 },
  { lat: 54, lon: -2, tall: 8, wide: 14, more: 0.3 },
  { lat: 51, lon: -128, tall: 8, wide: 9, more: 0.4 },
  { lat: -4, lon: -62, tall: 8, wide: 13, more: 0.4 },
  { lat: 0, lon: 22, tall: 6, wide: 11, more: 0.4 },
  { lat: -1, lon: 116, tall: 8, wide: 20, more: 0.4 },
  { lat: -43, lon: 171, tall: 6, wide: 7, more: 0.4 },
];

/** 1 in the middle of a region, 0 from its edge on. */
function within(r: Region, lat: number, lon: number): number {
  const apart = ((((lon - r.lon + 180) % 360) + 360) % 360) - 180;
  const d = Math.hypot((lat - r.lat) / r.tall, apart / r.wide);
  return d >= 1.35 ? 0 : d <= 0.65 ? 1 : (1.35 - d) / 0.7;
}

function during(year: number, from = 0, to = 1): boolean {
  return from <= to ? year >= from && year <= to : year >= from || year <= to;
}

const bell = (away: number, wide: number) => Math.exp(-((away / wide) ** 2));

/** The rains of the equator follow the sun, some weeks late. */
function rainBelt(year: number): number {
  return 9 * Math.cos((year - 0.56) * 2 * Math.PI);
}

/** 0..1: how likely it is to rain or snow there at that time of the year. */
export function wetness(lat: number, lon: number, year: number): number {
  const away = Math.abs(lat);
  let wet =
    0.05 +
    0.8 * bell(lat - rainBelt(year), 10) +
    0.6 * bell(away - 52, 13) * (0.75 + 0.35 * winterAt(year, lat));
  for (const r of WET) {
    if (during(year, r.from, r.to)) wet += r.more * within(r, lat, lon);
  }
  for (const r of DRY) wet *= 1 - 0.96 * within(r, lat, lon);
  // Summers without a cloud around the Mediterranean.
  const south = within({ lat: 37, lon: 15, tall: 6, wide: 24 }, lat, lon);
  wet *= 1 - 0.8 * south * (1 - winterAt(year, lat));
  return Math.min(1, wet);
}

/** Whether what falls there is snow: a little before it lies (season.glsl). */
export function snows(lat: number, year: number): boolean {
  const line = 0.88 + (0.52 - 0.88) * winterAt(year, lat);
  return (Math.abs(lat) - 26) / 52 > line - 0.08;
}

/** 0..1: how often the rain there is a thunderstorm. */
export function thunder(lat: number, year: number): number {
  const summer = 1 - winterAt(year, lat);
  return (
    0.08 +
    0.5 * bell(lat - rainBelt(year), 14) +
    0.34 * summer * bell(Math.abs(lat) - 42, 14)
  );
}
