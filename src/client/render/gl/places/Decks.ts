/**
 * What lives between the towns, and where. The land is cut in glades
 * (Wild.ts); each one draws its kind of life from two decks: one the whole
 * world shares, and the one of its own part of the world. What it draws grows
 * with the years: a herd first, then its keeper's hut, then a village.
 *
 * Lengths are atlas pixels, PX to a tile.
 */

import { Dress, Ground } from "./Plan";
import { Lay } from "./Styles";

/** How long people have lived there. */
export const enum Age {
  /** From the first day, on nobody's land too. */
  Wild = 0,
  /** Held for some minutes. */
  Settled = 1,
  /** For long, with a town not too far off. */
  Grown = 2,
  /** The last part of the game, near towns. */
  Modern = 3,
}

type Names = readonly string[];

/**
 * Things to put somewhere in the scene. Names that begin with @ are the
 * region's own: @house, @tree, @heart, and @beast, @game from its deck.
 */
export interface Put {
  put: Names;
  /** How many, 1 if not said. */
  n?: readonly [least: number, most: number];
  /** At most this far from the middle; 0: right there. */
  within?: number;
  /** One beside the other, in a line. */
  file?: boolean;
  /** A patch of trodden earth under it. */
  yard?: boolean;
  /** Seen from this zoom on. */
  least?: number;
  /** Wanders this many times ROAM pixels away. */
  roam?: number;
  /** Shows for a moment every now and then. */
  rare?: boolean;
  /** Floats: needs water all around. */
  wet?: boolean;
}
export interface Spread {
  lay: Ground;
  w: number;
  h: number;
  of?: string;
  dress?: Dress | Lay;
  /** Off the middle. */
  at?: readonly [number, number];
}
export type Piece = Put | Spread;

export type Where =
  /** Low land, away from the sea or not. */
  | "plain"
  /** Anywhere but the peaks. */
  | "land"
  | "hills"
  | "peaks"
  /** Low land with the sea in sight. */
  | "coast"
  | "sea"
  /** The open sea. */
  | "deep";

export interface Kind {
  where: Where;
  /** What it looks like from each age on, the youngest first. */
  ages: readonly (readonly [Age, readonly Piece[]])[];
  /** Whether people live there: war burns it. */
  lived?: boolean;
  /** Only between these latitudes, or these longitudes. */
  lat?: readonly [number, number];
  lon?: readonly [number, number];
}

// ------------------------------------------------------------------- pieces

const herd = (of: Names, least = 4, most = 6): Put => ({
  put: of,
  n: [least, most],
  within: 22,
  roam: 3,
  least: 3.6,
});
const some = (of: Names, least: number, most: number, within = 24): Put => ({
  put: of,
  n: [least, most],
  within,
  least: 3,
});
const one = (of: string, yard = false): Put => ({
  put: [of],
  within: 0,
  yard,
  least: 2.6,
});
const homes = (least: number, most: number, of: Names = ["@house"]): Put => ({
  put: of,
  n: [least, most],
  within: 26,
  yard: true,
  least: 2.7,
});
const pond = (w: number, h: number): Spread => ({ lay: Ground.Pond, w, h });
const bloom = (w: number, h: number, dress = Dress.Plain): Spread => ({
  lay: Ground.Bloom,
  w,
  h,
  dress,
});
const rows = (w: number, h: number): Spread => ({ lay: Ground.Rows, w, h });
const crops = (w: number, h: number, lay: Lay = Lay.Strips): Spread => ({
  lay: Ground.Fields,
  w,
  h,
  dress: lay,
});

const wild = (...pieces: Piece[]) => [[Age.Wild, pieces]] as const;
const settled = (...pieces: Piece[]) => [[Age.Settled, pieces]] as const;

// -------------------------------------------------------------------- kinds

