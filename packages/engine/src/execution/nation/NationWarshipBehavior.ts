import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  AllPlayers,
  Difficulty,
  Gold,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { CARRIER_AIR_ZONE } from "@sovnation/engine-lib/game/Balance";
import {
  BLOCKADE_RANGE,
  BLOCKADE_SHIPS,
} from "@sovnation/engine-lib/game/Blockade";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  readVersioned,
  snapshotType,
  Versioned,
  zRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { assertNever } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import { underCoastalGuns } from "../../game/CoastalToll";
import { Game, Player, Unit } from "../../game/Game";
import type {
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { ConstructionExecution } from "../ConstructionExecution";
import { MoveWarshipExecution } from "../MoveWarshipExecution";
import { portBlockader } from "../PortBlockade";
import { areFoesAtSea, engages } from "../utils/NavalCombat";
import { nearestWater } from "../utils/NavalFormation";
import {
  EMOJI_WARSHIP_RETALIATION,
  NationEmojiBehavior,
} from "./NationEmojiBehavior";
import { incomePerMinute, type NukeFund } from "./NationUtils";

/**
 * Warships it takes to sink a carrier: 5 lose every time, 10 win two times
 * in three and 15 always (measured over scripted fights).
 */
export const CARRIER_PACK = 10;
/** Submarines it takes: one never does it, two always do. */
export const CARRIER_HUNTERS = 2;
/** Most warships a nation builds up to for its pack. */
const MAX_PACK_FLEET = 13;
/**
 * A pack strikes once its ships stand within this band of distances from
 * the carrier, so that they reach it together rather than one by one.
 */
const PACK_BAND = 40;
/** A submarine of ours this close to the carrier is already after it. */
export const SUB_ON_IT_RANGE = 90;
/** 1 in N decisions it orders its first warship, once it has the port and the gold. */
const FIRST_SHIP_ODDS = 50;
/** The same for each of the others of its fleet. */
const NEXT_SHIP_ODDS = 6;
/** Warships a nation rich enough keeps, whatever else calls for more. */
const WANTED_FLEET: Record<Difficulty, number> = {
  [Difficulty.Easy]: 1,
  [Difficulty.Medium]: 2,
  [Difficulty.Hard]: 3,
  [Difficulty.Impossible]: 4,
};
/** Rich enough: the next ship costs this many minutes of its income at most. */
const FLEET_REACH_MINUTES = 0.6;
/** Warships in the world past which no fleet grows any more: each costs every computer. */
const WORLD_WARSHIPS = 55;
/** 1 in N decisions it goes for the fleet that closes one of its ports. Easy never does. */
const BREAK_BLOCKADE_ODDS: Record<Difficulty, number | null> = {
  [Difficulty.Easy]: null,
  [Difficulty.Medium]: 4,
  [Difficulty.Hard]: 2,
  [Difficulty.Impossible]: 1,
};
/** The first ship lies this far from a port at most, on either axis (tiles). */
const HOME_WATERS = 250;
/** Spots it looks at for a new warship before it leaves it for later. */
const STATION_TRIES = 5;
/** Lone warships pull back this far past an enemy carrier's air zone. */
const AIR_ZONE_MARGIN = 20;

export class NationWarshipBehavior {
  // Track our transport ships we currently own
  private trackedTransportShips: Set<Unit> = new Set();
  // Track our trade ships we currently own
  private trackedTradeShips: Set<Unit> = new Set();
  // Track incoming transport ships
  private trackedIncomingTransportShips: Set<Unit> = new Set();
  // Track incoming transport ships we have dealt with
  private dealtWithTransportShip: Set<Unit> = new Set();

  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
    private emojiBehavior: NationEmojiBehavior,
    private nukeFund: NukeFund | null = null,
  ) {}

  snapshot(w: SnapshotWriter): Versioned {
    // Sets are iterated in order and may hold dead units.
    const units = (set: Set<Unit>) => [...set].map((u) => w.unit(u));
    return w.versioned(NationWarshipBehaviorSnapshot, {
      trackedTransportShips: units(this.trackedTransportShips),
      trackedTradeShips: units(this.trackedTradeShips),
      trackedIncomingTransportShips: units(this.trackedIncomingTransportShips),
      dealtWithTransportShip: units(this.dealtWithTransportShip),
    });
  }

  /** Fills a prototype-only shell; only assigns (see README). */
  restoreSnapshot(
    raw: unknown,
    r: SnapshotReader,
    random: PseudoRandom,
    player: Player,
    emojiBehavior: NationEmojiBehavior,
    nukeFund: NukeFund | null,
  ): void {
    const s = readVersioned(NationWarshipBehaviorSnapshot, raw);
    const units = (refs: number[]) => new Set(refs.map((i) => r.unit(i)));
    this.random = random;
    this.game = r.game;
    this.player = player;
    this.emojiBehavior = emojiBehavior;
    this.nukeFund = nukeFund;
    this.trackedTransportShips = units(s.trackedTransportShips);
    this.trackedTradeShips = units(s.trackedTradeShips);
    this.trackedIncomingTransportShips = units(s.trackedIncomingTransportShips);
    this.dealtWithTransportShip = units(s.dealtWithTransportShip);
  }

  maybeSpawnWarship(): boolean {
    if (this.player === null) throw new Error("not initialized");
    if (this.game.config().isUnitDisabled(UnitType.Warship)) {
      return false;
    }
    const ports = this.player.units(UnitType.Port);
    const ships = this.player.units(UnitType.Warship);
    if (
      ports.length === 0 ||
      this.spareGold() <= this.cost(UnitType.Warship) ||
      (ships.length > 0 && !this.wantsMoreShips(ships.length))
    ) {
      return false;
    }
    const odds = ships.length === 0 ? FIRST_SHIP_ODDS : NEXT_SHIP_ODDS;
    if (!this.random.chance(odds)) return false;
    const { difficulty } = this.game.config().gameConfig();
    // Beside the ships it has: apart, they are sunk one by one.
    const station = this.homeStation(ships, ports);
    // The water around a port may be a lake it doesn't open on: look again.
    for (let attempt = 0; attempt < STATION_TRIES; attempt++) {
      const port = this.random.randElement(ports);
      const targetTile =
        station === null
          ? this.warshipSpawnTile(port.tile(), HOME_WATERS)
          : this.warshipSpawnTile(station, 30);
      if (
        targetTile === null ||
        this.player.canBuild(UnitType.Warship, targetTile) === false
      ) {
        continue;
      }
      // Its fleet would close a neighbour's port without a war: the ship that
      // makes it big enough stays away, and the first one, where the others
      // will gather, if there is other water.
      const closes =
        ships.length === 0
          ? WANTED_FLEET[difficulty] >= BLOCKADE_SHIPS &&
            attempt < STATION_TRIES - 1
          : ships.length >= BLOCKADE_SHIPS - 1;
      if (closes && this.isOffNeutralPort(targetTile)) continue;
      this.game.addExecution(
        new ConstructionExecution(this.player, UnitType.Warship, targetTile),
      );
      return true;
    }
    return false;
  }

  /** Whether enough of its ships on `tile` close a port of a country it isn't at war with. */
  private isOffNeutralPort(tile: TileRef): boolean {
    return this.game.anyUnitNearby(
      tile,
      BLOCKADE_RANGE,
      [UnitType.Port],
      (port) => {
        const owner = port.owner();
        return (
          owner !== this.player &&
          this.player.canAttackPlayer(owner, true) &&
          !this.game.wars().atWar(this.player, owner)
        );
      },
    );
  }

  /** Whether it keeps up a fleet bigger than the `count` ships it has: only the rich do. */
  private wantsMoreShips(count: number): boolean {
    const { difficulty } = this.game.config().gameConfig();
    return (
      count < WANTED_FLEET[difficulty] &&
      this.game.unitCount(UnitType.Warship) < WORLD_WARSHIPS &&
      Number(this.cost(UnitType.Warship)) <=
        incomePerMinute(this.game, this.player) * FLEET_REACH_MINUTES
    );
  }

  /** Where its fleet lies: the station of one of its ships in the waters of a port of its own. */
  private homeStation(ships: Unit[], ports: Unit[]): TileRef | null {
    for (const ship of ships) {
      const station = ship.warshipState().patrolTile;
      if (
        station !== undefined &&
        ports.some(
          (p) => this.game.manhattanDist(p.tile(), station) <= 2 * HOME_WATERS,
        )
      ) {
        return station;
      }
    }
    return null;
  }

  private warshipSpawnTile(portTile: TileRef, radius: number): TileRef | null {
    let shelled: TileRef | null = null;
    for (let attempts = 0; attempts < 50; attempts++) {
      const randX = this.random.nextInt(
        this.game.x(portTile) - radius,
        this.game.x(portTile) + radius,
      );
      const randY = this.random.nextInt(
        this.game.y(portTile) - radius,
        this.game.y(portTile) + radius,
      );
      if (!this.game.isValidCoord(randX, randY)) {
        continue;
      }
      const tile = this.game.ref(randX, randY);
      // Sanity check
      if (!this.game.isWater(tile)) {
        continue;
      }
      // Under the guns of a coast at war with us, only for want of better.
      if (underCoastalGuns(this.game, this.player, tile)) {
        shelled ??= tile;
        continue;
      }
      return tile;
    }
    return shelled;
  }

  trackShipsAndRetaliate(): void {
    this.trackTransportShipsAndRetaliate();
    this.trackTradeShipsAndRetaliate();
    this.trackIncomingTransportsAndRetaliate();
  }

  // Send out a warship if our transport ship got captured
  private trackTransportShipsAndRetaliate(): void {
    if (this.game.config().isUnitDisabled(UnitType.TransportShip)) {
      return;
    }
    // Add any currently owned transport ships to our tracking set
    this.player
      .units(UnitType.TransportShip)
      .forEach((u) => this.trackedTransportShips.add(u));

    // Iterate tracked transport ships; if it got destroyed by an enemy:
    // retaliate. Deleting the current entry while iterating a Set is safe.
    for (const ship of this.trackedTransportShips) {
      if (!ship.isActive()) {
        // Distinguish between arrival/retreat and enemy destruction
        if (ship.wasDestroyedByEnemy() && ship.destroyer() !== undefined) {
          this.maybeRetaliateWithWarship(
            ship.tile(),
            ship.destroyer()!,
            "transport",
          );
        }
        this.trackedTransportShips.delete(ship);
      }
    }
  }

  // Send out a warship if our trade ship got captured
  private trackTradeShipsAndRetaliate(): void {
    // Add any currently owned trade ships to our tracking map
    this.player
      .units(UnitType.TradeShip)
      .forEach((u) => this.trackedTradeShips.add(u));

    // Iterate tracked trade ships; if we no longer own it, it was captured:
    // retaliate. Deleting the current entry while iterating a Set is safe.
    for (const ship of this.trackedTradeShips) {
      if (!ship.isActive()) {
        this.trackedTradeShips.delete(ship);
        continue;
      }
      if (ship.owner().id() !== this.player.id()) {
        // Ship was ours and is now owned by someone else -> captured
        this.maybeRetaliateWithWarship(ship.tile(), ship.owner(), "trade");
        this.trackedTradeShips.delete(ship);
      }
    }
  }

  private trackIncomingTransportsAndRetaliate(): void {
    // Add any transports which are targeting us to our tracking map
    for (const p of this.game.units(UnitType.TransportShip)) {
      const target = p.targetTile();
      if (
        target &&
        p.isActive() &&
        !p.transportShipState().isRetreating &&
        this.game.ownerID(target) === this.player?.smallID() &&
        p.owner().smallID() !== this.player?.smallID()
      ) {
        this.trackedIncomingTransportShips.add(p);
      }
    }

    // Deleting the current entry while iterating a Set is safe.
    for (const transport of this.trackedIncomingTransportShips) {
      const target = transport.targetTile();
      if (
        !transport.isActive() ||
        target === undefined ||
        transport.transportShipState().isRetreating
      ) {
        this.trackedIncomingTransportShips.delete(transport);
        this.dealtWithTransportShip.delete(transport);
        continue;
      }
      // Transport has already been dealt with
      if (this.dealtWithTransportShip.has(transport)) {
        continue;
      }

      const distanceToTarget = this.game.manhattanDist(
        transport.tile(),
        target,
      );
      // Too close to deal with
      if (distanceToTarget < 20) {
        this.dealtWithTransportShip.add(transport);
        continue;
      }

      // Possible dock snipe counter? Too niche?
      if (!transport.owner().isAlliedWith(this.player)) {
        if (
          this.game.hasUnitNearby(
            target,
            90,
            UnitType.Warship,
            this.player.id(),
            true,
          ) ||
          this.player.units(UnitType.Warship).filter((p) => {
            const patrolTile = p.warshipState().patrolTile;
            return (
              patrolTile !== undefined &&
              this.game.manhattanDist(target, patrolTile) < 90
            );
          }).length > 0
        ) {
          this.dealtWithTransportShip.add(transport);
          continue;
        }
        const oceanTiles = this.warshipSpawnTile(target, 30);
        if (oceanTiles === null) continue;
        this.maybeRetaliateWithWarship(
          oceanTiles,
          transport.owner(),
          "invasion",
        );
        this.dealtWithTransportShip.add(transport);
        break;
      }
    }
  }

  private maybeRetaliateWithWarship(
    tile: TileRef,
    enemy: Player,
    reason: "trade" | "transport" | "invasion",
  ): void {
    // Don't retaliate against ourselves (e.g. own nuke destroyed own ship)
    if (enemy === this.player) {
      return;
    }

    // One of ours already patrols there (sent by any trigger): don't pile up more
    if (this.warshipsCovering(tile).length > 0) {
      return;
    }

    // A lone ship sent under an enemy carrier's fighters is sunk for nothing:
    // answerCarriers deals with those waters.
    if (this.hostileCarrierCovering(tile) !== null) {
      return;
    }

    // Don't send too many warships
    if (this.player.units(UnitType.Warship).length >= 10) {
      this.maybeMoveWarship(tile);
      return;
    }

    const { difficulty } = this.game.config().gameConfig();
    // Easy retaliates with 6% chance, Medium 15%, Hard 50%, Impossible 80%.
    if (
      (difficulty === Difficulty.Easy && this.random.nextInt(0, 100) < 6) ||
      (difficulty === Difficulty.Medium && this.random.nextInt(0, 100) < 15) ||
      (difficulty === Difficulty.Hard && this.random.nextInt(0, 100) < 50) ||
      (difficulty === Difficulty.Impossible && this.random.nextInt(0, 100) < 80)
    ) {
      const canBuild = this.player.canBuild(UnitType.Warship, tile);
      // Stopping an invasion may dip into the gold kept for nukes
      const affordable =
        reason === "invasion" ||
        this.spareGold() >= this.cost(UnitType.Warship);
      if (canBuild === false || !affordable) {
        this.maybeMoveWarship(tile);
        return;
      }
      this.game.addExecution(
        new ConstructionExecution(this.player, UnitType.Warship, tile),
      );
      this.emojiBehavior.maybeSendEmoji(enemy, EMOJI_WARSHIP_RETALIATION);
      this.player.updateRelation(enemy, reason === "trade" ? -7.5 : -15);
    }
  }

  // Send a squad at the fleet blocking our boats, all at once or not at all:
  // Hard as many ships as they have, Impossible one more. That is war with its country.
  clearSeaLane(blocker: Unit): void {
    if (this.game.config().isUnitDisabled(UnitType.Warship)) return;
    const { difficulty } = this.game.config().gameConfig();
    const target = blocker.tile();
    const enemy = blocker.owner();
    const fleet = this.hostileWarshipsNear(target, enemy);
    let wanted: number;
    switch (difficulty) {
      case Difficulty.Easy:
      case Difficulty.Medium:
        return;
      case Difficulty.Hard:
        wanted = fleet;
        break;
      case Difficulty.Impossible:
        wanted = fleet + 1;
        break;
      default:
        assertNever(difficulty);
    }
    this.sendSquad(target, wanted, this.spareGold());
    if (this.warshipsCovering(target).length > 0) {
      this.game.wars().hostile(this.player, enemy, this.game.ticks());
    }
  }

  /**
   * From Medium up: ships against the fleet that closes one of our ports, as
   * many as they have there (Impossible one more), sooner the better they
   * play. On Easy the port stays closed until something else drives them off.
   */
  breakBlockade(): void {
    if (this.game.config().isUnitDisabled(UnitType.Warship)) return;
    const { difficulty } = this.game.config().gameConfig();
    const odds = BREAK_BLOCKADE_ODDS[difficulty];
    if (odds === null) return;
    const ports = this.player.units(UnitType.Port);
    const closed = ports.filter((p) => portBlockader(this.game, p) !== null);
    if (closed.length === 0 || !this.random.chance(odds)) return;
    for (const port of closed) {
      const enemy = portBlockader(this.game, port);
      const nearest = this.game
        .nearbyUnits(port.tile(), BLOCKADE_RANGE, UnitType.Warship)
        .filter(({ unit }) => unit.owner() === enemy)
        .sort((a, b) => a.distSquared - b.distSquared)[0];
      // Under a carrier's fighters, answerCarriers decides.
      if (
        nearest === undefined ||
        this.hostileCarrierCovering(nearest.unit.tile()) !== null
      ) {
        continue;
      }
      const target = nearest.unit.tile();
      const more = difficulty === Difficulty.Impossible ? 1 : 0;
      this.sendSquad(
        target,
        this.hostileWarshipsNear(target) + more,
        // With half of its ports closed by an enemy, what it saves up for can
        // wait. A fleet that only lies there is no reason to give it up.
        closed.length * 2 >= ports.length &&
          enemy !== null &&
          this.game.wars().atWar(this.player, enemy)
          ? this.player.gold()
          : this.spareGold(),
      );
      return;
    }
  }

  /** `wanted` warships at `target`, ours there included, for `gold` at most, or none at all. */
  private sendSquad(target: TileRef, wanted: number, gold: Gold): void {
    const covering = this.warshipsCovering(target);
    const component = this.game.getWaterComponent(target);
    // Ships with enemies around their patrol tile are busy; pulling them away would thrash
    const spare = this.player
      .units(UnitType.Warship)
      .filter((w) => {
        const state = w.warshipState();
        return (
          !covering.includes(w) &&
          state.state === "patrolling" &&
          this.game.getWaterComponent(w.tile()) === component &&
          (state.patrolTile === undefined ||
            this.hostileWarshipsNear(state.patrolTile) === 0)
        );
      })
      .sort(
        (a, b) =>
          this.game.manhattanDist(a.tile(), target) -
          this.game.manhattanDist(b.tile(), target),
      );
    const recruits = spare.slice(0, Math.max(0, wanted - covering.length));
    const builds = wanted - covering.length - recruits.length;
    // Ships sent in one by one get sunk one by one
    if (builds > 0) {
      if (this.player.units(UnitType.Warship).length + builds > 10) return;
      // Each ship we own raises the price of the next
      let total = 0n;
      for (let i = 0; i < builds; i++) {
        total += this.cost(UnitType.Warship, i);
      }
      if (gold < total) return;
      if (this.player.canBuild(UnitType.Warship, target) === false) return;
    }
    for (const w of recruits) {
      w.updateWarshipState({ patrolTile: target });
    }
    for (let i = 0; i < builds; i++) {
      this.game.addExecution(
        new ConstructionExecution(this.player, UnitType.Warship, target),
      );
    }
  }

  /** The warships around `tile` that fight it, and those of `enemy`. */
  private hostileWarshipsNear(tile: TileRef, enemy?: Player): number {
    return this.game
      .nearbyUnits(
        tile,
        this.game.config().warshipTargettingRange(),
        UnitType.Warship,
      )
      .filter(
        ({ unit }) =>
          unit.owner() === enemy || engages(this.game, this.player, unit),
      ).length;
  }

  // Our warships on the same water whose patrol area includes `tile`
  private warshipsCovering(tile: TileRef): Unit[] {
    const component = this.game.getWaterComponent(tile);
    const patrolRange = this.game.config().warshipPatrolRange();
    return this.player.units(UnitType.Warship).filter((w) => {
      const patrolTile = w.warshipState().patrolTile;
      return (
        patrolTile !== undefined &&
        this.game.getWaterComponent(w.tile()) === component &&
        this.game.manhattanDist(patrolTile, tile) <= patrolRange
      );
    });
  }

  private maybeMoveWarship(tile: TileRef): void {
    // Make sure we are targeting water
    if (this.game.isWater(tile)) {
      const warship = this.player
        .units(UnitType.Warship)
        .filter((p) => {
          const patrolTile = p.warshipState().patrolTile;
          return (
            patrolTile !== undefined &&
            // Dont send ships which are already traveling
            this.game.manhattanDist(p.tile(), patrolTile) < 130
          );
        })
        .sort((a, b) => {
          // Sort by distance (closest first)
          const distA = this.game.manhattanDist(a.tile(), tile);
          const distB = this.game.manhattanDist(b.tile(), tile);
          return distA - distB;
        })[0];

      if (warship) {
        warship.updateWarshipState({ patrolTile: tile });
      }
    }
  }

  // Prevent warship infestations: if current player is one of the 3 richest and an enemy has too many warships, send a counter-warship.
  // What is a warship infestation? A player tries to dominate the entire ocean to block all trade and transport boats.
  counterWarshipInfestation(): void {
    if (!this.shouldCounterWarshipInfestation()) {
      return;
    }

    const isTeamGame = this.player.team() !== null;

    if (!this.isRichPlayer(isTeamGame)) {
      return;
    }

    const target = this.findWarshipInfestationCounterTarget(isTeamGame);
    if (target !== null) {
      this.buildCounterWarship(target);
    }
  }

  private shouldCounterWarshipInfestation(): boolean {
    if (this.game.config().isUnitDisabled(UnitType.Warship)) {
      return false;
    }

    // Only the smart nations can do this
    const { difficulty } = this.game.config().gameConfig();
    if (
      difficulty !== Difficulty.Hard &&
      difficulty !== Difficulty.Impossible
    ) {
      return false;
    }

    // Quit early if there aren't many warships in the game
    if (this.game.unitCount(UnitType.Warship) <= 10) {
      return false;
    }

    // Quit early if we can't afford a warship
    if (this.cost(UnitType.Warship) > this.spareGold()) {
      return false;
    }

    // Quit early if we don't have a port to send warships from
    if (this.player.units(UnitType.Port).length === 0) {
      return false;
    }

    // Don't send too many warships
    if (this.player.units(UnitType.Warship).length >= 10) {
      return false;
    }

    return true;
  }

  // Check if current player is one of the 3 richest (We don't want poor nations to use their precious gold on this)
  private isRichPlayer(isTeamGame: boolean): boolean {
    const players = this.game.players().filter((p) => {
      if (p.type() === PlayerType.Human) return false;
      return isTeamGame ? p.team() === this.player.team() : true;
    });
    const topThree = players
      .sort((a, b) => Number(b.gold() - a.gold()))
      .slice(0, 3);
    return topThree.some((p) => p.id() === this.player.id());
  }

  private findWarshipInfestationCounterTarget(
    isTeamGame: boolean,
  ): { player: Player; warship: Unit } | null {
    return isTeamGame
      ? this.findTeamGameWarshipTarget()
      : this.findFreeForAllWarshipTarget();
  }

  private findTeamGameWarshipTarget(): {
    player: Player;
    warship: Unit;
  } | null {
    const enemyTeamWarships = new Map<
      string,
      { count: number; team: string; players: Player[] }
    >();

    let ownFleet = 0;
    for (const p of this.game.players()) {
      // Skip friendly players (our team and allies), but count their warships
      if (this.player.isFriendly(p) || p.id() === this.player.id()) {
        ownFleet += p.units(UnitType.Warship).length;
        continue;
      }

      const team = p.team();
      if (team === null) continue;

      const teamKey = team.toString();
      const warshipCount = p.units(UnitType.Warship).length;

      if (!enemyTeamWarships.has(teamKey)) {
        enemyTeamWarships.set(teamKey, {
          count: 0,
          team: teamKey,
          players: [],
        });
      }
      const teamData = enemyTeamWarships.get(teamKey)!;
      teamData.count += warshipCount;
      teamData.players.push(p);
    }

    // Find team with more than 15 warships that outnumbers our team and allies
    for (const [, teamData] of enemyTeamWarships.entries()) {
      if (teamData.count > 15 && teamData.count > ownFleet) {
        // Find player in that team with most warships
        const playerWithMostWarships = teamData.players.reduce(
          (max, p) => {
            const count = p.units(UnitType.Warship).length;
            const maxCount = max ? max.units(UnitType.Warship).length : 0;
            return count > maxCount ? p : max;
          },
          null as Player | null,
        );

        if (playerWithMostWarships) {
          const warships = playerWithMostWarships.units(UnitType.Warship);
          if (warships.length > 3) {
            return {
              player: playerWithMostWarships,
              warship: this.random.randElement(warships),
            };
          }
        }
      }
    }

    return null;
  }

  private findFreeForAllWarshipTarget(): {
    player: Player;
    warship: Unit;
  } | null {
    const enemies = this.game
      .players()
      .filter(
        (p) =>
          !this.player.isPeacefulWith(p) &&
          areFoesAtSea(this.game, this.player, p),
      );

    for (const enemy of enemies) {
      const enemyWarships = enemy.units(UnitType.Warship);
      if (enemyWarships.length > 10) {
        return {
          player: enemy,
          warship: this.random.randElement(enemyWarships),
        };
      }
    }

    return null;
  }

  private buildCounterWarship(target: { player: Player; warship: Unit }): void {
    const canBuild = this.player.canBuild(
      UnitType.Warship,
      target.warship.tile(),
    );
    if (canBuild === false) {
      this.maybeMoveWarship(target.warship.tile());
      return;
    }

    this.game.addExecution(
      new ConstructionExecution(
        this.player,
        UnitType.Warship,
        target.warship.tile(),
      ),
    );
    this.emojiBehavior.sendEmoji(AllPlayers, EMOJI_WARSHIP_RETALIATION);
  }

  /**
   * An enemy carrier sinks warships one by one from beyond their guns. From
   * Medium up, nations answer one that rules their waters: two submarines
   * when they have or can afford them, else a pack big enough to sink it,
   * gathered out of reach before it strikes (Hard and Impossible build the
   * ships it lacks). Until then, and on Easy at any time, lone ships pull out
   * of its air zone instead of waiting there to be bombed.
   */
  answerCarriers(): void {
    const config = this.game.config();
    const { difficulty } = config.gameConfig();
    if (config.isUnitDisabled(UnitType.Warship)) return;
    const carrier = threateningCarrier(this.game, this.player);
    if (carrier === null) return;
    if (difficulty === Difficulty.Easy || this.submarinesOn(carrier)) {
      this.pullOutOfAirZone(carrier);
      return;
    }
    const pack = this.carrierPack(carrier);
    if (pack.length >= CARRIER_PACK) {
      this.strikeWithPack(carrier, pack);
      return;
    }
    this.pullOutOfAirZone(carrier);
    if (difficulty !== Difficulty.Medium) this.growPack(carrier);
  }

  /** One more warship for the pack, off the port farthest from the carrier. */
  private growPack(carrier: Unit): void {
    if (this.player.units(UnitType.Warship).length >= MAX_PACK_FLEET) return;
    if (this.spareGold() < this.cost(UnitType.Warship) * 2n) return;
    let port: Unit | null = null;
    let far = CARRIER_AIR_ZONE * CARRIER_AIR_ZONE;
    for (const p of this.player.units(UnitType.Port)) {
      const d = this.game.euclideanDistSquared(p.tile(), carrier.tile());
      if (d > far) {
        port = p;
        far = d;
      }
    }
    if (port === null) return;
    const tile = this.warshipSpawnTile(port.tile(), 30);
    if (
      tile === null ||
      this.game.getWaterComponent(tile) !==
        this.game.getWaterComponent(carrier.tile()) ||
      this.player.canBuild(UnitType.Warship, tile) === false
    ) {
      return;
    }
    this.game.addExecution(
      new ConstructionExecution(this.player, UnitType.Warship, tile),
    );
  }

  private hostileCarrierCovering(tile: TileRef): Unit | null {
    for (const { unit } of this.game.nearbyUnits(
      tile,
      CARRIER_AIR_ZONE,
      UnitType.AircraftCarrier,
    )) {
      if (isHostileCarrier(this.game, this.player, unit)) return unit;
    }
    return null;
  }

  /**
   * Whether enough of our submarines are after it: those near it, the others
   * on its sea, which set out now, and one more if we can afford it.
   */
  private submarinesOn(carrier: Unit): boolean {
    const range2 = SUB_ON_IT_RANGE * SUB_ON_IT_RANGE;
    const near = (tile: TileRef) =>
      this.game.euclideanDistSquared(tile, carrier.tile()) <= range2;
    const sea = this.game.getWaterComponent(carrier.tile());
    const subs = this.player
      .units(UnitType.Submarine)
      .filter(
        (sub) =>
          sub.isActive() && this.game.getWaterComponent(sub.tile()) === sea,
      );
    const waiting = subs.filter(
      (sub) =>
        !near(sub.tile()) && !near(sub.warshipState().patrolTile ?? sub.tile()),
    );
    const buys =
      subs.length < CARRIER_HUNTERS &&
      subs.length + 1 >= CARRIER_HUNTERS &&
      !this.game.config().isUnitDisabled(UnitType.Submarine) &&
      this.spareGold() >= this.cost(UnitType.Submarine) &&
      this.player.canBuild(UnitType.Submarine, carrier.tile()) !== false;
    if (subs.length + (buys ? 1 : 0) < CARRIER_HUNTERS) return false;
    if (waiting.length > 0) {
      this.game.addExecution(
        new MoveWarshipExecution(
          this.player,
          waiting.map((sub) => sub.id()),
          carrier.tile(),
        ),
      );
    }
    if (buys) {
      this.game.addExecution(
        new ConstructionExecution(
          this.player,
          UnitType.Submarine,
          carrier.tile(),
        ),
      );
    }
    return true;
  }

  /** Our seaworthy warships on the carrier's water, nearest first. */
  private carrierPack(carrier: Unit): Unit[] {
    const component = this.game.getWaterComponent(carrier.tile());
    return this.player
      .units(UnitType.Warship)
      .filter(
        (w) =>
          w.isActive() &&
          w.warshipState().state === "patrolling" &&
          w.health() * 2 >= w.maxHealth() &&
          this.game.getWaterComponent(w.tile()) === component,
      )
      .sort(
        (a, b) =>
          this.game.euclideanDistSquared(a.tile(), carrier.tile()) -
            this.game.euclideanDistSquared(b.tile(), carrier.tile()) ||
          a.id() - b.id(),
      )
      .slice(0, CARRIER_PACK + 1);
  }

  /**
   * Sends the pack at the carrier once its ships stand at about the same
   * distance from it; until then they gather around the rearmost one, out
   * of the air zone. Once in gun range, the ships fight on their own.
   */
  private strikeWithPack(carrier: Unit, pack: Unit[]): void {
    const range = this.game.config().warshipTargettingRange();
    const dists = pack.map((w) =>
      Math.sqrt(this.game.euclideanDistSquared(w.tile(), carrier.tile())),
    );
    const nearest = Math.min(...dists);
    const ids = pack.map((w) => w.id());
    // Already sent at it: follow it while out of range, then let them fight.
    const sent = pack.filter((w) => {
      const station = w.warshipState().patrolTile;
      return (
        station !== undefined &&
        this.game.euclideanDistSquared(station, carrier.tile()) <= range * range
      );
    }).length;
    if (sent >= CARRIER_PACK) {
      if (nearest > range) {
        this.game.addExecution(
          new MoveWarshipExecution(this.player, ids, carrier.tile()),
        );
      }
      return;
    }
    if (Math.max(...dists) - nearest <= PACK_BAND) {
      this.game.addExecution(
        new MoveWarshipExecution(this.player, ids, carrier.tile()),
      );
      return;
    }
    const rearmost = pack[dists.indexOf(Math.max(...dists))];
    if (
      this.game.euclideanDistSquared(rearmost.tile(), carrier.tile()) <=
      CARRIER_AIR_ZONE * CARRIER_AIR_ZONE
    ) {
      this.pullOutOfAirZone(carrier);
      return;
    }
    this.game.addExecution(
      new MoveWarshipExecution(this.player, ids, rearmost.tile()),
    );
  }

  /** Our warships under its fighters sail out of the air zone, straight away from it. */
  private pullOutOfAirZone(carrier: Unit): void {
    const zone = CARRIER_AIR_ZONE + AIR_ZONE_MARGIN;
    const component = this.game.getWaterComponent(carrier.tile());
    const cx = this.game.x(carrier.tile());
    const cy = this.game.y(carrier.tile());
    for (const w of this.player.units(UnitType.Warship)) {
      const state = w.warshipState();
      if (!w.isActive() || state.state !== "patrolling") continue;
      const station = state.patrolTile ?? w.tile();
      if (
        this.game.euclideanDistSquared(w.tile(), carrier.tile()) >
          CARRIER_AIR_ZONE * CARRIER_AIR_ZONE &&
        this.game.euclideanDistSquared(station, carrier.tile()) >
          CARRIER_AIR_ZONE * CARRIER_AIR_ZONE
      ) {
        continue;
      }
      let dx = this.game.x(w.tile()) - cx;
      let dy = this.game.y(w.tile()) - cy;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len === 0) {
        dx = 1;
        dy = 0;
      } else {
        dx /= len;
        dy /= len;
      }
      const away = nearestWater(
        this.game,
        cx + dx * zone,
        cy + dy * zone,
        component,
        30,
      );
      if (away === null) continue;
      w.updateWarshipState({ patrolTile: away });
      w.setTargetTile(undefined);
    }
  }

  /** Gold for warships that don't stop an invasion: not what's set aside for nukes at the runaway leader, and with atom bombs disabled, silo owners keep a hydrogen bomb's price. */
  private spareGold(): Gold {
    const config = this.game.config();
    let kept = this.nukeFund?.nukeFund() ?? 0n;
    if (
      config.isUnitDisabled(UnitType.AtomBomb) &&
      !config.isUnitDisabled(UnitType.HydrogenBomb) &&
      this.player.unitCount(UnitType.MissileSilo) > 0
    ) {
      const hydro = this.cost(UnitType.HydrogenBomb);
      if (hydro > kept) kept = hydro;
    }
    return this.player.gold() - kept;
  }

  private cost(type: UnitType, extraUnits: number = 0): Gold {
    return this.game.unitInfo(type).cost(this.game, this.player, extraUnits);
  }
}

