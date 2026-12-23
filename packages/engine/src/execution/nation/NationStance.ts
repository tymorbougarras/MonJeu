import {
  Difficulty,
  MessageType,
  NationMood,
  NationStanceView,
  NationTemperament,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PREY_FROM_MINUTE } from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  readVersioned,
  snapshotType,
  Versioned,
  zInt,
  zNum,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { armyField } from "../../game/ArmyField";
import { LEDGER_STEP_TICKS } from "../../game/ConquestLedger";
import { Game, Player } from "../../game/Game";
import type {
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { isGreatPower } from "./GreatPowers";
import { findRunawayLeader } from "./NationUtils";

/**
 * SovNation: the rapport de force. Nations ally with no one; each one
 * weighs its neighbours by five rules, and its temperament sets how bold
 * it is about them:
 *
 *  1. Border strength: what a neighbour holds along the shared border, not
 *     its whole army (NationAttackBehavior.frontForce).
 *  2. Grudge: land a neighbour took from it, halving every 5 minutes
 *     (ConquestLedger).
 *  3. Fear of the conqueror: whoever took the most land from anyone lately
 *     makes everyone near it careful, and ready to gang up on it.
 *  4. Fatigue: troops thrown into wars lately; a tired nation starts none.
 *  5. Lesson: a war it lost against someone keeps it off them a while.
 *
 * This class keeps the memory those rules need; NationAttackBehavior
 * scores each neighbour with it (gain against risk, over the temperament's
 * threshold) and attacks the best one.
 */

export const TEMPERAMENTS: readonly NationTemperament[] = [
  "conqueror",
  "builder",
  "opportunist",
  "guardian",
];

/** Weights of the temperaments in TEMPERAMENTS order, keyed by difficulty. */
const TEMPERAMENT_MIX: Record<Difficulty, readonly number[]> = {
  [Difficulty.Easy]: [10, 40, 15, 35],
  [Difficulty.Medium]: [25, 30, 25, 20],
  [Difficulty.Hard]: [35, 20, 30, 15],
  [Difficulty.Impossible]: [45, 10, 35, 10],
};

export interface TemperamentTraits {
  /** Troops sent per troop facing them on the border it needs to attack. */
  minOdds: number;
  /** Least land, as a share of its own, a war must promise. */
  appetite: number;
  /** How much a grudge adds to a neighbour's worth. */
  revenge: number;
  /** How much a neighbour in trouble (attacked, beaten, gone) adds. */
  opportunity: number;
  /** How much the feared conqueror adds: ganging up on it. */
  coalition: number;
  /** Share of each border's threat it keeps at home. */
  caution: number;
  /** Troops it may throw into wars lately, as a share of its max, before it tires. */
  stamina: number;
}

export const TEMPERAMENT_TRAITS: Record<NationTemperament, TemperamentTraits> =
  {
    // Big wars, little patience: the one that makes the map move.
    conqueror: {
      minOdds: 1.3,
      appetite: 0.04,
      revenge: 0.6,
      opportunity: 0.5,
      coalition: 0.4,
      caution: 0.85,
      stamina: 1.3,
    },
    // Grows its cities; fights for sure things or to get its land back.
    builder: {
      minOdds: 2.2,
      appetite: 0.1,
      revenge: 1,
      opportunity: 0.4,
      coalition: 0.5,
      caution: 1.05,
      stamina: 0.7,
    },
    // Waits for a neighbour to be in trouble.
    opportunist: {
      minOdds: 1.6,
      appetite: 0.06,
      revenge: 0.6,
      opportunity: 1.4,
      coalition: 0.6,
      caution: 0.95,
      stamina: 1,
    },
    // Keeps its borders; answers wrongs and stands up to the conqueror.
    guardian: {
      minOdds: 2.6,
      appetite: 0.14,
      revenge: 1.6,
      opportunity: 0.2,
      coalition: 1.2,
      caution: 1.2,
      stamina: 0.8,
    },
  };

/** A great power: a conqueror that tires late and starts wars sooner. */
const GREAT_POWER_TRAITS: TemperamentTraits = {
  ...TEMPERAMENT_TRAITS.conqueror,
  minOdds: 0.9,
  appetite: 0.02,
  caution: 0.5,
  stamina: 3,
};

export interface DifficultyDials {
  /** No war started on a person before this game minute, unless they wronged it. */
  graceMinutes: number;
  /** Nations at war with one person at once (one more against the feared conqueror). */
  pack: number;
  /** Most of its troops at home a first strike on a person may send. */
  firstStrike: number;
  /** Minutes a lost war keeps it off that neighbour. */
  lessonMinutes: number;
  /** Multiplies the temperament's stamina. */
  stamina: number;
  /** Multiplies the temperament's minOdds. */
  oddsScale: number;
  /** Multiplies the temperament's caution. */
  caution: number;
  /** One pick in this many is careless (0: never). */
  carelessness: number;
  /**
   * How hard it hunts people: against a person, divides the odds it needs
   * by 1 + hunt, and counts the others already at war with them for more.
   */
  hunt: number;
}

export const DIFFICULTY_DIALS: Record<Difficulty, DifficultyDials> = {
  [Difficulty.Easy]: {
    graceMinutes: 12,
    pack: 1,
    firstStrike: 0.25,
    lessonMinutes: 6,
    stamina: 0.6,
    oddsScale: 1.15,
    caution: 0.55,
    carelessness: 4,
    hunt: 0,
  },
  // 21 Dec 2026: with the great powers and an economy that no longer runs on
  // ships alone, two nations at once from minute 5 killed a decent player in
  // France by minute 12: one at a time, a minute sooner than before.
  [Difficulty.Medium]: {
    graceMinutes: 6,
    pack: 1,
    firstStrike: 0.4,
    lessonMinutes: 4,
    stamina: 1,
    oddsScale: 0.95,
    caution: 0.7,
    carelessness: 10,
    hunt: 0.2,
  },
  [Difficulty.Hard]: {
    graceMinutes: 4,
    pack: 2,
    firstStrike: 0.6,
    lessonMinutes: 2,
    stamina: 1.8,
    oddsScale: 0.9,
    caution: 0.8,
    carelessness: 0,
    hunt: 0.5,
  },
  [Difficulty.Impossible]: {
    graceMinutes: 3,
    pack: 3,
    firstStrike: 1,
    lessonMinutes: 1,
    stamina: 6,
    oddsScale: 0.8,
    caution: 0.85,
    carelessness: 0,
    hunt: 0.9,
  },
};

/** Fatigue keeps this share each ledger step: it halves in 2 minutes (12 steps). */
const FATIGUE_STEP_KEEP = 0.9438743126816935;

/** Land a neighbour took from us that makes a full grudge: this share of ours, at least GRUDGE_MIN_TILES. */
const GRUDGE_SHARE = 0.03;
const GRUDGE_MIN_TILES = 40;

/** Recent conquests, as a share of the land, that make someone the feared conqueror. */
const FEAR_LAND_SHARE = 0.006;
/** And at least this many tiles. */
const FEAR_MIN_TILES = 600;

/** A war ended: its land gain below this share of the plan, or below what we lost to them, is a lesson. */
const LESSON_GAIN_SHARE = 0.4;

/** Ticks a war may go without troops sent or an attack running before it counts as over. */
const WAR_IDLE_TICKS = 60;

/** One war at a time; a second for whoever has this many times the soldiers of both enemies together. */
const SECOND_WAR_ODDS = 2;

/** Ticks a nation keeps eyeing a person after weighing them its best target. */
const EYEING_TICKS = 300;

interface War {
  since: number;
  lastSent: number;
  sent: number;
  planned: number;
  /** Tiles we had taken from them, ever, when it began. */
  takenAtStart: number;
  /** Tiles they had taken from us, ever, when it began. */
  lostAtStart: number;
}

const stances = new WeakMap<Game, Map<number, NationStance>>();

/** The stance of a nation, if it runs the rapport de force. */
export function nationStance(game: Game, player: Player): NationStance | null {
  return stances.get(game)?.get(player.smallID()) ?? null;
}

function register(game: Game, player: Player, stance: NationStance): void {
  let byPlayer = stances.get(game);
  if (byPlayer === undefined) {
    byPlayer = new Map();
    stances.set(game, byPlayer);
  }
  byPlayer.set(player.smallID(), stance);
}

export class NationStance {
  private temperament_: NationTemperament;
  private fatigue = 0;
  private fatigueTick = 0;
  /** smallID → tick its lesson ends. */
  private lessons = new Map<number, number>();
  /** smallID → the war we wage on them. */
  private wars = new Map<number, War>();
  /** The person it weighed its best target last, and when. */
  private eyeing: number | null = null;
  private eyeingTick = 0;

  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
    temperament?: NationTemperament,
  ) {
    this.temperament_ = isGreatPower(game, player)
      ? "conqueror"
      : (temperament ??
        drawTemperament(random, game.config().gameConfig().difficulty));
    this.fatigueTick = game.ticks();
    register(game, player, this);
  }

  snapshot(w: SnapshotWriter): Versioned {
    return w.versioned(NationStanceSnapshot, {
      temperament: this.temperament_,
      fatigue: this.fatigue,
      fatigueTick: this.fatigueTick,
      lessons: [...this.lessons],
      wars: [...this.wars].map(([id, war]) => ({ id, ...war })),
      eyeing: this.eyeing,
      eyeingTick: this.eyeingTick,
    });
  }

  /** Fills a prototype-only shell; only assigns (see README). */
  restoreSnapshot(
    raw: unknown,
    r: SnapshotReader,
    random: PseudoRandom,
    player: Player,
  ): void {
    const s = readVersioned(NationStanceSnapshot, raw);
    this.random = random;
    this.game = r.game;
    this.player = player;
    this.temperament_ = s.temperament;
    this.fatigue = s.fatigue;
    this.fatigueTick = s.fatigueTick;
    this.lessons = new Map(s.lessons);
    this.wars = new Map(
      s.wars.map(({ id, ...war }) => [id, war] as [number, War]),
    );
    this.eyeing = s.eyeing;
    this.eyeingTick = s.eyeingTick;
    register(r.game, player, this);
  }

  temperament(): NationTemperament {
    return this.temperament_;
  }

  traits(): TemperamentTraits {
    return isGreatPower(this.game, this.player)
      ? GREAT_POWER_TRAITS
      : TEMPERAMENT_TRAITS[this.temperament_];
  }

  dials(): DifficultyDials {
    return DIFFICULTY_DIALS[this.game.config().gameConfig().difficulty];
  }

  /** Once per decision: lets fatigue fade, closes finished wars (lessons), and watches for the feared conqueror. */
  refresh(): void {
    const now = this.game.ticks();
    this.decayFatigue(now);
    for (const [id, until] of this.lessons) {
      if (until <= now) this.lessons.delete(id);
    }
    for (const [id, war] of this.wars) {
      if (this.warRunning(id, war, now)) continue;
      this.wars.delete(id);
      const other = this.game.playerBySmallID(id);
      if (!other.isPlayer() || !other.isAlive()) continue;
      // A peace is no lesson: both chose to stop.
      if (this.game.wars().atPeace(this.player, other as Player)) continue;
      const ledger = this.game.conquests();
      const me = this.player.smallID();
      const gained = ledger.totalTaken(id, me) - war.takenAtStart;
      const lost = ledger.totalTaken(me, id) - war.lostAtStart;
      if (gained < war.planned * LESSON_GAIN_SHARE || lost > gained) {
        this.lessons.set(id, now + this.dials().lessonMinutes * 600);
      }
    }
    announceFearedConqueror(this.game);
    announcePrey(this.game);
  }

  /** Troops sent at a player: a war to remember, and fatigue. */
  noteWar(target: Player, troops: number, planned: number): void {
    if (target.type() === PlayerType.Bot || troops <= 0) return;
    const now = this.game.ticks();
    this.decayFatigue(now);
    this.fatigue += troops;
    const id = target.smallID();
    const war = this.wars.get(id);
    if (war !== undefined) {
      war.sent += troops;
      war.planned += planned;
      war.lastSent = now;
      return;
    }
    const ledger = this.game.conquests();
    const me = this.player.smallID();
    this.wars.set(id, {
      since: now,
      lastSent: now,
      sent: troops,
      planned,
      takenAtStart: ledger.totalTaken(id, me),
      lostAtStart: ledger.totalTaken(me, id),
    });
  }

  atWarWith(other: Player): boolean {
    return this.wars.has(other.smallID());
  }

  /**
   * Whether it may send soldiers at `other`: it wages one war at a time, two
   * when it is clearly the stronger. Attacked meanwhile, it defends its land
   * (the guard, and by hand: NationModernBehavior), and strikes back once it
   * is free to.
   */
  mayWage(other: Player): boolean {
    const enemies = this.enemies();
    if (enemies.length === 0 || enemies.includes(other)) return true;
    if (enemies.length > 1) return false;
    const config = this.game.config();
    const theirs = config.heldTroops(enemies[0]) + config.heldTroops(other);
    return config.heldTroops(this.player) >= SECOND_WAR_ODDS * theirs;
  }

  /** The countries it is at war with. */
  private enemies(): Player[] {
    const enemies = new Set<Player>();
    for (const id of this.wars.keys()) {
      const other = this.game.playerBySmallID(id);
      if (other.isPlayer() && other.isAlive()) enemies.add(other);
    }
    for (const attack of this.player.outgoingAttacks()) {
      const target = attack.target();
      if (!target.isPlayer() || attack.retreating()) continue;
      if (target.type() !== PlayerType.Bot) enemies.add(target);
    }
    return [...enemies];
  }

  /** Fatigue over what the nation can bear: 1 or more and it starts no war. */
  tiredness(): number {
    this.decayFatigue(this.game.ticks());
    const max = Math.max(1, this.game.config().maxTroops(this.player));
    return this.fatigue / (max * this.traits().stamina * this.dials().stamina);
  }

  tired(): boolean {
    return this.tiredness() >= 1;
  }

  inLesson(other: Player): boolean {
    const until = this.lessons.get(other.smallID());
    return until !== undefined && until > this.game.ticks();
  }

  /** Land `other` took from us lately, 1 being a full grudge. */
  grudge(other: Player): number {
    const taken = this.game
      .conquests()
      .recentTaken(this.player.smallID(), other.smallID(), this.game.ticks());
    if (taken <= 0) return 0;
    return (
      taken /
      Math.max(GRUDGE_MIN_TILES, this.player.numTilesOwned() * GRUDGE_SHARE)
    );
  }

  /** How much `other` is the conqueror everyone fears: 1 or more if they are. */
  fear(other: Player): number {
    let fear = 0;
    if (findRunawayLeader(this.game) === other) fear = 1;
    const top = fearedConqueror(this.game);
    if (top !== null && top.smallID === other.smallID()) {
      fear = Math.max(fear, top.tiles / fearThreshold(this.game));
    }
    return fear;
  }

  /** Whether a person is still spared by the grace period. */
  inGrace(person: Player): boolean {
    if (person.type() !== PlayerType.Human) return false;
    const minutes = this.game.elapsedGameSeconds() / 60;
    if (minutes >= this.dials().graceMinutes) return false;
    // A person who wronged it loses the grace
    return this.grudge(person) < 0.25 && !this.attackedBy(person);
  }

  /** Most nations at war with one person at once. */
  packSize(person: Player): number {
    return (
      this.dials().pack +
      Math.max(this.fear(person) >= 1 ? 1 : 0, preyPack(this.game, person))
    );
  }

  attackedBy(other: Player): boolean {
    return this.player.incomingAttacks().some((a) => a.attacker() === other);
  }

  /** Remembers the person it would attack next. */
  eye(person: Player | null): void {
    if (person === null) return;
    this.eyeing = person.smallID();
    this.eyeingTick = this.game.ticks();
  }

  /** How this nation looks at `person` right now. */
  mood(person: Player): NationMood {
    const me = this.player;
    if (
      me.outgoingAttacks().some((a) => a.target() === person) ||
      (armyField(this.game)?.gathering(me, person.smallID()) ?? false) ||
      sailsAt(this.game, me, person)
    ) {
      return "atWar";
    }
    const tired = this.tired();
    if (!tired && !this.inLesson(person) && this.grudge(person) >= 1) {
      return "vengeful";
    }
    if (
      !tired &&
      this.eyeing === person.smallID() &&
      this.game.ticks() - this.eyeingTick <= EYEING_TICKS
    ) {
      return "watching";
    }
    if (
      this.inLesson(person) ||
      this.fear(person) >= 1 ||
      (me.sharesBorderWith(person) && person.troops() > me.troops() * 2)
    ) {
      return "afraid";
    }
    return tired ? "tired" : "calm";
  }

  view(): NationStanceView {
    const moods: Record<number, NationMood> = {};
    for (const p of this.game.players()) {
      if (p.type() === PlayerType.Human && p !== this.player) {
        moods[p.smallID()] = this.mood(p);
      }
    }
    return {
      temperament: this.temperament_,
      ...(isGreatPower(this.game, this.player) ? { power: true } : {}),
      moods,
    };
  }

  private warRunning(id: number, war: War, now: number): boolean {
    if (now - war.lastSent <= WAR_IDLE_TICKS) return true;
    const target = this.game.playerBySmallID(id);
    if (!target.isPlayer()) return false;
    if (this.player.outgoingAttacks().some((a) => a.target() === target)) {
      return true;
    }
    return (
      (armyField(this.game)?.gathering(this.player, id) ?? false) ||
      sailsAt(this.game, this.player, target as Player)
    );
  }

  private decayFatigue(now: number): void {
    if (now - this.fatigueTick < LEDGER_STEP_TICKS) return;
    const steps = Math.floor((now - this.fatigueTick) / LEDGER_STEP_TICKS);
    this.fatigueTick += steps * LEDGER_STEP_TICKS;
    for (let i = 0; i < Math.min(steps, 200); i++) {
      this.fatigue *= FATIGUE_STEP_KEEP;
    }
    if (this.fatigue < 1) this.fatigue = 0;
  }
}

