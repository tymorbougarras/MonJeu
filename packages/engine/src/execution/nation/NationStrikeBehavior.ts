import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  GameMode,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  AIRLIFT_RANGE,
  airliftCapacity,
  isAirBase,
  isCarrierInService,
} from "@sovnation/engine-lib/game/Airlift";
import { CARRIER_AIR_ZONE } from "@sovnation/engine-lib/game/Balance";
import { BLOCKADE_SHIPS } from "@sovnation/engine-lib/game/Blockade";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import {
  assaultBases,
  BOMB_SPREAD,
  BOMBER_RANGE,
  isCoastal,
  LANDING_CARRIER_DISTANCE,
  readyBombers,
  readySubmarines,
  SALVO_RANGE,
  SALVO_SPREAD,
} from "@sovnation/engine-lib/game/StrikeRules";
import { worldEventFlagAt } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { armyField, LOCAL_RADIUS } from "../../game/ArmyField";
import { underCoastalGuns } from "../../game/CoastalToll";
import { Game, Player, Unit } from "../../game/Game";
import { isGrounded } from "../../game/influence/Embargo";
import { bestShoreDeploymentSource } from "../../game/TransportShipUtils";
import { worldEvents } from "../../game/WorldEventState";
import { WaterPathFinder } from "../../pathfinding/PathFinder";
import { AirliftExecution } from "../air/AirliftExecution";
import { BombRunExecution } from "../air/BombRunExecution";
import { ConstructionExecution } from "../ConstructionExecution";
import { MoveWarshipExecution } from "../MoveWarshipExecution";
import { AirAssaultExecution } from "../strike/AirAssaultExecution";
import { CoastalStrikeExecution } from "../strike/CoastalStrikeExecution";
import { LandingExecution } from "../strike/LandingExecution";
import { isSheltered } from "../strike/Strike";
import { StrikeSupport } from "../strike/SupportFire";
import { areFoesAtSea } from "../utils/NavalCombat";
import { nearestWater } from "../utils/NavalFormation";
import type { NationEmp } from "./NationEmp";
import { bountyLure } from "./NationInfluence";
import { FLEET_UNITS, FleetUnit, wants } from "./NationNavalGoals";
import type { NationSavings } from "./NationSavings";
import { isBadCrossing } from "./NationSeasons";
import { nationStance } from "./NationStance";
import {
  CARRIER_HUNTERS,
  SUB_ON_IT_RANGE,
  threateningCarrier,
} from "./NationWarshipBehavior";

/**
 * How nations use what comes late: bombers, submarines, carriers, planes full
 * of troops and fleets off a port, through the same orders as a player's.
 * Nothing here is out of reach of a difficulty; what changes is how often a
 * nation thinks of it, whether it looks at what defends the place, and
 * whether it chains its attacks:
 *
 *  - Easy: a few great powers, rarely and clumsily (first spot that comes,
 *    no support, no escort).
 *  - Medium: whoever can pay, now and then; looks before it strikes.
 *  - Hard and Impossible: often, with escorts, the salvo and the bombers just
 *    before the troops, and fresh troops for the beachheads they hold.
 *
 * Bombs and missiles only go to enemies it is at war with; landings,
 * airlifts and blockades may start a war, by the rules of any other
 * (NationAttackBehavior.shouldAttack: grace, pack, lessons).
 *
 * Stateless, all randomness from the nation's own PseudoRandom: it needs no
 * snapshot of its own.
 */
interface StrikeTuning {
  /** 1 in N attack ticks it thinks of each kind of order. */
  bombOdds: number;
  salvoOdds: number;
  landingOdds: number;
  airliftOdds: number;
  blockadeOdds: number;
  /** Looks at the launchers, posts, batteries and troops before it strikes. */
  careful: boolean;
  /** 1 in N of its landings and assaults come with all the support it has (0: never). */
  supportOdds: number;
  /** Warships that sail along with the carrier. */
  escorts: number;
  /** Share of its army a landing and an airborne assault take. */
  landingShare: number;
  airShare: number;
  /** Most troops, as a share of its own, whoever it lands on may have. */
  preyTroops: number;
  /** Air bases of one assault at most; with a single one in reach it is a plain airlift. */
  assaultPlanes: number;
  /** Most nations that strike one person from the sea or the air at once. */
  strikersOnPerson: number;
}

