import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  Gold,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import {
  RESOURCE_TYPES,
  RESOURCES,
  resourceRegionTiles,
} from "@sovnation/engine-lib/game/Resources";
import {
  worldEventArmySpeed,
  worldEventFlagAt,
} from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { armyField } from "../../game/ArmyField";
import { Game, Player } from "../../game/Game";
import { worldEvents } from "../../game/WorldEventState";
import { AirliftExecution } from "../air/AirliftExecution";
import {
  AIRLIFT_RANGE,
  airliftCapacity,
  nearestAirBase,
} from "../air/AirRules";
import { ArmyExecution } from "../ArmyExecution";
import { BorderGarrisonExecution } from "../BorderGarrisonExecution";
import { ConstructionExecution } from "../ConstructionExecution";

/**
 * How nations use SovNation's additions: armies, airlifts, aircraft
 * carriers and nuclear submarines, scaled by difficulty. Stateless (all
 * randomness comes from the nation's own PseudoRandom), so it needs no
 * snapshot of its own.
 *
 *  - Easy: none of it.
 *  - Medium: spreads its mass on its borders now and then, and brings it
 *    where it is attacked.
 *  - Hard: also brings mass to the front it attacks, airlifts troops
 *    behind weak enemies, and keeps one carrier and one submarine.
 *  - Impossible: bigger armies, more airlifts, two carriers and two subs.
 */
interface Tuning {
  armyShare: number; // share of the mass moved per order
  maxArmies: number; // orders on the march at once
  offensiveArmies: boolean;
  airliftOdds: number; // 1 in N attack ticks (0 = never)
  carriers: number;
  submarines: number;
  batteryThreat: boolean; // builds coastal batteries where enemy ships roam
  resources: boolean; // builds regional resource sites on land it holds
}

const TUNING: Record<Difficulty, Tuning> = {
  [Difficulty.Easy]: {
    armyShare: 0,
    maxArmies: 0,
    offensiveArmies: false,
    airliftOdds: 0,
    carriers: 0,
    submarines: 0,
    batteryThreat: false,
    resources: false,
  },
  [Difficulty.Medium]: {
    armyShare: 0.1,
    maxArmies: 1,
    offensiveArmies: false,
    airliftOdds: 0,
    carriers: 0,
    submarines: 0,
    batteryThreat: true,
    resources: true,
  },
  [Difficulty.Hard]: {
    armyShare: 0.15,
    maxArmies: 2,
    offensiveArmies: true,
    airliftOdds: 8,
    carriers: 1,
    submarines: 1,
    batteryThreat: true,
    resources: true,
  },
  [Difficulty.Impossible]: {
    armyShare: 0.2,
    maxArmies: 3,
    offensiveArmies: true,
    airliftOdds: 4,
    carriers: 2,
    submarines: 2,
    batteryThreat: true,
    resources: true,
  },
};

/** Border tiles inspected when looking for the front with a given enemy. */
const FRONT_SEARCH_LIMIT = 4000;

