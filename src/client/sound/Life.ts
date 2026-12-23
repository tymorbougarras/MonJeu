import type { HereView } from "../hud/here/Look";
import type { SpeciesName } from "../render/gl/places/Fauna";
import type { SoundEffect } from "./Sounds";

/**
 * The small voices of what the map draws: who leans right over a herd, a
 * wreck, a street or an old trench hears it. Whoever has no voice that would
 * be plainly theirs is heard moving instead.
 */

type Voice = Extract<SoundEffect, `life/${string}` | `wonder/${string}`>;

export const BEASTS: Readonly<Record<SpeciesName, Voice>> = {
  cow: "life/cow",
  ox: "life/cow",
  buffalo: "life/bellow",
  yak: "life/bellow",
  bison: "life/bellow",
  moose: "life/bellow",
  hippo: "life/bellow",
  horse: "life/horse",
  zebra: "life/horse",
  donkey: "life/donkey",
  ewe: "life/ewe",
  goat: "life/goat",
  ibex: "life/goat",
  pig: "life/graze",
  boar: "life/graze",
  llama: "life/graze",
  camel: "life/graze",
  bactrian: "life/graze",
  deer: "life/graze",
  reindeer: "life/graze",
  oryx: "life/graze",
  giraffe: "life/graze",
  rhino: "life/graze",
  panda: "life/graze",
  gazelle: "life/hops",
  kangaroo: "life/hops",
  ostrich: "life/hops",
  emu: "life/hops",
  rhea: "life/hops",
  bear: "life/lion",
  icebear: "life/lion",
  lion: "life/lion",
  tiger: "life/lion",
  leopard: "life/lion",
  irbis: "life/lion",
  fox: "life/fox",
  fennec: "life/fox",
  whitefox: "life/fox",
  wolf: "life/fox",
  hare: "life/grass",
  capybara: "life/grass",
  monkey: "life/grass",
  elephant: "life/elephant",
  flamingo: "life/geese",
  crane: "life/geese",
  penguin: "life/geese",
  stork: "life/stork",
};

/** By the name of `sea.*`; a reef and rapids last (sound/Places.ts), and so
 *  their beds speak for them. */
export const SEA: Readonly<Record<string, Voice | null>> = {
  bluewhale: "life/whale",
  humpback: "life/whale",
  spermwhale: "life/whale",
  beluga: "life/leap",
  dolphin: "life/leap",
  narwhal: "life/leap",
  orca: "life/leap",
  pinkdolphin: "life/leap",
  otter: "life/seal",
  seal: "life/seal",
  sealion: "life/seal",
  albatross: "life/gulls",
  frigate: "life/gulls",
  gull: "life/gulls",
  tern: "life/gulls",
  skerry: "life/gulls",
  cormorant: "life/ducks",
  ducks: "life/ducks",
  pelican: "life/ducks",
  puffin: "life/ducks",
  penguin: "life/geese",
  bonito: "life/fish",
  fish: "life/fish",
  flyingfish: "life/fish",
  reeffish: "life/fish",
  salmon: "life/fish",
  tuna: "life/fish",
  hammerhead: "life/deep",
  jelly: "life/deep",
  kelp: "life/deep",
  gulfweed: "life/deep",
  manta: "life/deep",
  meadow: "life/deep",
  ray: "life/deep",
  seacow: "life/deep",
  shark: "life/deep",
  turtle: "life/deep",
  whaleshark: "life/deep",
  giantlily: "life/frogs",
  hyacinth: "life/frogs",
  lily: "life/frogs",
  lotus: "life/frogs",
  charfia: "life/nets",
  driftwood: "life/nets",
  dugout: "life/nets",
  farm: "life/nets",
  mussels: "life/nets",
  nets: "life/nets",
  oysters: "life/nets",
  pots: "life/nets",
  seaweed: "life/nets",
  flotsam: "life/wreck",
  oil: "life/oil",
  silt: "life/oil",
  atoll: null,
  reef: null,
  rapids: null,
};

/** An animal is found this far from where one looks, in tiles. */
const NEAR = 5;

/** Who speaks at a point of the map, if anybody. */
export function voiceAt(
  view: HereView,
  x: number,
  y: number,
  dark: boolean,
): Voice | null {
  const beast = view.beastAt(x, y, NEAR);
  if (beast !== null) {
    if (beast.does === "dead" || beast.does === "rest") return null;
    if (beast.does === "flee") return "life/grass";
    return (BEASTS as Partial<Record<string, Voice>>)[beast.kind] ?? null;
  }
  const sea = view.seaAt(x, y);
  if (sea !== null) {
    if (sea.kind === "wreck") return "life/wreck";
    return SEA[sea.name.replace("sea.", "")] ?? null;
  }
  const thing = view.standingAt(x, y);
  if (thing?.what === "memorial") return "life/memorial";
  if (thing?.what === "wonder") {
    return thing.picture.replace("wonder_", "wonder/") as Voice;
  }
  const trace = view.traceAt(x, y);
  if ((trace !== null && !trace.fresh) || thing?.harm === "ruined") {
    return "life/crow";
  }
  // Everybody is in bed.
  return thing?.what === "house" && !dark ? "life/yard" : null;
}

/** How a locomotive calls, by its part of the world: a chord, two notes, one
 *  high and thin, or steam. */
export function whistleAt(lat: number, lon: number): Voice {
  if (lon < -30) return "life/whistle-america";
  if (lat > 35 && lon < 60) return "life/whistle-europe";
  return lat > -11 && lon > 60 ? "life/whistle-asia" : "life/whistle-steam";
}
