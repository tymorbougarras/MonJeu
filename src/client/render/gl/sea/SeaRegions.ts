/**
 * Who lives where in the waters of the Earth: what grows on the bottom, what
 * swims over it, and what people put there. Real places and real beasts, for
 * the map of the Earth only.
 *
 * Places are ellipses: longitude, latitude, reach to the east and to the north
 * in degrees.
 */

import { REALMS, type Realm } from "./SeaColors";

export type Spot = readonly [number, number, number, number];

/** 1 in the heart of a place, 0 a little beyond its reach. */
export function within([lon, lat, east, north]: Spot, x: number, y: number) {
  const far = Math.hypot((x - lon) / east, (y - lat) / north);
  return Math.max(0, Math.min(1, (1.25 - far) / 0.6));
}

export function mostOf(spots: readonly Spot[], x: number, y: number): number {
  let most = 0;
  for (const s of spots) most = Math.max(most, within(s, x, y));
  return most;
}

/** Whose reefs and fish these are. */
export function realmAt(lon: number, lat: number): number {
  let realm: Realm = "pacific";
  if (lon > -100 && lon < -28) realm = "caribbean";
  else if (lon > 31 && lon < 45 && lat > 11) realm = "redsea";
  else if (lon >= 31 && lon < 90) realm = "maldives";
  else if (lon >= 90 && lon < 142 && lat > -13) realm = "triangle";
  else if (lon >= 142 && lon < 162 && lat > -9.5 && lat < 5) realm = "triangle";
  else if (lon >= 110 && lon < 156 && lat <= -9.5) realm = "barrier";
  return REALMS.indexOf(realm);
}

/** The great barriers: hardly a gap from one end to the other. */
export const BARRIERS: readonly Spot[] = [
  [143.8, -12, 1.4, 2.4],
  [145.8, -15.6, 1.5, 2.2],
  [147.8, -18.6, 1.9, 1.8],
  [150.6, -20.6, 2.2, 1.8],
  [152.4, -23, 1.6, 1.4],
  [-87.8, 17.6, 1, 2.4],
  [165.6, -21.4, 3, 1.8],
  [35.4, 26.4, 1.6, 2.4],
  [38, 21, 1.8, 3],
  [178.4, -17.4, 2.4, 1.8],
];

/** Seas of coral rings around lagoons. */
export const ATOLLS: readonly Spot[] = [
  [73.2, 4, 2.6, 6.6],
  [72.6, 10.8, 2, 2],
  [72, -6.4, 2.6, 2],
  [53, -8.4, 4, 3],
  [-145, -17, 9, 4],
  [170, 9, 6, 4],
  [173.4, 0, 3, 4],
  [-158, -9, 6, 4],
  [150, 8, 9, 2],
  [178.6, -8.4, 2.4, 2.4],
  [-87.4, 17.4, 0.8, 1],
  [112.4, 9.6, 4, 3],
  [112, 16.6, 1.8, 1.2],
  [119.4, -14.4, 5, 1.6],
];

/** Meadows of ribbon grass: posidonia first of all, in the Mediterranean. */
export const MEADOWS: readonly Spot[] = [
  [3.4, 40.2, 5.4, 4],
  [-1, 36.8, 5, 1.8],
  [9, 40.6, 3, 4],
  [10.8, 35, 3, 3],
  [13.6, 38.4, 4.6, 3.4],
  [17, 32, 8, 2],
  [17.4, 42.2, 3.6, 2.6],
  [23.5, 37.4, 5, 4],
  [30.4, 35.8, 5.6, 1.6],
  [113.6, -25.6, 1.8, 2],
  [-80.6, 25.6, 2, 2.4],
  [-77.5, 24.4, 3, 2.6],
  [51.6, 25.4, 3.4, 2.4],
  [137.6, -34.2, 2.2, 1.4],
  [115.4, -32, 1.4, 2],
  [-3.4, 48.6, 2, 1],
  [11, 55.6, 2.4, 1.6],
  [40, -4, 1.6, 4],
];

