import {
  Difficulty,
  Gold,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Game, Player } from "../../game/Game";
import { UnitTypeSchema } from "../../snapshot/CommonSchemas";
import { mirvTargetInSight } from "./NationMIRVBehavior";
import { navalGoals } from "./NationNavalGoals";
import type { NukeType } from "./NationNukePlanning";
import { incomePerMinute, type NukeFund } from "./NationUtils";

/** Something dear a nation puts gold aside for. */
export interface SavingGoal {
  type: UnitType;
  price: Gold;
  /** Its odds of being picked, next to those of the other goals. */
  weight: number;
}

/**
 * Share of the income set aside for a goal, keyed by difficulty. A goal is
 * worth up to ten minutes of income (NationNavalGoals): at a fifth of it, a
 * carrier took the rest of the game.
 */
const SAVING_SHARE: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.4,
  [Difficulty.Medium]: 0.4,
  [Difficulty.Hard]: 0.5,
  [Difficulty.Impossible]: 0.6,
};

/**
 * Same for a MIRV, dearer than all the rest: at the share above it took the
 * greatest nations up to twenty minutes, and they had lost the silo, the
 * target or the income long before.
 */
const MIRV_SAVING_SHARE: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.6,
  [Difficulty.Medium]: 0.6,
  [Difficulty.Hard]: 0.7,
  [Difficulty.Impossible]: 0.75,
};

/** Share of income set aside for nukes at a runaway leader, up to a hydrogen bomb's price, keyed by difficulty */
export const RUNAWAY_NUKE_FUND_SHARE: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0,
  [Difficulty.Medium]: 0.1,
  [Difficulty.Hard]: 0.2,
  [Difficulty.Impossible]: 0.3,
};

/** The goal that stands for bombs in general, saved up for by NationStructureBehavior. */
const BOMBS = UnitType.AtomBomb;
const BOMBS_WEIGHT = 2;
/** Same while a runaway leader is there to bomb and a hydrogen bomb is out of reach. */
const LEADER_BOMBS_WEIGHT = 4;
/** Odds of saving up for a hydrogen bomb, next to the ships and planes, keyed by difficulty. */
const HYDROGEN_WEIGHT: Record<Difficulty, number> = {
  [Difficulty.Easy]: 1,
  [Difficulty.Medium]: 2,
  [Difficulty.Hard]: 2.5,
  [Difficulty.Impossible]: 3,
};
/** Only nations that earn a hydrogen bomb in this many minutes save up for one. */
const HYDROGEN_REACH_MINUTES = 6;
/** Same for one at the leader; the others go on with atom bombs, between their other goals. */
const LEADER_HYDROGEN_REACH_MINUTES = 4;
/**
 * Odds of saving up for a MIRV, next to the ships and planes, keyed by
 * difficulty. Without a fund the greatest nations spent it all long before.
 */
const MIRV_WEIGHT: Record<Difficulty, number> = {
  [Difficulty.Easy]: 3,
  [Difficulty.Medium]: 4,
  [Difficulty.Hard]: 5,
  [Difficulty.Impossible]: 6,
};
/**
 * Only nations that earn a MIRV in this many minutes save up for one, keyed
 * by difficulty: the two or three greatest. They are poorer on Easy.
 */
const MIRV_REACH_MINUTES: Record<Difficulty, number> = {
  [Difficulty.Easy]: 10,
  [Difficulty.Medium]: 8,
  [Difficulty.Hard]: 8,
  [Difficulty.Impossible]: 8,
};
/** Cities it has before it thinks of a silo. */
const CITIES_BEFORE_SILO = 3;
/** A first silo, or SAM launcher, that takes longer than this many minutes of income to pay for waits. */
const FIRST_REACH_MINUTES = 10;

/** SAM launcher ratio per city, keyed by difficulty */
export const SAM_RATIO_BY_DIFFICULTY: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.15,
  [Difficulty.Medium]: 0.2,
  [Difficulty.Hard]: 0.25,
  [Difficulty.Impossible]: 0.3,
};