export class NationModernBehavior {
  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
  ) {}

  private tuning(): Tuning {
    return TUNING[this.game.config().gameConfig().difficulty];
  }

  /** Called on the nation's attack ticks. */
  act(): void {
    const t = this.tuning();
    if (t.maxArmies > 0) this.maybeSendArmy(t);
    if (t.airliftOdds > 0 && this.random.chance(t.airliftOdds)) {
      this.maybeAirlift();
    }
    if (t.carriers > 0)
      this.maybeBuildShip(UnitType.AircraftCarrier, t.carriers);
    if (t.submarines > 0) this.maybeBuildShip(UnitType.Submarine, t.submarines);
    if (t.batteryThreat) this.maybeBuildBattery();
    if (t.resources) this.maybeBuildResource();
  }

  /**
   * The living army, through the same orders as a player's: G toward a
   * front (to answer an attack, or before pushing one) and "spread on the
   * borders" now and then.
   */
  private maybeSendArmy(t: Tuning): void {
    const field = armyField(this.game);
    if (field === null) return;
    const mine = field.field(this.player);
    if (mine.orders.length >= t.maxArmies) return;
    const troops = Math.floor(this.player.troops() * t.armyShare);
    if (troops < 500) return;

    // Defend first: bring mass to the biggest incoming attack.
    let enemy: Player | null = null;
    let biggest = 0;
    for (const a of this.player.incomingAttacks()) {
      if (a.sourceTile() !== null) continue;
      if (a.troops() > biggest) {
        biggest = a.troops();
        enemy = a.attacker();
      }
    }
    if (enemy === null && t.offensiveArmies) {
      for (const a of this.player.outgoingAttacks()) {
        const target = a.target();
        if (target.isPlayer() && a.sourceTile() === null) {
          enemy = target;
          break;
        }
      }
    }
    if (enemy === null) {
      // Quiet: thicken the borders from time to time.
      if (this.random.chance(6)) {
        this.game.addExecution(
          new BorderGarrisonExecution(this.player, troops),
        );
      }
      return;
    }
    const front = this.frontTile(enemy);
    if (front === null) return;
    // A march waits out a flood, a great cold or a sandstorm on the way.
    if (
      worldEventArmySpeed(
        this.game,
        worldEvents(this.game),
        front,
        this.game.ticks(),
      ) < 1
    ) {
      return;
    }
    this.game.addExecution(new ArmyExecution(this.player, front, troops));
  }

  /** One of our border tiles touching `enemy`'s land, or null. */
  private frontTile(enemy: Player): TileRef | null {
    const found: TileRef[] = [];
    let seen = 0;
    for (const tile of this.player.borderTiles()) {
      if (++seen > FRONT_SEARCH_LIMIT) break;
      if (this.enemySide(tile, enemy) !== null) {
        found.push(tile);
        if (found.length >= 16) break;
      }
    }
    return found.length === 0 ? null : this.random.randElement(found);
  }

  private enemySide(tile: TileRef, enemy: Player): TileRef | null {
    for (const n of this.game.neighbors(tile)) {
      if (this.game.owner(n) === enemy) return n;
    }
    return null;
  }

  /** Drop troops behind a weaker, hostile enemy within airlift range. */
  private maybeAirlift(): void {
    const cfg = this.game.config();
    if (cfg.isUnitDisabled(UnitType.TransportPlane)) return;
    const bases = [
      ...this.player.units(UnitType.Airport),
      ...this.player.units(UnitType.AircraftCarrier),
    ].filter((b) => b.isActive() && !b.isUnderConstruction());
    if (bases.length === 0) return;
    const base = this.random.randElement(bases);
    const r = AIRLIFT_RANGE - 10;
    for (let attempt = 0; attempt < 20; attempt++) {
      const x = this.game.x(base.tile()) + this.random.nextInt(-r, r);
      const y = this.game.y(base.tile()) + this.random.nextInt(-r, r);
      if (!this.game.isValidCoord(x, y)) continue;
      const tile = this.game.ref(x, y);
      if (!this.game.isLand(tile) || this.game.isImpassable(tile)) continue;
      const owner = this.game.owner(tile);
      if (!owner.isPlayer() || owner === this.player) continue;
      if (!this.player.canAttackPlayer(owner)) continue;
      if (owner.troops() > this.player.troops() * 0.5) continue;
      const from = nearestAirBase(this.game, this.player, tile);
      if (from === null) return;
      // Planes don't fly through volcanic ash.
      const events = worldEvents(this.game);
      const now = this.game.ticks();
      if (
        worldEventFlagAt(this.game, events, tile, now, "groundsAir") ||
        worldEventFlagAt(this.game, events, from.tile(), now, "groundsAir")
      ) {
        return;
      }
      const troops = Math.min(
        airliftCapacity(from),
        Math.floor(this.player.troops() * 0.1),
      );
      if (troops < 1000) return;
      this.game.addExecution(new AirliftExecution(this.player, tile, troops));
      return;
    }
  }

  /** Guard a port that enemy warships or transports sail close to. */
  private maybeBuildBattery(): void {
    if (this.game.config().isUnitDisabled(UnitType.CoastalBattery)) return;
    if (!this.random.chance(4)) return;
    const batteries = this.player.units(UnitType.CoastalBattery);
    for (const port of this.player.units(UnitType.Port)) {
      if (!port.isActive() || port.isUnderConstruction()) continue;
      const guarded = batteries.some(
        (b) =>
          this.game.euclideanDistSquared(b.tile(), port.tile()) <=
          coastalBatteryRange(b.level()) ** 2,
      );
      if (guarded) continue;
      const threatened = this.game.anyUnitNearby(
        port.tile(),
        60,
        [UnitType.Warship, UnitType.TransportShip, UnitType.AircraftCarrier],
        (u) =>
          u.owner() !== this.player &&
          this.player.canAttackPlayer(u.owner(), true),
      );
      if (!threatened) continue;
      const cost: Gold = this.game
        .unitInfo(UnitType.CoastalBattery)
        .cost(this.game, this.player);
      if (this.player.gold() < cost) return;
      // Structures keep their distance: look along the coast nearby.
      for (let attempt = 0; attempt < 20; attempt++) {
        const x = this.game.x(port.tile()) + this.random.nextInt(-12, 12);
        const y = this.game.y(port.tile()) + this.random.nextInt(-12, 12);
        if (!this.game.isValidCoord(x, y)) continue;
        const tile = this.game.ref(x, y);
        if (this.game.owner(tile) !== this.player) continue;
        if (this.player.canBuild(UnitType.CoastalBattery, tile) === false) {
          continue;
        }
        this.game.addExecution(
          new ConstructionExecution(this.player, UnitType.CoastalBattery, tile),
        );
        return;
      }
    }
  }

  /** Claim a free resource site in a region it holds land in. */
  private maybeBuildResource(): void {
    const cfg = this.game.config();
    if (!cfg.resourceRegions() || !this.random.chance(3)) return;
    const type = this.random.randElement([...RESOURCE_TYPES]);
    if (cfg.isUnitDisabled(type)) return;
    const cost: Gold = this.game.unitInfo(type).cost(this.game, this.player);
    if (this.player.gold() < cost) return;
    const region = this.random.randElement([...RESOURCES[type].regions]);
    const [x0, y0, x1, y1] = resourceRegionTiles(this.game, region);
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = this.random.nextInt(x0, x1);
      const y = this.random.nextInt(y0, y1);
      if (!this.game.isValidCoord(x, y)) continue;
      const tile = this.game.ref(x, y);
      if (this.game.owner(tile) !== this.player) continue;
      if (this.player.canBuild(type, tile) === false) continue;
      this.game.addExecution(
        new ConstructionExecution(this.player, type, tile),
      );
      return;
    }
  }

  private maybeBuildShip(type: UnitType, max: number): void {
    const cfg = this.game.config();
    if (cfg.isUnitDisabled(type)) return;
    if (this.player.units(type).length >= max) return;
    if (!this.random.chance(10)) return;
    // Only with a real fleet budget: three times the price in the bank.
    const cost: Gold = this.game.unitInfo(type).cost(this.game, this.player);
    if (this.player.gold() < cost * 3n) return;
    const ports = this.player
      .units(UnitType.Port)
      .filter((p) => p.isActive() && !p.isUnderConstruction());
    if (ports.length === 0) return;
    const port = this.random.randElement(ports);
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = this.game.x(port.tile()) + this.random.nextInt(-60, 60);
      const y = this.game.y(port.tile()) + this.random.nextInt(-60, 60);
      if (!this.game.isValidCoord(x, y)) continue;
      const tile = this.game.ref(x, y);
      if (!this.game.isWater(tile)) continue;
      if (this.player.canBuild(type, tile) === false) continue;
      this.game.addExecution(
        new ConstructionExecution(this.player, type, tile),
      );
      return;
    }
  }
}
