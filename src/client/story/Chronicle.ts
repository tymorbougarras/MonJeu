import { z } from "zod";
import { BinaryReader } from "../replay/codec/BinaryReader";
import { BinaryWriter } from "../replay/codec/BinaryWriter";
import { LandLog } from "./LandLog";

/**
 * The record of a game's great moments: what the named battles, the film and
 * the front page are made from. Only what happened, in the order it did, as
 * ids and tiles: the words are written when somebody reads them, in their
 * language. It travels inside the game's save (ChronicleBytes.ts).
 */

const tick = z.number().int().min(0).max(1e9);
const id = z.number().int().min(0).max(0xfff);
const unitId = z
  .number()
  .int()
  .min(0)
  .max(2 ** 40);
const at = z.number().min(0).max(1e5);
const count = z.number().min(0).max(1e12);

/** How the soldiers of a battle got over the water, when they did on foot. */
export const WAYS = ["bridge", "ice", "river"] as const;

const BattleSchema = z.object({
  k: z.literal("battle"),
  /** Tick it began. */
  t: tick,
  end: tick,
  x: at,
  y: at,
  /** Place.key, or null far from everything. */
  place: z.string().max(60).nullable(),
  sea: z.boolean(),
  /** Second battle of this place, third… */
  nth: z.number().int().min(1).max(999),
  attacker: id,
  defender: id,
  lostByAttacker: count,
  lostByDefender: count,
  shipsOfAttacker: count,
  shipsOfDefender: count,
  /** Land the attacker has won here, in cells of the log; below 0, lost. */
  gained: z.number().min(-1e7).max(1e7),
  /** Tick its name was given; null for one that was never great. */
  named: tick.nullable(),
  weight: count,
  way: z.enum(WAYS).optional(),
});

export const BOMBS = ["atom", "hydrogen", "mirv"] as const;

const BombSchema = z.object({
  k: z.literal("bomb"),
  t: tick,
  x: at,
  y: at,
  kind: z.enum(BOMBS),
  by: id,
  /** The countries it hit. */
  on: z.array(id).max(200),
  /** The other places it hit, x then y: the warheads of a MIRV. */
  more: z.array(at).max(120).optional(),
  /** How many there were, those too. */
  warheads: z.number().int().min(1).optional(),
});

const CitySchema = z.object({
  k: z.literal("city"),
  t: tick,
  x: at,
  y: at,
  /** Levels of it. */
  size: z.number().int().min(1).max(1e4),
  from: id,
  to: id,
});

export const SHIPS = ["warship", "carrier", "submarine", "transport"] as const;

const ShipSchema = z.object({
  k: z.literal("ship"),
  t: tick,
  x: at,
  y: at,
  what: z.enum(SHIPS),
  unit: unitId,
  of: id,
  by: id,
  /** The ship that sank it. */
  with: unitId.nullable(),
});

/** Troops that took a beach, brought there by a carrier. */
const LandingSchema = z.object({
  k: z.literal("landing"),
  t: tick,
  x: at,
  y: at,
  /** Place.key of the closest city and how far it is, or null: far from all. */
  place: z.string().max(60).nullable(),
  far: at,
  by: id,
  on: id,
});

export const DISASTERS = [
  "drought",
  "flood",
  "fire",
  "locusts",
  "quake",
  "tsunami",
] as const;

const DisasterSchema = z.object({
  k: z.literal("disaster"),
  t: tick,
  what: z.enum(DISASTERS),
  on: id,
  /** Farms without a harvest, or buildings out of service. */
  lost: z.number().int().min(1).max(1e5),
});

export const SECRETS = [
  "cyberattack",
  "embargo",
  "bounty",
  "guerrilla",
] as const;

/** What was done in the shadows to somebody. The page is read by everyone: no
 *  word here of who ordered it, but for the fighters who rise on their own
 *  land. */
const SecretSchema = z.object({
  k: z.literal("secret"),
  t: tick,
  what: z.enum(SECRETS),
  on: id,
  /** Guerrilla: who got the land back. */
  by: id.optional(),
  /** Buildings switched off, tiles taken back; absent when not counted. */
  n: z.number().int().min(1).max(1e6).optional(),
});

const WonderSchema = z.object({
  k: z.literal("wonder"),
  t: tick,
  /** Number in WONDERS. */
  wonder: z.number().int().min(0).max(99),
  from: id,
  to: id,
});

const FallSchema = z.object({
  k: z.literal("fall"),
  t: tick,
  x: at,
  y: at,
  who: id,
  /** Who took its last land; 0 when nobody did. */
  by: id,
});

const TreatySchema = z.object({
  /** Two countries make peace, or an alliance; or the first breaks theirs. */
  k: z.enum(["peace", "alliance", "betrayal"]),
  t: tick,
  a: id,
  b: id,
});

const WinSchema = z.object({ k: z.literal("win"), t: tick, who: id });

/** Time nobody saw go by: a jump of the test panel. */
const GapSchema = z.object({ k: z.literal("gap"), t: tick, end: tick });

