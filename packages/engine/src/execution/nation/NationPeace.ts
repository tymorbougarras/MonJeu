import {
  Difficulty,
  HumansVsNations,
  NationTemperament,
  PeaceInfo,
  PeaceLean,
  PeaceReason,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { within } from "@sovnation/engine-lib/Util";
import { armyField } from "../../game/ArmyField";
import type { Game, Player } from "../../game/Game";
import { answerPeace, offerPeace, peaceBlock } from "../../game/Peace";
import { isGreatPower } from "./GreatPowers";
import {
  fearedConqueror,
  isPrey,
  nationStance,
  NationStance,
} from "./NationStance";

/**
 * SovNation: how a nation answers an offer of peace, and when it makes one
 * itself. It adds up what pushes it to stop this war and what pushes it to
 * go on, in the same terms as its rapport de force (NationStance): strength
 * on the border and overall, land won and lost, fatigue, its other wars, a
 * grudge, the conqueror everyone fears, its temperament. Above zero it says
 * yes. Being far stronger weighs heavily against peace, but a giant worn
 * out by three wars takes it all the same.
 *
 * The heaviest reason is told to the player, so that a no can be understood
 * and turned into a yes.
 */

/** What a temperament brings to the table, before anything happened. */
const TEMPERAMENT_LEAN: Record<NationTemperament, number> = {
  conqueror: -0.8,
  builder: 0.6,
  opportunist: -0.1,
  guardian: 0.3,
};
const GREAT_POWER_LEAN = -1.4;

/** Against a person, how much harder the difficulty makes it. */
const DIFFICULTY_LEAN: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.3,
  [Difficulty.Medium]: -0.2,
  [Difficulty.Hard]: -0.5,
  [Difficulty.Impossible]: -0.9,
};

const STRONGER = 3.6;
const OUTMATCHED = 2.2;
const MOMENTUM = 0.7;
/** Land won or lost that counts as one step of momentum: this share of the smaller country. */
const MOMENTUM_SHARE = 0.04;
const MOMENTUM_MIN_TILES = 40;
const TIRED = 1.3;
/** Fatigue that starts to weigh, how much more until it fully does, and the most it counts. */
const TIRED_FROM = 0.4;
const TIRED_FULL = 0.8;
const TIRED_MOST = 1.4;
const OTHER_WARS = 0.6;
const COMMON_FEAR = 0.9;
const STALEMATE = 1.2;
/** Minutes before a war that moves nothing starts to feel pointless, and how many more until it fully does. */
const STALEMATE_FROM = 3;
const STALEMATE_FULL = 5;
/** Share of the win bar from which nobody lets a country rest, and how much it weighs at the bar. */
const TOO_BIG_FROM = 0.55;
const TOO_BIG = 2.5;
const PREY = 1;
/** Losing this share of its land in one war means survival. */
const SURVIVAL_LOSS = 0.3;

/** Score past which a nation's mind is plain to see. */
const SURE = 0.4;
/** Luck in an answer: enough to turn a hesitation, never a clear mind. */
const HESITATION = 0.3;

/** Ticks a nation thinks before it answers: from, and up to this many more. */
const THINK_TICKS = 20;
const THINK_SPREAD = 25;

/**
 * A nation asks for peace itself only when it wants it this much, and not in
 * the first moments of a war. Between two nations it takes more of both:
 * their wars keep them busy, and a world that makes peace too fast turns all
 * its armies on the person playing.
 */
const SEEK_SCORE = 1;
const SEEK_AFTER_TICKS = 900;
const SEEK_NATION_SCORE = 1.6;
const SEEK_NATION_AFTER_TICKS = 2400;
/** After a no, it waits this long before it asks the same country again. */
const SEEK_RETRY_TICKS = 1800;

/** The troops along a border: this many samples, this deep. */
const FRONT_SAMPLES = 24;
const FRONT_DEPTH = 12;
/** What of an army counts when the two share no border. */
const OVERSEAS_SHARE = 0.3;

export interface PeaceMind {
  /** Above zero, yes. */
  score: number;
  lean: PeaceLean;
  /** What weighs most in that direction. */
  reason: PeaceReason;
  /** What holds it back most, whatever it says. */
  doubt: PeaceReason;
}

