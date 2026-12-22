/**
 * Fauna — which animals live in which part of the world, and what each of
 * them is like. Beasts.ts puts them on the map and gives them their days;
 * their pictures are scripts/sovnation/beast_models.py's.
 *
 * Lengths are atlas pixels, PX to a tile.
 */

import atlas from "resources/atlases/beast-atlas.json";

/** One size of an animal in the atlas: grown up, or still small. */
export interface Looks {
  /** x, y, w, h of its first picture; the others stand to its right, those
   *  that look left under those that look right. */
  at: readonly number[];
  /** The middle of its feet, from its top left corner. */
  foot: readonly number[];
  /** From there to its muzzle when it eats or drinks. */
  mouth: number;
  /** From tail to chest. */
  long: number;
}

/** What two of them do together. */
export const enum Play {
  /** Two push each other, head against head. */
  Duel = 0,
  /** One runs after the other. */
  Chase = 1,
}

/** Where they are at home. */
export const enum Home {
  Meadow = 0,
  /** In a pond, or at the edge of a river. */
  Water = 1,
  /** On a beach. */
  Shore = 2,
  /** On hills and mountains, or by default in a meadow. */
  Heights = 3,
}

export interface Species {
  /** Its row in the atlas's table: its young come right after it. */
  row: number;
  name: string;
  grown: Looks;
  young: Looks;
  /** Its first coat, and how many it has. */
  coat: number;
  coats: number;
  /** Pixels a second: slowly, a leg at a time, and when they flee. */
  walk: number;
  run: number;
  /** How many live together. */
  least: number;
  most: number;
  /** From the middle of one to the middle of the next. */
  gap: number;
  play: Play;
  home: Home;
  /** They walk one behind the other. */
  file: boolean;
  /** They fly away: water is no obstacle. */
  wings: boolean;
  /** They hunt or dig rather than graze: less time with the head down. */
  roams: boolean;
  /** They run after smaller ones, now and then. */
  hunts: boolean;
  /** Nobody grazes near them. */
  fierce: boolean;
  /** They get about in jumps this long; 0 for those who walk. */
  hops: number;
}

type Ways = readonly [
  walk: number,
  run: number,
  least: number,
  most: number,
  gap: number,
  play: Play,
  home?: Home,
  more?: {
    file?: boolean;
    wings?: boolean;
    roams?: boolean;
    hunts?: boolean;
    fierce?: boolean;
    hops?: number;
  },
];

const { Duel, Chase } = { Duel: Play.Duel, Chase: Play.Chase } as const;
const { Meadow, Water, Shore, Heights } = {
  Meadow: Home.Meadow,
  Water: Home.Water,
  Shore: Home.Shore,
  Heights: Home.Heights,
} as const;
const ROAMS = { roams: true };
const FIERCE = { roams: true, fierce: true };
const HUNTS = { ...FIERCE, hunts: true };