/** Forests of giant kelp, in cold clear water. */
export const KELPS: readonly Spot[] = [
  [-118.4, 31.4, 3.6, 3.8],
  [-122.6, 37.2, 2.4, 3.4],
  [-126, 48.4, 3.6, 3.4],
  [-133, 55, 5, 3.4],
  [-152, 58.4, 6, 2.6],
  [-72.4, -34, 2.4, 9],
  [-73.6, -48, 3.6, 8],
  [-77, -13.6, 2, 4],
  [-60, -51.8, 3.6, 1.8],
  [-67, -53.6, 4, 2.6],
  [18.4, -32.6, 2, 4],
  [146.6, -42.6, 2.6, 2.4],
  [171, -44, 5, 4],
  [10, 63.4, 5, 5],
  [-5.6, 57.4, 2.4, 2.4],
  [-4.4, 48.4, 1.6, 0.8],
  [144, 43.6, 3.4, 2],
];

/** Sargassum, adrift in the sea that has its name. */
export const GULFWEEDS: readonly Spot[] = [
  [-58, 28, 15, 6.4],
  [-68, 21, 9, 3],
  [-84, 22.6, 3, 2],
];

/** Rocks awash off torn coasts. */
export const SKERRIES: readonly Spot[] = [
  [9, 63, 7, 7],
  [21, 60, 4, 2],
  [-7, 57.6, 3, 2.4],
  [-4.6, 48.6, 2, 0.9],
  [-10, 52.6, 1.6, 3],
  [-68, 44.4, 3, 1.4],
  [-129, 52, 4, 5],
  [-74.4, -46, 3, 8],
  [-22, 64.8, 5, 2],
  [168, -46, 2.6, 1.6],
  [-124.2, 41, 1.4, 5],
  [15.6, 43.4, 2.4, 1.6],
  [25, 37.6, 3, 1.8],
];

/** Where it is worth looking for water lilies and other plants of rivers. */
export const LILIES: readonly { of: string; spots: readonly Spot[] }[] = [
  { of: "giantlily", spots: [[-60, -3.4, 11, 5]] },
  {
    of: "lotus",
    spots: [
      [105, 16, 9, 12],
      [84, 22, 12, 9],
      [116, 32, 8, 6],
      [137, 36, 5, 4],
    ],
  },
  {
    of: "hyacinth",
    spots: [
      [33, 0, 5, 5],
      [20, 0, 9, 6],
      [31, 14, 4, 14],
      [-60, -3, 13, 7],
      [102, 14, 6, 6],
      [90, 24, 5, 4],
      [-91, 31, 3, 3],
    ],
  },
];

/** Where in the water: along the coast, on the shelf, far out, on a reef, in
 *  the lakes and the great rivers. */
export type Where = "coast" | "shelf" | "open" | "reef" | "fresh";

export interface Species {
  /** Its picture; its name for the player is `sea_life.<name>`. */
  readonly name: string;
  readonly where: readonly Where[];
  /** How likely it is there, beside the others. */
  readonly often: number;
  /** Everywhere between these latitudes, */
  readonly from?: number;
  readonly to?: number;
  /** or in these places, or only there when there is no latitude. */
  readonly spots?: readonly Spot[];
  /** How many go together, and how far apart, tiles. */
  readonly herd: readonly [number, number];
  readonly apart?: number;
  /** Tiles a second, and how far it goes from home. */
  readonly pace: number;
  readonly roam: readonly [number, number];
  /** Screen pixels to a tile from which it is seen. */
  readonly near: number;
  readonly way?: "leaps" | "dives" | "drifts" | "flies";
  /** For one that dives: what shows when it breathes. */
  readonly back?: string;
  readonly tail?: boolean;
}

