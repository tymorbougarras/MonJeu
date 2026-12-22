/**
 * Waters — SovNation: the seas of the Earth do not all have one colour. The
 * tropics are clear, turquoise over their reefs; great rivers stain the sea
 * brown; plankton turns some coasts green; enclosed and northern seas are
 * dark. Worked out once, coarsely, for the painting of the map (MapPaint,
 * paint.frag.glsl), which gives them ragged edges.
 */

/** How many tiles of the map to one texel. */
export const WATERS_SCALE = 8;

/** The channels, in order. */
export const LAGOON = 0;
export const MUD = 1;
export const GREEN = 2;
export const DARK = 3;

/** Longitude, latitude, reach to the east and to the north (degrees), and how
 *  much of the colour there is at the heart of it. */
type Place = readonly [number, number, number, number, number];

/** Reefs, banks and lagoons. */
const LAGOONS: readonly Place[] = [
  // The Caribbean and around it.
  [-77.2, 24.6, 5, 4.2, 1],
  [-72, 21.8, 3.5, 2, 1],
  [-81.5, 21.6, 6, 2.4, 1],
  [-81.3, 25.2, 3, 1.8, 0.9],
  [-87.3, 18.8, 3, 5, 1],
  [-83, 14.5, 3.5, 3.5, 0.8],
  [-71.5, 18.2, 7, 3, 0.8],
  [-62.5, 15.5, 4, 5.5, 0.9],
  [-67.5, 12.3, 5, 1.8, 0.85],
  [-64.8, 32.3, 2.6, 2.2, 0.9],
  [-37, -7, 3, 6, 0.6],
  [-38.5, -17.6, 2, 2.5, 0.7],
  // Around Australia.
  [142.8, -11, 3, 3, 0.9],
  [146.5, -17.5, 4.5, 5, 1],
  [151.5, -22, 4, 3.6, 1],
  [153.5, -16.5, 6, 5, 0.65],
  [165.5, -21, 4.5, 3.6, 1],
  [113.6, -23, 2.6, 4, 0.9],
  [120.5, -17, 5, 3, 0.75],
  // The Indian Ocean.
  [73.2, 4.5, 3, 8, 1],
  [72, -6.5, 3, 3, 0.9],
  [55.6, -4.8, 3.6, 3, 0.95],
  [60.5, -11, 3, 5, 0.75],
  [40.4, -7.5, 3, 6, 0.9],
  [45, -12.6, 4, 2.6, 0.95],
  [57.8, -20.2, 3, 2.4, 0.9],
  [93, 11.5, 2.6, 5, 0.85],
  [98, 7.8, 2.4, 3.4, 0.9],
  // The Red Sea and the Persian Gulf.
  [34.8, 27.6, 1.8, 2.2, 1],
  [36.5, 24.5, 3, 3.4, 0.95],
  [39.4, 20, 3.4, 4, 0.9],
  [42, 15.8, 3, 3, 0.8],
  [51.5, 26, 4.6, 2.8, 0.95],
  [55, 24.8, 3, 1.6, 0.9],
  // The seas of South-East Asia.
  [119.5, 9.5, 5, 4.5, 1],
  [123.4, 11, 4, 3.4, 0.9],
  [113, 9, 5, 4, 0.8],
  [112, 16.5, 3.4, 2.6, 0.8],
  [118.5, 4.5, 3, 3, 0.9],
  [118.5, -8.2, 7, 2.6, 0.9],
  [122.5, -5, 5, 4, 0.9],
  [130.4, -1, 5, 4, 1],
  [131, -7, 6, 3, 0.8],
  [127.6, 26.2, 4.5, 3.2, 0.9],
  // The islands of the Pacific.
  [134.5, 7.5, 3.4, 3, 1],
  [150, 8, 9, 3, 0.9],
  [158, 6.8, 5, 3, 0.9],
  [170, 8.5, 6, 5, 1],
  [173.5, 1, 4.5, 4.5, 0.9],
  [178.5, -8, 4, 4, 0.9],
  [178.5, -17.8, 6, 5, 1],
  [185, -20, 5, 5, 0.9],
  [188, -13.6, 5, 3.4, 0.9],
  [-160, -20, 5, 4, 0.9],
  [-150, -17, 8, 4.5, 1],
  [-142, -18, 8, 5, 0.9],
  [-157.3, 20.7, 6, 3.6, 0.9],
  [157, -7.5, 6, 4, 0.8],
  // The clear corners of the Mediterranean; Djerba and Kerkennah first.
  [11.1, 34.2, 2.6, 1.8, 1],
  [18, 31.8, 7, 2, 0.6],
  [27.5, 31.8, 3.4, 1.4, 0.8],
  [3, 39.4, 2.6, 1.6, 0.7],
  [9.3, 41.1, 2, 1.8, 0.65],
  [25.5, 36.8, 3, 2, 0.55],
  [32, 35.4, 4, 1.8, 0.5],
];