const WAYS = {
  // ----------------------------------------------------------- kept by people
  cow: [3.2, 17, 3, 4, 17, Duel],
  ox: [3.2, 17, 2, 4, 17, Duel],
  buffalo: [3.2, 16, 2, 4, 17, Duel],
  yak: [3.2, 16, 2, 4, 17, Duel, Heights],
  horse: [4, 32, 2, 4, 17, Chase],
  donkey: [3.6, 22, 2, 3, 17, Chase],
  ewe: [3.2, 18, 3, 5, 15, Duel],
  goat: [3.6, 21, 3, 4, 15, Duel, Heights],
  pig: [3.2, 16, 2, 4, 16, Chase, Meadow, ROAMS],
  llama: [3.6, 21, 3, 4, 16, Chase, Heights],
  camel: [3.6, 21, 3, 4, 17, Chase, Meadow, { file: true }],
  bactrian: [3.6, 20, 2, 4, 17, Chase, Meadow, { file: true }],
  // --------------------------------------------------------------- the wild
  deer: [4, 31, 2, 4, 17, Duel],
  gazelle: [4, 36, 3, 5, 16, Duel],
  oryx: [3.6, 28, 2, 4, 17, Duel],
  ibex: [3.6, 24, 2, 4, 16, Duel, Heights],
  reindeer: [3.6, 26, 3, 5, 17, Duel],
  moose: [3.6, 24, 1, 2, 17, Duel],
  bison: [3.2, 21, 3, 5, 17, Duel],
  boar: [3.6, 23, 2, 4, 17, Duel, Meadow, ROAMS],
  bear: [3.2, 22, 1, 2, 17, Duel, Meadow, FIERCE],
  icebear: [3.2, 22, 1, 2, 17, Duel, Meadow, FIERCE],
  panda: [3, 13, 1, 2, 17, Chase],
  fox: [4, 29, 1, 3, 17, Chase, Meadow, HUNTS],
  fennec: [4, 28, 2, 3, 16, Chase, Meadow, ROAMS],
  whitefox: [4, 28, 1, 3, 17, Chase, Meadow, ROAMS],
  wolf: [4, 30, 2, 4, 17, Chase, Meadow, HUNTS],
  hare: [6, 34, 2, 4, 10, Duel, Meadow, { hops: 8 }],
  zebra: [3.6, 30, 3, 5, 16, Chase],
  giraffe: [3.6, 24, 2, 3, 17, Duel],
  elephant: [3.2, 17, 2, 4, 20, Duel, Meadow, { file: true }],
  rhino: [3.2, 22, 1, 2, 17, Duel],
  hippo: [3, 15, 2, 3, 17, Duel, Water],
  lion: [3.2, 28, 2, 4, 17, Chase, Meadow, HUNTS],
  tiger: [3.6, 28, 1, 2, 17, Chase, Meadow, HUNTS],
  leopard: [3.6, 29, 1, 2, 17, Chase, Meadow, HUNTS],
  irbis: [3.6, 28, 1, 2, 17, Chase, Heights, HUNTS],
  capybara: [3.2, 17, 3, 5, 17, Chase, Water],
  monkey: [4, 25, 3, 5, 13, Chase, Meadow, ROAMS],
  kangaroo: [8, 30, 2, 4, 17, Duel, Meadow, { hops: 12 }],
  ostrich: [4, 33, 2, 4, 14, Chase],
  emu: [4, 32, 2, 4, 14, Chase],
  rhea: [4, 32, 2, 4, 14, Chase],
  flamingo: [3, 26, 3, 5, 11, Duel, Water, { wings: true }],
  crane: [3, 26, 2, 3, 11, Duel, Water, { wings: true }],
  stork: [3, 26, 2, 3, 11, Duel, Water, { wings: true }],
  penguin: [3, 12, 4, 5, 7, Chase, Shore],
} as const satisfies Record<string, Ways>;

export type SpeciesName = keyof typeof WAYS;

/** Every animal of the atlas, in its order. */
export const SPECIES: readonly Species[] = atlas.beasts.map((b, i) => {
  const ways: Ways | undefined = (WAYS as Record<string, Ways>)[b.name];
  if (ways === undefined) throw new Error(`Nobody knows how a ${b.name} lives`);
  const [walk, run, least, most, gap, play, home = Meadow, more = {}] = ways;
  return {
    row: 2 * i,
    name: b.name,
    grown: b.grown,
    young: b.young,
    coat: b.coats[0],
    coats: b.coats[1],
    ...{ walk, run, least, most, gap, play, home },
    file: more.file === true,
    wings: more.wings === true,
    roams: more.roams === true,
    hunts: more.hunts === true,
    fierce: more.fierce === true,
    hops: more.hops ?? 0,
  };
});
const byName = new Map(SPECIES.map((s) => [s.name, s]));

export function species(name: SpeciesName): Species {
  const found = byName.get(name);
  if (found === undefined) throw new Error(`No picture of a ${name}`);
  return found;
}

export interface Region {
  /** Its animals, the most common first. */
  of: readonly SpeciesName[];
  /** How many of its pastures have some, 0..1. */
  life: number;
}

const land = (life: number, ...of: SpeciesName[]): Region => ({ of, life });

/** By the name of the style (Styles.ts): what people keep there, then what
 *  runs free. */