const MomentSchema = z.discriminatedUnion("k", [
  BattleSchema,
  BombSchema,
  CitySchema,
  ShipSchema,
  LandingSchema,
  DisasterSchema,
  SecretSchema,
  WonderSchema,
  FallSchema,
  TreatySchema,
  WinSchema,
  GapSchema,
]);

export type Moment = z.infer<typeof MomentSchema>;
export type BattleMoment = z.infer<typeof BattleSchema>;
export type BombMoment = z.infer<typeof BombSchema>;
export type ShipMoment = z.infer<typeof ShipSchema>;
export type LandingMoment = z.infer<typeof LandingSchema>;
export type DisasterMoment = z.infer<typeof DisasterSchema>;
export type SecretMoment = z.infer<typeof SecretSchema>;
export type Way = (typeof WAYS)[number];
export type BombKind = (typeof BOMBS)[number];
export type ShipKind = (typeof SHIPS)[number];

/** A ship that sank others: famous once `name` is set. */
const HeroSchema = z.object({
  unit: unitId,
  of: id,
  what: z.enum(SHIPS),
  /** Enemy warships, carriers and submarines; troop ships apart. */
  sunk: z.number().int().min(0).max(1e5),
  transports: z.number().int().min(0).max(1e5),
  name: z.string().max(60).nullable(),
  namedAt: tick.nullable(),
  /** Tick it was lost itself, and to whom. */
  lost: tick.nullable(),
  lostTo: id.nullable(),
});
export type Hero = z.infer<typeof HeroSchema>;

/** A country as it was drawn, for when nobody else remembers it. */
const CountrySchema = z.object({
  id,
  /** In English for a nation: localNationName says it in French. */
  name: z.string().max(100),
  /** "fr", or null. */
  flag: z.string().max(40).nullable(),
  /** #rrggbb of its land and of its border. */
  fill: z.string().regex(/^#[0-9a-f]{6}$/i),
  edge: z.string().regex(/^#[0-9a-f]{6}$/i),
  human: z.boolean(),
});
export type Country = z.infer<typeof CountrySchema>;

const OpenBattleSchema = z.object({
  attacker: id,
  defender: id,
  start: tick,
  last: tick,
  x: at,
  y: at,
  lostByAttacker: count,
  lostByDefender: count,
  gained: z.number().min(-1e7).max(1e7),
  shipsOfAttacker: count,
  shipsOfDefender: count,
  sea: z.boolean(),
  great: tick,
  weight: count,
});

const ChronicleSchema = z.object({
  /** First tick it was there to see: 0, or later for an older save. */
  since: tick,
  /** Last tick seen. */
  until: tick,
  moments: z.array(MomentSchema).max(4000),
  heroes: z.array(HeroSchema).max(2000),
  countries: z.array(CountrySchema).max(1000),
  /** Battles under way when it was written. */
  open: z.array(OpenBattleSchema).max(500),
  /** All the soldiers and ships lost in the game, by country. */
  dead: z.array(z.tuple([id, count, count])).max(1000),
  /** How many there were of each kind, the forgotten ones too. */
  tally: z
    .array(z.tuple([z.string().max(20), count]))
    .max(30)
    .optional(),
});

/** Told apart from what is only known at the end. */
export interface Chronicle extends z.infer<typeof ChronicleSchema> {
  land: LandLog;
}

/** What is counted: the kinds of moments, but for these. */
export type Counted = Exclude<Moment["k"], "gap" | "win"> | "named" | "boat";

/** "named" for a battle that got a name, "boat" for a troop ship. */
export function countedAs(m: Moment): Counted | null {
  if (m.k === "gap" || m.k === "win") return null;
  return m.k === "ship" && m.what === "transport" ? "boat" : m.k;
}

/** How many times that happened in the game. */
export function countOf(c: Chronicle, what: Counted): number {
  const told = c.tally?.find(([kind]) => kind === what)?.[1] ?? 0;
  // A chronicle from before they were counted still has most of them.
  const kept = c.moments.filter((m) =>
    what === "named"
      ? m.k === "battle" && m.named !== null
      : countedAs(m) === what,
  ).length;
  return Math.max(told, kept);
}

const VERSION = 1;

export function writeChronicle(c: Chronicle): Uint8Array {
  const { land, ...told } = c;
  const w = new BinaryWriter(land.size() + 65_536);
  w.writeU8(VERSION);
  w.writeLongString(JSON.stringify(told));
  land.write(w);
  return w.finish().slice();
}

/** The chronicle of a save, or null for bytes that aren't one. */
export function readChronicle(
  bytes: Uint8Array | null,
  mapW: number,
  mapH: number,
): Chronicle | null {
  if (bytes === null) return null;
  try {
    const r = new BinaryReader(bytes);
    if (r.readU8() !== VERSION) return null;
    const told = ChronicleSchema.parse(JSON.parse(r.readLongString()));
    return { ...told, land: LandLog.read(r, mapW, mapH) };
  } catch (e) {
    // A game is never refused for what is written about it.
    console.warn("the chronicle of this save can't be read", e);
    return null;
  }
}