/** Where great rivers and mud flats stain the sea. */
const MUDS: readonly Place[] = [
  // The Yellow Sea, and China's coast.
  [119.4, 38.8, 3.2, 2.2, 1],
  [122, 35.6, 4.4, 4.2, 0.85],
  [122.4, 31.6, 3.6, 2.6, 1],
  [121, 28, 1.8, 3, 0.7],
  [113.8, 21.9, 2, 1.2, 0.75],
  // South and South-East Asia.
  [107, 20.2, 2.2, 1.4, 0.9],
  [106.9, 9.6, 2.4, 1.8, 0.9],
  [100.6, 13, 1.2, 1, 0.8],
  [96, 15.8, 3, 2, 1],
  [90, 21.3, 4.4, 2, 1],
  [86.8, 20.1, 1.6, 1.2, 0.6],
  [82.4, 16.3, 1.4, 1, 0.55],
  [72, 21.2, 1.8, 1.8, 1],
  [67.2, 23.7, 2.2, 1.4, 0.9],
  [48.9, 29.9, 1.5, 1.1, 0.9],
  [144.2, -8.3, 2.4, 1.3, 0.8],
  [140, -17, 2.8, 1.4, 0.5],
  // The Americas.
  [-49, 1, 4, 3.4, 1],
  [-51, 4.2, 3, 2.8, 0.9],
  [-55, 6.6, 4.4, 1.7, 0.85],
  [-60.4, 9.2, 2.4, 1.5, 0.9],
  [-57, -35.2, 3.4, 1.9, 1],
  [-90.2, 28.8, 3.4, 1.6, 0.95],
  [-75, 11.3, 1.2, 0.9, 0.6],
  [-114.4, 31, 1.3, 1.2, 0.85],
  [-65.2, 45.2, 1.8, 0.9, 0.7],
  [-80.5, 53, 2.2, 2.4, 0.5],
  [-135, 69.8, 3.4, 1.2, 0.7],
  // Africa.
  [11.5, -6, 2.4, 1.9, 0.9],
  [6, 4, 3, 1.6, 0.75],
  [-16, 11.6, 1.8, 2.2, 0.7],
  [36.8, -19, 1.8, 1.8, 0.7],
  [46.2, -15.5, 1.2, 0.8, 0.7],
  // Europe and the north of Asia.
  [36.7, 46.1, 2.4, 1.2, 0.55],
  [30.2, 45, 1.6, 1.3, 0.65],
  [49.5, 46, 3, 1.4, 0.5],
  [8, 54.1, 2.2, 1, 0.7],
  [1.2, 52, 1.8, 1.4, 0.6],
  [-3.6, 51.4, 1.4, 0.7, 0.7],
  [-1.6, 45.7, 1.1, 0.9, 0.55],
  [12.9, 44.9, 1.1, 0.9, 0.65],
  [73, 69, 2.6, 3.6, 0.7],
  [128, 73.4, 5.5, 1.6, 0.6],
  [141, 53, 2.2, 1.6, 0.65],
];

