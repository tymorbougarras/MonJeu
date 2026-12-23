import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  Gold,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { type ArmyField, armyField, OrderKind } from "../../game/ArmyField";
import { Game, Player, Unit } from "../../game/Game";
import { placeWeight, WINDOW } from "../../game/PlaceForecast";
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
 *  - Easy: spreads its army on its borders (H) now and then, and leaves the
 *    guard to answer attacks by itself. A battery or a resource site now and
 *    then.
 *  - Medium: also brings its soldiers by hand (G) where it is attacked, once
 *    the enemy is there, every 20 s or so.
 *  - Hard and Impossible: they do it twice and four times as often, as soon as
 *    the enemy sets off, and once every threatened port has a battery, they
 *    raise one for a landing that comes just beyond its wall.
 */
interface Tuning {
  spreadOdds: number; // 1 in N quiet act ticks: spread on the borders (H)
  batteryOdds: number; // 1 in N attack ticks: a coastal battery where enemy ships roam
  foresees: boolean; // a port gets its battery before the enemy is there
  batteryLevel: number; // highest level it raises a battery to (each adds little)
  defendOdds: number; // 1 in N attack ticks under attack: soldiers to that front, by hand (0 = never)
  seesComing: boolean; // at once when the enemy sets off, not once it is there
}

const TUNING: Record<Difficulty, Tuning> = {
  [Difficulty.Easy]: {
    spreadOdds: 10,
    batteryOdds: 12,
    foresees: false,
    batteryLevel: 1,
    defendOdds: 0,
    seesComing: false,
  },
  [Difficulty.Medium]: {
    spreadOdds: 6,
    batteryOdds: 4,
    foresees: false,
    batteryLevel: 1,
    defendOdds: 3,
    seesComing: false,
  },
  [Difficulty.Hard]: {
    spreadOdds: 6,
    batteryOdds: 4,
    foresees: true,
    batteryLevel: 2,
    defendOdds: 2,
    seesComing: true,
  },
  [Difficulty.Impossible]: {
    spreadOdds: 6,
    batteryOdds: 4,
    foresees: true,
    batteryLevel: 2,
    defendOdds: 1,
    seesComing: true,
  },
};

/** What it brings to an attacked front: so many of its own for each enemy there or on the way, this share of its guard at the most. */
const HOLD_ODDS = 1.5;
const HOLD_SHARE = 0.4;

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
    this.moveArmy(t);
    if (this.random.chance(t.batteryOdds)) this.maybeBuildBattery(t);
    this.maybeBuildResource();
  }

  /**
   * The living army, through the same orders as a player's: G to an attacked
   * front, and "spread on the borders" (H) now and then when all is quiet.
   */
  private moveArmy(t: Tuning): void {
    const field = armyField(this.game);
    if (field === null) return;
    if (this.player.incomingAttacks().some((a) => a.sourceTile() === null)) {
      if (t.defendOdds > 0 && this.random.chance(t.defendOdds)) {
        this.defend(field, t);
      }
      return;
    }
    // H would call on the troops of a column that sets off.
    const { columns } = field.field(this.player);
    if (columns.some((c) => c.target !== 0 && c.coming() >= 1)) return;
    if (this.random.chance(t.spreadOdds)) {
      const troops = this.player.troops();
      this.game.addExecution(new BorderGarrisonExecution(this.player, troops));
    }
  }

  /**
   * Soldiers to the front where the most enemies are too many for those who
   * hold it: HOLD_ODDS for each of them, those already there or walking there
   * counted.
   */
  private defend(field: ArmyField, t: Tuning): void {
    let aim: TileRef | null = null;
    let missing = 0;
    for (const attack of this.player.incomingAttacks()) {
      const attacker = attack.attacker();
      const col = field.columns.of(attacker.smallID(), attack.id());
      if (col === null || col.gone) continue;
      const enemies = t.seesComing ? col.total() : col.atFront();
      const at = this.ownSide(col.front);
      if (at === null || !(enemies >= 1)) continue;
      const wide = Math.floor(col.stretch.length / 2) + WINDOW;
      const short =
        (enemies * HOLD_ODDS) / placeWeight(this.game, at, this.player) -
        field.standingNear(this.player, field.cellOf(at), wide) -
        this.walkingTo(field, at, wide);
      if (short > missing) {
        missing = short;
        aim = at;
      }
    }
    const troops = Math.min(missing, this.player.troops() * HOLD_SHARE);
    if (aim === null || troops < LEAST_MARCH) return;
    this.game.addExecution(
      new ArmyExecution(this.player, aim, Math.floor(troops)),
    );
  }

  /** Those it already sent there who aren't there yet. */
  private walkingTo(field: ArmyField, at: TileRef, wide: number): number {
    const c0 = field.cellOf(at);
    let n = 0;
    for (const o of field.field(this.player).orders) {
      if (o.kind !== OrderKind.Move || o.boat !== null) continue;
      if (field.cheb(field.cellOf(o.target), c0) > wide) continue;
      for (const [c, m] of o.carried) if (field.cheb(c, c0) > wide) n += m;
    }
    return n;
  }

  /** Our tile facing `front`, a border tile of the enemy's: over the water if need be. */
  private ownSide(front: TileRef): TileRef | null {
    const buf: TileRef[] = [0, 0, 0, 0];
    const me = this.player.smallID();
    const n = this.game.neighbors4(front, buf);
    for (let i = 0; i < n; i++) {
      if (this.game.ownerID(buf[i]) === me) return buf[i];
    }
    for (const far of this.game.frontsAcross(front)) {
      if (this.game.ownerID(far) === me) return far;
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
