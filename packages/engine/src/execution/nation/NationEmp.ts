import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerType,
  UnitType,
  type Gold,
} from "@sovnation/engine-api/game/GameTypes";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import {
  canLaunchEmp,
  EMP_CITY_FACTOR,
  EMP_CITY_MAX_SHARE,
  EMP_LAUNCHERS,
  EMP_PRICE_STEP,
  EMP_RANGE,
  EMP_SAM_TICKS,
  EMP_SPEED,
} from "@sovnation/engine-lib/game/EmpRules";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import type { Game, Player, Unit } from "../../game/Game";
import { isHostile } from "../air/AirRules";
import { EmpMissileExecution } from "../strike/EmpMissileExecution";
import { empReadyAt, empsInFlightAt, planEmpShot } from "../strike/EmpShot";
import { findEnemySamsCoveringTile } from "./NationNukePlanning";
import type { NationSavings } from "./NationSavings";

/** An attack a nation just ordered on another country. */
export interface Assault {
  target: Player;
  troops: number;
}

/**
 * How nations use the EMP missile: never for its own sake, always to open the
 * way for something they just decided. An attack (a city, whose soldiers then
 * miss, or a defence post on the way), a bomb (the launchers over its target)
 * or a landing (the coast's batteries).
 *
 * It only thinks when one of those is ordered: a world at peace pays nothing.
 */
interface EmpTuning {
  /** 1 in N attacks on a country is opened with a missile. */
  odds: number;
  /** Weighs what would shoot it down, and sends enough to get one through. */
  careful: boolean;
  /** Most missiles it sends at once. */
  volley: number;
  /** Most buildings of one person aimed at at once, all nations together: a volley at a guarded one is one shot. */
  atPerson: number;
  /** Leaves a person's last working city alone. */
  sparesLastCity: boolean;
}

export const EMP_TUNING: Record<Difficulty, EmpTuning> = {
  [Difficulty.Easy]: {
    odds: 4,
    careful: false,
    volley: 1,
    atPerson: 1,
    sparesLastCity: true,
  },
  [Difficulty.Medium]: {
    odds: 3,
    careful: true,
    volley: 2,
    atPerson: 1,
    sparesLastCity: true,
  },
  [Difficulty.Hard]: {
    odds: 3,
    careful: true,
    volley: 3,
    atPerson: 2,
    sparesLastCity: false,
  },
  [Difficulty.Impossible]: {
    odds: 2,
    careful: true,
    volley: 4,
    atPerson: 3,
    sparesLastCity: false,
  },
};

/** An attack smaller than this share of the target's army is only a nibble. */
const LEAST_ASSAULT = 0.3;
/** An attack this many times the target's army needs no help. */
const WALKOVER = 3;
/** What a missile takes from the enemy is worth this share of the attack, or it stays home. */
const LEAST_WORTH = 0.1;
/** What a defence post on the way costs an attack, as a share of it. */
const POST_WORTH = 0.3;
/** How far from our land a post is looked for (tiles): a little more than its range. */
const POST_STEPS = [10, 20, 30, 40] as const;
/** Buildings it plans a shot at before it gives up. */
const MOST_LOOKS = 4;

const COMPASS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
] as const;