export const STRIKE_TUNING: Record<Difficulty, StrikeTuning> = {
  [Difficulty.Easy]: {
    bombOdds: 10,
    salvoOdds: 4,
    landingOdds: 10,
    airliftOdds: 30,
    blockadeOdds: 30,
    careful: false,
    supportOdds: 0,
    escorts: 0,
    landingShare: 0.1,
    airShare: 0.05,
    preyTroops: 0.5,
    assaultPlanes: 2,
    strikersOnPerson: 1,
  },
  [Difficulty.Medium]: {
    bombOdds: 5,
    salvoOdds: 3,
    landingOdds: 8,
    airliftOdds: 14,
    blockadeOdds: 12,
    careful: true,
    supportOdds: 3,
    escorts: 2,
    landingShare: 0.15,
    airShare: 0.08,
    preyTroops: 0.6,
    assaultPlanes: 2,
    strikersOnPerson: 2,
  },
  [Difficulty.Hard]: {
    bombOdds: 3,
    salvoOdds: 2,
    landingOdds: 5,
    airliftOdds: 10,
    blockadeOdds: 6,
    careful: true,
    supportOdds: 1,
    escorts: 3,
    landingShare: 0.2,
    airShare: 0.1,
    preyTroops: 0.8,
    assaultPlanes: 3,
    strikersOnPerson: 4,
  },
  [Difficulty.Impossible]: {
    bombOdds: 2,
    salvoOdds: 1,
    landingOdds: 3,
    airliftOdds: 7,
    blockadeOdds: 4,
    careful: true,
    supportOdds: 1,
    escorts: 4,
    landingShare: 0.25,
    airShare: 0.12,
    preyTroops: 1,
    assaultPlanes: 4,
    strikersOnPerson: 6,
  },
};

/** Land a landing may bring, for what a price on that head is worth. */
const BEACH_PRIZE = 0.1;
/** Border tiles looked at when searching an enemy's coast or land. */
const COAST_SAMPLES = 160;
/** A coast with this many hostile ships close by is left alone. */
const GUARDED_COAST = 4;
/** Troops around a landing spot beyond this share of those it sends call it off. */
const MOST_DEFENDERS = 0.7;
/**
 * Longest crossing its landing boats are sent on (tiles, one a tick): on a
 * longer one, a warship that was nowhere near when they left sinks them.
 */
const LONGEST_CROSSING = 600;
/** What a hostile warship may sail toward the boats before it fires (tiles). */
const SHIP_MARGIN = 20;
/** The carrier closes in on such a ship to this far: well within its planes' reach. */
const BLOCKER_REACH = 120;
/** The boats' way is looked at every so many tiles. */
const CROSSING_STEP = 20;
/** Shore tiles of its own a landing is measured from. */
const HOME_SAMPLES = 32;
/** 1 in N landings that a nation worn out by its wars still tries: it has the ship for it. */
const TIRED_LANDING_ODDS = 3;
/** Buildings a careless nation looks at before it gives up. */
const CARELESS_LOOKS = 5;
/** Incoming attacks beyond this share of its army keep it at home. */
const BUSY_AT_HOME = 0.35;
/** A submarine waits this far from the coast it is to strike (tiles). */
const SUBMARINE_STATION = 70;
/** Hostile warships this close to a spot would soon hear a submarine there. */
const WARY_RANGE = 60;
/** How far off a port its ships lie to close it (tiles), up a narrow river at the quay: the first clear of its guns. */
const BLOCKADE_STANDOFF = [30, 45, 60, 0];
/** Room they keep from the water those guns cover (tiles). */
const GUNS_CLEARANCE = 10;
/** Its submarines go on striking this long (ticks) into a war whose fighting has paused. */
const SUBMARINE_WAR_TICKS = 3000;
/** A salvo is paid out of its savings too once it has this many times its price. */
const SALVO_SPARE = 3n;
/** Buildings a bomb or a missile is best spent on. */
const PRIME_TARGETS: ReadonlySet<UnitType> = new Set([
  UnitType.MissileSilo,
  UnitType.SAMLauncher,
  UnitType.Airport,
  UnitType.Port,
  UnitType.CoastalBattery,
  UnitType.MilitaryBridge,
]);

/** A landing its boats could make. */
interface Crossing {
  coast: TileRef;
  /** Their way there. */
  route: TileRef[];
  /** The first hostile warship that would sink them on it. */
  blocker: Unit | null;
}