/** Where the sea is thick with life: cold water that rises, shallow seas. */
const GREENS: readonly Place[] = [
  [36.7, 46.1, 2.6, 1.4, 0.8],
  [50, 45, 4, 2.6, 0.75],
  [31, 31.8, 3, 1.1, 0.8],
  [-79.5, -9, 4, 8, 0.65],
  [-73.5, -28, 2.6, 9, 0.6],
  [13, -22, 3, 9, 0.7],
  [-18, 20, 3, 7, 0.7],
  [-122.5, 37, 3.4, 7, 0.55],
  [57.6, 19, 2.8, 3, 0.55],
  [-63, -45, 6, 8, 0.6],
  [4, 55.5, 5.5, 4, 0.6],
  [-4, 53.4, 2, 2, 0.5],
  [20, 57.5, 5, 4.5, 0.5],
  [26, 59.8, 4, 1.2, 0.6],
  [101.5, 11, 3, 3.4, 0.45],
  [109, -4, 5, 3.4, 0.45],
  [-52, 46, 5, 4, 0.5],
  [-168, 58, 6, 5, 0.4],
  [192, 58, 6, 5, 0.4],
  [33, -1, 2.4, 2.2, 0.7],
];

/** Deep, cold or closed seas. */
const DARKS: readonly Place[] = [
  [34.5, 43.2, 8.5, 3, 1],
  [19.5, 58, 5, 7, 0.5],
  [4, 66, 12, 7, 0.6],
  [-54, 58, 10, 8, 0.6],
  [-30, 57, 14, 7, 0.4],
  [134.5, 40, 5, 4, 0.45],
  [150, 54, 8, 5, 0.5],
];

/** The tropics as a whole are clearer than the rest. */
const TROPICS = 0.5;

const easeOut = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return 1 - t * t * (3 - 2 * t);
};

export interface Waters {
  readonly w: number;
  readonly h: number;
  /** Four bytes to a texel: LAGOON, MUD, GREEN, DARK. */
  readonly data: Uint8Array;
}

/** The colours of the seas of the Earth, for a map of so many tiles. */
export function watersOf(mapW: number, mapH: number): Waters {
  const w = Math.ceil(mapW / WATERS_SCALE);
  const h = Math.ceil(mapH / WATERS_SCALE);
  const data = new Uint8Array(w * h * 4);
  // The world map's own projection (as in paint.frag.glsl).
  const lonOf = (x: number) => ((x + 0.5) / w) * 362.7 - 169.6;
  const latOf = (y: number) => 90.3 - ((y + 0.5) / h) * 175.5;
  for (let y = 0; y < h; y++) {
    const clear = Math.round(
      255 * TROPICS * easeOut(15, 31, Math.abs(latOf(y))),
    );
    for (let x = 0; x < w; x++) data[(y * w + x) * 4 + LAGOON] = clear;
  }
  const add = (channel: number, places: readonly Place[]) => {
    for (const [lon, lat, east, north, much] of places) {
      // They fade out a little beyond their reach.
      const x0 = Math.floor(((lon - east * 1.3 + 169.6) / 362.7) * w);
      const x1 = Math.ceil(((lon + east * 1.3 + 169.6) / 362.7) * w);
      const y0 = Math.floor(((90.3 - lat - north * 1.3) / 175.5) * h);
      const y1 = Math.ceil(((90.3 - lat + north * 1.3) / 175.5) * h);
      for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
          const far = Math.hypot(
            (lonOf(x) - lon) / east,
            (latOf(y) - lat) / north,
          );
          const i = (y * w + x) * 4 + channel;
          const here = Math.round(255 * much * easeOut(0.35, 1.3, far));
          if (here > data[i]) data[i] = here;
        }
      }
    }
  };
  add(LAGOON, LAGOONS);
  add(MUD, MUDS);
  add(GREEN, GREENS);
  add(DARK, DARKS);
  // Nothing is clear where the sea is thick.
  for (let i = 0; i < data.length; i += 4) {
    const thick = Math.max(data[i + MUD], data[i + GREEN]);
    data[i + LAGOON] = Math.round((data[i + LAGOON] * (255 - thick)) / 255);
  }
  return { w, h, data };
}