/** What `me`, a nation at war with `other`, thinks of a peace with it. */
export function weighPeace(
  game: Game,
  me: Player,
  other: Player,
  stance: NationStance,
): PeaceMind {
  const war = game.wars().between(me, other);
  const person = other.type() === PlayerType.Human;
  if (hasBombOnItsWay(game, me, other)) return mind(-9, "bomb_sent", "calm");
  if (game.config().gameConfig().playerTeams === HumansVsNations) {
    return mind(-9, "ambition", "calm");
  }

  const terms: [PeaceReason, number][] = [];
  const add = (reason: PeaceReason, value: number) => {
    if (value !== 0) terms.push([reason, value]);
  };
  const traits = stance.traits();

  // Who it is.
  const own = isGreatPower(game, me)
    ? GREAT_POWER_LEAN
    : TEMPERAMENT_LEAN[stance.temperament()];
  add(own < 0 ? "ambition" : "calm", own);
  if (person) {
    const harder = DIFFICULTY_LEAN[game.config().gameConfig().difficulty];
    add(harder < 0 ? "ambition" : "calm", harder);
  }

  // Strength, on this border and overall: 1 is crushing, -1 crushed.
  const power =
    (balance(frontForce(game, me, other), frontForce(game, other, me)) +
      balance(strength(game, me), strength(game, other))) /
    2;
  if (power > 0) add("stronger", -STRONGER * power);
  else add("outmatched", -OUTMATCHED * power);
  let pressing = 0;
  for (const attack of other.outgoingAttacks()) {
    if (attack.target() === me) pressing += attack.troops();
  }
  if (power < 0 && pressing > me.troops() * 0.6) add("outmatched", 1);

  // How this war went so far.
  const taken = war?.takenByA ?? 0;
  const lost = war?.takenByB ?? 0;
  const step = Math.max(
    MOMENTUM_MIN_TILES,
    MOMENTUM_SHARE * Math.min(me.numTilesOwned(), other.numTilesOwned()),
  );
  const momentum = within((taken - lost) / step, -2, 2);
  if (momentum > 0) add("winning", -MOMENTUM * momentum);
  else add("losing", -MOMENTUM * momentum);
  if (lost - taken > (me.numTilesOwned() + lost) * SURVIVAL_LOSS) {
    add("losing", 1);
  }
  // Land lost calls for revenge, as long as it can hope to take it back.
  const hope = within((power + 0.25) / 0.5, 0, 1);
  const grudge = Math.min(2, stance.grudge(other));
  add("revenge", -0.6 * grudge * traits.revenge * hope);

  const minutes = war === null ? 0 : (game.ticks() - war.since) / 600;
  if (minutes < 1) {
    // A war it has just chosen, or one just forced on it: whoever strikes
    // doesn't get to call it off the moment after.
    const began = war?.startedBy === me.smallID() ? 1.5 : 1;
    add("too_soon", -began * (1 - minutes));
  }
  add(
    "stalemate",
    STALEMATE *
      within((minutes - STALEMATE_FROM) / STALEMATE_FULL, 0, 1) *
      (1 - Math.min(1, Math.abs(momentum))),
  );

  // What it can still bear.
  const tiredness = within(
    (stance.tiredness() - TIRED_FROM) / TIRED_FULL,
    0,
    TIRED_MOST,
  );
  // The more it crushes the other, the less its fatigue matters.
  add("tired", TIRED * tiredness * (1 - Math.max(0, power)));
  let elsewhere = 0;
  for (const id of game.wars().enemiesOf(me)) {
    const enemy = game.playerBySmallID(id);
    if (!enemy.isPlayer() || enemy === other) continue;
    elsewhere += Math.min(
      1,
      strength(game, enemy as Player) / Math.max(1, strength(game, me)),
    );
  }
  add("other_wars", OTHER_WARS * Math.min(3, elsewhere));

  // The rest of the world.
  const feared = fearedConqueror(game);
  if (
    feared !== null &&
    feared.smallID !== me.smallID() &&
    feared.smallID !== other.smallID()
  ) {
    const conqueror = game.playerBySmallID(feared.smallID) as Player;
    const near = me.sharesBorderWith(conqueror);
    add("common_fear", near ? COMMON_FEAR : COMMON_FEAR / 4);
  }
  const land = game.numLandTiles() - game.numTilesWithFallout();
  const bar = game.config().percentageTilesOwnedToWin(0) / 100;
  const nearWin = land > 0 ? other.numTilesOwned() / land / bar : 0;
  if (nearWin > TOO_BIG_FROM) {
    add(
      "too_big",
      (-TOO_BIG * Math.min(1, nearWin - TOO_BIG_FROM)) / (1 - TOO_BIG_FROM),
    );
  }

  // The state the other is in.
  if (power > -0.1) {
    add("opening", -0.5 * trouble(game, me, other) * traits.opportunity);
  }
  if (person && isPrey(game, other)) add("prey", -PREY);
  const past = game.wars().pastPeaces(me, other);
  if (past !== null) {
    add(
      "broken_peace",
      war?.startedBy === other.smallID()
        ? -Math.min(2, past.signed)
        : -0.25 * Math.min(4, past.signed),
    );
  }

  let score = 0;
  let forPeace: [PeaceReason, number] = ["calm", 0];
  let forWar: [PeaceReason, number] = ["ambition", 0];
  for (const [reason, value] of terms) {
    score += value;
    if (value > forPeace[1]) forPeace = [reason, value];
    if (value < forWar[1]) forWar = [reason, value];
  }
  return mind(score, forWar[0], forPeace[0]);
}

