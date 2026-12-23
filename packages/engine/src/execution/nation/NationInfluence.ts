import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  isMercenary,
  type InfluenceKind,
  type InfluenceOrder,
} from "@sovnation/engine-api/game/Influences";
import {
  BOUNTY_MIN,
  hasWorkingOilWell,
  MERCENARY_HIRE_PER_1000,
  MERCENARY_PAY_PER_1000,
  poweredBuildings,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { simpleHash } from "@sovnation/engine-lib/Util";
import { armyField } from "../../game/ArmyField";
import { bridges } from "../../game/Bridges";
import type { Game, Player } from "../../game/Game";
import {
  aimInfluence,
  influencesOnPerson,
  stopInfluence,
} from "../../game/influence/Influence";
import { ArmyExecution } from "../ArmyExecution";
import { InfluenceExecution } from "../InfluenceExecution";
import type { Assault } from "./NationEmp";
import type { NationSavings } from "./NationSavings";
import { fearedConqueror, type NationStance } from "./NationStance";
import { incomePerMinute, runawayLeaderToNuke } from "./NationUtils";

/**
 * How nations use Influence (game/influence/), each time for a reason: gold
 * on the head of whoever they can't beat alone, an embargo on who lives from
 * trade or sails without oil, mercenaries where their own front is, the dark
 * right before bombs, their people called up when they are invaded, and a
 * guerrilla on the land they have just lost. They answer it too: they march
 * on fighters who rise and on mercenaries who land, and go for a price on a
 * neighbour's head (bountyLure).
 *
 * It draws from dice of its own, thrown anew each time: until a nation orders
 * something, a game goes on tick for tick as it would without.
 */
interface InfluenceTuning {
  /** 1 in N rounds it looks for something to do to an enemy. */
  odds: number;
  /** It spends at most 1/N of the gold that isn't set aside, each time. */
  purse: number;
  /** 1 in N rounds it helps itself when invaded (levy, guerrilla). */
  defends: number;
  /** 1 in N of what is done to it on the ground gets soldiers sent. */
  answers: number;
  /** 1 in N times launchers stop its bombs, it turns the lights off. */
  blackout: number;
  /** Things done to one person at once, all nations together. */
  atPerson: number;
}

export const INFLUENCE_TUNING: Record<Difficulty, InfluenceTuning> = {
  [Difficulty.Easy]: {
    odds: 60,
    purse: 3,
    defends: 14,
    answers: 4,
    blackout: 8,
    atPerson: 1,
  },
  [Difficulty.Medium]: {
    odds: 40,
    purse: 2,
    defends: 10,
    answers: 2,
    blackout: 4,
    atPerson: 1,
  },
  [Difficulty.Hard]: {
    odds: 30,
    purse: 1.5,
    defends: 7,
    answers: 1,
    blackout: 3,
    atPerson: 2,
  },
  [Difficulty.Impossible]: {
    odds: 24,
    purse: 1.25,
    defends: 5,
    answers: 1,
    blackout: 2,
    atPerson: 3,
  },
};

/** Invaded by this share of its own army, it calls its people up. */
const LEVY_AT = 0.45;
/** Land worth a guerrilla (tiles). */
const GUERRILLA_WORTH = 450;
/** Fighters don't rise where the invader stands this many times its average. */
const GUERRILLA_WATCHED = 1.6;
/** Buildings a country has at least for its lights to be worth turning off. */
const BLACKOUT_WORTH = 6;
/** Gold on a head: its share of the purse, and of a minute's income. */
const BOUNTY_PURSE = 0.4;
const BOUNTY_INCOME = 1.5;
const BOUNTY_LEAST = 150_000;
const BOUNTY_MOST = 2_500_000;
/** What a fight of a minute costs, in times the price of hiring them. */
const CONTRACT = 1 + (60 * MERCENARY_PAY_PER_1000) / MERCENARY_HIRE_PER_1000;
/** It sends them away while it can still pay this many seconds. */
const LAST_PAYS = 5;
/** Grey armies at work when nations stop hiring: the others are for people. */
const COMPANIES_AT_WORK = 5;
/** What was done to it is looked at for this long (ticks): once or twice. */
const ANSWER_TICKS = 100;
/** Most of its army sent on fighters or mercenaries. */
const ANSWER_SHARE = 0.2;
/** Border tiles sampled (evenly) to find where a front is. */
const FRONT_SAMPLES = 300;

export class NationInfluence {
  private random: PseudoRandom;
  private tuning: InfluenceTuning;

  constructor(
    private game: Game,
    private player: Player,
    private stance: NationStance,
    private savings: NationSavings | null,
  ) {
    this.random = new PseudoRandom(simpleHash(player.id()) + game.ticks());
    this.tuning = INFLUENCE_TUNING[game.config().gameConfig().difficulty];
  }

  /** Before it thinks of attacking: what it does about an invasion. */
  defend(): void {
    this.dismiss();
    this.answer();
    if (!this.random.chance(this.tuning.defends)) return;
    if (!this.callUp()) this.rise();
  }

  /** Once its attack of this round is decided: what it does to an enemy. */
  act(assault: Assault | null): void {
    if (!this.random.chance(this.tuning.odds)) return;
    const foe = this.foe(assault);
    if (foe === null) return;
    const wishes = this.wishes(foe);
    let total = 0;
    for (const { weight } of wishes) total += weight;
    let at = this.random.next() * total;
    for (const { order, weight } of wishes) {
      at -= weight;
      if (at > 0) continue;
      this.give(order, foe);
      return;
    }
  }

  /**
   * Launchers cover every spot of `target` worth a bomb: turns them all off,
   * and the bomb leaves next time. `keep`: the price of that bomb.
   */
  blackOut(target: Player, keep: bigint): boolean {
    return (
      this.random.chance(this.tuning.blackout) &&
      this.lightsOff(target, Number(keep))
    );
  }

  /**
   * Its planes, missiles or boats are on their way to `target`, whose guns,
   * launchers and airfields would meet them: they find it dark.
   */
  cover(target: Player | null): void {
    if (target === null || !this.random.chance(this.tuning.blackout * 2)) {
      return;
    }
    if (poweredBuildings(target) < BLACKOUT_WORTH) return;
    this.lightsOff(target, 0);
  }

  private lightsOff(target: Player, keep: number): boolean {
    if (!this.mayTouch(target)) return false;
    const order = this.order("cyberattack", target);
    const price = this.priceOf(order);
    if (price === null || !this.affords(price, keep)) return false;
    this.give(order, target);
    return true;
  }

  /** Sends its mercenaries away before they eat into what it saves. */
  private dismiss(): void {
    const { game, player } = this;
    for (const i of game.influences().running()) {
      if (i.kind !== "mercenaries" || i.author !== player.smallID()) continue;
      if (this.purse() < i.perSecond * LAST_PAYS) {
        stopInfluence(game, player, i.id);
        return;
      }
    }
  }

  // ------------------------------------------------------------- at home

  /** Its cities' people take up arms when the enemy is many. */
  private callUp(): boolean {
    let enemies = 0;
    for (const attack of this.player.incomingAttacks()) {
      if (attack.attacker().type() !== PlayerType.Bot) {
        enemies += attack.troops();
      }
    }
    if (enemies < this.player.troops() * LEVY_AT) return false;
    const order = this.order("mobilization", null);
    const price = this.priceOf(order);
    if (price === null || price > this.purse()) return false;
    this.give(order, null);
    return true;
  }

  /** Fighters rise where it lost most land, if few soldiers were left there. */
  private rise(): void {
    const { game, player } = this;
    const order = this.order("guerrilla", null);
    const aim = aimInfluence(game, player, order);
    if (aim.block !== null || aim.tile === null) return;
    if (aim.size < GUERRILLA_WORTH || !this.affords(aim.price)) return;
    const invader = game.playerBySmallID(aim.target) as Player;
    if (this.tooMuch(invader)) return;
    const field = armyField(game);
    if (field !== null) {
      const average = invader.troops() / Math.max(1, invader.numTilesOwned());
      const there = field.localDensity(invader, aim.tile);
      if (there > average * GUERRILLA_WATCHED) return;
    }
    this.give(order, invader);
  }

  /** Soldiers march on fighters who rise on its land, and on mercenaries. */
  private answer(): void {
    const { game, player, tuning } = this;
    for (const i of game.influences().on(player.smallID())) {
      if (game.ticks() - i.since > ANSWER_TICKS) continue;
      if (i.kind !== "guerrilla" && i.kind !== "mercenaries") continue;
      if (!this.random.chance(tuning.answers)) continue;
      const land = Math.max(1, player.numTilesOwned());
      const needed =
        i.kind === "mercenaries"
          ? i.soldiers
          : (player.troops() / land) * i.groups.length * 64 * 3;
      const troops = Math.floor(
        Math.min(player.troops() * ANSWER_SHARE, needed),
      );
      if (troops < 500 || game.owner(i.tile) !== player) continue;
      game.addExecution(new ArmyExecution(player, i.tile, troops));
      return;
    }
  }

  // ----------------------------------------------------------- to others

  /** Whom it would harm most gladly, or null. */
  private foe(assault: Assault | null): Player | null {
    const { game, stance } = this;
    const ids = new Set(game.wars().enemiesOf(this.player));
    if (assault !== null) ids.add(assault.target.smallID());
    const top = fearedConqueror(game);
    if (top !== null) ids.add(top.smallID);
    const leader = runawayLeaderToNuke(game, this.player);
    if (leader !== null) ids.add(leader.smallID());
    let best: Player | null = null;
    let most = 0;
    for (const id of ids) {
      const other = game.playerBySmallID(id);
      if (!other.isPlayer() || !this.mayTouch(other as Player)) continue;
      const foe = other as Player;
      const score =
        ((game.wars().atWar(this.player, foe) ? 1 : 0.4) +
          Math.min(2, stance.fear(foe)) +
          Math.min(2, stance.grudge(foe))) *
        this.random.nextFloat(0.6, 1.4);
      if (score > most) {
        best = foe;
        most = score;
      }
    }
    return best;
  }

  /** What would hurt `foe`, that it can pay, and how much it would like it. */
  private wishes(foe: Player): { order: InfluenceOrder; weight: number }[] {
    const { game, player } = this;
    const wishes: { order: InfluenceOrder; weight: number }[] = [];
    const wish = (order: InfluenceOrder, weight: number) => {
      if (weight <= 0) return;
      const price = this.priceOf(order);
      // A bounty is a share of the purse to begin with.
      if (price === null) return;
      if (order.kind !== "bounty" && !this.affords(price)) return;
      // They are paid by the second: hired for nothing if they leave at once.
      if (order.kind === "mercenaries" && price * CONTRACT > this.purse()) {
        return;
      }
      wishes.push({ order, weight });
    };
    const strong = foe.troops() > player.troops() * 1.3 ? 1 : 0;
    const fear = Math.min(1, this.stance.fear(foe));

    const head = game.influences().find(foe.smallID(), "bounty");
    const mine = head?.stakes.some((s) => s.author === player.smallID());
    if (!mine) {
      wish(
        { ...this.order("bounty", foe), gold: this.reward() },
        1 + strong + fear,
      );
    }

    const trade = foe.units([UnitType.Port, UnitType.Airport]).length;
    const fleet = foe.units([
      UnitType.Warship,
      UnitType.AircraftCarrier,
      UnitType.Bomber,
    ]).length;
    const dry = fleet > 1 && !hasWorkingOilWell(foe) ? 1 : 0;
    wish(this.order("embargo", foe), Math.min(2, trade / 3) + dry);

    if (
      game.wars().atWar(player, foe) &&
      this.companies() < COMPANIES_AT_WORK
    ) {
      const front = this.frontWith(foe);
      const spot = front ?? this.coastOf(foe);
      if (spot !== null) {
        wish(
          { ...this.order("mercenaries", foe), tile: spot },
          front !== null ? 1.5 : 0.8,
        );
      }
    }
    return wishes;
  }

  /** What it puts on a head: a round sum it can spare. */
  private reward(): number {
    const purse = this.purse();
    const spare = Math.min(
      purse * BOUNTY_PURSE,
      Math.max(
        BOUNTY_LEAST,
        incomePerMinute(this.game, this.player) * BOUNTY_INCOME,
      ),
      BOUNTY_MOST,
    );
    const sum = Math.floor(spare / 50_000) * 50_000;
    return sum >= BOUNTY_LEAST ? sum : 0;
  }

  /** Where `foe`'s land touches ours, over a bridge or the ice too, with the
   *  fewest of its soldiers. */
  private frontWith(foe: Player): TileRef | null {
    const { game } = this;
    const border = this.player.borderTiles();
    const stride = Math.max(1, Math.floor(border.size / FRONT_SAMPLES));
    const found: TileRef[] = [];
    const near: TileRef[] = [0, 0, 0, 0];
    let i = 0;
    for (const tile of border) {
      if (i++ % stride !== 0) continue;
      const count = game.neighbors4(tile, near);
      for (let n = 0; n < count; n++) {
        if (game.owner(near[n]) !== foe) continue;
        found.push(near[n]);
        break;
      }
    }
    // Few tiles make a crossing: the ones looked at would miss it.
    for (const { near: a, far: b } of bridges(game).open()) {
      if (game.owner(a) === this.player && game.owner(b) === foe) found.push(b);
      if (game.owner(b) === this.player && game.owner(a) === foe) found.push(a);
    }
    if (found.length === 0) return null;
    const field = armyField(game);
    if (field === null) return this.random.randElement(found);
    let best: TileRef | null = null;
    let fewest = Infinity;
    for (let n = 0; n < 5; n++) {
      const tile = this.random.randElement(found);
      const soldiers = field.localDensity(foe, tile);
      if (soldiers < fewest) {
        fewest = soldiers;
        best = tile;
      }
    }
    return best;
  }

  private coastOf(foe: Player): TileRef | null {
    const border = foe.borderTiles();
    const stride = Math.max(1, Math.floor(border.size / FRONT_SAMPLES));
    const found: TileRef[] = [];
    let i = 0;
    for (const tile of border) {
      if (i++ % stride === 0 && this.game.isOceanShore(tile)) found.push(tile);
    }
    return found.length === 0 ? null : this.random.randElement(found);
  }

  // -------------------------------------------------------------- shared

  /** Whether it would harm `other` at all: never a friend, nor in a peace. */
  private mayTouch(other: Player): boolean {
    return (
      other !== this.player &&
      other.isAlive() &&
      other.type() !== PlayerType.Bot &&
      !this.player.isPeacefulWith(other) &&
      !other.isImmune() &&
      !this.stance.inGrace(other) &&
      !this.tooMuch(other)
    );
  }

  /** Whether a person is under as much as nations may put on one at once. */
  private tooMuch(other: Player): boolean {
    return (
      influencesOnPerson(this.game, other.smallID()) >= this.tuning.atPerson
    );
  }

  private order(kind: InfluenceKind, target: Player | null): InfluenceOrder {
    return { kind, target: target?.id() ?? null, tile: null, gold: 0 };
  }

  /** What `order` costs now, or null when it can't be given. */
  private priceOf(order: InfluenceOrder): number | null {
    if (order.kind === "bounty" && order.gold < BOUNTY_MIN) return null;
    const { block, price } = aimInfluence(this.game, this.player, order);
    return block === null ? price : null;
  }

  private give(order: InfluenceOrder, foe: Player | null): void {
    const atMost =
      foe?.type() === PlayerType.Human ? this.tuning.atPerson : null;
    this.game.addExecution(
      new InfluenceExecution(this.player, order, false, atMost),
    );
  }

  /** Grey armies hired in the whole world. */
  private companies(): number {
    let count = 0;
    for (const i of this.game.influences().running()) {
      if (i.kind === "mercenaries") count++;
    }
    return count;
  }

  /** The gold it may spend here: what isn't set aside. */
  private purse(): number {
    return Number(this.player.gold() - (this.savings?.nukeFund() ?? 0n));
  }

  /** Whether `price` is a share of its purse it can part with. */
  private affords(price: number, keep = 0): boolean {
    return price * this.tuning.purse + keep <= this.purse();
  }
}

/**
 * What the price on `target`'s head is worth to `player`, who could take
 * `tiles` from it: 1 for a minute of its income, 2 at most. Whoever put gold
 * there themselves earns nothing by taking it back.
 */
export function bountyLure(
  game: Game,
  player: Player,
  target: Player,
  tiles: number,
): number {
  const bounty = game.influences().find(target.smallID(), "bounty");
  if (bounty === null || bounty.pot <= 0) return 0;
  if (bounty.stakes.some((s) => s.author === player.smallID())) return 0;
  const gold = Math.min(bounty.pot, bounty.perTile * tiles);
  const income = incomePerMinute(game, player);
  return Math.min(2, gold / Math.max(100_000, income));
}

/**
 * Whether `army` is mercenaries fighting someone else than `player`: nations
 * leave them to it (it is an enemy's problem, and whoever hired them would
 * give nothing away). Once they are gone their land is anyone's.
 */
export function hiredAgainstOther(
  game: Game,
  player: Player,
  army: Player,
): boolean {
  if (!isMercenary(army.id())) return false;
  for (const i of game.influences().running()) {
    if (i.kind !== "mercenaries" || i.army !== army.smallID()) continue;
    const target = game.playerBySmallID(i.target);
    return target !== player && !player.isFriendly(target as Player);
  }
  return false;
}