/** The ocean's own; what is rare elsewhere is at home in its spots. */
export const SPECIES: readonly Species[] = [
  {
    name: "fish",
    where: ["coast", "shelf"],
    often: 5,
    from: -66,
    to: 72,
    herd: [14, 26],
    apart: 0.75,
    pace: 1.1,
    roam: [4, 9],
    near: 5.2,
  },
  {
    name: "reeffish",
    where: ["reef"],
    often: 0.8,
    from: -31,
    to: 33,
    herd: [6, 11],
    apart: 0.7,
    pace: 0.7,
    roam: [1.6, 3.4],
    near: 5,
  },
  {
    name: "tuna",
    where: ["shelf", "open"],
    often: 1.6,
    from: -46,
    to: 58,
    herd: [6, 10],
    apart: 1.7,
    pace: 2.4,
    roam: [9, 15],
    near: 4.4,
  },
  {
    name: "bonito",
    where: ["shelf", "reef"],
    often: 1.8,
    from: -33,
    to: 36,
    herd: [7, 12],
    apart: 1.3,
    pace: 1.7,
    roam: [5, 10],
    near: 4.2,
  },
  {
    name: "shark",
    where: ["reef", "shelf", "open"],
    often: 0.9,
    from: -46,
    to: 46,
    herd: [1, 2],
    apart: 4,
    pace: 1,
    roam: [6, 12],
    near: 3.4,
  },
  {
    name: "hammerhead",
    where: ["coast", "shelf", "open", "reef"],
    often: 3,
    spots: [
      [-90.6, -0.4, 4, 3],
      [-87, 5.4, 3, 2],
      [36.8, 21, 3, 5],
      [-78.6, 25.4, 3, 2],
      [123, 24.4, 3, 2],
    ],
    herd: [4, 7],
    apart: 3,
    pace: 0.9,
    roam: [7, 12],
    near: 3.4,
  },
  {
    name: "whaleshark",
    where: ["coast", "shelf", "open", "reef"],
    often: 4,
    spots: [
      [73, 3.6, 3, 5],
      [124, 9.8, 4, 3],
      [113.4, -22.4, 2.4, 2.4],
      [-86.8, 21.6, 2.4, 1.6],
      [55.4, -4.8, 3, 2.4],
      [43.4, 12, 2, 1.4],
      [98, 9, 2, 2],
      [-87, 16.4, 2, 1.4],
      [35.6, -24, 1.6, 2.4],
    ],
    herd: [1, 1],
    pace: 0.6,
    roam: [7, 12],
    near: 2.8,
  },
  {
    name: "manta",
    where: ["coast", "shelf", "reef"],
    often: 5,
    spots: [
      [73, 3.6, 3, 7],
      [130.6, -1, 5, 4],
      [118.6, -8.6, 5, 2],
      [-156.4, 20, 4, 3],
      [36.6, 22, 3, 6],
      [36, -23.6, 2, 3],
      [152.6, -22.6, 4, 4],
      [-151, -16.6, 5, 3],
      [138, 9.5, 4, 3],
      [178.6, -17.6, 4, 3],
      [-81, -1.4, 2, 2],
    ],
    herd: [1, 3],
    apart: 4,
    pace: 0.7,
    roam: [5, 9],
    near: 3.4,
  },
  {
    name: "ray",
    where: ["coast", "reef"],
    often: 1.3,
    from: -40,
    to: 45,
    herd: [1, 3],
    apart: 2.6,
    pace: 0.5,
    roam: [3, 6],
    near: 4.2,
  },
  {
    name: "turtle",
    where: ["coast", "shelf", "reef"],
    often: 2,
    from: -30,
    to: 31,
    spots: [
      [11, 35, 3, 3],
      [21, 37.6, 4, 3],
      [32, 35.6, 5, 1.8],
      [18, 32, 8, 2],
      [15, 36.4, 3, 2],
    ],
    herd: [1, 2],
    apart: 4,
    pace: 0.45,
    roam: [3, 7],
    near: 3.8,
  },
  {
    name: "seacow",
    where: ["coast", "fresh"],
    often: 3,
    spots: [
      [-81.6, 27, 2.4, 2.4],
      [-88, 18.4, 1.8, 2],
      [-14, 11, 4, 5],
      [6, 4.4, 5, 2],
      [113.8, -25.4, 1.8, 1.8],
      [51.4, 25, 3, 1.8],
      [35, 25, 2.6, 4],
      [147, -19, 4, 4],
      [-60, -3.4, 10, 3],
      [139, -14, 4, 3],
    ],
    herd: [1, 3],
    apart: 3,
    pace: 0.35,
    roam: [2, 5],
    near: 3.6,
  },
  {
    name: "dolphin",
    where: ["coast", "shelf", "open"],
    often: 2,
    from: -52,
    to: 60,
    herd: [4, 7],
    apart: 2.2,
    pace: 1.9,
    roam: [8, 13],
    near: 3.2,
    way: "leaps",
  },
  {
    name: "pinkdolphin",
    where: ["fresh"],
    often: 6,
    spots: [
      [-63, -3.6, 13, 6],
      [-67, 7.6, 5, 2],
    ],
    herd: [1, 3],
    apart: 2.4,
    pace: 0.8,
    roam: [2, 6],
    near: 3.6,
    way: "leaps",
  },
  {
    name: "orca",
    where: ["coast", "shelf", "open"],
    often: 3.4,
    from: -78,
    to: -55,
    spots: [
      [13, 68.6, 8, 3],
      [-125, 49, 5, 4],
      [-20, 65, 8, 3],
      [-65, -43, 4, 4],
      [-70, -53, 6, 3],
      [156, 51, 6, 5],
      [-152, 58, 9, 3],
      [172, -44, 4, 3],
      [-60, -52, 5, 3],
    ],
    herd: [3, 5],
    apart: 3.4,
    pace: 1.2,
    roam: [8, 13],
    near: 2.8,
    way: "dives",
    back: "orcaback",
  },
  {
    name: "humpback",
    where: ["shelf", "open", "coast"],
    often: 3,
    from: -72,
    to: -56,
    spots: [
      [-157, 20.4, 5, 3],
      [-150, 57.6, 12, 4],
      [-174, -20, 6, 5],
      [-38.6, -17.6, 3, 4],
      [-69, 20, 3, 2],
      [-20, 66.6, 9, 2.6],
      [49, -17, 3, 4],
      [-70, 42.4, 4, 2],
      [153.6, -26, 3, 5],
      [-80.6, -2, 2, 3],
      [18, 70, 7, 3],
    ],
    herd: [1, 2],
    apart: 6,
    pace: 0.7,
    roam: [8, 13],
    near: 2.4,
    way: "dives",
    back: "whaleback",
    tail: true,
  },
  {
    name: "bluewhale",
    where: ["shelf", "open"],
    often: 2,
    from: -68,
    to: -58,
    spots: [
      [-122, 34, 4, 5],
      [81, 5.6, 3, 2],
      [-75, -42, 3, 3],
      [-29, 38.6, 6, 3],
      [-61, 48.6, 3, 1.6],
      [-90, 9, 5, 3],
      [142, -39, 4, 2],
    ],
    herd: [1, 1],
    pace: 0.8,
    roam: [10, 15],
    near: 2.4,
    way: "dives",
    back: "blueback",
    tail: true,
  },
  {
    name: "spermwhale",
    where: ["open"],
    often: 1.2,
    from: -50,
    to: 52,
    spots: [
      [-28, 38.6, 6, 3],
      [-61.6, 15.4, 2.4, 2.4],
      [174, -42.6, 3, 2],
      [15, 69.4, 4, 2],
      [21.6, 35.6, 4, 2],
      [142.6, 27, 4, 4],
      [8, 43, 3, 1.6],
    ],
    herd: [1, 3],
    apart: 6,
    pace: 0.7,
    roam: [9, 14],
    near: 2.4,
    way: "dives",
    back: "whaleback",
    tail: true,
  },
  {
    name: "beluga",
    where: ["coast", "shelf", "open"],
    often: 4,
    spots: [
      [37, 65.6, 6, 2.4],
      [-69.6, 48.2, 3, 1.6],
      [-94, 59, 7, 5],
      [-166, 64, 8, 4],
      [-135, 70, 9, 2],
      [70, 74, 14, 4],
      [18, 78, 9, 3],
    ],
    herd: [3, 6],
    apart: 2.4,
    pace: 0.7,
    roam: [5, 9],
    near: 3,
  },
  {
    name: "narwhal",
    where: ["coast", "shelf", "open"],
    often: 4,
    spots: [
      [-72, 73.6, 12, 5],
      [-55, 71, 8, 6],
      [-24, 72, 7, 5],
      [-86, 73, 8, 3],
      [40, 81, 20, 3],
    ],
    herd: [3, 6],
    apart: 2.4,
    pace: 0.7,
    roam: [5, 9],
    near: 3,
  },
  {
    name: "sealion",
    where: ["coast"],
    often: 3,
    spots: [
      [-119, 33.6, 3.4, 4],
      [-123.4, 40, 2.4, 6],
      [-90.6, -0.4, 3, 2],
      [-64, -44, 4, 7],
      [-76, -15, 2.6, 6],
      [-73, -40, 2.4, 8],
      [137, -35.6, 5, 2],
      [17.6, -31, 2.6, 5],
      [170, -46, 4, 3],
      [-112, 26.6, 3, 4],
      [-60, -51.6, 4, 2],
      [148, -42, 3, 2],
    ],
    herd: [3, 6],
    apart: 1.7,
    pace: 1.2,
    roam: [2.4, 5],
    near: 3.8,
  },
  {
    name: "seal",
    where: ["coast"],
    often: 2.4,
    from: 53,
    to: 84,
    spots: [
      [-3, 56, 6, 6],
      [-66, 44, 6, 4],
      [-60, 49, 8, 4],
      [-4, 48.6, 2, 0.9],
      [-60, -64, 40, 6],
      [90, -66, 80, 5],
      [-37, -54.4, 4, 2],
    ],
    herd: [2, 4],
    apart: 1.8,
    pace: 0.8,
    roam: [2, 4.6],
    near: 3.8,
  },
  {
    name: "penguin",
    where: ["coast", "shelf"],
    often: 5,
    from: -78,
    to: -60,
    spots: [
      [-60, -52, 5, 2.4],
      [-36.6, -54.4, 4, 2],
      [18.4, -34, 2.4, 1.4],
      [-65, -44.6, 3, 4],
      [-90.8, -0.6, 2, 1],
      [-73, -40, 2.4, 6],
      [146, -40, 4, 2],
      [170, -46.6, 4, 3],
    ],
    herd: [7, 12],
    apart: 1,
    pace: 1.8,
    roam: [4, 7],
    near: 4.2,
  },
  {
    name: "jelly",
    where: ["coast", "shelf"],
    often: 1.4,
    from: -56,
    to: 66,
    herd: [5, 9],
    apart: 2.2,
    pace: 0.12,
    roam: [1, 2.4],
    near: 4.4,
    way: "drifts",
  },
  {
    name: "otter",
    where: ["coast"],
    often: 6,
    spots: [
      [-122.4, 36.6, 2, 1.8],
      [-126, 49.4, 3, 2.4],
      [-150, 59, 9, 2.6],
      [-175, 52.6, 8, 2],
      [157, 50, 5, 4],
    ],
    herd: [2, 5],
    apart: 2.2,
    pace: 0.06,
    roam: [0.6, 1.4],
    near: 4.6,
    way: "drifts",
  },
];