/** Odds of saving up for a first SAM launcher, next to the ships and planes, keyed by difficulty. */
const SHIELD_WEIGHT: Record<Difficulty, number> = {
  [Difficulty.Easy]: 1,
  [Difficulty.Medium]: 2,
  [Difficulty.Hard]: 3,
  [Difficulty.Impossible]: 3,
};

/** It buys that launcher even before its first silo when this many minutes of income pay for it, keyed by difficulty. */
const SHIELD_FIRST_MINUTES: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0,
  [Difficulty.Medium]: 3,
  [Difficulty.Hard]: 5,
  [Difficulty.Impossible]: 5,
};

/** Ticks after which a nation thinks again about what it saves for. */
const GOAL_TICKS = 10 * 600;
/** Bombs leave room for the rest sooner. */
const BOMBS_TICKS = 3 * 600;
/** With this share (1 in N) of its price aside, a ship, a plane, a hydrogen bomb or a MIRV is never dropped for something else. */
const KEPT_GOAL_FUND = 6n;
/**
 * How long such a MIRV is kept without a silo, or anyone in sight to launch it
 * at: the first bomb on its only silo, or a truce with the only rival, used
 * to end it, and all was spent.
 */
const MIRV_PATIENCE_TICKS = GOAL_TICKS;

/** Whether there is someone to launch a MIRV at is slow to tell: a nation goes by its last look this long. */
const MIRV_SIGHT_TICKS = 150;

/** An order is paid for a tick or two after it is given (ConstructionExecution). */
const ORDER_TICKS = 5;

/**
 * Troops attacking it, as a share of its own, from which a nation spends all
 * it has, keyed by difficulty. The harder, the more they fight each other: a
 * nation of Impossible is at war all the time and never kept a fund.
 */
const HEAVY_ATTACK_RATIO: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.5,
  [Difficulty.Medium]: 0.6,
  [Difficulty.Hard]: 0.8,
  [Difficulty.Impossible]: 1,
};

/**
 * What a nation saves up for. It has ONE goal at a time: the hydrogen bomb for
 * a runaway leader before anything else, if it earns enough, then its first SAM
 * launcher and its first missile silo once the endgame is near, else one drawn
 * among the ships and planes it wants (NationNavalGoals), a larger town and
 * more bombs, atom bombs for that leader above all. While a goal holds, a share of the
 * income goes to it, and whoever spends the nation's gold asks budget() how
 * much of it is theirs: without that, a rich nation's fleet takes it all.
 */