/** Whether a troop boat of `player` is on its way to `target`'s coast, or waits for its soldiers. */
export function sailsAt(game: Game, player: Player, target: Player): boolean {
  if (player.boatsWaiting().some((to) => game.owner(to) === target))
    return true;
  return player.units(UnitType.TransportShip).some((boat) => {
    const landing = boat.targetTile();
    return (
      landing !== undefined &&
      !boat.transportShipState().isRetreating &&
      game.owner(landing) === target
    );
  });
}

function drawTemperament(
  random: PseudoRandom,
  difficulty: Difficulty,
): NationTemperament {
  const mix = TEMPERAMENT_MIX[difficulty];
  let total = 0;
  for (const w of mix) total += w;
  let roll = random.nextInt(0, total);
  for (let i = 0; i < mix.length; i++) {
    if (roll < mix[i]) return TEMPERAMENTS[i];
    roll -= mix[i];
  }
  return TEMPERAMENTS[TEMPERAMENTS.length - 1];
}

function fearThreshold(game: Game): number {
  return Math.max(FEAR_MIN_TILES, game.numLandTiles() * FEAR_LAND_SHARE);
}

/** The player who took so much land from others lately that the nations fear them, if any. */
export function fearedConqueror(
  game: Game,
): { smallID: number; tiles: number } | null {
  const top = game.conquests().topConqueror(game.ticks());
  if (top === null || top.tiles < fearThreshold(game)) return null;
  const p = game.playerBySmallID(top.smallID);
  if (!p.isPlayer() || !p.isAlive() || p.type() === PlayerType.Bot) {
    return null;
  }
  return top;
}