/** What flies over them: near a coast, or with a school. */
export const BIRDS: readonly Species[] = [
  {
    name: "gull",
    where: ["coast", "shelf"],
    often: 4,
    from: 27,
    to: 74,
    spots: [
      [-66, -44, 10, 14],
      [150, -38, 16, 8],
      [20, -33, 6, 4],
    ],
    herd: [2, 5],
    apart: 2.6,
    pace: 2.6,
    roam: [5, 10],
    near: 3.6,
    way: "flies",
  },
  {
    name: "tern",
    where: ["coast", "shelf", "reef"],
    often: 3,
    from: -40,
    to: 38,
    herd: [2, 5],
    apart: 2.4,
    pace: 2.9,
    roam: [4, 9],
    near: 3.8,
    way: "flies",
  },
  {
    name: "pelican",
    where: ["coast", "fresh"],
    often: 3,
    spots: [
      [-82, 26, 8, 5],
      [-76.6, 10, 9, 6],
      [-77, -13, 3, 8],
      [-116, 30, 5, 7],
      [29.6, 44.6, 2.6, 1.6],
      [-16.6, 16, 2, 4],
      [37, -3, 5, 8],
      [135, -26, 20, 12],
    ],
    herd: [3, 5],
    apart: 2.4,
    pace: 2.2,
    roam: [6, 11],
    near: 3.4,
    way: "flies",
  },
  {
    name: "frigate",
    where: ["reef", "shelf", "coast"],
    often: 1.4,
    from: -24,
    to: 25,
    herd: [1, 2],
    apart: 5,
    pace: 2.2,
    roam: [7, 13],
    near: 3.2,
    way: "flies",
  },
  {
    name: "albatross",
    where: ["open", "shelf"],
    often: 3,
    from: -66,
    to: -36,
    spots: [
      [-177, 28, 10, 5],
      [170, 40, 20, 8],
    ],
    herd: [1, 2],
    apart: 7,
    pace: 3.4,
    roam: [11, 16],
    near: 3,
    way: "flies",
  },
  {
    name: "puffin",
    where: ["coast"],
    often: 4,
    spots: [
      [-19, 65, 7, 2.6],
      [-5, 58.6, 5, 3],
      [12, 68, 6, 4],
      [-54, 47.6, 5, 3],
      [-7, 62, 2.4, 1.4],
      [-10, 52, 2, 2],
    ],
    herd: [4, 8],
    apart: 1.4,
    pace: 3.2,
    roam: [4, 8],
    near: 4,
    way: "flies",
  },
  {
    name: "cormorant",
    where: ["coast", "fresh"],
    often: 1.6,
    from: -52,
    to: 62,
    herd: [2, 5],
    apart: 1.9,
    pace: 2.6,
    roam: [5, 9],
    near: 3.8,
    way: "flies",
  },
];

