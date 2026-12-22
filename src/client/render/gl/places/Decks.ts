/**
 * What lives between the towns, and where. The land is cut in glades
 * (Wild.ts); each one draws its kind of life from two decks: one the whole
 * world shares, and the one of its own part of the world. What it draws grows
 * with the years: a hut first, then a village. The animals have a life of
 * their own (Beasts.ts); some of the land is left open for them.
 *
 * Lengths are atlas pixels, PX to a tile.
 */

import { Dress, Ground, Wood } from "./Plan";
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
 * region's own: @house, @tree, @heart.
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
  dress?: Dress | Lay | Wood;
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
const wood = (w: number, h: number): Spread => ({ lay: Ground.Forest, w, h });
/** One of many glades with nothing but trees. */
const WOODS: Spread = { lay: Ground.Forest, w: 0, h: 0, dress: Wood.Joined };
/** Whether it is a wood that joins those around it. */
export const joins = (kind: Kind): boolean =>
  kind.ages[0]?.[1].includes(WOODS) === true;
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
  wood: {
    where: "land",
    ages: wild(WOODS, some(["@tree"], 3, 5, 34)),
  },
  firwood: {
    where: "land",
    ages: wild(WOODS, some(["fir", "fir2", "fir"], 4, 7, 36)),
  },
  birchwood: {
    where: "land",
    ages: wild(WOODS, some(["birch", "fir"], 4, 7, 36)),
  },
  grove: { where: "land", ages: wild(some(["@tree"], 5, 8, 20)) },
  /** Nothing but grass: the animals like it. */
  open: { where: "land", ages: [] },
  copse: { where: "land", ages: wild(some(["@tree"], 2, 3, 26)) },
  rocks: {
    where: "hills",
    ages: wild(one("rocks"), some(["@tree"], 1, 3)),
  },
  /** Open land, then a farm. */
  pasture: {
    where: "land",
    lived: true,
    ages: [[Age.Grown, [homes(1, 1), some(["@tree"], 1, 2)]]],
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
  stones: { where: "land", ages: wild(one("stones")) },
  bothy: { where: "land", lived: true, ages: [[Age.Grown, [one("bothy")]]] },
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
      [Age.Wild, [some(["fir"], 3, 5)]],
      [Age.Settled, [homes(1, 2, ["chalet"])]],
      [Age.Grown, [homes(3, 4, ["chalet"]), some(["fir"], 3, 5)]],
    ],
  },
  peak: { where: "peaks", ages: wild(one("rocks")) },
  haystacks: {
    where: "plain",
    ages: settled({ put: ["haystacks"], n: [2, 3], within: 24, least: 3 }),
  },
  birches: { where: "land", ages: wild(some(["birch"], 9, 13, 28)) },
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
  igloos: {
    where: "land",
    lived: true,
    ages: settled({ put: ["igloo"], n: [2, 3], within: 22, least: 3 }),
  },
  thicket: {
    where: "land",
    ages: wild(wood(54, 40), some(["fir"], 2, 4)),
  },
  firs: { where: "land", ages: wild(some(["fir", "fir2"], 4, 6)) },
  herders: { where: "land", lived: true, ages: settled(one("chum")) },
  // ------------------------------------------------------------ the desert
  oasis: {
    where: "land",
    ages: [
      [Age.Wild, [pond(30, 20), some(["palm"], 5, 8, 24)]],
      [Age.Settled, [pond(30, 20), some(["palm"], 6, 9, 26), homes(1, 2)]],
      [Age.Grown, [pond(34, 22), some(["palm"], 8, 11, 30), homes(3, 4)]],
    ],
  },
  tents: { where: "land", lived: true, ages: settled(one("blacktent")) },
  palms: { where: "plain", ages: settled(some(["palm"], 9, 13, 28)) },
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
      [Age.Settled, [homes(2, 3, ["yurt"])]],
      [Age.Grown, [homes(4, 6, ["yurt"])]],
    ],
  },
  gopuram: {
    where: "land",
    lived: true,
    ages: settled(one("gopuram", true), homes(2, 3)),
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
      [Age.Settled, [crops(72, 56, Lay.Paddies)]],
      [Age.Grown, [crops(84, 64, Lay.Paddies), homes(2, 3)]],
    ],
  },
  prayers: {
    where: "hills",
    ages: wild(one("flags"), some(["@tree"], 1, 2)),
  },
  losttemple: {
    where: "land",
    ages: wild(wood(66, 48), one("losttemple"), some(["@tree"], 2, 4)),
  },
  karst: {
    where: "land",
    ages: wild({ put: ["karst"], n: [1, 2], within: 22, least: 2.4 }),
  },
  bamboo: { where: "land", ages: wild(some(["bamboo"], 5, 8, 22)) },
  shrine: {
    where: "land",
    ages: settled(one("shrine", true), some(["blossom", "@tree"], 3, 4)),
  },
  blossoms: { where: "land", ages: wild(some(["blossom"], 7, 10, 26)) },
  stilts: {
    where: "coast",
    lived: true,
    ages: settled({ put: ["stilts"], n: [1, 2], within: 30, least: 2.6 }),
  },
  // ------------------------------------------------------ the great plains
  savanna: { where: "land", ages: wild(some(["acacia"], 2, 4, 28)) },
  waterhole: {
    where: "land",
    ages: wild(pond(24, 15), some(["acacia"], 1, 2, 28)),
  },
  baobabs: {
    where: "land",
    ages: wild({ put: ["baobab"], n: [2, 3], within: 24, least: 2.6 }),
  },
  kraal: { where: "land", lived: true, ages: settled(one("kraal", true)) },
  jungle: {
    where: "land",
    ages: wild(WOODS, some(["@tree"], 5, 8, 34)),
  },
  uluru: { where: "land", ages: wild(one("reddome")) },
  station: { where: "plain", lived: true, ages: settled(homes(1, 1)) },
  moai: { where: "coast", ages: wild(one("moai")) },
  cacti: { where: "land", ages: wild(some(["cactus"], 5, 8, 26)) },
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
      [Age.Wild, [wood(66, 48), some(["fir"], 2, 4)]],
      [Age.Settled, [wood(56, 42), one("logs"), homes(1, 1, ["cabin"])]],
    ],
  },
  stadium: { where: "plain", ages: [[Age.Modern, [one("stadium")]]] },
  pyramid: {
    where: "land",
    ages: wild(wood(66, 50), one("junglepyramid"), some(["@tree"], 2, 4)),
  },
  lagoon: { where: "land", ages: wild(pond(34, 20)) },
  ranch: { where: "plain", lived: true, ages: [[Age.Grown, [homes(1, 1)]]] },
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
  "grove",
  "grove",
  "copse",
  "copse",
  "rocks",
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
  boat: KindName;
  /** How much of the land has something on it, 0..1. */
  life: number;
  /** What its woods are, and how much of the land they cover; none in deserts. */
  woods: KindName | null;
  wooded: number;
}

