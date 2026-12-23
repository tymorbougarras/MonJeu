import {
  CheatCrowd,
  CheatEdit,
  CheatOrder,
  CheatOrderSchema,
  CheatPact,
  CheatRefusal,
  CheatRules,
} from "@sovnation/engine-api/Cheats";
import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type BridgeBlock,
  GameType,
  PlayerID,
  PlayerInfo,
  PlayerType,
  Structures,
  TerraNullius,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { INFLUENCE_KINDS } from "@sovnation/engine-api/game/Influences";
import { GameID } from "@sovnation/engine-api/Schemas";
import { EMP_OFF_TICKS } from "@sovnation/engine-lib/game/EmpRules";
import {
  findsGround,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { simpleHash } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import type { Execution, Game, Player, Unit } from "../../game/Game";
import { endInfluence } from "../../game/influence/Influence";
import { answerPeace, offerPeace } from "../../game/Peace";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { nearestWater } from "../utils/NavalFormation";
import { WinCheckExecution } from "../WinCheckExecution";
import { WorldEventsExecution } from "../WorldEventsExecution";
import { CheatDirectorExecution } from "./CheatDirectorExecution";
import { giveBombers, isShip, launchFleet, seaSpot } from "./CheatFleet";
import { castInfluence } from "./CheatInfluence";
import {
  buildingAt,
  holdLand,
  isLandToTake,
  nationExecution,
  nearestTile,
  paint,
  setBridge,
  setDown,
  standsOnShore,
  wake,
} from "./CheatLand";
import { CheatStrikeExecution } from "./CheatStrikeExecution";

/** A click this far from what an order needs (a shore, water) still counts. */
const CLICK_REACH = 12;
/** Tiles between a building set down and those already there. */
const SPACING = 4;
/** Tiles between the buildings of one order for several. */
const ROW_SPACING = 16;
/** Why there is no bridge there, in the panel's words. */
const NO_BRIDGE: Readonly<Record<BridgeBlock, CheatRefusal>> = {
  no_bank: "no_crossing",
  too_wide: "no_crossing",
  own: "no_crossing",
  crowded: "taken",
  ally: "at_peace",
  peace: "at_peace",
  carrier: "no_way",
};
/** What a country brought back starts with. */
const REVIVE_RADIUS = 14;
const REVIVE_TROOPS = 500_000;
const REVIVE_GOLD = 2_000_000n;
/** Share of its army a country sends into a war forced on it. */
const WAR_SHARE = 0.35;
/** The health "hurt" leaves, and how long it stops a building. */
const HURT_HEALTH = 0.25;
const HURT_TICKS = 300;
/** What the influences of a crowd put on a head. */
const CROWD_BOUNTY = 1_000_000;

/**
 * SovNation: one order of the solo test panel (engine-api/Cheats.ts). Only a
 * solo game's human can give one; anywhere else it does nothing. The panel is
 * told what came of it (CheatUpdate).
 */
export class CheatOrderExecution implements Execution {
  private active = true;
  private mg: Game;

  constructor(
    private player: Player,
    private order: CheatOrder,
    private gameID: GameID,
  ) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    if (
      mg.config().gameConfig().gameType !== GameType.Singleplayer ||
      this.player.type() !== PlayerType.Human
    ) {
      this.active = false;
    }
  }

  // On a tick rather than in init(): some orders remove executions, which
  // the game can't do while it starts the new ones.
  tick(_ticks: number): void {
    this.active = false;
    const refusal = this.obey();
    this.mg.addUpdate({
      type: GameUpdateType.Cheat,
      order: this.order.do,
      refusal,
    });
  }

  private obey(): CheatRefusal | null {
    const mg = this.mg;
    const o = this.order;
    switch (o.do) {
      case "rules":
        this.setRules(o.rules, o.reset ?? false);
        return null;
      case "gold":
        return this.withPlayer(o.player, (p) => {
          const gold = BigInt(Math.floor(o.amount));
          p.setGold(o.exact ? gold : p.gold() + gold);
          return null;
        });
      case "troops":
        return this.withPlayer(o.player, (p) =>
          this.giveTroops(p, o.exact ? o.amount : p.troops() + o.amount),
        );
      case "place":
        return this.withPlayer(o.player, (p) =>
          this.place(p, o.unit, o.tile, o.level, o.count),
        );
      case "paint": {
        if (!mg.isValidRef(o.tile)) return "bad_tile";
        if (mg.inSpawnPhase()) return "spawning";
        if (o.player === null) {
          paint(mg, null, o.tile, o.radius, o.whole ?? false);
          return null;
        }
        return this.withPlayer(o.player, (p) => {
          const n = paint(mg, p, o.tile, o.radius, o.whole ?? false);
          if (n > 0) wake(mg, p, this.gameID);
          return n > 0 || mg.owner(o.tile) === p ? null : "needs_land";
        });
      }
      case "edit":
        return this.edit(o.unit, o.edit, o.player ?? null);
      case "attack":
        return this.withPlayer(o.player, (p) =>
          this.strike(p, o.attack, o.tile, o.share, o.count),
        );
      case "pact":
        return this.withPlayer(o.a, (a) =>
          this.withPlayer(o.b, (b) => this.pact(a, b, o.pact)),
        );
      case "difficulty":
        mg.applySingleplayerConfig(o.difficulty);
        return null;
      case "play_as":
        return this.withPlayer(o.player, (p) => this.playAs(p, o.leaves));
      case "revive":
        return this.withPlayer(o.player, (p) => this.revive(p, o.tile));
      case "end":
        return this.end(o.how);
      case "event":
        return this.event(o.kind, o.tile);
      case "crowd":
        return this.crowd(o.crowd, o.amount);
      case "influence":
        return this.withPlayer(o.player, (p) =>
          castInfluence(mg, p, o.kind, o.tile ?? null, o.gold ?? 0),
        );
      case "event_end":
        return this.worldEvents()?.stop(o.event, mg.ticks()) === true
          ? null
          : "no_target";
      case "influence_end":
        return this.endInfluence(o.influence);
    }
  }

  private withPlayer(
    id: PlayerID,
    act: (p: Player) => CheatRefusal | null,
  ): CheatRefusal | null {
    return this.mg.hasPlayer(id) ? act(this.mg.player(id)) : "no_player";
  }

  // ------------------------------------------------------------- switches

  private setRules(rules: CheatRules, reset: boolean): void {
    const mg = this.mg;
    const on = Object.values(rules).some(
      (v) => v !== undefined && v !== false && !isEmpty(v),
    );
    mg.config().setCheats(on ? rules : undefined);
    if (reset) mg.config().clearSoloCheats();
    // The season may be another.
    mg.wakeExecutions();
    if (on) CheatDirectorExecution.ensure(mg, this.gameID);
    // The rules a price, a cap or a build time comes from have changed.
    mg.queueViewResync();
  }

  /** Raises what a country may hold with what it is given. */
  private giveTroops(p: Player, troops: number): null {
    const config = this.mg.config();
    p.setTroops(troops);
    if (troops > config.maxTroops(p)) {
      config.raiseCheatCap(p, troops);
      CheatDirectorExecution.ensure(this.mg, this.gameID);
    }
    return null;
  }

  // -------------------------------------------------------------- the map

  private place(
    p: Player,
    unit: UnitType,
    tile: TileRef,
    level: number,
    count: number,
  ): CheatRefusal | null {
    const mg = this.mg;
    if (!mg.isValidRef(tile)) return "bad_tile";
    if (mg.inSpawnPhase()) return "spawning";
    if (isShip(unit)) {
      if (!p.isAlive()) return "dead";
      const water = mg.isWater(tile)
        ? tile
        : nearestWater(mg, mg.x(tile), mg.y(tile), null, CLICK_REACH);
      if (water === null) return "needs_water";
      launchFleet(mg, p, unit, water, count);
      return null;
    }
    if (unit === UnitType.Bomber) return this.placeBombers(p, tile, count);
    if (unit === UnitType.MilitaryBridge) return this.placeBridge(p, tile);
    if (!Structures.has(unit)) return "no_unit";
    const mine = this.sameBuilding(p, unit, tile);
    if (mine !== null) {
      mine.placeAtLevel(mine.level() + level);
      return null;
    }
    const spot = this.buildingSpot(unit, tile);
    if (typeof spot === "string") return spot;
    const host = mg.owner(spot);
    if (setDown(mg, p, unit, spot, level) === null) return "taken";
    holdLand(mg, p, spot);
    this.placeRow(p, unit, spot, host, level, count - 1);
    wake(mg, p, this.gameID);
    return null;
  }

  /** One at a time: each needs its own strait. */
  private placeBridge(p: Player, tile: TileRef): CheatRefusal | null {
    const why = setBridge(this.mg, p, tile);
    if (why === null) wake(this.mg, p, this.gameID);
    return why === null ? null : NO_BRIDGE[why];
  }

  /** A building of that kind clicked on: it grows instead. */
  private sameBuilding(p: Player, unit: UnitType, tile: TileRef): Unit | null {
    if (!this.mg.unitInfo(unit).upgradable) return null;
    return (
      this.mg
        .nearbyUnits(tile, SPACING - 1, [unit], undefined, true)
        .find(({ unit: u }) => u.owner() === p)?.unit ?? null
    );
  }

  /** Where the building goes: there, or beside what stands there. */
  private buildingSpot(unit: UnitType, tile: TileRef): TileRef | CheatRefusal {
    const mg = this.mg;
    const onShore = standsOnShore(unit);
    const good = (t: TileRef) =>
      isLandToTake(mg, t) && (!onShore || mg.isShore(t));
    const free = nearestTile(
      mg,
      tile,
      CLICK_REACH,
      (t) =>
        good(t) &&
        !mg.anyUnitNearby(
          t,
          SPACING - 1,
          Structures.types,
          () => true,
          undefined,
          true,
        ),
    );
    if (free !== null) return free;
    if (nearestTile(mg, tile, CLICK_REACH, good) !== null) return "taken";
    return onShore ? "needs_shore" : "needs_land";
  }

  /**
   * The others of an order for several, in rings around the first: on the
   * country's own land, and on that of whoever held the first one's.
   */
  private placeRow(
    p: Player,
    unit: UnitType,
    around: TileRef,
    host: Player | TerraNullius,
    level: number,
    left: number,
  ): void {
    const mg = this.mg;
    const onShore = standsOnShore(unit);
    for (let ring = 1; left > 0 && ring <= 12; ring++) {
      const r = ring * ROW_SPACING;
      for (let dy = -r; dy <= r && left > 0; dy += ROW_SPACING) {
        for (let dx = -r; dx <= r && left > 0; dx += ROW_SPACING) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = mg.x(around) + dx;
          const y = mg.y(around) + dy;
          if (!mg.isValidCoord(x, y)) continue;
          const spot = nearestTile(
            mg,
            mg.ref(x, y),
            onShore ? ROW_SPACING / 2 : 2,
            (t) =>
              isLandToTake(mg, t) &&
              (mg.owner(t) === p || mg.owner(t) === host) &&
              (!onShore || mg.isShore(t)) &&
              buildingAt(mg, t) === null,
          );
          if (spot === null) continue;
          if (setDown(mg, p, unit, spot, level) !== null) left--;
        }
      }
    }
  }

  private placeBombers(
    p: Player,
    tile: TileRef,
    count: number,
  ): CheatRefusal | null {
    const mg = this.mg;
    // A click beside one of its bases parks them there; anywhere else they
    // come with an airport of their own.
    const base = mg
      .nearbyUnits(tile, CLICK_REACH, [
        UnitType.Airport,
        UnitType.AircraftCarrier,
      ])
      .some(({ unit }) => unit.owner() === p);
    if (!base) {
      const spot = this.buildingSpot(UnitType.Airport, tile);
      if (typeof spot === "string") return spot;
      const level = Math.max(1, Math.ceil(count / 2));
      if (setDown(mg, p, UnitType.Airport, spot, level) === null) {
        return "taken";
      }
      holdLand(mg, p, spot);
      wake(mg, p, this.gameID);
    }
    giveBombers(mg, p, tile, count);
    return null;
  }

  private edit(
    id: number,
    edit: CheatEdit,
    to: PlayerID | null,
  ): CheatRefusal | null {
    const unit = this.mg.unit(id);
    if (unit === undefined || !unit.isActive()) return "no_unit";
    switch (edit) {
      case "level_up":
        if (!this.mg.unitInfo(unit.type()).upgradable) return "no_unit";
        unit.placeAtLevel(unit.level() + 1);
        return null;
      case "level_down":
        if (unit.level() > 1) unit.placeAtLevel(unit.level() - 1);
        else unit.delete(true);
        return null;
      case "heal":
        unit.setCondition(1, 0);
        return null;
      case "hurt":
        unit.setCondition(HURT_HEALTH, HURT_TICKS);
        return null;
      case "reload":
        while (unit.missileTimerQueue().length > 0) unit.reloadMissile();
        return null;
      case "switch_off":
      case "switch_on":
        // As an EMP missile does, or as if its half minute were over.
        if (!Structures.has(unit.type())) return "no_unit";
        unit.disable(edit === "switch_off" ? EMP_OFF_TICKS : 0);
        return null;
      case "own":
        return to === null
          ? "no_player"
          : this.withPlayer(to, (p) => this.handOver(unit, p));
      case "destroy":
        unit.delete(true);
        return null;
    }
  }

  private handOver(unit: Unit, to: Player): CheatRefusal | null {
    if (unit.owner() === to) return "same";
    if (Structures.has(unit.type())) {
      paint(this.mg, to, unit.tile(), 5, false);
      wake(this.mg, to, this.gameID);
      // Its land changing hands is not enough: posts are lost with theirs.
      if (!unit.isActive()) return null;
    } else if (!to.isAlive()) {
      return "dead";
    }
    unit.setOwner(to);
    unit.setCondition(1, 0);
    return null;
  }

  // ---------------------------------------------------------- the nations

  private strike(
    p: Player,
    attack: CheatStrikeArgs[1],
    tile: TileRef,
    share: number,
    count: number,
  ): CheatRefusal | null {
    if (this.mg.inSpawnPhase()) return "spawning";
    const strike = new CheatStrikeExecution(p, attack, tile, share, count);
    const refusal = strike.prepare(this.mg);
    if (refusal === null) this.mg.addExecution(strike);
    return refusal;
  }

  private pact(a: Player, b: Player, pact: CheatPact): CheatRefusal | null {
    const mg = this.mg;
    if (a === b) return "same";
    if (!a.isAlive() || !b.isAlive()) return "dead";
    const alliance = a.allianceWith(b);
    switch (pact) {
      case "war": {
        if (alliance !== null) mg.removeAlliance(alliance);
        mg.wars().tearUp(a, b);
        mg.wars().hostile(a, b, mg.ticks());
        a.updateRelation(b, -100);
        b.updateRelation(a, -100);
        const front = this.nearestLandOf(b, a);
        // Too far to reach each other: they are at war all the same.
        if (front !== null) this.strike(a, "attack", front, WAR_SHARE, 1);
        return null;
      }
      case "peace":
        this.putAtWar(a, b);
        if (mg.wars().atPeace(a, b)) return "same";
        // From the player, or to them: a signature needs both.
        offerPeace(mg, a, b);
        answerPeace(mg, a, b, true);
        return null;
      case "offer":
        if (mg.wars().atPeace(a, b)) return "same";
        this.putAtWar(a, b);
        offerPeace(mg, a, b);
        return null;
      case "alliance":
        if (a.isFriendly(b)) return "same";
        mg.createAlliance(a, b);
        return null;
      case "betray":
        a.breakAlliance(alliance ?? mg.createAlliance(a, b));
        a.updateRelation(b, -100);
        b.updateRelation(a, -100);
        return null;
    }
  }

  /** Peace is only made between enemies, and a no is forgotten. */
  private putAtWar(a: Player, b: Player): void {
    const alliance = a.allianceWith(b);
    if (alliance !== null) this.mg.removeAlliance(alliance);
    if (!this.mg.wars().atPeace(a, b)) {
      this.mg.wars().hostile(a, b, this.mg.ticks());
    }
    this.mg.wars().forgetRefusal(a, b);
  }

  /** The land of `of` nearest `to`: where a war between them starts. */
  private nearestLandOf(of: Player, to: Player): TileRef | null {
    const mg = this.mg;
    for (const t of of.borderTiles()) {
      if (mg.neighbors(t).some((n) => mg.owner(n) === to)) return t;
    }
    const from = to.spawnTile();
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (const t of of.borderTiles()) {
      const d = from === undefined ? 0 : mg.euclideanDistSquared(t, from);
      if (d < bestD) {
        best = t;
        bestD = d;
      }
    }
    return best;
  }

  /** The person moves into another country; a nation's mind takes theirs. */
  private playAs(
    p: Player,
    leaves: { name: string; flag: string } | undefined,
  ): CheatRefusal | null {
    const mg = this.mg;
    const me = this.player;
    if (p === me) return "same";
    if (!p.isAlive()) return "dead";
    const clientID = me.clientID();
    if (clientID === null) return "no_player";
    const pilot = nationExecution(mg, me);
    if (pilot !== null) mg.removeExecution(pilot);
    const was = me.info();
    if (leaves !== undefined && was.nationFlag === null) {
      me.setPlayerInfo(
        new PlayerInfo(
          leaves.name,
          was.playerType,
          was.clientID,
          was.id,
          was.isLobbyCreator,
          null,
          was.friends,
          was.teamIndex,
          leaves.flag,
        ),
      );
    }
    mg.convertHumanToNation(me, this.gameID);
    mg.takeoverPlayer(p, clientID);
    mg.queueViewResync();
    return null;
  }

  private revive(p: Player, at: TileRef | undefined): CheatRefusal | null {
    const mg = this.mg;
    if (mg.inSpawnPhase()) return "spawning";
    if (p.isAlive() && at === undefined) return "same";
    const near = at ?? p.spawnTile() ?? null;
    if (near === null || !mg.isValidRef(near)) return "bad_tile";
    const spot = nearestTile(mg, near, 60, (t) => isLandToTake(mg, t));
    if (spot === null) return "needs_land";
    paint(mg, p, spot, REVIVE_RADIUS, false);
    if (p.troops() < REVIVE_TROOPS) this.giveTroops(p, REVIVE_TROOPS);
    if (p.gold() < REVIVE_GOLD) p.setGold(REVIVE_GOLD);
    wake(mg, p, this.gameID);
    return null;
  }

  // ------------------------------------------------------------- the game

  private end(how: "win" | "lose"): CheatRefusal | null {
    const mg = this.mg;
    if (mg.inSpawnPhase()) return "spawning";
    const me = this.player;
    if (!me.isAlive()) return "dead";
    if (how === "win") {
      for (const e of mg.executions()) {
        if (e instanceof WinCheckExecution) mg.removeExecution(e);
      }
      mg.setWinner(me, mg.stats().stats());
      return null;
    }
    // Beaten by whoever stands beside, or by the biggest there is.
    const rivals = mg
      .players()
      .filter((p) => p !== me && p.type() !== PlayerType.Bot)
      .sort((a, b) => b.numTilesOwned() - a.numTilesOwned());
    const winner = rivals.find((p) => p.sharesBorderWith(me)) ?? rivals[0];
    if (winner === undefined) return "no_target";
    for (const tile of [...me.tiles()]) winner.conquer(tile);
    mg.conquerPlayer(winner, me);
    return null;
  }

  private worldEvents(): WorldEventsExecution | undefined {
    return this.mg
      .executions()
      .find(
        (e): e is WorldEventsExecution => e instanceof WorldEventsExecution,
      );
  }

  private event(kind: number, tile?: TileRef): CheatRefusal | null {
    const mg = this.mg;
    if (mg.inSpawnPhase()) return "spawning";
    if (WorldEventKind[kind] === undefined) return "no_event";
    if (tile !== undefined && !mg.isValidRef(tile)) return "bad_tile";
    // They strike the Earth's own places.
    if (!mg.config().resourceRegions()) return "no_event";
    if (tile !== undefined && !findsGround(mg.map(), kind, tile)) {
      return mg.isLand(tile) ? "needs_water" : "needs_land";
    }
    const running = this.worldEvents();
    const events =
      running ??
      // Solo games have none, and would start this one at the next tick.
      WorldEventsExecution.onDemand(mg, simpleHash(this.gameID) ^ mg.ticks());
    const refusal = events.force(kind, mg.ticks(), tile);
    if (refusal === null && running === undefined) mg.addExecution(events);
    return refusal;
  }

  private endInfluence(id: number): CheatRefusal | null {
    const running = this.mg.influences().byID(id);
    if (running === null) return "no_target";
    endInfluence(this.mg, running);
    return null;
  }

  /** Fills the world, to see what a busy one costs. */
  private crowd(crowd: CheatCrowd, amount: number): CheatRefusal | null {
    const mg = this.mg;
    if (mg.inSpawnPhase()) return "spawning";
    const random = new PseudoRandom(mg.ticks() * 31 + 7);
    const nations = mg.players().filter((p) => p.type() === PlayerType.Nation);
    if (nations.length === 0) return "no_target";
    for (const p of nations) {
      if (crowd === "ships") {
        const port = p.units(UnitType.Port)[0];
        const from = port?.tile() ?? p.spawnTile();
        const spot = from === undefined ? null : seaSpot(mg, from, 40, from);
        if (spot === null) continue;
        launchFleet(mg, p, UnitType.Warship, spot, amount * 2);
        launchFleet(mg, p, UnitType.Submarine, spot, amount);
        continue;
      }
      const other = random.randElement(nations);
      if (other === p) continue;
      if (crowd === "influences") {
        this.manyInfluences(p, other, random, Math.ceil(amount / 5));
        continue;
      }
      if (crowd === "wars") {
        this.pact(p, other, "war");
        for (const n of p.nearby()) {
          if (n.isPlayer() && !p.isFriendly(n)) this.pact(p, n, "war");
        }
      } else {
        const tiles = [...other.borderTiles()];
        this.strike(p, "atom", random.randElement(tiles), 0, amount);
      }
    }
    return null;
  }

  /** `count` of them by `p` on `other`, those that can be. */
  private manyInfluences(
    p: Player,
    other: Player,
    random: PseudoRandom,
    count: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const kind = random.randElement([...INFLUENCE_KINDS]);
      const tile = random.randElement([...other.borderTiles()]);
      castInfluence(this.mg, p, kind, tile, CROWD_BOUNTY);
    }
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return true;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return CheatOrderSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      player: w.player(this.player),
      order: this.order,
      gameID: this.gameID,
    });
  }

  restoreSnapshot(s: CheatOrderState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.player = r.player(s.player);
    this.order = s.order;
    this.gameID = s.gameID;
  }
}

type CheatStrikeArgs = ConstructorParameters<typeof CheatStrikeExecution>;

function isEmpty(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

const CheatOrderStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  player: zPlayerRef(),
  order: CheatOrderSchema,
  gameID: z.string(),
});
type CheatOrderState = z.infer<typeof CheatOrderStateSchema>;

export const CheatOrderSnapshot = execSnapshotType({
  name: "CheatOrder",
  version: 1,
  schema: CheatOrderStateSchema,
  cls: () => CheatOrderExecution,
});