/** Everywhere. */
const COMMON = {
  game: {
    where: "land",
    ages: wild(some(["@tree"], 2, 3, 26), herd(["@game"], 3, 5)),
  },
  /** From a herd to a farm. */
  pasture: {
    where: "land",
    lived: true,
    ages: [
      [Age.Settled, [herd(["@beast"], 4, 6)]],
      [Age.Grown, [homes(1, 1), herd(["@beast"], 5, 7), some(["@tree"], 1, 2)]],
    ],
  },
  /** From two houses to a village with its own square. */
  hamlet: {
    where: "land",
    lived: true,
    ages: [
      [Age.Settled, [homes(2, 2), some(["@tree"], 1, 2)]],
      [Age.Grown, [one("@heart", true), homes(2, 3), some(["@tree"], 2, 3)]],
      [
        Age.Modern,
        [one("@heart", true), homes(4, 5), some(["@tree"], 3, 5, 32)],
      ],
    ],
  },
  orchard: {
    where: "plain",
    lived: true,
    ages: [
      [Age.Settled, [one("orchard")]],
      [Age.Grown, [one("orchard"), homes(1, 1)]],
    ],
  },
  field: {
    where: "plain",
    lived: true,
    ages: [
      [Age.Settled, [crops(66, 54), homes(1, 1)]],
      [Age.Grown, [crops(82, 66), homes(1, 2), some(["@tree"], 1, 2)]],
    ],
  },
  camp: {
    where: "land",
    lived: true,
    ages: [
      [Age.Settled, [one("camp"), some(["@tree"], 2, 3)]],
      [Age.Grown, [one("well"), homes(2, 3), some(["@tree"], 1, 3)]],
    ],
  },
  /** The wind has always worked there. */
  windfarm: {
    where: "land",
    ages: [
      [Age.Modern, [{ put: ["turbine"], n: [3, 4], within: 26, least: 2.2 }]],
    ],
  },
  sunfarm: { where: "plain", ages: [[Age.Modern, [one("panels")]]] },
  watertower: {
    where: "plain",
    lived: true,
    ages: [[Age.Grown, [one("watertower"), homes(2, 3)]]],
  },
  pitch: {
    where: "plain",
    lived: true,
    ages: [[Age.Grown, [one("pitch"), homes(1, 2)]]],
  },
  balloon: {
    where: "land",
    ages: [
      [
        Age.Grown,
        [{ put: ["balloon"], n: [1, 2], within: 24, roam: 10, least: 2.2 }],
      ],
    ],
  },
  // ------------------------------------------------------------- the shore
  fishers: {
    where: "coast",
    lived: true,
    ages: [
      [
        Age.Settled,
        [
          homes(2, 2),
          { put: ["boats"], n: [1, 2], within: 44, wet: true, least: 3 },
        ],
      ],
      [
        Age.Grown,
        [
          homes(3, 5),
          { put: ["boats"], n: [2, 3], within: 44, wet: true, least: 3 },
        ],
      ],
    ],
  },
  beach: {
    where: "coast",
    lat: [-40, 47],
    ages: [[Age.Grown, [one("beach"), some(["@tree"], 1, 3)]]],
  },
  lighthouse: { where: "coast", ages: settled(one("lighthouse")) },
  dolphins: {
    where: "sea",
    lat: [-48, 48],
    ages: wild({ put: ["dolphins"], within: 10, wet: true, rare: true }),
  },
  whale: {
    where: "deep",
    ages: wild({ put: ["whale"], within: 10, wet: true, rare: true }),
  },
  iceberg: {
    where: "deep",
    lat: [61, 90],
    ages: wild({
      put: ["iceberg", "iceberg2"],
      n: [1, 3],
      within: 34,
      wet: true,
      least: 1.8,
    }),
  },
} as const satisfies Record<string, Kind>;

const boat = (of: string): Kind => ({
  where: "sea",
  ages: wild({
    put: [of],
    n: [1, 2],
    within: 26,
    wet: true,
    roam: 6,
    least: 3,
  }),
});