/** What people have in the water, off coasts where they live from it. */
export interface Works {
  /** Its pictures; its name for the player is `sea_works.<name>`. */
  readonly name: string;
  readonly pictures: readonly string[];
  readonly spots: readonly Spot[];
  /** How many slots of the coast have one, 0..1. */
  readonly share: number;
  /** How far off the coast, tiles. */
  readonly off: readonly [number, number];
  readonly near: number;
  /** Several of them in rows, tiles apart. */
  readonly rows?: readonly [number, number, number];
}

export const WORKS: readonly Works[] = [
  {
    name: "pots",
    pictures: ["pot1", "pot2"],
    spots: [
      [-68.6, 44, 3.4, 1.8],
      [-62, 46, 5, 3],
      [-3, 49.4, 4, 2],
      [-6, 56, 5, 5],
      [10.6, 35.4, 2, 3],
      [15, 40, 8, 5],
      [24, 38, 4, 3],
      [6, 61, 4, 5],
      [-8.6, 41, 1.8, 3],
      [139, 37, 6, 5],
      [115.6, -31, 2, 4],
      [-124, 45, 2, 5],
      [173, -41, 4, 4],
      [-14, 18, 3, 8],
      [77, 12, 6, 6],
    ],
    share: 0.2,
    off: [2, 8],
    near: 5,
    rows: [4, 1, 3.6],
  },
  {
    name: "nets",
    pictures: ["net"],
    spots: [
      [11, 36, 3, 3],
      [20, 38, 18, 5],
      [100, 10, 9, 9],
      [120, 28, 6, 9],
      [90, 20, 9, 5],
      [-15, 14, 5, 8],
      [5, 5, 9, 2],
      [80, 10, 5, 8],
      [140, 37, 5, 5],
      [-47, -25, 4, 5],
      [122, 12, 6, 6],
    ],
    share: 0.11,
    off: [3, 9],
    near: 4.6,
  },
  {
    name: "farm",
    pictures: ["cage"],
    spots: [
      [6, 61, 4, 4],
      [13, 66.6, 5, 4],
      [-6, 57.6, 2, 2],
      [-73.4, -43, 2, 4],
      [-73.6, -48, 2, 3],
      [23, 38, 4, 3],
      [27.4, 37.4, 2, 2],
      [11, 35.8, 1, 0.7],
      [15, 37, 2, 1.6],
      [-126, 50, 3, 2],
      [147.4, -43, 1.6, 1],
      [-66.8, 45, 1.4, 0.8],
      [-7, 62.1, 1.6, 0.8],
      [131, 33, 4, 2.4],
    ],
    share: 0.11,
    off: [2, 6],
    near: 3.6,
    rows: [3, 2, 4.8],
  },
  {
    name: "mussels",
    pictures: ["raft"],
    spots: [
      [-8.9, 42.6, 1, 0.9],
      [40.4, 40.6, 1, 0.7],
      [17.2, 40.5, 0.9, 0.6],
      [18, -33, 0.8, 0.6],
      [173.8, -41.2, 1.2, 0.8],
    ],
    share: 0.66,
    off: [2, 6],
    near: 3.8,
    rows: [2, 2, 6],
  },
  {
    name: "oysters",
    pictures: ["oysters"],
    spots: [
      [-1.3, 45.4, 0.9, 1.2],
      [-3, 47.6, 1.4, 0.7],
      [-1.8, 48.8, 1, 0.7],
      [132.6, 34.2, 1.4, 0.8],
      [120.4, 36, 2, 2],
      [-76.2, 38, 1, 1.4],
      [128, 34.8, 2, 0.8],
      [9.9, 37.2, 0.8, 0.5],
    ],
    share: 0.57,
    off: [1, 4],
    near: 3.8,
  },
  {
    name: "seaweed",
    pictures: ["longlines"],
    spots: [
      [126, 34.4, 2.4, 1.2],
      [122.6, 37, 2, 1.2],
      [119.8, 26, 1.6, 1.6],
      [39.6, -6, 1, 1.6],
      [120.8, 5.4, 2.4, 2],
      [123, -9.6, 2.4, 1.4],
      [141.4, 39, 1.2, 1.4],
      [12.4, 45, 0.8, 0.8],
    ],
    share: 0.53,
    off: [2, 6],
    near: 3.8,
    rows: [2, 1, 7.4],
  },
  {
    name: "charfia",
    pictures: ["charfia"],
    spots: [
      [11.2, 34.75, 1, 0.7],
      [10.6, 34.1, 0.8, 0.8],
    ],
    share: 0.9,
    off: [2, 9],
    near: 3.6,
  },
];

