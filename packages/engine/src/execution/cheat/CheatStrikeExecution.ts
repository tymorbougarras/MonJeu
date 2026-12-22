import {
  CHEAT_ATTACKS,
  CheatAttack,
  CheatRefusal,
} from "@sovnation/engine-api/Cheats";
import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Structures, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { AIRLIFT_RANGE, isAirBase } from "@sovnation/engine-lib/game/Airlift";
import { BLOCKADE_SHIPS } from "@sovnation/engine-lib/game/Blockade";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import { EMP_RANGE } from "@sovnation/engine-lib/game/EmpRules";
import { isCoastal, SALVO_PRICE } from "@sovnation/engine-lib/game/StrikeRules";
import {
  zFinite,
  zInt,
  zPlayerRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { findClosestBy } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import type { Execution, Game, Player } from "../../game/Game";
import {
  bestShoreDeploymentSource,
  canBuildTransportShip,
  targetTransportTile,
} from "../../game/TransportShipUtils";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { BombRunExecution } from "../air/BombRunExecution";
import { AttackExecution } from "../AttackExecution";
import { MirvExecution } from "../MIRVExecution";
import { NukeExecution } from "../NukeExecution";
import { AirAssaultExecution } from "../strike/AirAssaultExecution";
import { CoastalStrikeExecution } from "../strike/CoastalStrikeExecution";
import { EmpMissileExecution } from "../strike/EmpMissileExecution";
import { planEmpShot } from "../strike/EmpShot";
import { LandingExecution } from "../strike/LandingExecution";
import { TransportShipExecution } from "../TransportShipExecution";
import { giveBombers, launchFleet, seaSpot } from "./CheatFleet";
import { nearestTile, setDown } from "./CheatLand";

/** Ships and planes given need a tick or two to report for duty. */
const EQUIP_TICKS = 3;
/** How far a spot may be moved to the coast an order needs. */
const COAST_REACH = 60;
/** Tiles off the coast a fleet waits at. */
const OFFSHORE = 45;
/** How far from the spot a port is looked for, to blockade it. */
const PORT_REACH = 220;
/** Ticks between two bombs of the same order. */
const BOMB_SPACING = 6;

/**
 * SovNation: a country does what the test panel tells it to, wherever it is
 * and whatever it owns: it is first given what it lacks (submarines off that
 * coast, a carrier, bombers…), then the attack is the game's ordinary one.
 */
export class CheatStrikeExecution implements Execution {
  private active = true;
  private mg: Game;
  private launchAt = 0;

  constructor(
    private attacker: Player,
    private attack: CheatAttack,
    private dst: TileRef,
    /** Share of the troops sent. */
    private share: number,
    /** Bombs, ships or planes. */
    private count: number,
  ) {}

  /**
   * Why the order can't be given, or null. Whatever it lacks is handed over
   * here, so this is the order's first half: call it once, then add it.
   */
  prepare(mg: Game): CheatRefusal | null {
    const p = this.attacker;
    if (!mg.isValidRef(this.dst)) return "bad_tile";
    if (!p.isAlive()) return "dead";
    const land = nearestTile(
      mg,
      this.dst,
      COAST_REACH,
      (t) => mg.isLand(t) && !mg.isImpassable(t) && mg.owner(t) !== p,
    );
    if (land === null) return "own_land";
    if (mg.owner(this.dst) === p && this.attack !== "attack") return "own_land";
    // A click at sea goes for the coast beside it.
    if (!mg.isLand(this.dst) || mg.isImpassable(this.dst)) this.dst = land;
    if (!mg.hasOwner(this.dst) && this.needsVictim()) {
      // Free land, or a crater: it is meant for the country beside it.
      const theirs = nearestTile(
        mg,
        this.dst,
        COAST_REACH,
        (t) => mg.hasOwner(t) && mg.owner(t) !== p,
      );
      if (theirs === null) return "no_target";
      this.dst = theirs;
    }
    const owner = mg.owner(this.dst);
    const target = owner.isPlayer() ? (owner as Player) : null;
    if (target !== null) {
      // Another switch of the panel holds the attack back: better said.
      if (mg.config().cheatShields(target, p)) return "shielded";
      this.breakTies(mg, target);
    }
    switch (this.attack) {
      case "attack":
        return this.prepareAttack(mg, target);
      case "atom":
      case "hydrogen":
      case "mirv":
        return null;
      case "emp":
        return this.prepareEmp(mg, target!);
      case "salvo":
        return this.prepareSalvo(mg, target!);
      case "bombers":
        return this.prepareAir(mg, true);
      case "assault":
        return this.prepareAir(mg, false);
      case "landing":
        return this.prepareLanding(mg, target!);
      case "blockade":
        return this.prepareBlockade(mg, target!);
    }
  }

  private needsVictim(): boolean {
    return !["attack", "atom", "hydrogen"].includes(this.attack);
  }

  /** An order is an order: no pact stands in its way. */
  private breakTies(mg: Game, target: Player): void {
    const alliance = this.attacker.allianceWith(target);
    if (alliance !== null) mg.removeAlliance(alliance);
    mg.wars().tearUp(this.attacker, target);
    mg.wars().hostile(this.attacker, target, mg.ticks());
  }

  private prepareAttack(mg: Game, target: Player | null): CheatRefusal | null {
    if (this.bordersOn(target)) return null;
    // By sea then: under a carrier if that is another continent.
    const coast = targetTransportTile(mg, this.attacker, this.dst);
    if (coast === null) return "no_way";
    if (!canLandOn(mg, this.attacker, coast)) {
      if (!this.giveCarrier(mg, coast)) return "no_way";
    } else if (canBuildTransportShip(mg, this.attacker, this.dst) === false) {
      return "no_way";
    }
    this.dst = coast;
    return null;
  }

  /** Whether its troops can walk there: free land is joined, or it isn't. */
  private bordersOn(target: Player | null): boolean {
    return target === null
      ? this.attacker.canAttack(this.dst)
      : this.attacker.sharesBorderWith(target);
  }

  /** The building nearest the click, and something to fire at it from. */
  private prepareEmp(mg: Game, target: Player): CheatRefusal | null {
    const p = this.attacker;
    const building = findClosestBy(
      // Those being built or switched off too: better said than missed.
      mg.nearbyUnits(this.dst, COAST_REACH, Structures.types, undefined, true),
      ({ distSquared }) => distSquared,
      ({ unit }) => unit.isActive() && unit.owner() === target,
    )?.unit;
    if (building === undefined) return "no_target";
    this.dst = building.tile();
    const price = mg.unitInfo(UnitType.EmpMissile).cost(mg, p);
    if (p.gold() < price) p.addGold(price - p.gold());
    const shot = planEmpShot(mg, p, this.dst);
    if ("launcher" in shot) return null;
    switch (shot.block) {
      case "off":
      case "sheltered":
        return "sheltered";
      case "too_many":
        return "too_many";
      case "reloading":
      case "too_far":
        return this.giveEmpLauncher(mg) ? null : "no_way";
      default:
        return "no_way";
    }
  }

  /** A post on its own land in reach, else a submarine off that coast. */
  private giveEmpLauncher(mg: Game): boolean {
    const inReach = (t: TileRef) =>
      mg.euclideanDistSquared(t, this.dst) <= (EMP_RANGE - 5) ** 2;
    const home = this.nearestHome(mg);
    if (
      home !== null &&
      inReach(home) &&
      setDown(mg, this.attacker, UnitType.DefensePost, home, 1) !== null
    ) {
      return true;
    }
    const spot = seaSpot(mg, this.dst, OFFSHORE, this.home());
    if (spot === null || !inReach(spot)) return false;
    launchFleet(mg, this.attacker, UnitType.Submarine, spot, 1);
    return true;
  }

  private prepareSalvo(mg: Game, target: Player): CheatRefusal | null {
    const coast = nearestTile(
      mg,
      this.dst,
      COAST_REACH,
      (t) => mg.owner(t) === target && isCoastal(mg, t),
    );
    if (coast === null) return "no_coast";
    this.dst = coast;
    const spot = seaSpot(mg, coast, OFFSHORE, this.home());
    if (spot === null) return "no_coast";
    launchFleet(mg, this.attacker, UnitType.Submarine, spot, this.count);
    const price = BigInt(SALVO_PRICE * this.count * 2);
    if (this.attacker.gold() < price) this.attacker.addGold(price);
    return null;
  }

  /** Bombers or paratroopers: a base in reach, under a carrier if need be. */
  private prepareAir(mg: Game, bombers: boolean): CheatRefusal | null {
    const p = this.attacker;
    const range = AIRLIFT_RANGE * AIRLIFT_RANGE;
    const near = p
      .units(UnitType.Airport, UnitType.AircraftCarrier)
      .some(
        (b) =>
          isAirBase(b) && mg.euclideanDistSquared(b.tile(), this.dst) <= range,
      );
    if (!canLandOn(mg, p, this.dst)) {
      if (!this.giveCarrier(mg, this.dst)) return "no_way";
    } else if (!near) {
      const home = this.nearestHome(mg);
      if (home === null) return "no_way";
      if (
        mg.euclideanDistSquared(home, this.dst) > range ||
        setDown(mg, p, UnitType.Airport, home, 3) === null
      ) {
        if (!this.giveCarrier(mg, this.dst)) return "no_way";
      }
    }
    if (bombers) giveBombers(mg, p, this.dst, this.count);
    return null;
  }

  private prepareLanding(mg: Game, target: Player): CheatRefusal | null {
    const p = this.attacker;
    const coast = targetTransportTile(mg, p, this.dst);
    if (coast === null || mg.owner(coast) !== target) return "no_coast";
    if (bestShoreDeploymentSource(mg, p, coast) === null) return "no_way";
    this.dst = coast;
    return this.giveCarrier(mg, coast) ? null : "no_way";
  }

  private prepareBlockade(mg: Game, target: Player): CheatRefusal | null {
    const port = findClosestBy(
      target.units(UnitType.Port).filter((u) => u.isActive()),
      (u) => mg.euclideanDistSquared(u.tile(), this.dst),
      (u) =>
        mg.euclideanDistSquared(u.tile(), this.dst) <= PORT_REACH * PORT_REACH,
    );
    if (port === null) return "no_port";
    const spot = seaSpot(mg, port.tile(), 25, null);
    if (spot === null) return "no_port";
    launchFleet(
      mg,
      this.attacker,
      UnitType.Warship,
      spot,
      Math.max(BLOCKADE_SHIPS, this.count),
    );
    return null;
  }

  /** A carrier on station off `tile`, unless there is no sea there. */
  private giveCarrier(mg: Game, tile: TileRef): boolean {
    const spot = seaSpot(mg, tile, OFFSHORE, this.home());
    if (spot === null) return false;
    launchFleet(mg, this.attacker, UnitType.AircraftCarrier, spot, 1);
    return true;
  }

  private home(): TileRef | null {
    return this.attacker.spawnTile() ?? null;
  }

  private nearestHome(mg: Game): TileRef | null {
    return findClosestBy([...this.attacker.borderTiles()], (t) =>
      mg.euclideanDistSquared(t, this.dst),
    );
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.launchAt = ticks + EQUIP_TICKS;
  }

  tick(ticks: number): void {
    if (ticks < this.launchAt) return;
    this.active = false;
    if (this.attacker.isAlive()) this.launch();
  }

  private launch(): void {
    const mg = this.mg;
    const p = this.attacker;
    const owner = mg.owner(this.dst);
    const troops = Math.floor(p.troops() * this.share);
    const all = { salvo: false, bombers: false };
    switch (this.attack) {
      case "attack":
        if (this.bordersOn(owner.isPlayer() ? (owner as Player) : null)) {
          mg.addExecution(
            new AttackExecution(
              troops,
              p,
              owner.isPlayer() ? (owner as Player).id() : null,
              null,
              true,
              this.dst,
            ),
          );
        } else {
          mg.addExecution(new TransportShipExecution(p, this.dst, troops));
        }
        return;
      case "atom":
      case "hydrogen":
        this.bomb(
          this.attack === "atom" ? UnitType.AtomBomb : UnitType.HydrogenBomb,
        );
        return;
      case "mirv": {
        const from = this.launchPad();
        if (from !== null) {
          mg.addExecution(new MirvExecution(p, this.dst, true, from));
        }
        return;
      }
      case "emp":
        mg.addExecution(new EmpMissileExecution(p, this.dst));
        return;
      case "salvo":
        mg.addExecution(new CoastalStrikeExecution(p, this.dst));
        return;
      case "bombers":
        mg.addExecution(new BombRunExecution(p, this.dst));
        return;
      case "landing":
        mg.addExecution(new LandingExecution(p, this.dst, troops, all));
        return;
      case "assault":
        mg.addExecution(new AirAssaultExecution(p, this.dst, troops, all));
        return;
      case "blockade":
        // The ships are on station: nothing more to do.
        return;
    }
  }

  private bomb(type: UnitType.AtomBomb | UnitType.HydrogenBomb): void {
    const from = this.launchPad();
    if (from === null) return;
    for (let i = 0; i < this.count; i++) {
      this.mg.addExecution(
        new NukeExecution(
          type,
          this.attacker,
          this.dst,
          from,
          -1,
          i * BOMB_SPACING,
          true,
          true,
        ),
      );
    }
  }

  /** Its silo nearest the target, else where it started, else any land. */
  private launchPad(): TileRef | null {
    const silo = findClosestBy(this.attacker.units(UnitType.MissileSilo), (s) =>
      this.mg.euclideanDistSquared(s.tile(), this.dst),
    );
    if (silo !== null) return silo.tile();
    const home = this.home();
    return home !== null && this.mg.owner(home) === this.attacker
      ? home
      : this.nearestHome(this.mg);
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return CheatStrikeSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      attacker: w.player(this.attacker),
      attack: this.attack,
      dst: this.dst,
      share: this.share,
      count: this.count,
      launchAt: this.launchAt,
    });
  }

  restoreSnapshot(s: CheatStrikeState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.attacker = r.player(s.attacker);
    this.attack = s.attack;
    this.dst = s.dst;
    this.share = s.share;
    this.count = s.count;
    this.launchAt = s.launchAt;
  }
}

const CheatStrikeStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  attacker: zPlayerRef(),
  attack: z.enum(CHEAT_ATTACKS),
  dst: zInt(),
  share: zFinite(),
  count: zInt(),
  launchAt: zInt(),
});
type CheatStrikeState = z.infer<typeof CheatStrikeStateSchema>;

export const CheatStrikeSnapshot = execSnapshotType({
  name: "CheatStrike",
  version: 1,
  schema: CheatStrikeStateSchema,
  cls: () => CheatStrikeExecution,
});