export const FAUNA: Readonly<Record<string, Region>> = {
  british: land(0.84, "ewe", "cow", "horse", "deer", "fox", "hare"),
  french: land(0.84, "cow", "horse", "ewe", "deer", "boar", "hare", "stork"),
  dutch: land(0.84, "cow", "ewe", "horse", "stork", "hare"),
  central: land(0.82, "cow", "horse", "pig", "deer", "boar", "stork", "hare"),
  alpine: land(0.82, "cow", "goat", "ewe", "ibex", "deer", "hare"),
  iberian: land(0.78, "ox", "ewe", "pig", "horse", "ibex", "stork"),
  italian: land(0.8, "ox", "goat", "ewe", "boar", "horse", "fox"),
  aegean: land(0.78, "goat", "ewe", "donkey", "boar", "hare"),
  ottoman: land(0.78, "ewe", "goat", "horse", "donkey", "stork", "wolf"),
  slavic: land(0.8, "cow", "horse", "bear", "bison", "boar", "wolf", "crane"),
  nordic: land(0.76, "reindeer", "ewe", "moose", "bear", "fox", "hare"),
  arctic: land(0.64, "reindeer", "icebear", "whitefox"),
  siberian: land(0.7, "reindeer", "horse", "bear", "moose", "wolf", "tiger"),
  maghreb: land(0.74, "goat", "ewe", "donkey", "horse", "gazelle", "boar"),
  tunisian: land(0.76, "ewe", "goat", "donkey", "camel", "gazelle", "flamingo"),
  jerid: land(0.7, "camel", "goat", "donkey", "gazelle", "fennec"),
  saharan: land(0.64, "camel", "goat", "gazelle", "fennec", "oryx"),
  nile: land(0.7, "buffalo", "camel", "donkey", "goat", "flamingo"),
  levant: land(0.72, "goat", "ewe", "donkey", "camel", "gazelle", "ibex"),
  gulf: land(0.64, "camel", "goat", "oryx", "gazelle", "fennec"),
  persian: land(0.7, "ewe", "goat", "camel", "gazelle", "ibex", "leopard"),
  steppe: land(0.78, "horse", "ewe", "bactrian", "wolf", "gazelle", "crane"),
  indian: land(0.8, "ox", "buffalo", "elephant", "deer", "tiger", "monkey"),
  dravidian: land(0.8, "ox", "buffalo", "elephant", "leopard", "monkey"),
  himalayan: land(0.74, "yak", "goat", "ibex", "irbis", "horse"),
  siamese: land(0.82, "buffalo", "pig", "elephant", "tiger", "monkey"),
  malay: land(0.82, "buffalo", "pig", "elephant", "rhino", "tiger", "monkey"),
  chinese: land(0.8, "buffalo", "pig", "ox", "panda", "deer", "crane"),
  korean: land(0.78, "ox", "pig", "deer", "boar", "crane"),
  japanese: land(0.8, "ox", "deer", "monkey", "fox", "crane", "boar"),
  sahel: land(0.72, "goat", "ox", "camel", "giraffe", "ostrich", "gazelle"),
  savanna: land(
    0.88,
    ...(["ox", "goat", "zebra", "giraffe", "elephant"] as const),
    ...(["lion", "gazelle", "rhino", "hippo", "ostrich"] as const),
  ),
  guinean: land(0.8, "goat", "ox", "elephant", "monkey", "buffalo", "hippo"),
  cape: land(
    0.8,
    ...(["ox", "ewe", "zebra", "ostrich"] as const),
    ...(["lion", "oryx", "rhino", "penguin"] as const),
  ),
  australian: land(0.7, "ewe", "kangaroo", "kangaroo", "emu", "horse"),
  polynesian: land(0.78, "ewe", "goat", "pig", "horse"),
  atlantic: land(0.8, "cow", "horse", "deer", "bear", "fox", "hare"),
  western: land(0.78, "ox", "horse", "bison", "bison", "wolf", "deer"),
  canadian: land(0.76, "horse", "cow", "moose", "bear", "deer", "wolf"),
  mexican: land(0.76, "donkey", "ox", "goat", "horse", "hare", "flamingo"),
  caribbean: land(0.8, "goat", "pig", "horse", "monkey", "flamingo"),
  andean: land(0.78, "llama", "llama", "ewe", "deer", "leopard", "flamingo"),
  amazonian: land(0.84, "ox", "pig", "capybara", "monkey", "leopard"),
  brazilian: land(0.82, "ox", "horse", "capybara", "rhea", "monkey", "leopard"),
  platine: land(0.78, "ox", "horse", "ewe", "llama", "rhea", "penguin"),
};
