/** What the materials of place_kit.py look like, by part of the world. */

import { PLACE_MATERIALS } from "./PlaceAtlas";
import { REGION_COUNT } from "./Regions";

type Rgb8 = readonly [number, number, number];

const PLAIN: Readonly<Record<string, Rgb8>> = {
  nothing: [0, 0, 0],
  shadow: [0, 0, 0],
  ink: [52, 38, 52],
  main: [200, 100, 90],
  side: [140, 44, 56],
  roof: [198, 98, 62],
  roof2: [122, 128, 146],
  flat: [190, 182, 170],
  wall: [240, 224, 194],
  wall2: [222, 178, 128],
  brick: [170, 88, 70],
  stone: [226, 216, 196],
  concrete: [170, 168, 170],
  glass: [92, 138, 176],
  window: [70, 88, 124],
  door: [96, 62, 48],
  wood: [150, 104, 64],
  steel: [168, 174, 186],
  white: [248, 244, 234],
  black: [44, 42, 54],
  gold: [240, 190, 70],
  lamp: [255, 70, 60],
  hazard: [248, 196, 48],
  leaf: [104, 150, 68],
  leaf2: [58, 110, 78],
  grass: [140, 170, 84],
  water: [84, 164, 206],
  soil: [140, 100, 68],
  crop: [226, 190, 84],
  hay: [238, 206, 110],
  paving: [196, 186, 172],
  asphalt: [104, 100, 110],
  rust: [160, 84, 52],
  fire: [255, 160, 50],
  acid: [150, 220, 70],
  rock: [150, 140, 136],
  copper: [104, 168, 148],
  red: [190, 56, 50],
};

/** What differs from the temperate lands, in the order of Region. */
const LOCAL: readonly Readonly<Record<string, Rgb8>>[] = [
  {},
  // Arid: sand and lime, blue doors, dusty green.
  {
    roof: [216, 158, 98],
    roof2: [236, 226, 204],
    flat: [232, 214, 178],
    wall: [246, 236, 212],
    wall2: [226, 190, 140],
    door: [58, 108, 150],
    leaf: [122, 150, 70],
    leaf2: [92, 128, 70],
    copper: [72, 160, 176],
  },
  // The east: blue-grey and green tiles, plaster, red wood.
  {
    roof: [86, 108, 128],
    roof2: [70, 128, 112],
    flat: [186, 182, 176],
    wall: [238, 228, 208],
    wall2: [206, 172, 136],
    door: [150, 52, 46],
    leaf: [112, 156, 74],
    leaf2: [206, 128, 146], // cherry trees
  },
  // The tropics: tin and pastel.
  {
    roof: [220, 120, 72],
    roof2: [176, 190, 186],
    flat: [206, 190, 164],
    wall: [246, 214, 160],
    wall2: [150, 200, 190],
    brick: [214, 126, 108],
    leaf: [84, 160, 76],
    leaf2: [46, 124, 76],
  },
  // The north: red wood, dark roofs, dark firs.
  {
    roof: [92, 88, 104],
    roof2: [116, 132, 146],
    flat: [214, 218, 226],
    wall: [178, 70, 58],
    wall2: [226, 196, 120],
    leaf: [64, 112, 88],
    leaf2: [44, 92, 80],
  },
  // The new world: shingles and brick.
  {
    roof: [126, 104, 96],
    roof2: [104, 118, 140],
    wall: [240, 232, 214],
    wall2: [182, 192, 200],
    brick: [176, 84, 62],
    leaf: [120, 150, 64],
    leaf2: [66, 116, 74],
  },
];

/** RGBA8, a material a column, a region a row. */
export function paintsOf(): Uint8Array {
  const wide = PLACE_MATERIALS.length;
  const out = new Uint8Array(wide * REGION_COUNT * 4);
  for (let r = 0; r < REGION_COUNT; r++) {
    PLACE_MATERIALS.forEach((name, m) => {
      const c = LOCAL[r][name] ?? PLAIN[name];
      if (c === undefined) throw new Error(`No paint for ${name}`);
      out.set([...c, 255], (r * wide + m) * 4);
    });
  }
  return out;
}