/** Of one part of the world, or of a few. */
const OWN = {
  sailboat: boat("sailboat"),
  dhow: boat("dhow"),
  felucca: boat("felucca"),
  junk: boat("junk"),
  canoe: boat("canoe"),
  // ---------------------------------------------------------------- Europe
  stones: { where: "land", ages: wild(one("stones"), herd(["ewe"], 3, 4)) },
  flock: {
    where: "land",
    lived: true,
    ages: [
      [Age.Settled, [herd(["ewe"], 6, 8)]],
      [Age.Grown, [herd(["ewe"], 6, 8), one("bothy")]],
    ],
  },
  oldtower: {
    where: "land",
    ages: wild(one("oldtower"), some(["@tree"], 2, 4)),
  },
  flowers: { where: "plain", ages: settled(bloom(66, 52), homes(1, 1)) },
  meadow: { where: "land", ages: wild(bloom(40, 32), some(["@tree"], 1, 3)) },
  tulips: {
    where: "plain",
    lived: true,
    ages: [
      [Age.Settled, [bloom(72, 54, Dress.Lane), one("windmill")]],
      [Age.Grown, [bloom(84, 60, Dress.Lane), one("windmill"), homes(1, 2)]],
    ],
  },
  mills: {
    where: "plain",
    ages: [
      [Age.Settled, [{ put: ["windmill"], n: [2, 3], within: 26, least: 2.6 }]],
      [Age.Modern, [{ put: ["turbine"], n: [3, 4], within: 26, least: 2.2 }]],
    ],
  },
  vines: {
    where: "land",
    lived: true,
    ages: [
      [Age.Settled, [rows(60, 48)]],
      [Age.Grown, [rows(74, 58), homes(1, 2), some(["cypress"], 1, 3)]],
    ],
  },
  olives: { where: "land", ages: settled(some(["olivetree"], 9, 13, 28)) },
  cypresses: {
    where: "land",
    lived: true,
    ages: settled(homes(1, 1), {
      put: ["cypress"],
      n: [5, 7],
      within: 26,
      file: true,
      least: 3,
    }),
  },
  ruins: { where: "land", ages: wild(one("columns"), some(["@tree"], 1, 3)) },
  alp: {
    where: "hills",
    lived: true,
    ages: [
      [Age.Wild, [herd(["goat"], 4, 6), some(["fir"], 3, 5)]],
      [Age.Settled, [homes(1, 2, ["chalet"]), herd(["cow"], 4, 5)]],
      [
        Age.Grown,
        [homes(3, 4, ["chalet"]), herd(["cow"], 4, 6), some(["fir"], 3, 5)],
      ],
    ],
  },
  peak: { where: "peaks", ages: wild(one("rocks"), herd(["goat"], 3, 4)) },
  haystacks: {
    where: "plain",
    ages: settled(
      { put: ["haystacks"], n: [2, 3], within: 24, least: 3 },
      herd(["horse"], 2, 3),
    ),
  },
  chimneys: {
    where: "land",
    ages: [
      [Age.Wild, [one("chimneys")]],
      [
        Age.Grown,
        [
          one("chimneys"),
          { put: ["balloon"], n: [2, 3], within: 30, roam: 8, least: 2.2 },
        ],
      ],
    ],
  },
  // -------------------------------------------------------------- the cold
  geyser: { where: "land", lon: [-180, -12], ages: wild(one("geyser")) },
  racks: {
    where: "coast",
    lived: true,
    ages: settled(homes(2, 3), { put: ["racks"], within: 30, least: 3 }),
  },
  reindeer: { where: "land", ages: wild(herd(["reindeer"], 6, 9)) },
  igloos: {
    where: "land",
    lived: true,
    ages: settled({ put: ["igloo"], n: [2, 3], within: 22, least: 3 }),
  },
  icebears: { where: "land", ages: wild(herd(["icebear"], 1, 3)) },
  bears: {
    where: "land",
    ages: wild(herd(["bear"], 1, 2), some(["fir"], 2, 4)),
  },
  moose: {
    where: "land",
    ages: wild(some(["fir", "fir2"], 4, 6), herd(["moose"], 2, 3)),
  },
  herders: {
    where: "land",
    lived: true,
    ages: settled(one("chum"), herd(["reindeer"], 5, 7)),
  },
  penguins: {
    where: "coast",
    lat: [-90, -30],
    ages: wild({
      put: ["penguin"],
      n: [6, 10],
      within: 16,
      roam: 1,
      least: 3.6,
    }),
  },
  // ------------------------------------------------------------ the desert
  oasis: {
    where: "land",
    ages: [
      [Age.Wild, [pond(30, 20), some(["palm"], 5, 8, 24)]],
      [Age.Settled, [pond(30, 20), some(["palm"], 6, 9, 26), homes(1, 2)]],
      [Age.Grown, [pond(34, 22), some(["palm"], 8, 11, 30), homes(3, 4)]],
    ],
  },
  caravan: {
    where: "land",
    ages: wild({ put: ["camel"], n: [5, 7], file: true, roam: 11, least: 3 }),
  },
  tents: {
    where: "land",
    lived: true,
    ages: settled(one("blacktent"), herd(["camel", "goat"], 3, 5)),
  },
  sphinx: { where: "land", ages: wild(one("sphinx")) },
  // --------------------------------------------------------------- Tunisia
  aqueduct: {
    where: "plain",
    ages: wild(one("aqueduct"), some(["olivetree"], 2, 4)),
  },
  potters: {
    where: "land",
    lived: true,
    ages: [
      [Age.Settled, [one("pottery", true)]],
      [Age.Grown, [one("pottery", true), homes(2, 3)]],
    ],
  },
  peppers: {
    where: "plain",
    lived: true,
    ages: settled(one("peppers"), homes(1, 2), some(["olivetree"], 1, 3)),
  },
  pits: {
    where: "land",
    lived: true,
    ages: settled({
      put: ["matmata"],
      n: [2, 3],
      within: 24,
      least: 2.7,
    }),
  },
  mesa: { where: "land", ages: wild(one("mesa"), some(["bush"], 1, 3)) },
  // -------------------------------------------------------------- the East
  yurts: {
    where: "land",
    lived: true,
    ages: [
      [Age.Settled, [homes(2, 3, ["yurt"]), herd(["horse", "horse2"], 3, 5)]],
      [Age.Grown, [homes(4, 6, ["yurt"]), herd(["horse", "horse2"], 5, 7)]],
    ],
  },
  horses: { where: "land", ages: wild(herd(["horse", "horse2"], 6, 9)) },
  gopuram: {
    where: "land",
    lived: true,
    ages: settled(one("gopuram", true), homes(2, 3), herd(["ox"], 2, 3)),
  },
  elephants: {
    where: "land",
    ages: wild(some(["@tree"], 3, 5), herd(["elephant"], 3, 5)),
  },
  tea: { where: "land", ages: settled(rows(72, 56), homes(1, 1)) },
  terraces: {
    where: "land",
    lived: true,
    ages: settled(crops(78, 62, Lay.Paddies), homes(1, 2)),
  },
  paddies: {
    where: "plain",
    lived: true,
    ages: [
      [Age.Settled, [crops(72, 56, Lay.Paddies), herd(["buffalo"], 2, 3)]],
      [
        Age.Grown,
        [crops(84, 64, Lay.Paddies), homes(2, 3), herd(["buffalo"], 2, 3)],
      ],
    ],
  },
  yaks: { where: "hills", ages: wild(herd(["yak"], 5, 7)) },
  prayers: {
    where: "hills",
    ages: wild(one("flags"), some(["@tree"], 1, 2)),
  },
  losttemple: {
    where: "land",
    ages: wild(one("losttemple"), some(["@tree"], 2, 4)),
  },
  karst: {
    where: "land",
    ages: wild({ put: ["karst"], n: [1, 2], within: 22, least: 2.4 }),
  },
  shrine: {
    where: "land",
    ages: settled(one("shrine", true), some(["blossom", "@tree"], 3, 4)),
  },
  stilts: {
    where: "coast",
    lived: true,
    ages: settled({ put: ["stilts"], n: [1, 2], within: 30, least: 2.6 }),
  },
  // ------------------------------------------------------ the great plains
  savanna: {
    where: "land",
    ages: wild(
      some(["acacia"], 2, 4, 28),
      herd(["zebra", "giraffe", "zebra"], 4, 6),
    ),
  },
  waterhole: {
    where: "land",
    ages: wild(
      pond(24, 15),
      some(["acacia"], 1, 2, 28),
      herd(["elephant", "zebra", "giraffe"], 3, 5),
    ),
  },
  ostriches: { where: "land", ages: wild(herd(["ostrich"], 4, 6)) },
  kraal: {
    where: "land",
    lived: true,
    ages: settled(one("kraal", true), herd(["ox"], 3, 4)),
  },
  kangaroos: {
    where: "land",
    ages: wild(herd(["kangaroo"], 4, 6), some(["@tree"], 1, 2)),
  },
  station: {
    where: "plain",
    lived: true,
    ages: settled(homes(1, 1), herd(["ewe"], 7, 9)),
  },
  moai: { where: "coast", ages: wild(one("moai")) },
  bisons: { where: "plain", ages: wild(herd(["bison"], 7, 10)) },
  totems: {
    where: "land",
    lived: true,
    ages: settled(
      one("totem"),
      homes(1, 2, ["longhouse"]),
      some(["fir"], 2, 4),
    ),
  },
  loggers: {
    where: "land",
    lived: true,
    ages: [
      [Age.Wild, [some(["fir"], 2, 4)]],
      [Age.Settled, [one("logs"), homes(1, 1, ["cabin"])]],
    ],
  },
  stadium: { where: "plain", ages: [[Age.Modern, [one("stadium")]]] },
  pyramid: {
    where: "land",
    ages: wild(one("junglepyramid"), some(["@tree"], 2, 4)),
  },
  llamas: { where: "land", ages: wild(herd(["llama"], 5, 7)) },
  flamingos: {
    where: "land",
    ages: wild(pond(34, 20), {
      put: ["flamingo"],
      n: [5, 8],
      within: 20,
      roam: 1,
      least: 3.6,
    }),
  },
  cattle: {
    where: "plain",
    lived: true,
    ages: [
      [Age.Settled, [herd(["ox", "cow"], 6, 9)]],
      [Age.Grown, [herd(["ox", "cow"], 7, 10), homes(1, 1)]],
    ],
  },
  coffee: {
    where: "land",
    lived: true,
    ages: settled(rows(76, 60), homes(1, 1)),
  },
} as const satisfies Record<string, Kind>;

