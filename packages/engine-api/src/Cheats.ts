import { zb } from "@sovnation/zbin";
import { z } from "zod";
import {
  Difficulty,
  NationTemperament,
  PeaceLean,
  PeaceReason,
  UnitType,
} from "./game/GameTypes";
import { INFLUENCE_KINDS, type InfluenceKind } from "./game/Influences";

/**
 * SovNation: the solo test panel (the code typed in game). Two kinds of
 * things travel from it to the engine:
 *  - CheatRules, what stays on until it is switched off. They live in the
 *    game's config, so a save keeps them;
 *  - CheatOrder, one thing done at once ("put a port here").
 * Only a solo game's human can use either (CheatOrderExecution).
 */

/** Whose country a rule bends: the player's, the others', or everyone's. */
export const CheatWhoSchema = z.enum(["me", "nations", "all"]);
export type CheatWho = z.infer<typeof CheatWhoSchema>;

// Player ids are the engine's own; only checked against the game.
const PlayerRef = z.string().max(64);

/** The rules that apply to a chosen side. */
export const CHEAT_POWERS = [
  "gold",
  "troops",
  "unlock",
  "instant",
  "ready",
  "invincible",
] as const;
export type CheatPower = (typeof CHEAT_POWERS)[number];

export const CheatRulesSchema = z.object({
  /** Gold never runs out. */
  gold: CheatWhoSchema.optional(),
  /** Troops always at a very high cap. */
  troops: CheatWhoSchema.optional(),
  /** The endgame units are open from the first minute. */
  unlock: CheatWhoSchema.optional(),
  /** Buildings stand at once. */
  instant: CheatWhoSchema.optional(),
  /** Silos, launchers, submarines, bombers and offers of peace never wait. */
  ready: CheatWhoSchema.optional(),
  /** Nobody takes their land nor destroys what they own. */
  invincible: CheatWhoSchema.optional(),
  /** The player builds anywhere at home, lands and sails anywhere. */
  lawless: z.boolean().optional(),
  /** The truce that opens the game is over: anyone may attack anyone. */
  noTruce: z.boolean().optional(),
  /** Nations and tribes that no longer do anything. */
  frozen: zb
    .union([z.literal("all"), z.array(PlayerRef).max(1000)], {
      select: (v) => (typeof v === "string" ? 0 : 1),
    })
    .optional(),
  /** "nobody" leaves the player alone; "everyone" unites against them. */
  aggro: z.enum(["nobody", "everyone"]).optional(),
  /** A nation's mind plays the player's country. */
  autoplay: z.boolean().optional(),
  /** Troops given above what a country may hold: its cap follows. */
  caps: z
    .array(z.object({ player: PlayerRef, troops: zb.float({ min: 0 }) }))
    .max(1000)
    .optional(),
  /** Ticks the calendar was moved by (Seasons.yearTickAt). */
  seasonShift: zb.uint({ max: 12_000 }).optional(),
  /** The minute the finale was brought forward to. */
  finaleMinute: zb.float({ min: 0 }).optional(),
});
export type CheatRules = z.infer<typeof CheatRulesSchema>;

/** What a nation can be told to do at a spot of the map. */
export const CHEAT_ATTACKS = [
  "attack",
  "atom",
  "hydrogen",
  "mirv",
  "emp",
  "salvo",
  "bombers",
  "landing",
  "assault",
  "blockade",
] as const;
export type CheatAttack = (typeof CHEAT_ATTACKS)[number];

export const CHEAT_PACTS = [
  "war",
  "peace",
  "alliance",
  "betray",
  "offer",
] as const;
export type CheatPact = (typeof CHEAT_PACTS)[number];

export const CHEAT_EDITS = [
  "level_up",
  "level_down",
  "heal",
  "hurt",
  "reload",
  "switch_off",
  "switch_on",
  "own",
  "destroy",
] as const;
export type CheatEdit = (typeof CHEAT_EDITS)[number];

export const CHEAT_CROWDS = ["ships", "wars", "bombs", "influences"] as const;
export type CheatCrowd = (typeof CHEAT_CROWDS)[number];

/** Widest brush, in tiles. */
export const CHEAT_BRUSH_MAX = 80;

