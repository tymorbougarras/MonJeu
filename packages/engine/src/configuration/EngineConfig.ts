import {
  Difficulty,
  GameType,
  Gold,
  PlayerInfo,
  PlayerType,
  TerrainType,
  TerraNullius,
  Tick,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { isMercenary } from "@sovnation/engine-api/game/Influences";
import { PlayerLike } from "@sovnation/engine-api/game/ReadViews";
import { TeamCountConfig } from "@sovnation/engine-api/Schemas";
import { NukeType } from "@sovnation/engine-api/StatsSchemas";
import { Config } from "@sovnation/engine-lib/configuration/Config";
import { exp, log, pow } from "@sovnation/engine-lib/DetMath";
import {
  ATOM_DEATHS,
  ATOM_PRICE,
  BOMBER_PRICE_BASE,
  BOMBER_PRICE_MAX,
  BOMBER_PRICE_STEP,
  CARRIER_PRICE_BASE,
  CARRIER_PRICE_MAX,
  CARRIER_PRICE_STEP,
  SUBMARINE_PRICE,
  CHEAPEST_TROOP_RATIO as BALANCE_CHEAPEST_TROOP_RATIO,
  CONQUEST_GOLD_SHARE_PERMILLE,
  DEFENDER_ADVANTAGE,
  DEFENSE_POST_LOSS_MULT,
  DEFENSE_POST_SLOW_MULT,
  DONATE_COOLDOWN_SECONDS,
  FRONT_SLOWDOWN,
  POWER_LOSS_MULT,
  POWER_SLOW_MULT,
  HYDROGEN_DEATHS,
  HYDROGEN_PRICE,
  LARGE_ATTACKER_LOSS_DEPTH,
  LARGE_ATTACKER_SPEED_DEPTH as BALANCE_LARGE_ATTACKER_SPEED_DEPTH,
  LARGE_DEFENDER_DEPTH as BALANCE_LARGE_DEFENDER_DEPTH,
  COASTAL_TOLL_GOLD,
  MAX_BOATS,
  RESOURCE_COST_PER_GOLD_TICK,
  TRADE_GOLD_MULT,
  TRADE_SHIP_CAP,
  TRAIN_GOLD_MULT,
  WORK_GOLD_BASE,
  WORK_GOLD_LAND,
  WORK_GOLD_LAND_POWER,
  doublingThenSteps,
} from "@sovnation/engine-lib/game/Balance";
import {
  BRIDGE_PRICE,
  BRIDGE_PRICE_MAX,
  BRIDGE_PRICE_STEP,
} from "@sovnation/engine-lib/game/BridgeRules";
import { GROUND_RULES } from "@sovnation/engine-lib/game/Climate";
import { EMP_PRICE, EMP_PRICE_STEP } from "@sovnation/engine-lib/game/EmpRules";
import {
  MERCENARY_LOSS_MULT,
  MERCENARY_SLOW_MULT,
} from "@sovnation/engine-lib/game/InfluenceRules";
import {
  RESOURCES,
  resourceIncome,
} from "@sovnation/engine-lib/game/Resources";
import type { Ground } from "@sovnation/engine-lib/game/Seasons";
import { SALVO_PRICE } from "@sovnation/engine-lib/game/StrikeRules";
import {
  assertNever,
  sigmoid,
  toInt,
  within,
} from "@sovnation/engine-lib/Util";
import type { EngineUnitInfo, Game, Player, Unit } from "../game/Game";

export interface AttackLogicInput {
  terrain: TerrainType;
  attackTroops: number;
  attacker: {
    type: PlayerType;
    numTiles: number;
    /** SovNation: a great power's army (GreatPowers.ts). */
    elite?: boolean;
    /** SovNation: mercenaries (game/influence), whose trade is war. */
    hired?: boolean;
  };
  /** null when attacking terra nullius. */
  defender: {
    type: PlayerType;
    numTiles: number;
    troops: number;
    isTraitor: boolean;
    /** Defender is disconnected and on the attacker's team. */
    isDisconnectedTeammate: boolean;
    /** SovNation: mercenaries (game/influence), who fight like a nation. */
    hired?: boolean;
  } | null;
  /** A defense post owned by the defender is in range of the tile. */
  defenderHasDefensePost: boolean;
  /** SovNation: mud, snow... under the attack (firm if left out). */
  ground?: Ground;
  /** Fraction of land tiles with fallout, or null if the tile has no fallout. */
  falloutRatio: number | null;
  /**
   * SovNation: what the ships of both sides off that coast make of its price
   * (game/SeaFire.ts), percent; 100 if left out.
   */
  seaPercent?: number;
  /** Tiles on the attack front this tick (plus jitter); fixed for the tick. */
  borderSize: number;
}

export interface AttackLogicResult {
  attackerTroopLoss: number;
  defenderTroopLoss: number;
  /**
   * Share of this tick's conquest budget the tile consumes. An attack keeps
   * conquering tiles until the fractions sum to 1, so a tile costing 0.1
   * means about ten such tiles per tick.
   */
  tickFraction: number;
}

// attackLogic tunables
/**
 * The first MIRV's price, and what each one launched adds to it. At 30M no
 * nation ever got to afford one; the step keeps them rare.
 */
export const MIRV_BASE_COST = 15_000_000n;
const MIRV_COST_STEP = 10_000_000n;

const LARGE_TERRITORY_MIDPOINT = 300_000;
const LARGE_TERRITORY_STEEPNESS = 2.5;
// Floors: a huge attacker's bonus bottoms at 0.3x (losses; speed uses the
// deeper LARGE_ATTACKER_SPEED_DEPTH below), a huge defender's at 0.7x.
// SovNation balance (Balance.ts): halved for the attacker (OpenFront 0.7),
// deeper for the defender (OpenFront 0.3): size helps, it no longer snowballs.
const LARGE_ATTACKER_DEPTH = LARGE_ATTACKER_LOSS_DEPTH;
const LARGE_DEFENDER_DEPTH = BALANCE_LARGE_DEFENDER_DEPTH;
const BOT_DEFENDER_LOSS_MULT = 0.7;
const TERRA_NULLIUS_COST_SCALE = 2000;
const TERRA_NULLIUS_MIN_COST = 5;
const TERRA_NULLIUS_MAX_COST = 100;
// Attacker loss = mag * clampedRatio * (BASE * largeAttackerBonus + DENSITY * troopsPerTile).
// BASE is the old 0.48 ratio weight times the 0.965 large-defender sigmoid
// tail that every defender used to get. DENSITY sets which stack size pays
// the old 0.0052 density weight: at 0.0039 a stack of 3/4 the defender's
// army matches the old cost, bigger stacks pay less, smaller pay more.
// SovNation: x DEFENDER_ADVANTAGE (Balance.ts) on both weights against a
// player or a nation (see `pvp` in attackLogic); tribes (bots) and free land
// are unchanged, so expansion stays quick.
const ATTACKER_LOSS_BASE = 0.463;
/** Defender troops per attacking troop at or below which the attacker's losses stop shrinking */
export const CHEAPEST_TROOP_RATIO = BALANCE_CHEAPEST_TROOP_RATIO;
const ATTACKER_LOSS_PER_DENSITY = 0.0039;
// Speed divisor: 8.25 / 0.965, absorbing the same sigmoid tail. 8.25 is the
// old 7.5 raised ~10%: v34 pace feedback said attacks felt a bit too slow, so
// every player-vs-player attack lands ~10% faster across the board.
// SovNation: fronts against a player or a nation move FRONT_SLOWDOWN
// (Balance.ts) times slower than OpenFront (see `pvp` in attackLogic).
const SPEED_COST_DIVISOR = 8.55;
// Speed-only: the attacker's territory bonus runs a touch deeper for speed
// than the 0.7 loss depth above (floor 0.27x vs 0.3x). Paired with the 0.82
// sub-parity floor on the ratio curve, an overwhelming push lands ~18%
// faster for a small attacker, ~20% at the 300k midpoint, ~25% for giants.
const LARGE_ATTACKER_SPEED_DEPTH = BALANCE_LARGE_ATTACKER_SPEED_DEPTH;

/**
 * Logistic in log(tiles): ~1 for small territories, easing down to
 * 1 - depth for huge ones, halfway at LARGE_TERRITORY_MIDPOINT.
 */
function largeTerritoryBonus(hugeness: number, depth: number): number {
  return 1 - depth * hugeness;
}

const LOG_LARGE_TERRITORY = log(LARGE_TERRITORY_MIDPOINT);

/** 0 for a small territory, 1 for a huge one, half at the midpoint. */
function hugenessOf(numTiles: number): number {
  return sigmoid(log(numTiles), LARGE_TERRITORY_STEEPNESS, LOG_LARGE_TERRITORY);
}

export function terrainAttackBase(terrain: TerrainType): {
  mag: number;
  tileCost: number;
} {
  switch (terrain) {
    case TerrainType.Plains:
      return { mag: 80, tileCost: 16.5 };
    // SovNation: high ground is much harder to take than in OpenFront
    // (was 100/20 and 120/25): mountain ranges are real barriers.
    case TerrainType.Highland:
      return { mag: 115, tileCost: 27 };
    case TerrainType.Mountain:
      return { mag: 170, tileCost: 50 };
    case TerrainType.Impassable:
      throw new Error(`impassable terrain cannot be attacked`);
    default:
      throw new Error(`terrain type ${terrain} not supported`);
  }
}

/**
 * The engine's rules: everything in Config plus the tunables only the
 * simulation reads (attack resolution, costs, warships, nukes, trade).
 */
export class EngineConfig extends Config {
  private engineUnitInfoCache = new Map<UnitType, EngineUnitInfo>();

  traitorSpeedDebuff(): number {
    return 0.8;
  }

  teamLandShareWinThresholdTenths(): number {
    return 7;
  }

  setGameType(gameType: GameType): void {
    this._gameConfig = { ...this._gameConfig, gameType };
  }

  falloutDefenseModifier(falloutRatio: number): number {
    // falloutRatio is between 0 and 1
    // So defense modifier is between [5, 2.5]
    return 5 - falloutRatio * 2;
  }

  defensePostDefenseBonus(): number {
    return DEFENSE_POST_LOSS_MULT;
  }

  defensePostSpeedBonus(): number {
    return DEFENSE_POST_SLOW_MULT;
  }

  playerTeams(): TeamCountConfig {
    return this._gameConfig.playerTeams ?? 0;
  }

  spawnNations(): boolean {
    return this._gameConfig.nations !== "disabled";
  }

  bots(): number {
    return this._gameConfig.bots;
  }
  disableNavMesh(): boolean {
    return this._gameConfig.disableNavMesh ?? false;
  }
  waterNukes(): boolean {
    return this._gameConfig.waterNukes ?? false;
  }
  infiniteGold(): boolean {
    return this._gameConfig.infiniteGold;
  }
  donateGold(): boolean {
    return this._gameConfig.donateGold;
  }
  goldMultiplier(): number {
    return this._gameConfig.goldMultiplier ?? 1;
  }
  startingGold(playerInfo: PlayerInfo): Gold {
    if (playerInfo.playerType === PlayerType.Bot) {
      return 0n;
    }
    return this.startingGoldFor(playerInfo);
  }

  /**
   * Global spawn throttle for the train economy, counted in Train *units*
   * (~7 per train: engine, tail, 5 cars). A capacity sigmoid damps
   * spawning past the ~560-unit midpoint. The damping flattens onto a
   * ~0.25 plateau past ~810 units (~115 trains), so a big
   * enough rail economy still scales at a quarter of the un-damped rate,
   * until a global hard cap far beyond any normal game collapses the
   * plateau past ~900 units (~130 trains).
   *
   * The midpoint was 300 units in v34.0. Public-game telemetry put a real
   * lobby at ~4.2 train units per player, so a 50-player game sat at ~210
   * units and a 70-player game at ~300 — i.e. normal lobbies were landing
   * on and past the knee, costing factories 35-56% of their v33 income.
   * The 61-nation benchmark this curve was tuned against peaks at 91 units,
   * roughly a quarter of a full public lobby, so it never saw that region.
   * v34.5 moved it to 500 (measured +32% train gold in matched lobbies);
   * 560 softens the remaining early/mid-game gap vs v33 (~-8% at 50
   * players, ~-18% at 80) without re-opening v33's big-lobby train
   * dominance, and leaves the plateau and hard cap untouched.
   *
   * Small economies are sped up by smallEconomySpawnBoost (per player),
   * which replaced a fleet-size boost that kept small lobbies boosted all
   * game.
   */
  trainSaturation(numTrainUnits: number): number {
    const damping = 1 - sigmoid(numTrainUnits, Math.LN2 / 100, 560);
    const plateau = 0.25 * (1 - sigmoid(numTrainUnits, Math.LN2 / 150, 900));
    return Math.max(damping, plateau);
  }

  trainSpawnRate(numPlayerFactories: number, numTrainUnits: number): number {
    // Hyperbolic decay with the midpoint at 20 levels, scaled so 1 level keeps the old midpoint-10 rate.
    const rate = ((numPlayerFactories + 20) * 165) / 21;
    const boost = this.smallEconomySpawnBoost(numPlayerFactories);
    return Math.max(
      1,
      Math.floor(rate / (this.trainSaturation(numTrainUnits) * boost)),
    );
  }

  /**
   * Per-unit spawn multiplier for a player's first few ports or factories
   * (counted in levels), so a new or knocked-back economy gets going
   * faster: up to half an extra unit's worth of spawns, 1.5x at 1 level,
   * fading out by 6 levels. Additive, so total spawns still rise with every level
   * built. Keyed on the player rather than game time or the world fleet, so
   * it works the same in every lobby size and doubles as a comeback boost.
   */
  smallEconomySpawnBoost(levels: number): number {
    if (levels <= 0) return 1;
    return 1 + (0.5 * within((6 - levels) / 5, 0, 1)) / levels;
  }

  trainGold(
    rel: "self" | "team" | "ally" | "other",
    citiesVisited: number,
    player: PlayerLike,
  ): Gold {
    // No penalty for the first 10 cities.
    citiesVisited = Math.max(0, citiesVisited - 9);
    let baseGold: number;
    switch (rel) {
      case "ally":
        baseGold = 35_000;
        break;
      case "team":
      case "other":
        baseGold = 25_000;
        break;
      case "self":
        baseGold = 10_000;
        break;
    }
    const distPenalty = citiesVisited * 5_000;
    const gold = Math.max(5000, baseGold - distPenalty) * TRAIN_GOLD_MULT;
    return toInt(gold * this.goldMultiplierFor(player));
  }

  trainStationMinRange(): number {
    return 15;
  }
  railroadMaxSize(): number {
    return this.trainStationMaxRange() * 1.4142;
  }

  /** SovNation: what a coastal battery's owner earns per passing ship. */
  coastalTollGold(batteryOwner: PlayerLike): Gold {
    return BigInt(
      Math.floor(COASTAL_TOLL_GOLD * this.goldMultiplierFor(batteryOwner)),
    );
  }

  tradeShipGold(dist: number, player: PlayerLike): Gold {
    // Sigmoid: concave start, sharp S-curve middle, linear end - heavily punishes trades under range debuff.
    const debuff = this.tradeShipShortRangeDebuff();
    const baseGold =
      (75_000 / (1 + exp(-0.03 * (dist - debuff))) + 50 * dist) *
      TRADE_GOLD_MULT;
    return BigInt(Math.floor(baseGold * this.goldMultiplierFor(player)));
  }

  /**
   * Global spawn throttle for the trade-ship economy. A capacity sigmoid
   * damps spawning past the ~330-ship midpoint. The damping flattens onto
   * a 0.25 plateau past ~415 ships (~half cadence per port after the pity
   * timer), so heavy port
   * investment keeps scaling income linearly, until a global hard cap far
   * beyond any normal game collapses the plateau past ~800 at sea.
   *
   * The midpoint was 230 in v34.0. v33's was 400, so fleets of 150-350 —
   * reached within the opening minutes of a 40+ player lobby — ran 30-64%
   * below v33's spawn odds, which is where the "no early gold for nukes"
   * deficit lived; the opening (<130 ships) was already above v33 via a
   * fleet-size boost. 330 restores that window to near-v33 while the
   * plateau keeps everything past ~450 ships (the late game) numerically
   * unchanged.
   *
   * Small economies are sped up by smallEconomySpawnBoost (per player),
   * which replaced that fleet-size boost: keyed on fleet size, it kept
   * small lobbies boosted all game, and the pity timer cancelled most of
   * it.
   */
  tradeShipSaturation(numTradeShips: number): number {
    const damping = 1 - sigmoid(numTradeShips, Math.LN2 / 50, 330);
    const plateau = 0.25 * (1 - sigmoid(numTradeShips, Math.LN2 / 100, 800));
    return Math.max(damping, plateau);
  }

  /** SovNation: whether the seas are full (every port waits). */
  tradeShipsFull(numTradeShips: number): boolean {
    return numTradeShips >= TRADE_SHIP_CAP;
  }

  // Probability of trade ship spawn = 1 / tradeShipSpawnRate
  tradeShipSpawnRate(
    tradeShipSpawnRejections: number,
    numTradeShips: number,
    playerPortLevels: number,
  ): number {
    // Pity timer: increases spawn chance after consecutive rejections
    const rejectionModifier = 1 / (tradeShipSpawnRejections + 1);
    // The pity timer square-roots odds changes, so squaring the boost makes
    // it the realized ship multiplier (1 port level: one every ~8s, not ~12s).
    const boost = this.smallEconomySpawnBoost(playerPortLevels);
    const base = 100 / (boost * boost);

    return Math.max(
      1,
      Math.floor(
        (base * rejectionModifier) / this.tradeShipSaturation(numTradeShips),
      ),
    );
  }

  private hasInfiniteGoldFor(player: PlayerLike): boolean {
    if (this.infiniteGold()) return true;
    const hc = this._gameConfig.hostCheats;
    return (hc?.infiniteGold ?? false) && player.isLobbyCreator();
  }

  protected override clearUnitInfoCache(): void {
    super.clearUnitInfoCache();
    this.engineUnitInfoCache.clear();
  }

  override unitInfo(type: UnitType): EngineUnitInfo {
    const cached = this.engineUnitInfoCache.get(type);
    if (cached !== undefined) {
      return cached;
    }
    const info = { ...super.unitInfo(type), cost: this.unitCost(type) };
    this.engineUnitInfoCache.set(type, info);
    return info;
  }

  private unitCost(type: UnitType): EngineUnitInfo["cost"] {
    switch (type) {
      // SovNation balance: prices double up to OpenFront's cap, then keep
      // rising by a step instead of staying flat (doublingThenSteps).
      case UnitType.Warship:
        return this.costWrapper(
          (numUnits: number) => Math.min(2_000_000, (numUnits + 1) * 250_000),
          UnitType.Warship,
        );
      case UnitType.Port:
        return this.costWrapper(
          (numUnits: number) =>
            doublingThenSteps(numUnits, 125_000, 1_000_000, 500_000),
          UnitType.Port,
        );
      case UnitType.AtomBomb:
        // The tutorial's captured silo fires one at OpenFront's price.
        return this.costWrapper(
          () => (this._gameConfig.tutorial ? 750_000 : ATOM_PRICE),
          UnitType.AtomBomb,
        );
      case UnitType.HydrogenBomb:
        return this.costWrapper(() => HYDROGEN_PRICE, UnitType.HydrogenBomb);
      case UnitType.MIRV:
        return (game: Game, player: Player) => {
          if (
            player.type() === PlayerType.Human &&
            this.hasInfiniteGoldFor(player)
          ) {
            return 0n;
          }
          return MIRV_BASE_COST + BigInt(game.mirvsLaunched()) * MIRV_COST_STEP;
        };
      case UnitType.MissileSilo:
        // Was a flat 1M: silos were bought in bulk.
        return this.costWrapper(
          (numUnits: number) =>
            Math.min(6_000_000, 2_000_000 + numUnits * 1_000_000),
          UnitType.MissileSilo,
        );
      case UnitType.DefensePost:
        return this.costWrapper(
          (numUnits: number) => Math.min(300_000, (numUnits + 1) * 30_000),
          UnitType.DefensePost,
        );
      case UnitType.SAMLauncher:
        // The first costs what the atom bomb it stops does.
        return this.costWrapper(
          (numUnits: number) => Math.min(3_000_000, (numUnits + 1) * 1_000_000),
          UnitType.SAMLauncher,
        );
      case UnitType.City:
        return this.costWrapper(
          (numUnits: number) =>
            doublingThenSteps(numUnits, 125_000, 1_000_000, 500_000),
          UnitType.City,
        );
      case UnitType.Factory:
        return this.costWrapper(
          (numUnits: number) =>
            doublingThenSteps(numUnits, 125_000, 1_000_000, 500_000),
          UnitType.Factory,
        );
      case UnitType.Airport:
        // The endgame's port (phase 3).
        return this.costWrapper(
          (numUnits: number) =>
            doublingThenSteps(numUnits, 500_000, 4_000_000, 1_000_000),
          UnitType.Airport,
        );
      case UnitType.OilWell:
      case UnitType.GoldMine:
      case UnitType.UraniumMine:
      case UnitType.Plantation:
      case UnitType.Fishery:
      case UnitType.RareEarthMine:
      case UnitType.GasField:
      case UnitType.GrainFields:
      case UnitType.LumberCamp: {
        // Pays for itself in 4 minutes (RESOURCE_COST_PER_GOLD_TICK); each
        // further site of the same kind costs more.
        const base = RESOURCES[type].goldPerTick * RESOURCE_COST_PER_GOLD_TICK;
        return this.costWrapper(
          (numUnits: number) => Math.min(base * 4, base * (1 + numUnits / 2)),
          type,
        );
      }
      case UnitType.CoastalBattery:
        return this.costWrapper(
          (numUnits: number) => Math.min(1_500_000, (numUnits + 1) * 300_000),
          UnitType.CoastalBattery,
        );
      case UnitType.MilitaryBridge:
        return this.costWrapper(
          (numUnits: number) =>
            Math.min(
              BRIDGE_PRICE_MAX,
              BRIDGE_PRICE + numUnits * BRIDGE_PRICE_STEP,
            ),
          UnitType.MilitaryBridge,
        );
      case UnitType.Farm:
        return this.costWrapper(
          (numUnits: number) =>
            doublingThenSteps(numUnits, 100_000, 800_000, 400_000),
          UnitType.Farm,
        );
      case UnitType.AircraftCarrier:
        return this.costWrapper(
          (numUnits: number) =>
            Math.min(
              CARRIER_PRICE_MAX,
              CARRIER_PRICE_BASE + numUnits * CARRIER_PRICE_STEP,
            ),
          UnitType.AircraftCarrier,
        );
      case UnitType.Submarine:
        return this.costWrapper(
          (numUnits: number) =>
            Math.min(9_000_000, SUBMARINE_PRICE + numUnits * 2_000_000),
          UnitType.Submarine,
        );
      case UnitType.Bomber:
        return this.costWrapper(
          (numUnits: number) =>
            Math.min(
              BOMBER_PRICE_MAX,
              BOMBER_PRICE_BASE + numUnits * BOMBER_PRICE_STEP,
            ),
          UnitType.Bomber,
        );
      case UnitType.EmpMissile:
        // Each one fired in the last minute makes the next dearer.
        return (game: Game, player: Player, extraUnits: number = 0) =>
          player.type() === PlayerType.Human && this.hasInfiniteGoldFor(player)
            ? 0n
            : BigInt(
                EMP_PRICE +
                  (player.empShotsLately() + extraUnits) * EMP_PRICE_STEP,
              );
      case UnitType.TransportShip:
      case UnitType.Shell:
      case UnitType.SAMMissile:
      case UnitType.MIRVWarhead:
      case UnitType.TradeShip:
      case UnitType.Train:
      case UnitType.Army:
      case UnitType.CargoPlane:
      case UnitType.FighterJet:
      case UnitType.TransportPlane:
      case UnitType.CruiseMissile:
        return () => 0n;
      default:
        assertNever(type);
    }
  }

  private hasInfiniteTroopsForInfo(playerInfo: PlayerInfo): boolean {
    if (this.infiniteTroops()) return true;
    return (
      (this._gameConfig.hostCheats?.infiniteTroops ?? false) &&
      playerInfo.isLobbyCreator
    );
  }

  private goldMultiplierFor(player: PlayerLike): number {
    const base = this.goldMultiplier();
    const hc = this._gameConfig.hostCheats;
    if (hc?.goldMultiplier && player.isLobbyCreator()) {
      return hc.goldMultiplier;
    }
    return base;
  }

  /** SovNation: 30% of the eliminated country's gold, whoever it was. */
  public conquerGoldAmount(captured: PlayerLike): Gold {
    return (captured.gold() * CONQUEST_GOLD_SHARE_PERMILLE) / 1000n;
  }

  private startingGoldFor(playerInfo: PlayerInfo): Gold {
    let base = BigInt(this._gameConfig.startingGold ?? 0);
    // SovNation: the price of a first building, for people and nations
    // alike. Easy keeps it for people only: with it every nation opened with
    // a city, and a new player who built nothing was overrun.
    if (
      playerInfo.playerType === PlayerType.Human ||
      this._gameConfig.difficulty !== Difficulty.Easy
    ) {
      base += BigInt(this._gameConfig.humanStartingGold ?? 0);
    }
    const hc = this._gameConfig.hostCheats;
    if (hc?.startingGold && playerInfo.isLobbyCreator) {
      return base + BigInt(hc.startingGold);
    }
    return base;
  }

  /** What one submarine's salvo of missiles costs `player`. */
  salvoPrice(player: PlayerLike): Gold {
    return player.type() === PlayerType.Human && this.hasInfiniteGoldFor(player)
      ? 0n
      : BigInt(SALVO_PRICE);
  }

  private costWrapper(
    costFn: (units: number) => number,
    ...types: UnitType[]
  ): (g: Game, p: Player, extraUnits?: number) => bigint {
    return (game: Game, player: Player, extraUnits: number = 0) => {
      if (
        player.type() === PlayerType.Human &&
        this.hasInfiniteGoldFor(player)
      ) {
        return 0n;
      }
      const numUnits = types.reduce(
        (acc, type) =>
          acc +
          Math.min(player.unitsOwned(type), player.unitsConstructed(type)),
        0,
      );
      return BigInt(costFn(numUnits + extraUnits));
    };
  }

  defaultDonationAmount(sender: PlayerLike): number {
    return Math.floor(sender.troops() / 3);
  }
  donateCooldown(): Tick {
    return DONATE_COOLDOWN_SECONDS * 10;
  }
  embargoAllCooldown(): Tick {
    return 10 * 10;
  }
  emojiMessageDuration(): Tick {
    return 5 * 10;
  }
  /** The window emojiMessageLimit counts over. */
  emojiMessageWindow(): Tick {
    return 5 * 10;
  }
  /**
   * How many emojis a human can send one recipient (or everyone) per
   * emojiMessageWindow, so a few can go out in a quick batch.
   */
  emojiMessageLimit(): number {
    return 5;
  }
  quickChatCooldown(): Tick {
    return 3 * 10;
  }
  targetDuration(): Tick {
    return 10 * 10;
  }
  targetCooldown(): Tick {
    return 15 * 10;
  }
  allianceRequestCooldown(): Tick {
    return 30 * 10;
  }
  temporaryEmbargoDuration(): Tick {
    return 300 * 10; // 5 minutes.
  }
  minDistanceBetweenPlayers(): number {
    return 30;
  }
  boatMaxNumber(): number {
    if (this.isUnitDisabled(UnitType.TransportShip)) {
      return 0;
    }
    return MAX_BOATS;
  }
  numBots(): number {
    return this.bots();
  }

  /**
   * Per-tile attack outcome. Pure: depends only on the given input and this
   * config's tunables, never on Game/Player objects. AttackExecution gathers
   * the input from the simulation.
   *
   * Two base values come from the terrain and are scaled by the situation:
   *  - `mag`: how bloody the tile is (drives attacker troop loss)
   *  - `tileCost`: how expensive the tile is to take (higher = slower)
   *
   * Speed: each tick the attack can take about `borderSize` tiles worth of
   * budget; each tile consumes `tileCost`, scaled by how outnumbered the
   * attack is. The result reports that as a fraction of the tick.
   */
  attackLogic(input: AttackLogicInput): AttackLogicResult {
    const { attackTroops, attacker, defender } = input;
    let { mag, tileCost } = terrainAttackBase(input.terrain);

    if (defender !== null && input.defenderHasDefensePost) {
      mag *= this.defensePostDefenseBonus();
      tileCost *= this.defensePostSpeedBonus();
    }
    if (input.ground !== undefined) {
      const ground = GROUND_RULES[input.ground];
      mag *= ground.loss;
      tileCost *= ground.slow;
    }
    if (input.falloutRatio !== null) {
      const fallout = this.falloutDefenseModifier(input.falloutRatio);
      mag *= fallout;
      tileCost *= fallout;
    }
    if (input.seaPercent !== undefined) {
      mag *= input.seaPercent / 100;
      tileCost *= input.seaPercent / 100;
    }

    if (defender === null) {
      const tickBudget = input.borderSize * 2;
      return {
        attackerTroopLoss: mag / (attacker.type === PlayerType.Bot ? 10 : 5),
        defenderTroopLoss: 0,
        tickFraction:
          within(
            (TERRA_NULLIUS_COST_SCALE * tileCost) / attackTroops,
            TERRA_NULLIUS_MIN_COST,
            TERRA_NULLIUS_MAX_COST,
          ) / tickBudget,
      };
    }

    if (defender.isDisconnectedTeammate) {
      // No troop loss if defender is disconnected and on same team
      mag = 0;
    }
    if (
      (attacker.type === PlayerType.Human ||
        attacker.type === PlayerType.Nation) &&
      defender.type === PlayerType.Bot &&
      defender.hired !== true
    ) {
      mag *= BOT_DEFENDER_LOSS_MULT;
    }

    // SovNation: a great power rolls over the other nations, never over people
    const elite =
      attacker.elite === true && defender.type === PlayerType.Nation;

    // Big territories are cheaper and faster to attack from and into, so
    // late games stay dynamic. The attacker's bonus is the stronger one.
    const hugeness = hugenessOf(attacker.numTiles);
    const largeAttackerBonus = largeTerritoryBonus(
      hugeness,
      LARGE_ATTACKER_DEPTH,
    );
    const largeDefenderBonus = largeTerritoryBonus(
      hugenessOf(defender.numTiles),
      LARGE_DEFENDER_DEPTH,
    );

    const traitorLossMod = defender.isTraitor ? this.traitorDefenseDebuff() : 1;
    const traitorCostMod = defender.isTraitor ? this.traitorSpeedDebuff() : 1;

    // Defender loses its average troops-per-tile.
    const defenderTroopLoss = defender.troops / defender.numTiles;

    // Two ratios drive the attacker's loss: how outnumbered the attack is
    // (defender army / attack stack, clamped: bigger pushes pay less per
    // tile) scales a cost made of a base plus the defender's troop density
    // (packed land is expensive, spread-thin land is cheap).
    const troopRatio = defender.troops / attackTroops;
    // SovNation: a player or a nation defends better and its fronts move
    // slower; a tribe (bot) falls as fast as in OpenFront, and the
    // onboarding tutorial keeps the pace it was tuned for.
    const pvp =
      (defender.type !== PlayerType.Bot || defender.hired === true) &&
      !(this._gameConfig.tutorial ?? false);
    const lossFactor =
      (pvp ? DEFENDER_ADVANTAGE : 1) *
      (elite ? POWER_LOSS_MULT[this._gameConfig.difficulty] : 1) *
      (attacker.hired === true ? MERCENARY_LOSS_MULT : 1);
    const slowdown =
      (pvp ? FRONT_SLOWDOWN : 1) *
      (elite ? POWER_SLOW_MULT[this._gameConfig.difficulty] : 1) *
      (attacker.hired === true ? MERCENARY_SLOW_MULT : 1);
    const attackerTroopLoss =
      mag *
      traitorLossMod *
      lossFactor *
      within(troopRatio, CHEAPEST_TROOP_RATIO, 2) *
      (ATTACKER_LOSS_BASE * largeAttackerBonus * largeDefenderBonus +
        ATTACKER_LOSS_PER_DENSITY * defenderTroopLoss);

    // Speed: a tile's cost in tick-fractions grows with how outnumbered the
    // attack is. Floored at 0.82 below parity (overwhelming stacks land ~18%
    // faster), then rising linearly (saturating at 7.5x), with a second ramp
    // for hopeless attacks past 20x.
    const speedCost =
      (within(troopRatio, 0.82, 7.5) *
        within(troopRatio / 20, 1, 50) *
        slowdown) /
      SPEED_COST_DIVISOR;
    const largeAttackerSpeedBonus = largeTerritoryBonus(
      hugeness,
      LARGE_ATTACKER_SPEED_DEPTH,
    );
    return {
      attackerTroopLoss,
      defenderTroopLoss,
      tickFraction:
        (speedCost *
          tileCost *
          largeAttackerSpeedBonus *
          largeDefenderBonus *
          traitorCostMod) /
        input.borderSize,
    };
  }

  boatAttackAmount(
    attacker: PlayerLike,
    defender: PlayerLike | TerraNullius,
  ): number {
    return Math.floor(attacker.troops() / 5);
  }

  warshipShellLifetime(): number {
    return 20; // in ticks (one tick is 100ms)
  }

  tradeShipShortRangeDebuff(): number {
    return 300;
  }

  proximityBonusPortsNb(totalPorts: number) {
    return within(totalPorts / 3, 4, totalPorts);
  }

  attackAmount(attacker: PlayerLike, defender: PlayerLike | TerraNullius) {
    if (attacker.type() === PlayerType.Bot) {
      return attacker.troops() / 20;
    } else {
      return attacker.troops() / 5;
    }
  }

  startManpower(playerInfo: PlayerInfo): number {
    if (playerInfo.playerType === PlayerType.Bot) {
      return 10_000;
    }
    if (playerInfo.playerType === PlayerType.Nation) {
      switch (this._gameConfig.difficulty) {
        case Difficulty.Easy:
          return 12_500;
        case Difficulty.Medium:
          return 18_750;
        case Difficulty.Hard:
          return 25_000; // Like humans
        case Difficulty.Impossible:
          return 31_250;
        default:
          assertNever(this._gameConfig.difficulty);
      }
    }
    // The onboarding tutorial's player starts about half full, where troops
    // grow fastest, so the first attacks take more land.
    if (this._gameConfig.tutorial) return 60_000;
    return this.hasInfiniteTroopsForInfo(playerInfo) ? 1_000_000 : 25_000;
  }

  goldAdditionRate(player: PlayerLike): Gold {
    // Everybody is at the front, or paid by someone else.
    if (player.levied() !== null || isMercenary(player.id())) return 0n;
    const multiplier = this.goldMultiplierFor(player);
    // SovNation: land works. A tribe keeps OpenFront's flat half.
    const work =
      player.type() === PlayerType.Bot
        ? 50
        : WORK_GOLD_BASE +
          WORK_GOLD_LAND * pow(player.numTilesOwned(), WORK_GOLD_LAND_POWER);
    return BigInt(Math.floor((work + resourceIncome(player)) * multiplier));
  }

  nukeSpeed(unitType: UnitType): number {
    switch (unitType) {
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
        return 10;
      case UnitType.MIRV:
        return 15;
      case UnitType.MIRVWarhead:
        return 22;
    }
    throw new Error(`Unknown nuke type: ${unitType}`);
  }

  mirvNormalizeTargetTicks(): number {
    return 14;
  }

  defaultNukeTargetableRange(): number {
    return 150;
  }

  defaultSamRange(): number {
    return 70;
  }

  samUpgradeDuration(): number {
    return Math.floor(this.SAMCooldown() / 2);
  }

  dynamicSamRange(sam: Unit, currentTick: number): number {
    const state = sam.samLauncherState();
    if (state === undefined || state.upgradeStartTick === undefined) {
      return this.samRange(sam.level());
    }
    const duration = state.duration ?? this.samUpgradeDuration();
    const elapsed = currentTick - state.upgradeStartTick;
    if (elapsed >= duration) {
      return this.samRange(state.targetLevel);
    }
    const targetRange = this.samRange(state.targetLevel);
    const diff = targetRange - state.startRange;
    return state.startRange + (diff * elapsed) / duration;
  }

  defaultSamMissileSpeed(): number {
    return 12;
  }

  // Humans can be soldiers, soldiers attacking, soldiers in boat etc.
  nukeDeathFactor(
    nukeType: NukeType,
    humans: number,
    tilesOwned: number,
    maxTroops: number,
  ): number {
    if (nukeType !== UnitType.MIRVWarhead) {
      const deaths =
        nukeType === UnitType.HydrogenBomb ? HYDROGEN_DEATHS : ATOM_DEATHS;
      return (deaths * humans) / Math.max(1, tilesOwned);
    }
    const targetTroops = 0.03 * maxTroops;
    const excessTroops = Math.max(0, humans - targetTroops);
    const scalingFactor = 500;

    const steepness = 2;
    const normalizedExcess = excessTroops / maxTroops;
    return scalingFactor * (1 - exp(-steepness * normalizedExcess));
  }

  shellLifetime(): number {
    return 50;
  }

  warshipPatrolRange(): number {
    return 100;
  }

  warshipTargettingRange(): number {
    return 130;
  }

  warshipShellAttackRate(): number {
    return 20;
  }

  /** A ship is fourteen tiles long, and none lies on another: the third in
   *  port is moored alongside the others. */
  warshipDockingRange(): number {
    return 24;
  }

  warshipPortHealingBonusPerLevel(): number {
    return 5;
  }

  /** Health at or below which a warship retreats to repair, as a percent of its
   *  (veterancy-adjusted) max health, so the threshold scales with max health. */
  warshipRetreatHealthPercent(): number {
    return 75;
  }

  warshipPassiveHealing(): number {
    return 1;
  }

  warshipPassiveHealingRange(): number {
    return 150;
  }

  warshipPortSwitchThreshold(): number {
    return 0.75;
  }

  // --- Warship veterancy ---

  /** Maximum veterancy level a warship can reach. */
  warshipMaxVeterancy(): number {
    return 3;
  }

  /** Shell-damage boost per veterancy level, as an integer percent of the
   *  rolled damage. Integer-only to keep the engine deterministic. */
  warshipVeterancyShellDamageBonus(): number {
    return 20;
  }

  /** Transport ships a warship must destroy to gain one veterancy level. */
  warshipVeterancyTransportKills(): number {
    return 10;
  }

  /** Trade ships a warship must capture to gain one veterancy level. */
  warshipVeterancyTradeCaptures(): number {
    return 25;
  }

  defensePostShellAttackRate(): number {
    return 100;
  }

  safeFromPiratesCooldownMax(): number {
    return 20;
  }

  defensePostTargettingRange(): number {
    return 75;
  }
}