/** Ships everyone knows, where they lie. */
export const KNOWN_WRECKS: readonly {
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
  readonly picture: string;
}[] = [
  { name: "titanic", lon: -49.95, lat: 41.73, picture: "wreck-trade" },
  { name: "lusitania", lon: -8.55, lat: 51.4, picture: "wreck-trade" },
  { name: "bismarck", lon: -16.2, lat: 48.16, picture: "wreck-war" },
  { name: "yamato", lon: 128.07, lat: 30.37, picture: "wreck-war" },
  { name: "thistlegorm", lon: 33.92, lat: 27.7, picture: "wreck-trade" },
  { name: "mahdia", lon: 11.12, lat: 35.53, picture: "columns" },
  { name: "vasa", lon: 19.3, lat: 58.9, picture: "wreck-boat" },
  { name: "lexington", lon: 155.6, lat: -15.3, picture: "wreck-carrier" },
  { name: "belgrano", lon: -61.4, lat: -55.4, picture: "wreck-war" },
  { name: "endurance", lon: -52.4, lat: -68.7, picture: "wreck-boat" },
  { name: "erebus", lon: -98.9, lat: 68.9, picture: "wreck-boat" },
  { name: "scapa", lon: -3.1, lat: 58.7, picture: "wreck-war" },
  { name: "chuuk", lon: 151.8, lat: 7.3, picture: "wreck-trade" },
  { name: "zenobia", lon: 33.8, lat: 34.8, picture: "wreck-trade" },
];