export type KindName = keyof typeof COMMON | keyof typeof OWN;
export const KINDS: Readonly<Record<KindName, Kind>> = { ...COMMON, ...OWN };

/** What any part of the world may draw; a name may come more than once. */
export const SHARED: readonly KindName[] = [
  "game",
  "game",
  "pasture",
  "pasture",
  "hamlet",
  "hamlet",
  "hamlet",
  "orchard",
  "field",
  "field",
  "camp",
  "windfarm",
  "sunfarm",
  "watertower",
  "pitch",
  "balloon",
];
/** Any country may have one. */
export const SIGHTS: readonly KindName[] = ["stadium", "watertower"];
export const SHORE: readonly KindName[] = [
  "fishers",
  "fishers",
  "beach",
  "lighthouse",
];
export const WATERS: readonly KindName[] = ["dolphins", "whale", "iceberg"];

export interface Deck {
  /** What only lives here; drawn as often as what is shared. */
  own: readonly KindName[];
  /** What a traveller would go a long way to see: one here and there. */
  sights: readonly KindName[];
  /** Its kept beasts, and its wild ones. */
  beast: Names;
  game: Names;
  boat: KindName;
  /** How much of the land has something on it, 0..1. */
  life: number;
}

/** By the name of the style (Styles.ts). */
export const DECKS: Readonly<Record<string, Deck>> = {
  british: {
    own: ["flock", "flock", "meadow", "vines"],
    sights: ["stones", "oldtower"],
    beast: ["ewe", "cow"],
    game: ["deer"],
    boat: "sailboat",
    life: 0.53,
  },
  french: {
    own: ["flowers", "flowers", "vines", "vines", "mills"],
    sights: ["oldtower"],
    beast: ["cow"],
    game: ["deer"],
    boat: "sailboat",
    life: 0.55,
  },
  dutch: {
    own: ["tulips", "tulips", "mills"],
    sights: [],
    beast: ["cow"],
    game: ["deer"],
    boat: "sailboat",
    life: 0.55,
  },
  central: {
    own: ["haystacks", "flowers", "loggers"],
    sights: ["oldtower"],
    beast: ["cow", "horse"],
    game: ["deer"],
    boat: "sailboat",
    life: 0.53,
  },
  alpine: {
    own: ["alp", "alp", "peak", "meadow"],
    sights: [],
    beast: ["cow", "goat"],
    game: ["deer", "goat"],
    boat: "sailboat",
    life: 0.55,
  },
  iberian: {
    own: ["olives", "olives", "vines", "mills"],
    sights: ["oldtower"],
    beast: ["ox", "ewe"],
    game: ["horse"],
    boat: "sailboat",
    life: 0.48,
  },
  italian: {
    own: ["cypresses", "cypresses", "vines", "flowers"],
    sights: ["ruins"],
    beast: ["ox", "goat"],
    game: ["deer"],
    boat: "sailboat",
    life: 0.53,
  },
  aegean: {
    own: ["olives", "olives", "flock"],
    sights: ["ruins"],
    beast: ["goat"],
    game: ["goat"],
    boat: "sailboat",
    life: 0.48,
  },
  ottoman: {
    own: ["chimneys", "flock", "flock", "meadow"],
    sights: ["chimneys", "ruins"],
    beast: ["ewe", "goat"],
    game: ["horse"],
    boat: "sailboat",
    life: 0.48,
  },
  slavic: {
    own: ["haystacks", "flowers", "bears"],
    sights: [],
    beast: ["cow", "horse"],
    game: ["bear", "deer"],
    boat: "sailboat",
    life: 0.39,
  },
  nordic: {
    own: ["reindeer", "moose", "racks", "meadow"],
    sights: ["geyser"],
    beast: ["ewe", "reindeer"],
    game: ["moose"],
    boat: "sailboat",
    life: 0.48,
  },
  arctic: {
    own: ["igloos", "icebears", "reindeer", "racks"],
    sights: [],
    beast: ["reindeer"],
    game: ["icebear", "reindeer"],
    boat: "canoe",
    life: 0.3,
  },
  siberian: {
    own: ["herders", "herders", "bears", "moose"],
    sights: [],
    beast: ["reindeer"],
    game: ["bear", "moose"],
    boat: "sailboat",
    life: 0.35,
  },
  maghreb: {
    own: ["olives", "tents", "caravan"],
    sights: ["ruins"],
    beast: ["goat", "ewe"],
    game: ["goat"],
    boat: "dhow",
    life: 0.38,
  },
  tunisian: {
    own: ["olives", "olives", "potters", "peppers", "flock"],
    sights: ["aqueduct", "ruins", "flamingos"],
    beast: ["ewe", "goat"],
    game: ["goat"],
    boat: "felucca",
    life: 0.46,
  },
  jerid: {
    own: ["oasis", "oasis", "pits", "caravan"],
    sights: ["mesa"],
    beast: ["camel", "goat"],
    game: ["camel"],
    boat: "felucca",
    life: 0.33,
  },
  saharan: {
    own: ["oasis", "oasis", "caravan", "caravan", "tents"],
    sights: ["mesa"],
    beast: ["camel"],
    game: ["camel"],
    boat: "dhow",
    life: 0.32,
  },
  nile: {
    own: ["caravan"],
    sights: ["sphinx", "ruins"],
    beast: ["buffalo", "camel"],
    game: ["camel"],
    boat: "dhow",
    life: 0.23,
  },
  levant: {
    own: ["olives", "tents", "flock"],
    sights: ["ruins"],
    beast: ["goat", "ewe"],
    game: ["goat"],
    boat: "dhow",
    life: 0.42,
  },
  gulf: {
    own: ["oasis", "caravan", "caravan", "tents", "tents"],
    sights: [],
    beast: ["camel"],
    game: ["camel"],
    boat: "dhow",
    life: 0.32,
  },
  persian: {
    own: ["flowers", "caravan", "yurts", "flock"],
    sights: ["ruins"],
    beast: ["goat", "ewe"],
    game: ["goat"],
    boat: "dhow",
    life: 0.4,
  },
  steppe: {
    own: ["yurts", "yurts", "horses", "horses", "meadow"],
    sights: [],
    beast: ["horse", "ewe"],
    game: ["horse", "camel"],
    boat: "sailboat",
    life: 0.44,
  },
  indian: {
    own: ["gopuram", "gopuram", "elephants", "flowers", "paddies"],
    sights: [],
    beast: ["ox", "buffalo"],
    game: ["elephant", "deer"],
    boat: "dhow",
    life: 0.53,
  },
  dravidian: {
    own: ["tea", "tea", "gopuram", "elephants"],
    sights: ["losttemple"],
    beast: ["ox", "buffalo"],
    game: ["elephant"],
    boat: "dhow",
    life: 0.48,
  },
  himalayan: {
    own: ["prayers", "prayers", "yaks", "yaks", "terraces"],
    sights: [],
    beast: ["yak"],
    game: ["yak", "goat"],
    boat: "canoe",
    life: 0.44,
  },
  siamese: {
    own: ["paddies", "paddies", "elephants", "stilts"],
    sights: ["losttemple"],
    beast: ["buffalo"],
    game: ["elephant"],
    boat: "junk",
    life: 0.56,
  },
  malay: {
    own: ["terraces", "terraces", "stilts"],
    sights: ["losttemple"],
    beast: ["buffalo"],
    game: ["elephant", "buffalo"],
    boat: "canoe",
    life: 0.5,
  },
  chinese: {
    own: ["karst", "karst", "paddies", "tea"],
    sights: ["prayers"],
    beast: ["buffalo", "ox"],
    game: ["deer"],
    boat: "junk",
    life: 0.48,
  },
  korean: {
    own: ["meadow", "meadow", "shrine", "terraces"],
    sights: [],
    beast: ["ox"],
    game: ["deer"],
    boat: "junk",
    life: 0.53,
  },
  japanese: {
    own: ["shrine", "tea"],
    sights: ["shrine"],
    beast: ["ox"],
    game: ["deer"],
    boat: "junk",
    life: 0.37,
  },
  sahel: {
    own: ["caravan", "kraal"],
    sights: [],
    beast: ["goat", "ox"],
    game: ["ostrich", "giraffe"],
    boat: "canoe",
    life: 0.29,
  },
  savanna: {
    own: ["savanna", "savanna", "waterhole", "kraal", "ostriches"],
    sights: [],
    beast: ["ox", "goat"],
    game: ["zebra", "giraffe", "elephant"],
    boat: "dhow",
    life: 0.51,
  },
  guinean: {
    own: ["stilts"],
    sights: [],
    beast: ["goat"],
    game: ["elephant", "buffalo"],
    boat: "canoe",
    life: 0.32,
  },
  cape: {
    own: ["vines", "ostriches", "waterhole", "meadow", "penguins"],
    sights: [],
    beast: ["ox", "ewe"],
    game: ["zebra", "ostrich"],
    boat: "sailboat",
    life: 0.48,
  },
  australian: {
    own: ["kangaroos", "kangaroos", "station", "meadow"],
    sights: [],
    beast: ["ewe"],
    game: ["kangaroo"],
    boat: "sailboat",
    life: 0.37,
  },
  polynesian: {
    own: ["stilts", "stilts", "meadow"],
    sights: ["moai"],
    beast: ["goat"],
    game: ["goat"],
    boat: "canoe",
    life: 0.45,
  },
  atlantic: {
    own: ["loggers", "haystacks", "flowers"],
    sights: ["stadium"],
    beast: ["cow", "horse"],
    game: ["deer"],
    boat: "sailboat",
    life: 0.51,
  },
  western: {
    own: ["mesa", "bisons", "flowers"],
    sights: ["mesa", "geyser"],
    beast: ["ox", "horse"],
    game: ["bison", "horse"],
    boat: "sailboat",
    life: 0.34,
  },
  canadian: {
    own: ["totems", "loggers", "loggers", "moose", "bears"],
    sights: [],
    beast: ["horse", "cow"],
    game: ["moose", "bear"],
    boat: "canoe",
    life: 0.48,
  },
  mexican: {
    own: ["flowers"],
    sights: ["pyramid", "mesa"],
    beast: ["ox", "goat"],
    game: ["horse"],
    boat: "sailboat",
    life: 0.28,
  },
  caribbean: {
    own: ["flamingos", "coffee", "stilts"],
    sights: [],
    beast: ["goat"],
    game: ["flamingo"],
    boat: "sailboat",
    life: 0.42,
  },
  andean: {
    own: ["llamas", "llamas", "terraces", "peak", "meadow"],
    sights: [],
    beast: ["llama"],
    game: ["llama"],
    boat: "canoe",
    life: 0.44,
  },
  amazonian: {
    own: ["flamingos"],
    sights: ["pyramid"],
    beast: ["ox"],
    game: ["deer"],
    boat: "canoe",
    life: 0.39,
  },
  brazilian: {
    own: ["coffee", "coffee", "cattle"],
    sights: ["stadium"],
    beast: ["ox"],
    game: ["deer"],
    boat: "sailboat",
    life: 0.41,
  },
  platine: {
    own: ["cattle", "cattle", "horses", "penguins"],
    sights: ["stadium"],
    beast: ["ox", "horse"],
    game: ["horse", "llama"],
    boat: "sailboat",
    life: 0.41,
  },
};