/**
 * The nearest hostile carrier within a patrol's reach of its air zone
 * from `player`'s ships or ports: it rules their waters.
 */
export function threateningCarrier(game: Game, player: Player): Unit | null {
  const reach = CARRIER_AIR_ZONE + game.config().warshipPatrolRange();
  let best: Unit | null = null;
  let bestDist = Infinity;
  for (const carrier of game.units(UnitType.AircraftCarrier)) {
    if (!isHostileCarrier(game, player, carrier)) continue;
    for (const { unit, distSquared } of game.nearbyUnits(
      carrier.tile(),
      reach,
      [UnitType.Warship, UnitType.Port],
    )) {
      if (unit.owner() !== player || distSquared >= bestDist) continue;
      bestDist = distSquared;
      best = carrier;
    }
  }
  return best;
}

function isHostileCarrier(game: Game, player: Player, carrier: Unit): boolean {
  return carrier.isActive() && areFoesAtSea(game, carrier.owner(), player);
}

export const NationWarshipBehaviorSnapshot = snapshotType({
  name: "NationWarshipBehavior",
  version: 1,
  schema: z.object({
    trackedTransportShips: z.array(zRef()),
    trackedTradeShips: z.array(zRef()),
    trackedIncomingTransportShips: z.array(zRef()),
    dealtWithTransportShip: z.array(zRef()),
  }),
});