/** Land taken lately, as a share of their own, under which they are idle. */
const PREY_IDLE_SHARE = 0.02;
/**
 * How much bolder nations are against prey (it divides the odds they need):
 * at first, then more for each minute that passes, up to a point where a
 * handful of small neighbours dares together. Half as fast on Easy.
 */
const PREY_BOLDNESS = 1.5;
const PREY_BOLDNESS_PER_MINUTE = 0.25;
const PREY_BOLDNESS_MAX = 5;
/** One more nation joins against prey each time this many minutes pass. */
const PREY_PACK_MINUTES = 5;

/**
 * SovNation: a person who sits on their land. The nations used to leave an
 * idle player alone for the whole game: an army at rest is an army at full
 * strength. From minute 10, whoever takes nothing from anyone is fair game.
 */
export function isPrey(game: Game, person: Player): boolean {
  if (person.type() !== PlayerType.Human) return false;
  if (game.elapsedGameSeconds() < PREY_FROM_MINUTE * 60) return false;
  if (person.outgoingAttacks().length > 0) return false;
  return (
    game.conquests().recentSeized(person.smallID(), game.ticks()) <
    person.numTilesOwned() * PREY_IDLE_SHARE
  );
}

/** How much bolder the nations are against `person`: 1 when they are no prey. */
export function preyBoldness(game: Game, person: Player): number {
  if (!isPrey(game, person)) return 1;
  const easy = game.config().gameConfig().difficulty === Difficulty.Easy;
  const minutes = game.elapsedGameSeconds() / 60 - PREY_FROM_MINUTE;
  return Math.min(
    easy ? PREY_BOLDNESS_MAX / 2 : PREY_BOLDNESS_MAX,
    PREY_BOLDNESS + minutes * PREY_BOLDNESS_PER_MINUTE * (easy ? 0.5 : 1),
  );
}