export class NationSavings implements NukeFund {
  private goalType: UnitType | null = null;
  private goalSince = 0;
  private fund: Gold = 0n;
  /** Whether the hydrogen bomb it saves for is meant for a runaway leader only. */
  private forLeader = false;
  /** Gold earned, ever, as of the last update. */
  private earned: Gold | null = null;
  /** How many of its goal it had when it ordered one more, and when. */
  private ordered: { count: number; at: number } | null = null;
  /** Whether it had someone to launch a MIRV at, and when it looked. */
  private mirvSight: { seen: boolean; at: number } | null = null;

  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
  ) {}

  state(): NationSavingsState {
    return {
      goalType: this.goalType,
      goalSince: this.goalSince,
      fund: this.fund,
      forLeader: this.forLeader,
      earned: this.earned,
      ordered: this.ordered,
      mirvSight: this.mirvSight,
    };
  }

  restore(s: NationSavingsState): void {
    this.goalType = s.goalType;
    this.goalSince = s.goalSince;
    this.fund = s.fund;
    this.forLeader = s.forLeader ?? s.goalType === UnitType.HydrogenBomb;
    this.earned = s.earned;
    this.ordered = s.ordered ?? null;
    this.mirvSight = s.mirvSight ?? null;
  }

  /** What it saves for, or null. */
  goal(): UnitType | null {
    return this.goalType;
  }

  /** Whether bombs may hold back the rest of its spending: no other goal does. */
  maySaveForBombs(): boolean {
    return (
      this.goalType === null ||
      this.goalType === BOMBS ||
      this.goalType === UnitType.HydrogenBomb ||
      this.goalType === UnitType.MissileSilo
    );
  }

  /**
   * The gold a bomb of this type leaves alone: what is set aside for something
   * else, or for the leader. Atom bombs at the leader spare it too when a
   * hydrogen bomb is within reach: they used to eat every one of those funds.
   */
  keptFromBombs(type: NukeType, atLeader = false): Gold {
    const free =
      atLeader && this.forLeader
        ? type === UnitType.HydrogenBomb ||
          this.priceWithinReach(
            UnitType.HydrogenBomb,
            LEADER_HYDROGEN_REACH_MINUTES,
          ) === 0n
        : this.goalType === BOMBS || this.savesForBomb(type);
    return free ? 0n : this.nukeFund();
  }

  /** Whether it saves up for a bomb of this very type, for anyone it likes. */
  savesForBomb(type: NukeType | UnitType.MIRV): boolean {
    return type === this.goalType && !this.forLeader;
  }

  /** Whether the gold set aside may pay for a `type`: its goal, or the silo its MIRV would leave from. */
  paysFor(type: UnitType): boolean {
    return (
      type === this.goalType ||
      (type === UnitType.MissileSilo &&
        this.goalType === UnitType.MIRV &&
        this.player.unitsOwned(type) === 0)
    );
  }

  /** The gold it may spend on `type`: all of it for its goal, else what isn't set aside. */
  budget(type: UnitType): Gold {
    const gold = this.player.gold();
    return this.paysFor(type) ? gold : gold - this.nukeFund();
  }

  /**
   * A `type` was just ordered. If that was the goal, its gold stays aside
   * until it is really paid for, a moment later: a farm bought meanwhile
   * would call the order off. Then on to the next goal.
   */
  spend(type: UnitType): void {
    if (type !== this.goalType) return;
    this.ordered = {
      count: this.player.unitsConstructed(type),
      at: this.game.ticks(),
    };
  }

  /** Whether its goal is ordered and not paid for yet. */
  waitsFor(type: UnitType): boolean {
    this.settle();
    return this.ordered !== null && type === this.goalType;
  }

  /** The goal ordered stands: on to the next one. Else it tries again. */
  private settle(): void {
    const { ordered, goalType } = this;
    if (ordered === null) return;
    if (goalType === null) {
      this.ordered = null;
    } else if (this.player.unitsConstructed(goalType) > ordered.count) {
      this.ordered = null;
      this.goalType = null;
      this.fund = 0n;
    } else if (this.game.ticks() - ordered.at > ORDER_TICKS) {
      this.ordered = null;
    }
  }

  /** The gold set aside, none while an attack threatens to take it all. */
  nukeFund(): Gold {
    if (this.underHeavyAttack()) return 0n;
    const gold = this.player.gold();
    return this.fund > gold ? gold : this.fund;
  }

  spendNukeFund(cost: Gold): void {
    this.fund = cost >= this.fund ? 0n : this.fund - cost;
  }

  /**
   * To call on each round of spending. Sets a share of the income since the
   * last call aside for the goal, and picks the next goal when there is none.
   *
   * @param leaderBomb the price of a bomb for a runaway leader, 0 without one
   * @param bombsSoon whether the endgame is near enough to save up for bombs
   * @param metropolis the next step of a town on its way to a metropolis
   */
  update(
    leaderBomb: Gold,
    bombsSoon: boolean,
    metropolis: SavingGoal | null = null,
  ): void {
    this.settle();
    const { difficulty } = this.game.config().gameConfig();
    const earned = this.player.goldEarned();
    const income = this.earned === null ? 0n : earned - this.earned;
    this.earned = earned;

    let price = leaderBomb;
    let share = RUNAWAY_NUKE_FUND_SHARE[difficulty];
    // A MIRV well under way is kept: it hurts a leader more than any bomb. The
    // poorer nations have atom bombs among their goals instead: they saved all
    // game long for a hydrogen bomb that never came, and for nothing else.
    this.forLeader =
      leaderBomb > 0n &&
      this.priceWithinReach(
        UnitType.HydrogenBomb,
        LEADER_HYDROGEN_REACH_MINUTES,
      ) > 0n &&
      !this.keepsMirvGoal() &&
      !this.keepsStartedGoal(bombsSoon);
    if (this.forLeader) {
      this.goalType = UnitType.HydrogenBomb;
      this.goalSince = this.game.ticks();
    } else {
      price = this.pickGoal(bombsSoon, leaderBomb > 0n, metropolis);
      share =
        this.goalType === UnitType.MIRV
          ? MIRV_SAVING_SHARE[difficulty]
          : SAVING_SHARE[difficulty];
    }
    if (price === 0n) {
      this.fund = 0n;
      return;
    }
    if (this.underHeavyAttack()) share = 0;
    let fund = this.fund + BigInt(Math.floor(Number(income) * share));
    if (fund > price) fund = price;
    const gold = this.player.gold();
    this.fund = fund > gold ? gold : fund;
  }

  /** The price of the first silo, 0 when it has one, can't use one or can't pay for one in good time. */
  private firstSilo(): Gold {
    const { game, player } = this;
    const config = game.config();
    if (
      player.unitsOwned(UnitType.MissileSilo) > 0 ||
      config.isUnitDisabled(UnitType.MissileSilo) ||
      config.isUnitDisabled(BOMBS) ||
      (player.unitsOwned(UnitType.City) < CITIES_BEFORE_SILO &&
        !config.isUnitDisabled(UnitType.City))
    ) {
      return 0n;
    }
    return this.priceWithinReach(UnitType.MissileSilo);
  }

  /**
   * Its first SAM launcher, once someone who is no friend can send bombs: out
   * of what the goals leave to the rest, a million never came together.
   */
  private firstShield(): SavingGoal | null {
    const { game, player } = this;
    const config = game.config();
    const { difficulty } = config.gameConfig();
    const type = UnitType.SAMLauncher;
    if (
      player.unitsOwned(type) > 0 ||
      config.isUnitDisabled(type) ||
      player.unitsOwned(UnitType.City) * SAM_RATIO_BY_DIFFICULTY[difficulty] < 1
    ) {
      return null;
    }
    const threatened = game
      .units(UnitType.MissileSilo)
      .some((s) => s.owner() !== player && !player.isFriendly(s.owner()));
    const price = threatened ? this.priceWithinReach(type) : 0n;
    return price > 0n
      ? { type, price, weight: SHIELD_WEIGHT[difficulty] }
      : null;
  }

  /** What comes before the ships and planes: its first SAM launcher if that is cheap for it, then its first silo. */
  private firstBuilding(
    shield: SavingGoal | null,
  ): Pick<SavingGoal, "type" | "price"> | null {
    const { game, player } = this;
    const { difficulty } = game.config().gameConfig();
    const reach =
      incomePerMinute(game, player) * SHIELD_FIRST_MINUTES[difficulty];
    if (shield !== null && Number(shield.price) <= reach) return shield;
    const price = this.firstSilo();
    return price > 0n ? { type: UnitType.MissileSilo, price } : null;
  }

  /**
   * That building once the endgame is near. A town on its way to a metropolis
   * goes on until the silo needs the time left: paid for early, its price lay
   * idle for minutes.
   */
  private nextFirst(
    bombsSoon: boolean,
    shield: SavingGoal | null,
    metropolis: SavingGoal | null,
  ): Pick<SavingGoal, "type" | "price"> | null {
    if (!bombsSoon) return null;
    const first = this.firstBuilding(shield);
    return metropolis !== null &&
      first?.type === UnitType.MissileSilo &&
      this.canWait(first.price)
      ? metropolis
      : first;
  }

  /** Whether a silo's price still comes together in time, a minute to spare, when it starts later. */
  private canWait(price: Gold): boolean {
    const { game, player } = this;
    const { difficulty } = game.config().gameConfig();
    const aside = incomePerMinute(game, player) * SAVING_SHARE[difficulty];
    const left =
      game.config().endgameOpensAtSeconds(player) - game.elapsedGameSeconds();
    return left / 60 > Number(price) / Math.max(aside, 1) + 1;
  }

  /** The price of a `type`, 0 when its income can't pay for it in good time. */
  private priceWithinReach(
    type: UnitType,
    minutes = FIRST_REACH_MINUTES,
  ): Gold {
    const price = this.price(type);
    const reach = incomePerMinute(this.game, this.player) * minutes;
    return Number(price) <= reach ? price : 0n;
  }

  private price(type: UnitType): Gold {
    return this.game.unitInfo(type).cost(this.game, this.player);
  }

  /** Whether its ship, its plane or its first SAM launcher is paid for enough to come before the leader. */
  private keepsStartedGoal(bombsSoon: boolean): boolean {
    const { game, player, goalType: type } = this;
    if (type === null || this.fund * KEPT_GOAL_FUND < this.price(type)) {
      return false;
    }
    return type === UnitType.SAMLauncher
      ? bombsSoon && this.firstShield() !== null
      : navalGoals(game, player, type).some((g) => g.type === type);
  }

  /**
   * Keeps the goal it has while it stands, else draws one. Returns its price, 0 for none.
   *
   * @param leader whether there is a runaway leader to bomb
   */
  private pickGoal(
    bombsSoon: boolean,
    leader: boolean,
    metropolis: SavingGoal | null,
  ): Gold {
    const now = this.game.ticks();
    const goals = navalGoals(this.game, this.player, this.goalType);
    if (metropolis !== null) goals.push(metropolis);
    const shield = bombsSoon ? this.firstShield() : null;
    if (shield !== null) goals.push(shield);
    if (this.keepsMirvGoal()) return this.price(UnitType.MIRV);
    const armed = bombsSoon && this.player.unitsOwned(UnitType.MissileSilo) > 0;
    const hydrogen = armed ? this.hydrogenBomb() : null;
    if (hydrogen !== null) goals.push(hydrogen);
    const first = this.nextFirst(bombsSoon, shield, metropolis);
    const started = goals.find((g) => g.type === this.goalType);
    if (
      started !== undefined &&
      this.fund * KEPT_GOAL_FUND >= started.price &&
      // The first silo takes over what a town had set aside
      (started.type !== UnitType.City || first === null)
    ) {
      if (started !== hydrogen) return started.price;
      // One paid for may find nothing worth it: it waits ten minutes, no more
      if (this.fund < started.price) this.goalSince = now;
      if (now - this.goalSince < GOAL_TICKS) return started.price;
    }
    if (first !== null) {
      if (this.goalType !== first.type) {
        this.goalType = first.type;
        this.goalSince = now;
      }
      return first.price;
    }
    const mirv = armed ? this.mirv() : null;
    if (mirv !== null) goals.push(mirv);
    if (goals.length === 0 && !(armed && leader)) {
      this.goalType = null;
      return 0n;
    }
    if (armed) {
      const price = this.price(BOMBS);
      const weight = leader ? LEADER_BOMBS_WEIGHT : BOMBS_WEIGHT;
      goals.push({ type: BOMBS, price, weight });
    }
    const held = goals.find((g) => g.type === this.goalType);
    if (
      held !== undefined &&
      now - this.goalSince < (held.type === BOMBS ? BOMBS_TICKS : GOAL_TICKS)
    ) {
      return held.price;
    }
    const total = goals.reduce((sum, g) => sum + g.weight, 0);
    let roll = (this.random.nextInt(0, 10_000) / 10_000) * total;
    const next = goals.find((g) => (roll -= g.weight) < 0) ?? goals[0];
    this.goalType = next.type;
    this.goalSince = now;
    return next.price;
  }

  /**
   * A hydrogen bomb, for the few that earn enough: what the smaller purchases
   * leave of a great nation's gold never came to the price of one.
   */
  private hydrogenBomb(): SavingGoal | null {
    const config = this.game.config();
    const { difficulty } = config.gameConfig();
    const type = UnitType.HydrogenBomb;
    if (config.isUnitDisabled(type)) return null;
    const price = this.priceWithinReach(type, HYDROGEN_REACH_MINUTES);
    return price > 0n
      ? { type, price, weight: HYDROGEN_WEIGHT[difficulty] }
      : null;
  }

  /** A MIRV, for the greatest nations, while there is someone to launch it at. */
  private mirv(): SavingGoal | null {
    const { game } = this;
    const config = game.config();
    const type = UnitType.MIRV;
    if (config.isUnitDisabled(type)) return null;
    const { difficulty } = config.gameConfig();
    const price = this.priceWithinReach(type, MIRV_REACH_MINUTES[difficulty]);
    // Whom it would hit is slow to tell: only the few that can pay ask
    return price > 0n && this.seesMirvTarget()
      ? { type, price, weight: MIRV_WEIGHT[difficulty] }
      : null;
  }

  /**
   * Whether it has set enough aside for a MIRV to go on with it: it had a silo
   * and someone to hit not long ago, and the rest is within reach. Others
   * launching theirs raise the price meanwhile.
   */
  private keepsMirvGoal(): boolean {
    const { game, player, fund } = this;
    if (this.goalType !== UnitType.MIRV) return false;
    const price = this.price(UnitType.MIRV);
    const { difficulty } = game.config().gameConfig();
    const reach =
      incomePerMinute(game, player) * MIRV_REACH_MINUTES[difficulty];
    if (fund * KEPT_GOAL_FUND < price || Number(price - fund) > reach) {
      return false;
    }
    const now = game.ticks();
    if (player.unitsOwned(UnitType.MissileSilo) > 0 && this.seesMirvTarget()) {
      this.goalSince = now;
    }
    return now - this.goalSince < MIRV_PATIENCE_TICKS;
  }

  private seesMirvTarget(): boolean {
    const now = this.game.ticks();
    if (
      this.mirvSight === null ||
      now - this.mirvSight.at >= MIRV_SIGHT_TICKS
    ) {
      this.mirvSight = {
        seen: mirvTargetInSight(this.game, this.player) !== null,
        at: now,
      };
    }
    return this.mirvSight.seen;
  }

  private underHeavyAttack(): boolean {
    let troops = 0;
    for (const a of this.player.incomingAttacks()) troops += a.troops();
    const { difficulty } = this.game.config().gameConfig();
    return (
      troops > 0 &&
      troops >= this.player.troops() * HEAVY_ATTACK_RATIO[difficulty]
    );
  }
}

export const NationSavingsSchema = z.object({
  goalType: UnitTypeSchema.nullable(),
  goalSince: zInt(),
  fund: z.bigint(),
  // Absent in snapshots from before nations saved up for one of their own.
  forLeader: z.boolean().optional(),
  earned: z.bigint().nullable(),
  // Absent in snapshots from before orders were followed to their payment.
  ordered: z.object({ count: zInt(), at: zInt() }).nullable().optional(),
  // Absent in snapshots from before it was looked up now and then only.
  mirvSight: z.object({ seen: z.boolean(), at: zInt() }).nullable().optional(),
});
export type NationSavingsState = z.infer<typeof NationSavingsSchema>;
