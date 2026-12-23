import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  Gold,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import { worldEventArmySpeed } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { armyField, LOCAL_RADIUS, OrderKind } from "../../game/ArmyField";
import { Attack, Game, Player, Unit } from "../../game/Game";
import { worldEvents } from "../../game/WorldEventState";
import { ArmyExecution } from "../ArmyExecution";
import { BorderGarrisonExecution } from "../BorderGarrisonExecution";
import { ConstructionExecution } from "../ConstructionExecution";
import { UpgradeStructureExecution } from "../UpgradeStructureExecution";
import { resourceOffers, wantedResourceSite } from "./NationResources";
import type { NationSavings } from "./NationSavings";
import { incomePerMinute } from "./NationUtils";

/**
 * How nations use SovNation's additions on land: armies, coastal batteries
 * and, on Easy, resource sites, scaled by difficulty (ships and planes:
 * NationStrikeBehavior). Stateless (all randomness comes from the nation's
 * own PseudoRandom), so it needs no snapshot of its own.
 *
 *  - Easy: spreads its army on its borders (H) now and then, and sometimes
 *    brings a little of it where it is attacked. A battery or a resource
 *    site now and then.
 *  - Medium: also brings its mass where it is attacked, to the front it
 *    attacks, and masses it before an attack on the weakest stretch of a
 *    weak neighbour's border.
 *  - Hard and Impossible: bigger armies, and once every threatened port has a
 *    battery, they raise one for a landing that comes just beyond its wall.
 */
interface Tuning {
  armyShare: number; // share of the mass moved per order
  maxArmies: number; // orders on the march at once
  offensiveArmies: boolean;
  spreadOdds: number; // 1 in N quiet act ticks: spread on the borders (H)
  massOdds: number; // 1 in N quiet act ticks: mass on a weak neighbour (0 = never)
  batteryOdds: number; // 1 in N attack ticks: a coastal battery where enemy ships roam
  foresees: boolean; // a port gets its battery before the enemy is there
  batteryLevel: number; // highest level it raises a battery to (each adds little)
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
    batteryOdds: 12,
    foresees: false,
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
    batteryOdds: 4,
    foresees: false,
    batteryLevel: 1,
    defendOdds: 1,
    defendShare: 0.15,
  },
  [Difficulty.Hard]: {
    armyShare: 0.25,
    maxArmies: 2,
    offensiveArmies: true,
    spreadOdds: 6,
    massOdds: 4,
    batteryOdds: 4,
    foresees: true,
    batteryLevel: 2,
    defendOdds: 1,
    defendShare: 0.25,
  },
  [Difficulty.Impossible]: {
    armyShare: 0.35,
    maxArmies: 3,
    offensiveArmies: true,
    spreadOdds: 6,
    massOdds: 3,
    batteryOdds: 4,
    foresees: true,
    batteryLevel: 2,
    defendOdds: 1,
    defendShare: 0.35,
  },
};

/** Border tiles inspected when looking for the front with a given enemy. */
const FRONT_SEARCH_LIMIT = 4000;
/** Border tiles sampled (evenly) when choosing where on a front to go. */
const FRONT_SAMPLES = 400;

/** Fewer troops than this are not worth a march. */
const LEAST_MARCH = 500;

/** How close to a port a boat that comes to our shore calls for a battery (tiles). */
const BOAT_THREAT_RANGE = 60;
/** The same for those who foresee: a battery takes longer to build than those tiles to cross. */
const BOAT_FORESEEN_RANGE = 150;
/** Same for a warship or a carrier, which the guns only stop along the coast. */
const WARSHIP_THREAT_RANGE = 15;
/** The same for those who foresee: one that roams there today comes closer tomorrow. */
const WARSHIP_FORESEEN_RANGE = 60;
/** They keep their gold for a battery that this many minutes of income pay for. */
const BATTERY_WAIT_MINUTES = 1;

