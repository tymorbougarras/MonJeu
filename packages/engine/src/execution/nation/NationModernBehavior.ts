import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  Gold,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import {
  worldEventArmySpeed,
  worldEventFlagAt,
} from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { armyField, LOCAL_RADIUS, OrderKind } from "../../game/ArmyField";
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
import { UpgradeStructureExecution } from "../UpgradeStructureExecution";
import { wantedResourceSite } from "./NationResources";
import type { NationSavings } from "./NationSavings";

/**
 * How nations use SovNation's additions: armies, airlifts, aircraft
 * carriers and nuclear submarines, scaled by difficulty. Stateless (all
 * randomness comes from the nation's own PseudoRandom), so it needs no
 * snapshot of its own.
 *
 *  - Easy: spreads its army on its borders (H) now and then, and sometimes
 *    brings a little of it where it is attacked. A battery or a resource
 *    site now and then.
 *  - Medium: also brings its mass where it is attacked, to the front it
 *    attacks, and masses it before an attack on the weakest stretch of a
 *    weak neighbour's border.
 *  - Hard: bigger armies, airlifts troops behind weak enemies, and keeps
 *    one carrier and one submarine.
 *  - Impossible: bigger armies, more airlifts, two carriers and two subs.
 */
interface Tuning {
  armyShare: number; // share of the mass moved per order
  maxArmies: number; // orders on the march at once
  offensiveArmies: boolean;
  spreadOdds: number; // 1 in N quiet act ticks: spread on the borders (H)
  massOdds: number; // 1 in N quiet act ticks: mass on a weak neighbour (0 = never)
  airliftOdds: number; // 1 in N attack ticks (0 = never)
  carriers: number;
  submarines: number;
  batteryOdds: number; // 1 in N attack ticks: a coastal battery where enemy ships roam
  batteryLevel: number; // highest level it raises a battery to
  defendOdds: number; // 1 in N attack ticks under attack: bring mass to the front
  defendShare: number; // share of the mass such an order moves
}

const TUNING: Record<Difficulty, Tuning> = {
  [Difficulty.Easy]: {
    armyShare: 0.5,
    maxArmies: 1,
    offensiveArmies: false,
    spreadOdds: 10,
    massOdds: 0,
    airliftOdds: 0,
    carriers: 0,
    submarines: 0,
    batteryOdds: 12,
    batteryLevel: 1,
    defendOdds: 4,
    defendShare: 0.1,
  },
  [Difficulty.Medium]: {
    armyShare: 0.15,
    maxArmies: 1,
    offensiveArmies: true,
    spreadOdds: 6,
    massOdds: 6,
    airliftOdds: 0,
    carriers: 0,
    submarines: 0,
    batteryOdds: 4,
    batteryLevel: 2,
    defendOdds: 1,
    defendShare: 0.15,
  },
  [Difficulty.Hard]: {
    armyShare: 0.25,
    maxArmies: 2,
    offensiveArmies: true,
    spreadOdds: 6,
    massOdds: 4,
    airliftOdds: 8,
    carriers: 1,
    submarines: 1,
    batteryOdds: 4,
    batteryLevel: 3,
    defendOdds: 1,
    defendShare: 0.25,
  },
  [Difficulty.Impossible]: {
    armyShare: 0.35,
    maxArmies: 3,
    offensiveArmies: true,
    spreadOdds: 6,
    massOdds: 3,
    airliftOdds: 4,
    carriers: 2,
    submarines: 2,
    batteryOdds: 4,
    batteryLevel: 4,
    defendOdds: 1,
    defendShare: 0.35,
  },
};

/** Border tiles inspected when looking for the front with a given enemy. */
const FRONT_SEARCH_LIMIT = 4000;
/** Border tiles sampled (evenly) when choosing where on a front to go. */
const FRONT_SAMPLES = 400;

