/** What the materials of place_kit.py look like, by part of the world. */

import { PLACE_MATERIALS } from "./PlaceAtlas";
import { type Rgb8, STYLES } from "./Styles";
import { WAYS } from "./Ways";

const PLAIN: Readonly<Record<string, Rgb8>> = {
  nothing: [0, 0, 0],
  shadow: [0, 0, 0],
  ink: [52, 38, 52],
  // Never seen: a country's own colours.
  main: [200, 100, 90],
  side: [140, 44, 56],
  roof: [198, 98, 62],
  roof2: [122, 128, 146],
  flat: [200, 190, 176],
  wall: [240, 224, 194],
  wall2: [222, 178, 128],
  brick: [170, 88, 70],
  stone: [230, 220, 202],
  concrete: [178, 176, 178],
  glass: [96, 146, 186],
  window: [74, 94, 130],
  door: [96, 62, 48],
  wood: [150, 104, 64],
  steel: [172, 178, 190],
  white: [250, 246, 238],
  black: [44, 42, 54],
  gold: [240, 190, 70],
  lamp: [255, 70, 60],
  hazard: [248, 196, 48],
  leaf: [104, 150, 68],
  leaf2: [58, 110, 78],
  grass: [140, 170, 84],
  water: [84, 164, 206],
  soil: [178, 138, 98],
  crop: [226, 190, 84],
  hay: [238, 206, 110],
  paving: [206, 194, 176],
  asphalt: [124, 118, 128],
  rust: [160, 84, 52],
  fire: [255, 160, 50],
  acid: [150, 220, 70],
  rock: [150, 140, 136],
  copper: [104, 168, 148],
  red: [190, 56, 50],
  smoke: [236, 232, 234],
  soot: [74, 66, 78],
  // The colour of each trade.
  barn: [184, 62, 48],
  sky: [92, 158, 212],
  navy: [48, 76, 128],
  olive: [118, 126, 78],
  olive2: [160, 154, 104],
  bloom: [236, 126, 170],
  // The wonders.
  marble: [252, 242, 222],
  clay: [214, 116, 72],
  purple: [148, 44, 122],
  deep: [46, 118, 178],
  jade: [70, 156, 128],
  sand: [232, 200, 138],
  snow: [246, 250, 255],
  iron: [172, 122, 88],
  mud: [214, 158, 104],
  // The influences.
  bordeaux: [132, 40, 62],
  canvas: [158, 156, 150],
  slate: [104, 108, 118],
};
/** These let a little through. */
const THIN: Readonly<Record<string, number>> = { smoke: 150, soot: 150 };

function ways(style: string) {
  const { line, verge } = WAYS[style];
  return { line, verge };
}

/** The style of what is no country's: the wonders. */
export const PLAIN_STYLE = STYLES.length;
export const PAINT_ROWS = STYLES.length + 1;

/** RGBA8, a material a column, a style a row, PLAIN_STYLE last. */
export function paintsOf(): Uint8Array {
  const wide = PLACE_MATERIALS.length;
  const out = new Uint8Array(wide * PAINT_ROWS * 4);
  const rows = STYLES.map(({ name, paint }) => ({ ...ways(name), ...paint }));
  [...rows, ways(STYLES[0].name)].forEach((own, r) => {
    PLACE_MATERIALS.forEach((name, m) => {
      const c = (own as Record<string, Rgb8 | undefined>)[name] ?? PLAIN[name];
      if (c === undefined) throw new Error(`No paint for ${name}`);
      out.set([...c, THIN[name] ?? 255], (r * wide + m) * 4);
    });
  });
  return out;
}

export function material(name: string): number {
  const m = PLACE_MATERIALS.indexOf(name);
  if (m < 0) throw new Error(`No material ${name}`);
  return m;
}