export class NationEmp {
  private tuning: EmpTuning;

  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
    private savings: NationSavings | null,
  ) {
    this.tuning = EMP_TUNING[game.config().gameConfig().difficulty];
  }

  /** The attack leaves at the same moment: the missile lands within seconds. */
  openAttack({ target, troops }: Assault): void {
    const army = target.troops();
    if (
      target.type() === PlayerType.Bot ||
      troops < army * LEAST_ASSAULT ||
      troops > army * WALKOVER ||
      !this.canPay(1) ||
      !this.random.chance(this.tuning.odds)
    ) {
      return;
    }
    const prizes = [
      ...this.citiesOf(target),
      ...this.postsOnTheWay(target, troops),
    ].filter(({ worth }) => worth >= troops * LEAST_WORTH);
    const looks = this.tuning.careful
      ? prizes.sort((a, b) => b.worth - a.worth || a.unit.id() - b.unit.id())
      : this.random.shuffleArray(prizes);
    for (const { unit } of looks.slice(0, MOST_LOOKS)) {
      if (this.fire([unit]) > 0) return;
    }
  }

  /** What each city of `target` in reach would cut from its army. */
  private citiesOf(target: Player): { unit: Unit; worth: number }[] {
    const config = this.game.config();
    const cities = target
      .units(UnitType.City)
      .filter((c) => !c.isUnderConstruction());
    const levels = cities.reduce((sum, c) => sum + c.level(), 0);
    const cap = config.maxTroops(target);
    const perLevel =
      (cap - config.maxTroopsWithoutCities(target)) / Math.max(1, levels) / cap;
    return cities.map((unit) => ({
      unit,
      worth:
        target.troops() *
        Math.min(EMP_CITY_MAX_SHARE, unit.level() * perLevel * EMP_CITY_FACTOR),
    }));
  }

  /** The defence posts of `target` that watch over its border with us. */
  private postsOnTheWay(
    target: Player,
    troops: number,
  ): { unit: Unit; worth: number }[] {
    return target
      .units(UnitType.DefensePost)
      .filter((p) => !p.isUnderConstruction() && this.ownsLandNear(p.tile()))
      .map((unit) => ({ unit, worth: troops * POST_WORTH }));
  }

  private ownsLandNear(tile: TileRef): boolean {
    const { game, player } = this;
    const x = game.x(tile);
    const y = game.y(tile);
    return COMPASS.some(([dx, dy]) =>
      POST_STEPS.some((step) => {
        const [atX, atY] = [x + dx * step, y + dy * step];
        return (
          game.isValidCoord(atX, atY) &&
          game.owner(game.ref(atX, atY)) === player
        );
      }),
    );
  }

  /**
   * A bomb leaves for `tile`: switches off the launchers that would stop it.
   * Returns the ticks until they are, 0 when no missile leaves.
   */
  openSkyOver(tile: TileRef, keep: Gold): number {
    // One alone never gets past a launcher.
    if (!this.tuning.careful) return 0;
    const launchers = findEnemySamsCoveringTile(
      this.game,
      this.player,
      tile,
    ).filter((sam) => !sam.isUnderConstruction());
    const target = this.game.owner(tile);
    // Another country's launcher is not worth a war with it.
    return launchers.length > 0 &&
      launchers.every((sam) => sam.owner() === target)
      ? this.fire(launchers, keep)
      : 0;
  }

  /** Every spot worth a bomb is covered: makes a hole for the next one. */
  openSky(target: Player, keep: Gold): boolean {
    const free = this.readyLaunchers();
    // In a big country the oldest ones, around the capital, hid those within reach
    const easiest = target
      .units(UnitType.SAMLauncher)
      .filter(
        (sam) =>
          !sam.isUnderConstruction() &&
          nearest(this.game, free, sam.tile()) !== null,
      )
      .sort((a, b) => a.level() - b.level() || a.id() - b.id());
    return easiest
      .slice(0, MOST_LOOKS)
      .some((sam) => this.openSkyOver(sam.tile(), keep) > 0);
  }

  /** Boats are on their way to `beach`: silences a battery that covers it. */
  openBeach(beach: TileRef): void {
    if (!this.canPay(1) || !this.random.chance(this.tuning.odds)) return;
    const target = this.game.owner(beach);
    if (!target.isPlayer()) return;
    target.units(UnitType.CoastalBattery).some((gun) => {
      const range = coastalBatteryRange(gun.level());
      return (
        !gun.isUnderConstruction() &&
        this.game.euclideanDistSquared(gun.tile(), beach) <= range * range &&
        this.fire([gun]) > 0
      );
    });
  }

  /** An enemy attacks over `bridge`: closes it. */
  closeBridge(bridge: Unit): boolean {
    return this.canPay(1) && this.fire([bridge]) > 0;
  }

  /**
   * Fires all it takes to switch off every one of `targets`, which belong to
   * one country, or nothing. Returns the ticks until the last one lands, 0
   * when none leaves.
   */
  private fire(targets: Unit[], keep: Gold = 0n): number {
    const { game, player, tuning } = this;
    const free = this.readyLaunchers();
    const shots: Unit[] = [];
    let flight = 0;
    for (const target of targets) {
      const from = nearest(game, free, target.tile());
      if (from === null || !this.mayAimAt(target)) return 0;
      const needed = tuning.careful ? 1 + this.stopped(from, target) : 1;
      if (shots.length + needed > tuning.volley) return 0;
      for (let i = 0; i < needed; i++) {
        const launcher = nearest(game, free, target.tile());
        if (launcher === null) return 0;
        free.splice(free.indexOf(launcher), 1);
        shots.push(target);
        flight = Math.max(flight, this.flightTicks(launcher, target));
      }
    }
    if (!this.canPay(shots.length, keep)) return 0;
    const victim = targets[0].owner();
    const atMost =
      victim.type() === PlayerType.Human ? this.tuning.atPerson : null;
    if (
      atMost !== null &&
      empsInFlightAt(game, victim) + targets.length > atMost
    ) {
      return 0;
    }
    for (const target of shots) {
      game.addExecution(new EmpMissileExecution(player, target.tile(), atMost));
    }
    return Math.max(1, Math.ceil(flight));
  }

  private flightTicks(launcher: Unit, target: Unit): number {
    return (
      Math.sqrt(
        this.game.euclideanDistSquared(launcher.tile(), target.tile()),
      ) / EMP_SPEED
    );
  }

  private readyLaunchers(): Unit[] {
    const now = this.game.ticks();
    return this.player
      .units(EMP_LAUNCHERS)
      .filter((u) => canLaunchEmp(u) && empReadyAt(this.game, u) <= now);
  }

  private mayAimAt(target: Unit): boolean {
    const owner = target.owner();
    if (
      this.tuning.sparesLastCity &&
      owner.type() === PlayerType.Human &&
      target.type() === UnitType.City &&
      owner.units(UnitType.City).filter((c) => !c.isUnderConstruction())
        .length < 2
    ) {
      return false;
    }
    return "launcher" in planEmpShot(this.game, this.player, target.tile());
  }

  /** Missiles from `launcher` to `target` that what stands on the way would stop. */
  private stopped(launcher: Unit, target: Unit): number {
    const { game } = this;
    const config = game.config();
    const now = game.ticks();
    const victim = target.owner();
    const flight = this.flightTicks(launcher, target);
    let shots = 0;
    for (const { unit } of game.nearbyUnits(
      target.tile(),
      EMP_RANGE + config.maxSamRange(),
      [UnitType.SAMLauncher, UnitType.DefensePost],
    )) {
      const owner = unit.owner();
      if (owner !== victim && !owner.isFriendly(victim)) continue;
      if (!isHostile(owner, this.player)) continue;
      const wait = Math.max(0, unit.empGuardReadyAt() - now);
      if (wait >= flight) continue;
      const sam = unit.type() === UnitType.SAMLauncher;
      const range = sam
        ? config.dynamicSamRange(unit, now)
        : config.defensePostRange();
      if (
        distanceToPath(game, unit.tile(), launcher.tile(), target.tile()) >
        range
      ) {
        continue;
      }
      shots += sam
        ? 1 + Math.floor(((flight - wait) * unit.level()) / EMP_SAM_TICKS)
        : 1;
    }
    return shots;
  }

  /** Whether it can pay for `count` missiles in a row and still have `keep`. */
  private canPay(count: number, keep: Gold = 0n): boolean {
    const { game, player } = this;
    if (game.config().isUnitDisabled(UnitType.EmpMissile)) return false;
    const first = game.unitInfo(UnitType.EmpMissile).cost(game, player);
    const all =
      first * BigInt(count) +
      BigInt((EMP_PRICE_STEP * count * (count - 1)) / 2);
    const budget = this.savings?.budget(UnitType.EmpMissile) ?? player.gold();
    return budget >= all + keep;
  }
}

function nearest(game: Game, units: Unit[], tile: TileRef): Unit | null {
  let best: Unit | null = null;
  let bestD = EMP_RANGE * EMP_RANGE + 1;
  for (const u of units) {
    const d = game.euclideanDistSquared(u.tile(), tile);
    if (d < bestD) {
      best = u;
      bestD = d;
    }
  }
  return best;
}

/** Tiles from `at` to the straight line between `from` and `to`. */
function distanceToPath(
  game: Game,
  at: TileRef,
  from: TileRef,
  to: TileRef,
): number {
  const dx = game.x(to) - game.x(from);
  const dy = game.y(to) - game.y(from);
  const px = game.x(at) - game.x(from);
  const py = game.y(at) - game.y(from);
  const length2 = dx * dx + dy * dy;
  const along =
    length2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / length2));
  const ox = px - along * dx;
  const oy = py - along * dy;
  return Math.sqrt(ox * ox + oy * oy);
}