export const CheatOrderSchema = zb.discriminatedUnion("do", [
  z.object({
    do: z.literal("rules"),
    rules: CheatRulesSchema,
    /** Undoes the switches of the first test panel too (SoloCheat). */
    reset: z.boolean().optional(),
  }),
  z.object({
    do: z.literal("gold"),
    player: PlayerRef,
    amount: zb.float({ min: 0, max: 1e13 }),
    /** Exactly this much, instead of this much more. */
    exact: z.boolean().optional(),
  }),
  z.object({
    do: z.literal("troops"),
    player: PlayerRef,
    amount: zb.float({ min: 0, max: 1e10 }),
    exact: z.boolean().optional(),
  }),
  z.object({
    do: z.literal("place"),
    player: PlayerRef,
    unit: z.enum(UnitType),
    tile: zb.uint(),
    level: zb.uint({ min: 1, max: 50 }),
    count: zb.uint({ min: 1, max: 50 }),
  }),
  z.object({
    do: z.literal("paint"),
    /** Null leaves the land to nobody. */
    player: PlayerRef.nullable(),
    tile: zb.uint(),
    radius: zb.uint({ max: CHEAT_BRUSH_MAX }),
    /** The whole country under the brush, rather than a disc. */
    whole: z.boolean().optional(),
  }),
  z.object({
    do: z.literal("edit"),
    unit: zb.uint(),
    edit: z.enum(CHEAT_EDITS),
    /** The new owner, for "own". */
    player: PlayerRef.optional(),
  }),
  z.object({
    do: z.literal("attack"),
    player: PlayerRef,
    attack: z.enum(CHEAT_ATTACKS),
    tile: zb.uint(),
    /** Share of its troops, or how many bombs, ships and planes. */
    share: zb.float({ min: 0, max: 1 }),
    count: zb.uint({ min: 1, max: 20 }),
  }),
  z.object({
    do: z.literal("pact"),
    a: PlayerRef,
    b: PlayerRef,
    pact: z.enum(CHEAT_PACTS),
  }),
  z.object({
    do: z.literal("difficulty"),
    difficulty: z.enum(Difficulty),
  }),
  z.object({
    do: z.literal("play_as"),
    player: PlayerRef,
    /** The nation the country left behind goes back to being, if it was one. */
    leaves: z
      .object({ name: z.string().max(64), flag: z.string().max(64) })
      .optional(),
  }),
  z.object({
    do: z.literal("revive"),
    player: PlayerRef,
    tile: zb.uint().optional(),
  }),
  z.object({ do: z.literal("end"), how: z.enum(["win", "lose"]) }),
  z.object({
    do: z.literal("event"),
    /** WorldEventKind. */
    kind: zb.uint({ max: 64 }),
    tile: zb.uint().optional(),
  }),
  z.object({
    do: z.literal("crowd"),
    crowd: z.enum(CHEAT_CROWDS),
    amount: zb.uint({ min: 1, max: 20 }),
  }),
  z.object({
    /** Ordered by `player`, free and at once, truce or not. */
    do: z.literal("influence"),
    player: PlayerRef,
    kind: z.enum(INFLUENCE_KINDS),
    /** On whom, and where: whoever holds it. A mobilization needs none. */
    tile: zb.uint().optional(),
    /** The sum of a bounty. */
    gold: zb.float({ min: 0, max: 1e13 }).optional(),
  }),
  z.object({
    do: z.literal("influence_end"),
    /** InfluenceView.id. */
    influence: zb.uint(),
  }),
  z.object({
    do: z.literal("event_end"),
    /** ActiveWorldEvent.id. */
    event: zb.uint(),
  }),
]);
export type CheatOrder = z.infer<typeof CheatOrderSchema>;

/** What the engine answers an order it could not carry out with. */
export const CHEAT_REFUSALS = [
  "no_player",
  "bad_tile",
  "needs_land",
  "needs_water",
  "needs_shore",
  "taken",
  "no_unit",
  "own_land",
  "shielded",
  "no_target",
  "no_way",
  "no_crossing",
  "at_peace",
  "no_coast",
  "no_port",
  "sheltered",
  "too_many",
  "tribe",
  "under_way",
  "companies",
  "no_border",
  "no_power",
  "no_event",
  "running",
  "dead",
  "same",
  "spawning",
] as const;
export type CheatRefusal = (typeof CHEAT_REFUSALS)[number];

/** What goes on in a nation's head, for the panel (worker "nation_mind"). */
export interface NationMind {
  /** Null for a tribe or a person: no mind to read. */
  thinks: {
    temperament: NationTemperament;
    /** One of the few that play for the win. */
    power: boolean;
    /** 0 rested, 1 and more: it wants its wars to end. */
    tired: number;
    /** What it saves for, that unit's price, and the gold set aside. */
    saving: { unit: UnitType; price: number; aside: number } | null;
    /** What it thinks of those around it and at war with it, worst first. */
    views: NationMindView[];
    /** What it would answer a peace with the player now; null at peace. */
    peace: { accept: boolean; lean: PeaceLean; reason: PeaceReason } | null;
  } | null;
  frozen: boolean;
  gold: number;
  troops: number;
  maxTroops: number;
  /** Troops it gains in a second. */
  troopRate: number;
  tiles: number;
  attacks: { player: number; troops: number }[];
  attackedBy: { player: number; troops: number }[];
  /** Units it has, by type. */
  units: { type: UnitType; count: number }[];
  /** Every influence it ordered or is under, oldest first. */
  shadows: NationMindShadow[];
}

/** The one place that says who ordered an influence. */
export interface NationMindShadow {
  id: number;
  kind: InfluenceKind;
  /** Small ids: who ordered it, and the country it is on. */
  by: number;
  on: number;
  /** The tick it ends by itself. */
  until: number;
}

export interface NationMindView {
  /** Small id. */
  player: number;
  atWar: boolean;
  /** What it holds against them, and how much it fears them (0 to 1). */
  grudge: number;
  fear: number;
}