function mind(
  score: number,
  forWar: PeaceReason,
  forPeace: PeaceReason,
): PeaceMind {
  return {
    score,
    lean: score > SURE ? "open" : score < -SURE ? "closed" : "hesitant",
    reason: score > 0 ? forPeace : forWar,
    doubt: forWar,
  };
}

/** Answers the offers of peace that waited long enough. Called every tick. */
export function answerOffers(
  game: Game,
  me: Player,
  stance: NationStance,
  random: PseudoRandom,
): void {
  for (const offer of game.wars().offersTo(me)) {
    const thought =
      THINK_TICKS + ((offer.at * 7 + me.smallID() * 13) % THINK_SPREAD);
    if (game.ticks() - offer.at < thought) continue;
    const from = game.playerBySmallID(offer.from);
    if (!from.isPlayer()) continue;
    const { score, reason } = weighPeace(game, me, from as Player, stance);
    const yes = score + random.nextFloat(-HESITATION, HESITATION) > 0;
    answerPeace(
      game,
      from as Player,
      me,
      yes,
      // Luck turned it: the reason of the other side would contradict it.
      yes === score > 0 ? reason : undefined,
    );
  }
}

/**
 * Asks for peace in the war it most wants out of, one country at a time.
 * Called at each of its decisions. Two nations don't settle while either
 * fights a person: the army it freed would all go against them.
 */
export function seekPeace(game: Game, me: Player, stance: NationStance): void {
  const wars = game.wars();
  const now = game.ticks();
  let best: Player | null = null;
  let bestMind: PeaceMind | null = null;
  const busy = fightsPerson(game, me);
  for (const id of wars.enemiesOf(me)) {
    const other = game.playerBySmallID(id) as Player;
    const war = wars.between(me, other)!;
    const person = other.type() === PlayerType.Human;
    if (!person && (busy || fightsPerson(game, other))) continue;
    if (now - war.since < (person ? SEEK_AFTER_TICKS : SEEK_NATION_AFTER_TICKS))
      continue;
    const refused = wars.refusedAt(me, other);
    if (refused !== null && now - refused < SEEK_RETRY_TICKS) continue;
    if (peaceBlock(game, me, other) !== null) continue;
    // One question at a time: a person isn't buried under them.
    if (person && (other.isDisconnected() || wars.offersTo(other).length > 0)) {
      continue;
    }
    const thought = weighPeace(game, me, other, stance);
    if (thought.score < (person ? SEEK_SCORE : SEEK_NATION_SCORE)) continue;
    if (bestMind === null || thought.score > bestMind.score) {
      best = other;
      bestMind = thought;
    }
  }
  if (best !== null) offerPeace(game, me, best, bestMind!.reason);
}