/** Where a land attack fights, as well as can be told. */
function placeOf(attack: Attack): TileRef | null {
  return attack.frontTile() ?? attack.clusteredPositions()[0] ?? null;
}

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
    const { orders } = field.field(this.player);
    // Only the marches (G) count: what lines its borders by itself, or
    // gathers for an attack, holds none of them back.
    const marching = orders.filter((o) => o.kind === OrderKind.Move);
    if (marching.length >= t.maxArmies) return;

    // Defend first: bring mass to the biggest incoming attack, whatever the
    // army is walking to its borders in the meantime.
    const attack = this.biggestAttack();
    if (attack !== null && this.random.chance(t.defendOdds)) {
      // Easy runs to the thinnest stretch of that border, the others to the blow
      const { difficulty } = this.game.config().gameConfig();
      const at = difficulty === Difficulty.Easy ? null : placeOf(attack);
      this.march(attack.attacker(), false, t.defendShare, at);
      return;
    }

    const troops = Math.floor(this.player.troops() * t.armyShare);
    if (troops < LEAST_MARCH) return;
    // H would call on the troops a column gathering for an attack needs.
    const gathering = field
      .field(this.player)
      .columns.some((c) => c.target !== 0 && c.coming() >= 1);

    // Easy: only the borders, now and then.
    if (t.massOdds === 0 && !t.offensiveArmies && t.spreadOdds > 0) {
      if (!gathering && this.random.chance(t.spreadOdds)) {
        this.game.addExecution(
          new BorderGarrisonExecution(this.player, troops),
        );
      }
      return;
    }

    let enemy: Player | null = null;
    let offense = false;
    let at: TileRef | null = null;
    if (enemy === null && t.offensiveArmies) {
      for (const a of this.player.outgoingAttacks()) {
        const target = a.target();
        if (target.isPlayer() && a.sourceTile() === null) {
          enemy = target;
          offense = true;
          at = placeOf(a);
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
      if (!gathering && this.random.chance(t.spreadOdds)) {
        this.game.addExecution(
          new BorderGarrisonExecution(this.player, troops),
        );
      }
      return;
    }
    this.march(enemy, offense, t.armyShare, at);
  }

  /** The biggest land attack on us, or null. */
  private biggestAttack(): Attack | null {
    let attack: Attack | null = null;
    for (const a of this.player.incomingAttacks()) {
      if (a.sourceTile() !== null) continue;
      if (a.troops() > (attack?.troops() ?? 0)) attack = a;
    }
    return attack;
  }

  /** Marches a share of the army (G) to the front with `enemy`, near `at` if given. */
  private march(
    enemy: Player,
    offense: boolean,
    share: number,
    at: TileRef | null = null,
  ): void {
    const troops = Math.floor(this.player.troops() * share);
    if (troops < LEAST_MARCH) return;
    const front = this.frontTile(enemy, offense, at);
    if (front === null) return;
    // To strike, it waits out a flood, a great cold or a sandstorm there.
    if (
      offense &&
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
   * One of our border tiles touching `enemy`'s land that troops of ours can
   * walk to, or null: the one nearest `at`, else, to strike (`offense`), where the
   * enemy has the fewest troops; to defend, where we have the fewest.
   */
  private frontTile(
    enemy: Player,
    offense = false,
    at: TileRef | null = null,
  ): TileRef | null {
    let found: TileRef[] = [];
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
    // A beach taken overseas borders them too, but no army walks there. A
    // province overseas sends those it has, fewer than the share or not.
    const land = field.landmasses(this.player);
    found = found.filter((tile) => {
      const k = land.of(tile);
      return k !== undefined && (land.troops.get(k) ?? 0) >= LEAST_MARCH;
    });
    if (found.length === 0) return null;
    if (at !== null) {
      const away = (t: TileRef) => this.game.euclideanDistSquared(t, at);
      return found.reduce((a, b) => (away(b) < away(a) ? b : a));
    }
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
      for (const far of this.game.frontsAcross(tile)) {
        const o = this.game.ownerID(far);
        if (o !== 0 && o !== me) ids.add(o);
      }
    }
    let best: Player | null = null;
    for (const id of [...ids].sort((a, b) => a - b)) {
      const n = this.game.playerBySmallID(id);
      if (!n.isPlayer()) continue;
      const other = n as Player;
      if (other.type() === PlayerType.Bot) continue;
      if (
        this.player.isPeacefulWith(other) ||
        !this.player.canAttackPlayer(other)
      )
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
    for (const far of this.game.frontsAcross(tile)) {
      if (this.game.owner(far) === enemy) return far;
    }
    return null;
  }

  /**
   * Guard the ports that enemy boats or warships threaten: a battery at each
   * of them first, then a level more for one if boats come beside its wall.
   */
  private maybeBuildBattery(t: Tuning): void {
    if (this.game.config().isUnitDisabled(UnitType.CoastalBattery)) return;
    if (this.budget(UnitType.CoastalBattery) < this.batteryPrice()) return;
    if (this.barePorts(t).some((port) => this.orderBattery(port))) return;
    const batteries = this.player.units(UnitType.CoastalBattery);
    const toRaise = this.player
      .units(UnitType.Port)
      .map((port) => this.guardOf(port, batteries))
      .find(
        (guard) =>
          guard !== undefined &&
          guard.level() < t.batteryLevel &&
          this.player.canUpgradeUnit(guard) &&
          this.landsJustBeyond(guard, batteries),
      );
    if (toRaise === undefined) return;
    this.game.addExecution(
      new UpgradeStructureExecution(this.player, toRaise.id()),
    );
  }

  /**
   * Before the other buildings (NationStructureBehavior), for those who
   * foresee: the battery of a threatened port, true once ordered, false while
   * its gold comes together, null when nothing calls for one. Left to what
   * the buildings spare, its price never came together.
   */
  guardPorts(): boolean | null {
    const t = this.tuning();
    if (
      !t.foresees ||
      this.game.config().isUnitDisabled(UnitType.CoastalBattery)
    ) {
      return null;
    }
    const missing = this.batteryPrice() - this.budget(UnitType.CoastalBattery);
    const soon = incomePerMinute(this.game, this.player) * BATTERY_WAIT_MINUTES;
    if (Number(missing) > soon) return null;
    const ports = this.barePorts(t);
    if (ports.length === 0) return null;
    if (missing > 0n) return false;
    return ports.some((port) => this.orderBattery(port)) ? true : null;
  }

  private batteryPrice(): Gold {
    return this.game
      .unitInfo(UnitType.CoastalBattery)
      .cost(this.game, this.player);
  }

  /** The battery whose wall covers `port`. */
  private guardOf(port: Unit, batteries: readonly Unit[]): Unit | undefined {
    return batteries.find(
      (b) =>
        this.game.euclideanDistSquared(b.tile(), port.tile()) <=
        coastalBatteryRange(b.level()) ** 2,
    );
  }

  /** Its threatened ports without a battery. */
  private barePorts(t: Tuning): Unit[] {
    const batteries = this.player.units(UnitType.CoastalBattery);
    return this.player
      .units(UnitType.Port)
      .filter(
        (port) =>
          port.isActive() &&
          !port.isUnderConstruction() &&
          this.guardOf(port, batteries) === undefined &&
          this.isThreatened(port, t.foresees),
      );
  }

  /** A battery on the coast beside `port`, or false for want of a place. */
  private orderBattery(port: Unit): boolean {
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
      return true;
    }
    return false;
  }

  /**
   * Whether an enemy boat comes for the coast that one more level of
   * `battery` would wall, and that none of ours does yet: a level adds
   * nothing else, no longer gun and no stronger one.
   */
  private landsJustBeyond(battery: Unit, batteries: readonly Unit[]): boolean {
    const walls = (b: Unit, level: number, tile: TileRef) =>
      this.game.euclideanDistSquared(b.tile(), tile) <=
      coastalBatteryRange(level) ** 2;
    const reach = coastalBatteryRange(battery.level() + 1);
    return this.game.anyUnitNearby(
      battery.tile(),
      reach + BOAT_THREAT_RANGE,
      [UnitType.TransportShip],
      (u) => {
        const landing = u.targetTile();
        return (
          this.isEnemy(u) &&
          landing !== undefined &&
          this.game.owner(landing) === this.player &&
          walls(battery, battery.level() + 1, landing) &&
          !batteries.some((b) => walls(b, b.level(), landing))
        );
      },
    );
  }

  private isEnemy(u: Unit): boolean {
    return (
      u.owner() !== this.player && this.player.canAttackPlayer(u.owner(), true)
    );
  }

  /**
   * Whether an enemy boat near `port` is coming to our shore, or a warship or
   * a carrier is close to it. The guns only reach the water along the coast:
   * ships that sail by farther out are none of a battery's business, but
   * those who play best see them come (`foresees`).
   */
  private isThreatened(port: Unit, foresees: boolean): boolean {
    return (
      this.game.anyUnitNearby(
        port.tile(),
        foresees ? BOAT_FORESEEN_RANGE : BOAT_THREAT_RANGE,
        [UnitType.TransportShip],
        (u) => {
          const landing = u.targetTile();
          return (
            this.isEnemy(u) &&
            landing !== undefined &&
            this.game.owner(landing) === this.player
          );
        },
      ) ||
      this.game.anyUnitNearby(
        port.tile(),
        foresees ? WARSHIP_FORESEEN_RANGE : WARSHIP_THREAT_RANGE,
        [UnitType.Warship, UnitType.AircraftCarrier],
        (u) => this.isEnemy(u),
      )
    );
  }

  /**
   * Easy: open the resource site it wants on its land, once it has the gold.
   * The others keep their gold for it (NationStructureBehavior).
   */
  private maybeBuildResource(): void {
    const { difficulty } = this.game.config().gameConfig();
    if (difficulty !== Difficulty.Easy) return;
    const site = wantedResourceSite(
      this.game,
      this.player,
      resourceOffers(this.game, this.player).filter(
        ({ type, cost }) => cost <= this.budget(type),
      ),
    );
    if (site === null) return;
    this.game.addExecution(
      new ConstructionExecution(this.player, site.type, site.tile),
    );
  }
}