export class NationStrikeBehavior {
  /** Whom planes, missiles or boats of ours are on their way to, now. */
  struck: Player | null = null;

  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
    private savings: NationSavings | null,
    /** Whether it may start (or keep up) a war on someone. */
    private mayAttack: (other: Player) => boolean,
    /** Opens the way for its boats, when it can. */
    private emp: NationEmp | null = null,
  ) {}

  /** Called on the nation's attack ticks. */
  act(): void {
    this.buy();
    const t = STRIKE_TUNING[this.game.config().gameConfig().difficulty];
    const player = this.player;
    if (player.landing?.phase === "boats") {
      this.emp?.openBeach(player.landing.tile);
      this.aimAt(player.landing.tile);
    }
    const airBase =
      player.unitCount(UnitType.Airport) > 0 ||
      player.unitCount(UnitType.AircraftCarrier) > 0;
    if (airBase && this.random.chance(t.airliftOdds)) this.airlift(t);
    if (player.unitCount(UnitType.Bomber) > 0 && this.random.chance(t.bombOdds))
      this.bomb(t);
    if (
      player.unitCount(UnitType.Submarine) > 0 &&
      this.random.chance(t.salvoOdds)
    )
      this.salvo(t);
    if (
      player.unitCount(UnitType.AircraftCarrier) > 0 &&
      this.random.chance(t.landingOdds)
    )
      this.land(t);
    if (
      player.unitCount(UnitType.Warship) >= BLOCKADE_SHIPS &&
      this.random.chance(t.blockadeOdds)
    )
      this.blockade();
  }

  private aimAt(tile: TileRef): void {
    const owner = this.game.owner(tile);
    if (owner.isPlayer()) this.struck = owner as Player;
  }

  // ---- Buying -----------------------------------------------------------

  /** Buys what it saved up for, or what it can pay for twice over. */
  private buy(): void {
    const goal = this.savings?.goal() ?? null;
    if (goal !== null && this.savings!.waitsFor(goal)) return;
    for (const type of FLEET_UNITS) {
      if (type !== goal && !this.random.chance(10)) continue;
      const cost = this.game.unitInfo(type).cost(this.game, this.player);
      const budget = this.savings?.budget(type) ?? this.player.gold();
      if (budget < (type === goal ? cost : cost * 2n)) continue;
      if (!wants(this.game, this.player, type)) continue;
      if (this.order(type)) this.savings?.spend(type);
      return;
    }
  }

  private order(type: FleetUnit): boolean {
    const tile =
      type === UnitType.Bomber ? this.airBaseTile() : this.anchorage(type);
    if (tile === null || this.player.canBuild(type, tile) === false) {
      return false;
    }
    this.game.addExecution(new ConstructionExecution(this.player, type, tile));
    return true;
  }

  private airBaseTile(): TileRef | null {
    const bases = this.airBases();
    return bases.length === 0 ? null : this.random.randElement(bases).tile();
  }

  private airBases(): Unit[] {
    return this.player
      .units(UnitType.Airport, UnitType.AircraftCarrier)
      .filter(isAirBase);
  }

  /** Water off one of its ports where `type` can be built. */
  private anchorage(type: FleetUnit): TileRef | null {
    const ports = this.player
      .units(UnitType.Port)
      .filter((p) => p.isActive() && !p.isUnderConstruction());
    if (ports.length === 0) return null;
    const port = this.random.randElement(ports);
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = this.game.x(port.tile()) + this.random.nextInt(-40, 40);
      const y = this.game.y(port.tile()) + this.random.nextInt(-40, 40);
      if (!this.game.isValidCoord(x, y)) continue;
      const tile = this.game.ref(x, y);
      if (!this.game.isWater(tile)) continue;
      if (this.player.canBuild(type, tile) !== false) return tile;
    }
    return null;
  }

  // ---- Who --------------------------------------------------------------

  /** Those it is at war with: who attacks it, whom it attacks, wars it remembers. */
  private enemies(): Player[] {
    const enemies = new Set<Player>();
    for (const a of this.player.incomingAttacks()) enemies.add(a.attacker());
    for (const a of this.player.outgoingAttacks()) {
      const target = a.target();
      if (target.isPlayer()) enemies.add(target);
    }
    const stance = nationStance(this.game, this.player);
    if (stance !== null) {
      for (const p of this.game.players()) {
        if (stance.atWarWith(p)) enemies.add(p);
      }
    }
    return [...enemies].filter(
      (p) => p.isAlive() && this.player.canAttackPlayer(p),
    );
  }

  /**
   * Those its submarines are at war with. An attack is over in seconds, less
   * than they take to get there, so a pause in the fighting doesn't call them
   * off: the war itself does, a minute after the last blow. It counts from its
   * start, or their own missiles would keep it going for ever.
   */
  private navalEnemies(): Player[] {
    const wars = this.game.wars();
    const now = this.game.ticks();
    const enemies = new Set(this.enemies());
    for (const p of this.game.players()) {
      const war = wars.between(this.player, p);
      if (war === null || now - war.since > SUBMARINE_WAR_TICKS) continue;
      if (this.player.canAttackPlayer(p)) enemies.add(p);
    }
    return [...enemies];
  }

  /** Too pressed at home to send troops away. */
  private busyAtHome(): boolean {
    let incoming = 0;
    for (const a of this.player.incomingAttacks()) incoming += a.troops();
    return incoming > this.player.troops() * BUSY_AT_HOME;
  }

  // ---- Bombers and submarines -------------------------------------------

  private bomb(t: StrikeTuning): void {
    // No oil under an embargo: they stay on the ground (BombRunExecution).
    if (isGrounded(this.game, this.player)) return;
    const bombers = this.player.units(UnitType.Bomber);
    const baseOf = (b: Unit) => b.targetUnit();
    const ready = bombers.filter(
      (b) =>
        !this.grounded(b.tile()) &&
        readyBombers(this.game, [b], b.targetUnit()?.tile() ?? b.tile(), baseOf)
          .length > 0,
    );
    // Around each of its bases: the first may have no enemy in reach.
    for (const from of new Set(ready.map((b) => b.tile()))) {
      const goal = this.bestTarget(
        t,
        from,
        BOMBER_RANGE,
        BOMB_SPREAD,
        (tile) =>
          canLandOn(this.game, this.player, tile) &&
          !this.grounded(tile) &&
          // One launcher stops one plane, then reloads.
          (!t.careful ||
            this.launchersOver(tile) <
              readyBombers(this.game, ready, tile, baseOf).length),
      );
      if (goal === null) continue;
      this.game.addExecution(new BombRunExecution(this.player, goal));
      this.aimAt(goal);
      return;
    }
  }

  private salvo(t: StrikeTuning): void {
    const subs = this.player.units(UnitType.Submarine);
    const enemies = this.navalEnemies();
    const price = this.game.config().salvoPrice(this.player);
    for (const sub of subs) {
      if (sub.isInCooldown()) continue;
      const goal = this.bestTarget(
        t,
        sub.tile(),
        SALVO_RANGE - 5,
        SALVO_SPREAD,
        (tile) => isCoastal(this.game, tile),
        enemies,
      );
      if (goal === null) continue;
      const count = readySubmarines(this.game, subs, goal).length;
      const gold = this.player.gold();
      // Rich enough, it dips into its savings: the submarine cost far more.
      // Not into the price of what it has just ordered: that would call it off.
      const saved = this.savings?.goal() ?? null;
      const ordered = saved !== null && this.savings?.waitsFor(saved) === true;
      const budget =
        gold >= price * SALVO_SPARE && !ordered
          ? gold
          : (this.savings?.budget(UnitType.CruiseMissile) ?? gold);
      const paid = price === 0n ? count : Number(budget / price);
      if (paid < 1) return;
      this.game.addExecution(
        new CoastalStrikeExecution(this.player, goal, Math.min(count, paid)),
      );
      this.aimAt(goal);
      return;
    }
    this.moveSubmarines(
      t,
      subs.filter((s) => !s.isInCooldown()),
      enemies,
    );
  }

  /** Out of reach of any enemy coast: sails to the nearest one at war with it. */
  private moveSubmarines(
    t: StrikeTuning,
    subs: Unit[],
    enemies: Player[],
  ): void {
    const sub = subs[0];
    if (sub === undefined) return;
    // They are after an enemy carrier (answerCarriers): one prey at a time.
    if (t.careful && this.huntsCarrier(sub)) return;
    const sea = this.game.getWaterComponent(sub.tile());
    if (sea === null) return;
    let best: TileRef | null = null;
    let goal: TileRef | null = null;
    let bestD = Infinity;
    for (const enemy of enemies) {
      for (const u of enemy.units(Structures.types)) {
        const d = this.game.euclideanDistSquared(u.tile(), sub.tile());
        if (d >= bestD || !isCoastal(this.game, u.tile())) continue;
        // Nothing to hit there for a while.
        if (isSheltered(this.game, u)) continue;
        const near = this.offshore(t, u.tile(), sea, sub.tile());
        if (near === null) continue;
        best = near;
        goal = u.tile();
        bestD = d;
      }
    }
    if (best === null || goal === null) return;
    // Already on its way there.
    const station = sub.warshipState().patrolTile;
    if (
      station !== undefined &&
      station !== sub.tile() &&
      this.game.euclideanDistSquared(station, goal) <= (SALVO_RANGE - 5) ** 2
    ) {
      return;
    }
    this.game.addExecution(
      new MoveWarshipExecution(
        this.player,
        subs.map((s) => s.id()),
        best,
      ),
    );
  }

  /** Whether its submarines have a carrier to sink: enough of them, or `sub` is on it already. */
  private huntsCarrier(sub: Unit): boolean {
    const prey = threateningCarrier(this.game, this.player);
    return (
      prey !== null &&
      (this.player.unitCount(UnitType.Submarine) >= CARRIER_HUNTERS ||
        this.game.euclideanDistSquared(sub.tile(), prey.tile()) <=
          SUB_ON_IT_RANGE ** 2)
    );
  }

  /**
   * Water of `sea` within a submarine's reach of `tile`, off the coast itself:
   * the nearest to `from`, away from the warships that hunt it if it is careful.
   */
  private offshore(
    t: StrikeTuning,
    tile: TileRef,
    sea: number,
    from: TileRef,
  ): TileRef | null {
    const x = this.game.x(tile);
    const y = this.game.y(tile);
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (const [dx, dy] of COMPASS) {
      const at = nearestWater(
        this.game,
        x + dx * SUBMARINE_STATION,
        y + dy * SUBMARINE_STATION,
        sea,
        6,
      );
      if (at === null) continue;
      const d = this.game.euclideanDistSquared(at, from);
      if (d >= bestD || (t.careful && this.hunted(at))) continue;
      best = at;
      bestD = d;
    }
    return best ?? nearestWater(this.game, x, y, sea, 30);
  }

  /** Whether a hostile warship would soon have a submarine there on its sonar. */
  private hunted(tile: TileRef): boolean {
    return this.game.anyUnitNearby(tile, WARY_RANGE, [UnitType.Warship], (w) =>
      areFoesAtSea(this.game, w.owner(), this.player),
    );
  }

  /**
   * The building of an enemy at war with it, within `range` of `from`, with
   * the most worth hitting around it. A careless nation takes the first it finds.
   */
  private bestTarget(
    t: StrikeTuning,
    from: TileRef,
    range: number,
    spread: number,
    ok: (tile: TileRef) => boolean,
    enemies = this.enemies(),
  ): TileRef | null {
    const buildings: Unit[] = [];
    for (const enemy of enemies) {
      if (this.struckEnough(t, enemy)) continue;
      for (const u of enemy.units(Structures.types)) {
        if (
          u.isActive() &&
          this.game.euclideanDistSquared(u.tile(), from) <= range * range &&
          !isSheltered(this.game, u)
        ) {
          buildings.push(u);
        }
      }
    }
    if (buildings.length === 0) return null;
    if (!t.careful) {
      for (let look = 0; look < CARELESS_LOOKS; look++) {
        const any = this.random.randElement(buildings).tile();
        if (ok(any)) return any;
      }
      return null;
    }
    let best: TileRef | null = null;
    let bestWorth = 0;
    for (const u of buildings) {
      let worth = 0;
      for (const v of buildings) {
        if (
          v.owner() === u.owner() &&
          this.game.euclideanDistSquared(u.tile(), v.tile()) <= spread * spread
        ) {
          worth += v.level() * (PRIME_TARGETS.has(v.type()) ? 2 : 1);
        }
      }
      if (worth > bestWorth && ok(u.tile())) {
        best = u.tile();
        bestWorth = worth;
      }
    }
    return best;
  }

  /** Loaded launchers that would fire at a plane sent to `tile`. */
  private launchersOver(tile: TileRef): number {
    const owner = this.game.owner(tile);
    if (!owner.isPlayer()) return 0;
    const now = this.game.ticks();
    let count = 0;
    for (const { unit, distSquared } of this.game.nearbyUnits(
      tile,
      this.game.config().maxSamRange(),
      UnitType.SAMLauncher,
    )) {
      const range = this.game.config().dynamicSamRange(unit, now);
      if (
        distSquared <= range * range &&
        !unit.isInCooldown() &&
        (unit.owner() === owner || unit.owner().isFriendly(owner))
      ) {
        count++;
      }
    }
    return count;
  }

  // ---- Planes full of troops ---------------------------------------------

  private airlift(t: StrikeTuning): void {
    if (this.game.config().isUnitDisabled(UnitType.TransportPlane)) return;
    if (isGrounded(this.game, this.player)) return;
    const bases = this.airBases();
    if (bases.length === 0) return;
    if (t.supportOdds === 1 && this.reinforceBridgehead(bases)) return;
    if (this.busyAtHome()) return;
    const goal = this.dropSpot(t, this.random.randElement(bases).tile());
    if (goal === null || this.grounded(goal)) return;
    const used = assaultBases(this.game, bases, goal).filter(
      (b) => !this.grounded(b.tile()),
    );
    if (used.length === 0) return;
    const room = used
      .slice(0, t.assaultPlanes)
      .reduce((sum, b) => sum + airliftCapacity(b), 0);
    const troops = Math.min(
      room,
      Math.floor(this.player.troops() * t.airShare),
    );
    if (troops < 1000) return;
    const target = this.game.owner(goal) as Player;
    nationStance(this.game, this.player)?.noteWar(target, troops, 0);
    const support = this.supportFor(t, goal);
    this.game.addExecution(
      used.length > 1
        ? new AirAssaultExecution(
            this.player,
            goal,
            troops,
            support,
            t.assaultPlanes,
          )
        : new AirliftExecution(this.player, goal, troops),
    );
    this.struck = target;
  }

  /** Fresh troops for a drop zone that still stands. */
  private reinforceBridgehead(bases: Unit[]): boolean {
    for (const { tile } of this.player.bridgeheads) {
      if (this.game.owner(tile) !== this.player || this.grounded(tile)) {
        continue;
      }
      if (assaultBases(this.game, bases, tile).length === 0) continue;
      const troops = Math.floor(this.player.troops() * 0.05);
      if (troops < 1000) return false;
      this.game.addExecution(new AirliftExecution(this.player, tile, troops));
      return true;
    }
    return false;
  }

  /** Volcanic ash keeps planes on the ground. */
  private grounded(tile: TileRef): boolean {
    return worldEventFlagAt(
      this.game,
      worldEvents(this.game),
      tile,
      this.game.ticks(),
      "groundsAir",
    );
  }

  /**
   * Where to drop troops: a building of a weaker enemy within reach of
   * `base`, the least defended of a few, else any land of one.
   */
  private dropSpot(t: StrikeTuning, base: TileRef): TileRef | null {
    if (t.careful) {
      const spot = this.dropOnBuilding(t, base);
      if (spot !== null) return spot;
    }
    const r = AIRLIFT_RANGE - 10;
    const known = new Map<Player, boolean>();
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = this.game.x(base) + this.random.nextInt(-r, r);
      const y = this.game.y(base) + this.random.nextInt(-r, r);
      if (!this.game.isValidCoord(x, y)) continue;
      const tile = this.game.ref(x, y);
      if (!this.game.isLand(tile) || this.game.isImpassable(tile)) continue;
      const owner = this.game.owner(tile);
      if (!owner.isPlayer() || owner === this.player) continue;
      let prey = known.get(owner);
      if (prey === undefined) {
        prey = this.isPrey(t, owner);
        known.set(owner, prey);
      }
      if (!prey || !canLandOn(this.game, this.player, tile)) continue;
      if (t.careful && !this.isSoft(t, owner, tile)) continue;
      return tile;
    }
    return null;
  }

  private dropOnBuilding(t: StrikeTuning, base: TileRef): TileRef | null {
    const range2 = (AIRLIFT_RANGE - 10) ** 2;
    const spots: Unit[] = [];
    for (const { unit } of this.game.nearbyUnits(
      base,
      AIRLIFT_RANGE - 10,
      Structures.types,
    )) {
      if (
        unit.owner() !== this.player &&
        this.game.euclideanDistSquared(unit.tile(), base) <= range2
      ) {
        spots.push(unit);
      }
    }
    if (spots.length === 0) return null;
    const known = new Map<Player, boolean>();
    for (let look = 0; look < 10; look++) {
      const unit = this.random.randElement(spots);
      const owner = unit.owner();
      let prey = known.get(owner);
      if (prey === undefined) {
        prey = this.isPrey(t, owner);
        known.set(owner, prey);
      }
      if (
        prey &&
        canLandOn(this.game, this.player, unit.tile()) &&
        this.isSoft(t, owner, unit.tile())
      ) {
        return unit.tile();
      }
    }
    return null;
  }

  /** No launcher over it, and few soldiers around. */
  private isSoft(t: StrikeTuning, owner: Player, tile: TileRef): boolean {
    if (this.launchersOver(tile) > 0) return false;
    const mass = armyField(this.game)?.restNear(owner, tile, LOCAL_RADIUS) ?? 0;
    return mass < this.player.troops() * t.airShare * MOST_DEFENDERS;
  }

  /** Whether it may, and dares to, throw troops at `other`. */
  private isPrey(t: StrikeTuning, other: Player): boolean {
    return (
      this.player.canAttackPlayer(other) &&
      !this.player.isPeacefulWith(other) &&
      other.troops() <= this.player.troops() * t.preyTroops &&
      this.mayAttack(other) &&
      !this.struckEnough(t, other)
    );
  }

  /**
   * On their own, a person can't answer a dozen planes, landings and salvos
   * that all come in the same minute: past a few nations, the next one waits.
   */
  private struckEnough(t: StrikeTuning, target: Player): boolean {
    if (
      target.type() !== PlayerType.Human ||
      this.game.config().gameConfig().gameMode === GameMode.Team
    ) {
      return false;
    }
    const aimsAtThem = (tile: TileRef | undefined) =>
      tile !== undefined && this.game.owner(tile) === target;
    let strikers = 0;
    for (const other of this.game.players()) {
      if (other === this.player || other === target) continue;
      // What it had under way is on its way home.
      if (this.game.wars().atPeace(other, target)) continue;
      if (
        aimsAtThem(other.landing?.tile) ||
        other
          .units(
            UnitType.Bomber,
            UnitType.CruiseMissile,
            UnitType.TransportPlane,
          )
          .some((u) => aimsAtThem(u.targetTile()))
      ) {
        strikers++;
      }
    }
    return strikers >= t.strikersOnPerson;
  }

  private supportFor(t: StrikeTuning, goal: TileRef): StrikeSupport {
    if (t.supportOdds === 0 || !this.random.chance(t.supportOdds)) {
      return { salvo: false, bombers: false };
    }
    const price = this.game.config().salvoPrice(this.player);
    const budget =
      this.savings?.budget(UnitType.CruiseMissile) ?? this.player.gold();
    return {
      salvo:
        budget >= price &&
        isCoastal(this.game, goal) &&
        readySubmarines(this.game, this.player.units(UnitType.Submarine), goal)
          .length > 0,
      bombers:
        !isGrounded(this.game, this.player) &&
        readyBombers(this.game, this.player.units(UnitType.Bomber), goal, (b) =>
          b.targetUnit(),
        ).length > 0,
    };
  }

  // ---- Carriers -----------------------------------------------------------

  /** A landing somewhere the sea and its carrier lead to. */
  private land(t: StrikeTuning): void {
    if (this.player.landing !== null || this.busyAtHome()) return;
    if (isGrounded(this.game, this.player)) return;
    if (this.game.config().isUnitDisabled(UnitType.TransportShip)) return;
    const stance = nationStance(this.game, this.player);
    if (stance?.tired() && !this.random.chance(TIRED_LANDING_ODDS)) return;
    const carrier = this.player
      .units(UnitType.AircraftCarrier)
      .find(isCarrierInService);
    if (carrier === undefined) return;
    const sea = this.game.getWaterComponent(carrier.tile());
    if (sea === null) return;
    const troops = Math.floor(this.player.troops() * t.landingShare);
    if (troops < 3000) return;
    const plan = this.beach(t, carrier, sea, troops);
    if (plan === null) return;
    const goal = plan.coast;
    if (t.careful) {
      // Its planes first: they sink what bars the way, then the boats leave.
      const post = this.outpost(carrier, plan);
      if (post !== null) this.sendAhead(carrier, post);
      if (post !== null && plan.blocker === null) return;
    }
    if (plan.blocker !== null) return this.sinks(carrier, plan.blocker);
    stance?.noteWar(this.game.owner(goal) as Player, troops, 0);
    this.game.addExecution(
      new LandingExecution(
        this.player,
        goal,
        troops,
        this.supportFor(t, goal),
        t.escorts,
      ),
    );
  }

  /**
   * Where the carrier is needed before the boats can leave: within reach of
   * the ship that would sink them, else off the coast. Null once it is there.
   */
  private outpost(carrier: Unit, plan: Crossing): TileRef | null {
    const { coast, route, blocker } = plan;
    const at = blocker?.tile() ?? coast;
    const near = (tile: TileRef, reach: number) =>
      this.game.euclideanDistSquared(tile, at) <= reach * reach;
    if (blocker === null && near(carrier.tile(), CARRIER_AIR_ZONE)) return null;
    const reaches =
      blocker === null
        ? [LANDING_CARRIER_DISTANCE]
        : [BLOCKER_REACH, this.shipReach()];
    for (const reach of reaches) {
      const post = route.find((t) => this.game.isWater(t) && near(t, reach));
      if (post !== undefined) return post;
    }
    return null;
  }

  /** War with the country of the ship in the way: its fighters go at it. */
  private sinks(carrier: Unit, blocker: Unit): void {
    const d = this.game.euclideanDistSquared(carrier.tile(), blocker.tile());
    if (d > CARRIER_AIR_ZONE * CARRIER_AIR_ZONE) return;
    const now = this.game.ticks();
    this.game.wars().hostile(this.player, blocker.owner(), now);
  }

  /** How far from the boats a hostile warship is a danger to them. */
  private shipReach(): number {
    return this.game.config().warshipTargettingRange() + SHIP_MARGIN;
  }

  /** The carrier takes station at `post`, unless it is about there. */
  private sendAhead(carrier: Unit, post: TileRef): void {
    const station = carrier.warshipState().patrolTile ?? carrier.tile();
    if (this.game.euclideanDistSquared(station, post) <= 40 * 40) return;
    this.game.addExecution(
      new MoveWarshipExecution(this.player, [carrier.id()], post),
    );
  }

  /**
   * The coast most worth landing on: much land, few troops, not too far; the
   * first of the best that its boats reach, else one that a ship bars.
   */
  private beach(
    t: StrikeTuning,
    carrier: Unit,
    sea: number,
    troops: number,
  ): Crossing | null {
    const stance = nationStance(this.game, this.player);
    const width = this.game.width();
    const shores = this.coastOf(this.player, sea);
    const stride = Math.max(1, Math.floor(shores.length / HOME_SAMPLES));
    const home = shores.filter((_, i) => i % stride === 0);
    const scored: { target: Player; coast: TileRef; score: number }[] = [];
    for (const target of this.game.players()) {
      if (target === this.player || !this.isPrey(t, target)) {
        continue;
      }
      const coast = this.nearestCoast(target, sea, home);
      if (coast === null) continue;
      // By land it needs no fleet. Asked last: it walks our whole border.
      if (this.player.sharesBorderWith(target)) continue;
      const far = Math.sqrt(
        this.game.euclideanDistSquared(coast, carrier.tile()),
      );
      let score =
        target.numTilesOwned() /
        Math.max(1, target.troops()) /
        (1 + (4 * far) / width);
      if (stance !== null) {
        score *=
          1 +
          Math.min(2, stance.grudge(target)) +
          Math.min(2, stance.fear(target)) +
          bountyLure(
            this.game,
            this.player,
            target,
            target.numTilesOwned() * BEACH_PRIZE,
          );
      }
      if (target.type() === PlayerType.Bot) score *= 0.5;
      if (!t.careful) score *= this.random.nextFloat(0.2, 1.8);
      scored.push({ target, coast, score });
    }
    scored.sort((a, b) => b.score - a.score);
    let barred: Crossing | null = null;
    // A careless nation has one idea at a time.
    for (const { target, coast } of scored.slice(0, t.careful ? 3 : 1)) {
      const spot = t.careful
        ? this.weakSpot(target, sea, coast, troops)
        : coast;
      if (spot === null) continue;
      const crossing = this.crossing(spot);
      if (crossing === null) continue;
      if (crossing.blocker === null) return crossing;
      if (this.hostileShips(crossing.blocker.tile()) < GUARDED_COAST) {
        barred ??= crossing;
      }
    }
    return barred;
  }

  /** The way of its boats to `coast`, and the first ship that would sink them; null when too long. */
  private crossing(coast: TileRef): Crossing | null {
    const from = bestShoreDeploymentSource(this.game, this.player, coast);
    if (from === null) return null;
    const route = new WaterPathFinder(this.game).findPath(from, coast);
    if (route === null || route.length > LONGEST_CROSSING) return null;
    for (let i = 0; i < route.length; i += CROSSING_STEP) {
      for (const { unit } of this.game.nearbyUnits(
        route[i],
        this.shipReach(),
        UnitType.Warship,
      )) {
        if (
          unit.isActive() &&
          unit.warshipState().state !== "docked" &&
          unit.owner().canAttackPlayer(this.player, true)
        ) {
          return { coast, route, blocker: unit };
        }
      }
    }
    return { coast, route, blocker: null };
  }

  /** Shore tiles of `target` on that sea, spread along its border. */
  private coastOf(target: Player, sea: number): TileRef[] {
    const border = target.borderTiles();
    const stride = Math.max(1, Math.floor(border.size / COAST_SAMPLES));
    const coast: TileRef[] = [];
    let i = 0;
    for (const tile of border) {
      if (i++ % stride !== 0) continue;
      if (
        this.game.isOceanShore(tile) &&
        this.game.hasWaterComponent(tile, sea) &&
        !isBadCrossing(this.game, [tile])
      ) {
        coast.push(tile);
      }
    }
    return coast;
  }

  /** Its shore nearest to ours, where the boats leave from; null out of their reach. */
  private nearestCoast(
    target: Player,
    sea: number,
    home: TileRef[],
  ): TileRef | null {
    let best: TileRef | null = null;
    let bestD = LONGEST_CROSSING * LONGEST_CROSSING;
    for (const tile of this.coastOf(target, sea)) {
      for (const from of home) {
        const d = this.game.euclideanDistSquared(tile, from);
        if (d < bestD) {
          best = tile;
          bestD = d;
        }
      }
    }
    return best;
  }

  /** Near `coast`, where the fewest soldiers and ships wait. */
  private weakSpot(
    target: Player,
    sea: number,
    coast: TileRef,
    troops: number,
  ): TileRef | null {
    const field = armyField(this.game);
    const near = this.coastOf(target, sea)
      .map((tile) => ({
        tile,
        d: this.game.euclideanDistSquared(tile, coast),
      }))
      .sort((a, b) => a.d - b.d || a.tile - b.tile)
      .slice(0, 24);
    let best: TileRef | null = null;
    let bestMass = troops * MOST_DEFENDERS;
    for (const { tile } of near.filter((_, i) => i % 3 === 0)) {
      const mass = field?.restNear(target, tile, LOCAL_RADIUS) ?? 0;
      if (mass >= bestMass || this.hostileShips(tile) >= GUARDED_COAST) {
        continue;
      }
      best = tile;
      bestMass = mass;
    }
    return best;
  }

  private hostileShips(tile: TileRef): number {
    return this.game
      .nearbyUnits(tile, 100, [UnitType.Warship, UnitType.AircraftCarrier])
      .filter(({ unit }) => unit.owner().canAttackPlayer(this.player, true))
      .length;
  }

  // ---- Blockade -------------------------------------------------------------

  /** Sends its idle warships off a port of an enemy at war with it. */
  private blockade(): void {
    const idle = this.player.units(UnitType.Warship).filter((w) => {
      const state = w.warshipState();
      return (
        w.isActive() &&
        state.state === "patrolling" &&
        w.health() * 4 >= w.maxHealth() * 3
      );
    });
    if (idle.length < BLOCKADE_SHIPS) return;
    let best: { port: Unit; ships: Unit[]; sea: number } | null = null;
    let bestD = Infinity;
    for (const enemy of this.enemies()) {
      for (const port of enemy.units(UnitType.Port)) {
        const ships = idle.filter((w) => {
          const sea = this.game.getWaterComponent(w.tile());
          return sea !== null && this.game.hasWaterComponent(port.tile(), sea);
        });
        const guards = this.hostileShips(port.tile());
        const needed = Math.max(BLOCKADE_SHIPS, guards + 1);
        if (ships.length < needed) continue;
        const d = this.game.euclideanDistSquared(ships[0].tile(), port.tile());
        if (d >= bestD) continue;
        best = {
          port,
          ships: ships.slice(0, needed + 1),
          sea: this.game.getWaterComponent(ships[0].tile())!,
        };
        bestD = d;
      }
    }
    if (best === null) return;
    const { port, ships, sea } = best;
    const at = this.blockadeStation(port.tile(), sea, ships[0].tile());
    if (at === null) return;
    // They hold it already.
    const there = ships.filter((w) => {
      const station = w.warshipState().patrolTile;
      return (
        station !== undefined &&
        this.game.euclideanDistSquared(station, at) <= 40 * 40
      );
    });
    if (there.length >= BLOCKADE_SHIPS) return;
    this.game.addExecution(
      new MoveWarshipExecution(
        this.player,
        ships.map((w) => w.id()),
        at,
      ),
    );
  }

  /**
   * Water off `port` to close it from, clear of the guns of its coast: a
   * blockade works from BLOCKADE_RANGE away, so nothing calls for lying under
   * them. As close as can be, on the side of `from`.
   */
  private blockadeStation(
    port: TileRef,
    sea: number,
    from: TileRef,
  ): TileRef | null {
    const x = this.game.x(port);
    const y = this.game.y(port);
    for (const off of BLOCKADE_STANDOFF) {
      let best: TileRef | null = null;
      let bestD = Infinity;
      for (const [dx, dy] of COMPASS) {
        const at = nearestWater(this.game, x + dx * off, y + dy * off, sea, 6);
        if (at === null) continue;
        const d = this.game.euclideanDistSquared(at, from);
        if (
          d < bestD &&
          !underCoastalGuns(this.game, this.player, at, GUNS_CLEARANCE)
        ) {
          best = at;
          bestD = d;
        }
      }
      if (best !== null) return best;
    }
    return null;
  }
}

const COMPASS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7, 0.7],
  [-0.7, -0.7],
  [0.7, -0.7],
  [-0.7, 0.7],
] as const;