/** By the name of the style (Styles.ts). */
export const DECKS: Readonly<Record<string, Deck>> = {
  british: {
    own: ["bothy", "bothy", "meadow", "vines"],
    sights: ["stones", "oldtower"],
    boat: "sailboat",
    life: 0.6,
    woods: "wood",
    wooded: 0.3,
  },
  french: {
    own: ["flowers", "flowers", "vines", "vines", "mills"],
    sights: ["oldtower"],
    boat: "sailboat",
    life: 0.62,
    woods: "wood",
    wooded: 0.32,
  },
  dutch: {
    own: ["tulips", "tulips", "mills"],
    sights: [],
    boat: "sailboat",
    life: 0.62,
    woods: "wood",
    wooded: 0.24,
  },
  central: {
    own: ["haystacks", "flowers", "loggers"],
    sights: ["oldtower"],
    boat: "sailboat",
    life: 0.6,
    woods: "wood",
    wooded: 0.38,
  },
  alpine: {
    own: ["alp", "alp", "peak", "meadow"],
    sights: [],
    boat: "sailboat",
    life: 0.62,
    woods: "firwood",
    wooded: 0.36,
  },
  iberian: {
    own: ["olives", "olives", "vines", "mills"],
    sights: ["oldtower"],
    boat: "sailboat",
    life: 0.55,
    woods: "wood",
    wooded: 0.25,
  },
  italian: {
    own: ["cypresses", "cypresses", "vines", "flowers"],
    sights: ["ruins"],
    boat: "sailboat",
    life: 0.6,
    woods: "wood",
    wooded: 0.28,
  },
  aegean: {
    own: ["olives", "olives", "bothy"],
    sights: ["ruins"],
    boat: "sailboat",
    life: 0.55,
    woods: "wood",
    wooded: 0.22,
  },
  ottoman: {
    own: ["chimneys", "bothy", "bothy", "meadow"],
    sights: ["chimneys", "ruins"],
    boat: "sailboat",
    life: 0.55,
    woods: "wood",
    wooded: 0.26,
  },
  slavic: {
    own: ["birches", "birches", "haystacks", "flowers", "thicket"],
    sights: [],
    boat: "sailboat",
    life: 0.58,
    woods: "birchwood",
    wooded: 0.42,
  },
  nordic: {
    own: ["open", "firs", "racks", "meadow"],
    sights: ["geyser"],
    boat: "sailboat",
    life: 0.55,
    woods: "firwood",
    wooded: 0.44,
  },
  arctic: {
    own: ["igloos", "open", "open", "racks"],
    sights: [],
    boat: "canoe",
    life: 0.34,
    woods: null,
    wooded: 0,
  },
  siberian: {
    own: ["herders", "herders", "birches", "thicket", "firs"],
    sights: [],
    boat: "sailboat",
    life: 0.45,
    woods: "birchwood",
    wooded: 0.48,
  },
  maghreb: {
    own: ["olives", "palms", "tents", "open"],
    sights: ["ruins"],
    boat: "dhow",
    life: 0.5,
    woods: "wood",
    wooded: 0.16,
  },
  tunisian: {
    own: ["olives", "olives", "potters", "peppers", "bothy"],
    sights: ["aqueduct", "ruins", "lagoon"],
    boat: "felucca",
    life: 0.52,
    woods: "wood",
    wooded: 0.14,
  },
  jerid: {
    own: ["oasis", "oasis", "palms", "pits", "open"],
    sights: ["mesa"],
    boat: "felucca",
    life: 0.42,
    woods: null,
    wooded: 0,
  },
  saharan: {
    own: ["oasis", "oasis", "open", "open", "tents"],
    sights: ["mesa"],
    boat: "dhow",
    life: 0.36,
    woods: null,
    wooded: 0,
  },
  nile: {
    own: ["palms", "palms", "open"],
    sights: ["sphinx", "ruins"],
    boat: "dhow",
    life: 0.42,
    woods: null,
    wooded: 0,
  },
  levant: {
    own: ["olives", "tents", "bothy"],
    sights: ["ruins"],
    boat: "dhow",
    life: 0.48,
    woods: "wood",
    wooded: 0.18,
  },
  gulf: {
    own: ["oasis", "open", "open", "tents", "tents"],
    sights: [],
    boat: "dhow",
    life: 0.36,
    woods: null,
    wooded: 0,
  },
  persian: {
    own: ["flowers", "open", "yurts", "bothy"],
    sights: ["ruins"],
    boat: "dhow",
    life: 0.45,
    woods: "wood",
    wooded: 0.16,
  },
  steppe: {
    own: ["yurts", "yurts", "open", "open", "meadow"],
    sights: [],
    boat: "sailboat",
    life: 0.5,
    woods: "wood",
    wooded: 0.16,
  },
  indian: {
    own: ["gopuram", "gopuram", "copse", "flowers", "paddies"],
    sights: [],
    boat: "dhow",
    life: 0.6,
    woods: "wood",
    wooded: 0.3,
  },
  dravidian: {
    own: ["tea", "tea", "gopuram", "copse", "palms"],
    sights: ["losttemple"],
    boat: "dhow",
    life: 0.62,
    woods: "jungle",
    wooded: 0.36,
  },
  himalayan: {
    own: ["prayers", "prayers", "open", "open", "terraces"],
    sights: [],
    boat: "canoe",
    life: 0.5,
    woods: "firwood",
    wooded: 0.28,
  },
  siamese: {
    own: ["paddies", "paddies", "copse", "stilts"],
    sights: ["losttemple"],
    boat: "junk",
    life: 0.64,
    woods: "jungle",
    wooded: 0.4,
  },
  malay: {
    own: ["terraces", "terraces", "jungle", "stilts"],
    sights: ["losttemple"],
    boat: "canoe",
    life: 0.66,
    woods: "jungle",
    wooded: 0.5,
  },
  chinese: {
    own: ["karst", "karst", "bamboo", "paddies", "tea"],
    sights: ["prayers"],
    boat: "junk",
    life: 0.62,
    woods: "wood",
    wooded: 0.34,
  },
  korean: {
    own: ["meadow", "meadow", "shrine", "terraces"],
    sights: [],
    boat: "junk",
    life: 0.6,
    woods: "wood",
    wooded: 0.4,
  },
  japanese: {
    own: ["blossoms", "blossoms", "shrine", "bamboo", "tea"],
    sights: ["shrine"],
    boat: "junk",
    life: 0.64,
    woods: "firwood",
    wooded: 0.42,
  },
  sahel: {
    own: ["baobabs", "baobabs", "open", "kraal"],
    sights: [],
    boat: "canoe",
    life: 0.46,
    woods: "wood",
    wooded: 0.14,
  },
  savanna: {
    own: ["savanna", "savanna", "waterhole", "kraal", "open"],
    sights: [],
    boat: "dhow",
    life: 0.58,
    woods: "wood",
    wooded: 0.22,
  },
  guinean: {
    own: ["jungle", "jungle", "baobabs", "palms", "stilts"],
    sights: [],
    boat: "canoe",
    life: 0.66,
    woods: "jungle",
    wooded: 0.5,
  },
  cape: {
    own: ["vines", "open", "waterhole", "meadow", "open"],
    sights: [],
    boat: "sailboat",
    life: 0.54,
    woods: "wood",
    wooded: 0.2,
  },
  australian: {
    own: ["open", "open", "station", "meadow"],
    sights: ["uluru"],
    boat: "sailboat",
    life: 0.42,
    woods: "wood",
    wooded: 0.2,
  },
  polynesian: {
    own: ["stilts", "stilts", "palms", "meadow"],
    sights: ["moai"],
    boat: "canoe",
    life: 0.6,
    woods: "jungle",
    wooded: 0.36,
  },
  atlantic: {
    own: ["loggers", "haystacks", "flowers"],
    sights: ["stadium"],
    boat: "sailboat",
    life: 0.58,
    woods: "wood",
    wooded: 0.4,
  },
  western: {
    own: ["mesa", "cacti", "cacti", "open", "flowers"],
    sights: ["mesa", "geyser"],
    boat: "sailboat",
    life: 0.5,
    woods: "wood",
    wooded: 0.22,
  },
  canadian: {
    own: ["totems", "loggers", "loggers", "firs", "thicket"],
    sights: [],
    boat: "canoe",
    life: 0.55,
    woods: "firwood",
    wooded: 0.48,
  },
  mexican: {
    own: ["cacti", "cacti", "flowers"],
    sights: ["pyramid", "mesa"],
    boat: "sailboat",
    life: 0.52,
    woods: "wood",
    wooded: 0.26,
  },
  caribbean: {
    own: ["palms", "palms", "lagoon", "coffee", "stilts"],
    sights: [],
    boat: "sailboat",
    life: 0.62,
    woods: "jungle",
    wooded: 0.36,
  },
  andean: {
    own: ["open", "open", "terraces", "peak", "meadow"],
    sights: [],
    boat: "canoe",
    life: 0.5,
    woods: "wood",
    wooded: 0.24,
  },
  amazonian: {
    own: ["jungle", "jungle", "lagoon"],
    sights: ["pyramid"],
    boat: "canoe",
    life: 0.72,
    woods: "jungle",
    wooded: 0.62,
  },
  brazilian: {
    own: ["blossoms", "coffee", "coffee", "ranch", "jungle"],
    sights: ["stadium"],
    boat: "sailboat",
    life: 0.6,
    woods: "jungle",
    wooded: 0.4,
  },
  platine: {
    own: ["ranch", "ranch", "open", "blossoms", "open"],
    sights: ["stadium"],
    boat: "sailboat",
    life: 0.52,
    woods: "wood",
    wooded: 0.22,
  },
};