/** How many more nations than usual may be at war with `person` at once. */
function preyPack(game: Game, person: Player): number {
  if (!isPrey(game, person)) return 0;
  const minutes = game.elapsedGameSeconds() / 60 - PREY_FROM_MINUTE;
  return 1 + Math.min(3, Math.floor(minutes / PREY_PACK_MINUTES));
}

const warnedPrey = new WeakMap<Game, Set<number>>();

/** Tells a person, once, that the nations take them for prey. */
function announcePrey(game: Game): void {
  let warned = warnedPrey.get(game);
  if (warned === undefined) warnedPrey.set(game, (warned = new Set()));
  for (const p of game.players()) {
    if (p.type() !== PlayerType.Human || warned.has(p.smallID())) continue;
    if (!isPrey(game, p)) continue;
    warned.add(p.smallID());
    game.displayMessage(
      "events_display.idle_prey",
      MessageType.WORLD_EVENT,
      p.id(),
    );
  }
}

const announced = new WeakMap<Game, number | null>();

/** Tells a person when they become the conqueror the nations fear. */
function announceFearedConqueror(game: Game): void {
  const feared = fearedConqueror(game)?.smallID ?? null;
  const before = announced.has(game) ? announced.get(game)! : null;
  if (feared === before) return;
  announced.set(game, feared);
  if (feared === null) return;
  const p = game.playerBySmallID(feared);
  if (!p.isPlayer() || p.type() !== PlayerType.Human) return;
  game.displayMessage(
    "events_display.feared_conqueror",
    MessageType.WORLD_EVENT,
    p.id(),
  );
}

const WarSchema = z.object({
  id: zInt(),
  since: zInt(),
  lastSent: zInt(),
  sent: zNum(),
  planned: zNum(),
  takenAtStart: zInt(),
  lostAtStart: zInt(),
});

export const NationStanceSnapshot = snapshotType({
  name: "NationStance",
  version: 1,
  schema: z.object({
    temperament: z.enum(["conqueror", "builder", "opportunist", "guardian"]),
    fatigue: zNum(),
    fatigueTick: zInt(),
    lessons: z.array(z.tuple([zInt(), zInt()])),
    wars: z.array(WarSchema),
    eyeing: zInt().nullable(),
    eyeingTick: zInt(),
  }),
});