export class NationModernBehavior {
  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
    /** What the nation saves up for; without it, all its gold is for sale. */
    private savings: NationSavings | null = null,
  ) {}

  private tuning(): Tuning {
    return TUNING[this.game.config().gameConfig().difficulty];
  }

  /** The gold it may spend on `type`, what it saves up for aside. */
  private budget(type: UnitType): Gold {
    return this.savings?.budget(type) ?? this.player.gold();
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
    if (this.random.chance(t.batteryOdds)) this.maybeBuildBattery(t);
    this.maybeBuildResource();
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

    // Defend first: bring mass to the biggest incoming attack, whatever the
    // army is walking to its borders in the meantime.
    const attacker = this.biggestAttacker();
    if (attacker !== null) {
      const marching = mine.orders.filter((o) => o.kind === OrderKind.Move);
      if (marching.length >= t.maxArmies) return;
      if (this.random.chance(t.defendOdds)) {
        this.march(attacker, false, t.defendShare);
        return;
      }
    }

    if (mine.orders.length >= t.maxArmies) return;
    const troops = Math.floor(this.player.troops() * t.armyShare);
    if (troops < 500) return;

    // Easy: only the borders, now and then.
    if (t.massOdds === 0 && !t.offensiveArmies && t.spreadOdds > 0) {
      if (mine.orders.length === 0 && this.random.chance(t.spreadOdds)) {
        this.game.addExecution(
          new BorderGarrisonExecution(this.player, troops),
        );
      }
      return;
    }

    let enemy: Player | null = null;
    let offense = false;
    if (enemy === null && t.offensiveArmies) {
      for (const a of this.player.outgoingAttacks()) {
        const target = a.target();
        if (target.isPlayer() && a.sourceTile() === null) {
          enemy = target;
          offense = true;
          break;
        }
      }
    }
    if (enemy === null && t.massOdds > 0 && this.random.chance(t.massOdds)) {
      // Quiet: mass on the weakest neighbouring country, ready to strike.
      enemy = this.weakNeighbour();
      offense = enemy !== null;
    }
    if (enemy === null) {
      // Quiet: thicken the borders from time to time.
      if (this.random.chance(t.spreadOdds)) {
        this.game.addExecution(
          new BorderGarrisonExecution(this.player, troops),
        );
      }
      return;
    }
    this.march(enemy, offense, t.armyShare);
  }

  /** The country whose land attack on us is the biggest, or null. */
  private biggestAttacker(): Player | null {
    let enemy: Player | null = null;
    let biggest = 0;
    for (const a of this.player.incomingAttacks()) {
      if (a.sourceTile() !== null) continue;
      if (a.troops() > biggest) {
        biggest = a.troops();
        enemy = a.attacker();
      }
    }
    return enemy;
  }

  /** Marches a share of the army (G) to the front with `enemy`. */
  private march(enemy: Player, offense: boolean, share: number): void {
    const troops = Math.floor(this.player.troops() * share);
    if (troops < 500) return;
    const front = this.frontTile(enemy, offense);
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

  /**
   * One of our border tiles touching `enemy`'s land, or null: to strike
   * (`offense`), where the enemy has the fewest troops; to defend, where we
   * have the fewest.
   */
  private frontTile(enemy: Player, offense = false): TileRef | null {
    const found: TileRef[] = [];
    // About FRONT_SAMPLES border tiles, spread over the whole border.
    const border = this.player.borderTiles();
    const stride = Math.max(1, Math.floor(border.size / FRONT_SAMPLES));
    let i = 0;
    for (const tile of border) {
      if (i++ % stride !== 0) continue;
      if (this.enemySide(tile, enemy) !== null) found.push(tile);
    }
    if (found.length === 0) return null;
    const field = armyField(this.game);
    if (field === null) return this.random.randElement(found);
    // A handful of spots along the front, weighed by the troops near each.
    let best: TileRef | null = null;
    let bestMass = Infinity;
    for (let i = 0; i < 8; i++) {
      const tile = this.random.randElement(found);
      const mass = field.restNear(
        offense ? enemy : this.player,
        tile,
        LOCAL_RADIUS,
      );
      if (mass < bestMass) {
        bestMass = mass;
        best = tile;
      }
    }
    return best;
  }

  /** The hostile neighbouring country with the fewest troops, or null. */
  private weakNeighbour(): Player | null {
    const ids = new Set<number>();
    const buf: TileRef[] = [0, 0, 0, 0];
    const me = this.player.smallID();
    let seen = 0;
    for (const tile of this.player.borderTiles()) {
      if (++seen > FRONT_SEARCH_LIMIT) break;
      const k = this.game.neighbors4(tile, buf);
      for (let i = 0; i < k; i++) {
        const o = this.game.ownerID(buf[i]);
        if (o !== 0 && o !== me) ids.add(o);
      }
    }
    let best: Player | null = null;
    for (const id of [...ids].sort((a, b) => a - b)) {
      const n = this.game.playerBySmallID(id);
      if (!n.isPlayer()) continue;
      const other = n as Player;
      if (other.type() === PlayerType.Bot) continue;
      if (this.player.isFriendly(other) || !this.player.canAttackPlayer(other))
        continue;
      if (best === null || other.troops() < best.troops()) best = other;
    }
    // Only a neighbour clearly weaker than us is worth massing for.
    if (best === null || best.troops() > this.player.troops() * 0.8)
      return null;
    return best;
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
      if (!canLandOn(this.game, this.player, tile)) continue;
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

  /**
   * Guard a port that enemy warships or transports sail close to: build a
   * battery there, or raise the one that stands (a longer reach).
   */
  private maybeBuildBattery(t: Tuning): void {
    if (this.game.config().isUnitDisabled(UnitType.CoastalBattery)) return;
    const batteries = this.player.units(UnitType.CoastalBattery);
    for (const port of this.player.units(UnitType.Port)) {
      if (!port.isActive() || port.isUnderConstruction()) continue;
      const guard = batteries.find(
        (b) =>
          this.game.euclideanDistSquared(b.tile(), port.tile()) <=
          coastalBatteryRange(b.level()) ** 2,
      );
      if (guard !== undefined && guard.level() >= t.batteryLevel) continue;
      const threatened = this.game.anyUnitNearby(
        port.tile(),
        60,
        [UnitType.Warship, UnitType.TransportShip, UnitType.AircraftCarrier],
        (u) =>
          u.owner() !== this.player &&
          this.player.canAttackPlayer(u.owner(), true),
      );
      if (!threatened) continue;
      if (guard !== undefined) {
        if (!this.player.canUpgradeUnit(guard)) continue;
        this.game.addExecution(
          new UpgradeStructureExecution(this.player, guard.id()),
        );
        return;
      }
      const cost: Gold = this.game
        .unitInfo(UnitType.CoastalBattery)
        .cost(this.game, this.player);
      if (this.budget(UnitType.CoastalBattery) < cost) return;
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

  /** Open the resource site it wants on its land, once it has the gold. */
  private maybeBuildResource(): void {
    const site = wantedResourceSite(this.game, this.player);
    if (site === null || this.budget(site.type) < site.cost) return;
    this.game.addExecution(
      new ConstructionExecution(this.player, site.type, site.tile),
    );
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