function fightsPerson(game: Game, p: Player): boolean {
  return game
    .wars()
    .enemiesOf(p)
    .some((id) => {
      const enemy = game.playerBySmallID(id);
      return enemy.isPlayer() && enemy.type() === PlayerType.Human;
    });
}

/** What `person`'s screen shows of war and peace with `other`. */
export function peaceInfo(
  game: Game,
  person: Player,
  other: Player,
): PeaceInfo | undefined {
  if (
    other === person ||
    other.type() === PlayerType.Bot ||
    person.isFriendly(other)
  ) {
    return undefined;
  }
  const wars = game.wars();
  const war = wars.between(person, other);
  const block = peaceBlock(game, person, other);
  const info: PeaceInfo = {
    war:
      war === null
        ? null
        : {
            since: war.since,
            startedByMe: war.startedBy === person.smallID(),
            taken: war.takenByA,
            lost: war.takenByB,
          },
    peaceUntil: wars.peaceUntil(person, other),
    offered: wars.offeredAt(other, person) !== null,
    block: block?.block ?? null,
    blockUntil: block?.until ?? 0,
  };
  const stance = nationStance(game, other);
  if (war === null || stance === null) return info;
  // To someone who hesitates, what the person could change is what to tell.
  const { lean, reason, doubt } = weighPeace(game, other, person, stance);
  return { ...info, lean, reason: lean === "hesitant" ? doubt : reason };
}

/** Everything a country can throw into a war: its troops, those out attacking, and what it can raise. */
function strength(game: Game, p: Player): number {
  let troops = p.troops() + game.config().maxTroops(p) * 0.35;
  for (const attack of p.outgoingAttacks()) troops += attack.troops();
  return troops;
}

/** (a - b) / (a + b): from -1 to 1. */
function balance(a: number, b: number): number {
  return a + b <= 0 ? 0 : (a - b) / (a + b);
}

/** Troops `p` holds along its border with `other`. */
function frontForce(game: Game, p: Player, other: Player): number {
  const otherID = other.smallID();
  let length = 0;
  const contact: number[] = [];
  p.borderTiles().forEach((t) => {
    let touches = false;
    game.forEachNeighbor(t, (n) => {
      if (game.ownerID(n) === otherID) touches = true;
    });
    touches ||= game
      .frontsAcross(t)
      .some((far) => game.ownerID(far) === otherID);
    if (!touches) return;
    length++;
    contact.push(t);
  });
  if (length === 0) return p.troops() * OVERSEAS_SHARE;
  const field = armyField(game);
  const band = Math.min(p.numTilesOwned(), length * FRONT_DEPTH);
  if (field === null) {
    return (p.troops() * band) / Math.max(1, p.numTilesOwned());
  }
  const every = Math.max(1, Math.floor(contact.length / FRONT_SAMPLES));
  let density = 0;
  let samples = 0;
  for (let i = 0; i < contact.length; i += every) {
    density += field.localDensity(p, contact[i]);
    samples++;
  }
  return Math.min(p.troops(), (density / samples) * band);
}

/** How badly off `other` is, us aside: attacked by others, or nearly out of troops. */
function trouble(game: Game, me: Player, other: Player): number {
  let pressure = 0;
  for (const attack of other.incomingAttacks()) {
    if (attack.attacker() !== me) pressure += attack.troops();
  }
  return (
    Math.min(1, pressure / Math.max(1, other.troops())) +
    (other.troops() < game.config().maxTroops(other) * 0.15 ? 1 : 0)
  );
}

function hasBombOnItsWay(game: Game, me: Player, other: Player): boolean {
  return me
    .units(UnitType.AtomBomb, UnitType.HydrogenBomb, UnitType.MIRV)
    .some((nuke) => {
      const tile = nuke.targetTile();
      return (
        nuke.isActive() &&
        !nuke.reachedTarget() &&
        tile !== undefined &&
        game.owner(tile) === other
      );
    });
}
