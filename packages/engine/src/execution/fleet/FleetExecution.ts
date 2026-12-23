import type {
  FleetMissionStatus,
  FleetStage,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { BOAT_WAIT } from "@sovnation/engine-lib/game/Balance";
import { passageTiles } from "@sovnation/engine-lib/game/Passages";
import {
  BARGE_COVER_RANGE,
  LANDING_PATIENCE_TICKS,
  SIEGE_WAIT_TICKS,
} from "@sovnation/engine-lib/game/SeaRules";
import { zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { armyField } from "../../game/ArmyField";
import { FleetMission, shipsWanted } from "../../game/Fleet";
import type { Execution, Game, Player, Unit } from "../../game/Game";
import {
  bestShoreDeploymentSource,
  launchShore,
} from "../../game/TransportShipUtils";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { landingBeaches } from "../strike/LandingExecution";
import {
  BOARD_RADIUS,
  TransportShipExecution,
} from "../TransportShipExecution";
import { areFoesAtSea } from "../utils/NavalCombat";
import {
  crewOf,
  isFit,
  manMissions,
  moveMission,
  release,
  sendCrew,
} from "./Crew";
import {
  gunsBeingSilenced,
  isUnderGuns,
  sendSubmarines,
  waterClearOf,
} from "./Raids";
import { collectTolls } from "./Tolls";
import { gunsCovering, landingPlace, supportPlace } from "./Waters";

/** Missions are looked at this often (ticks)... */
const CHECK_INTERVAL = 10;
/** ...and where their ships are the most useful, this often. */
const PLACE_INTERVAL = 50;
/** Ships this close to their place are there. */
const THERE_RANGE = 45;
/** Without a ship for that long, a mission is over (ticks). */
const EMPTY_TICKS = 900;
/** The boats of a landing are given that long to be out at sea (ticks). */
const BOATS_LAUNCH_TICKS = 30;

/**
 * SovNation: runs the missions of `owner` at sea (Player.fleetMissions) for as
 * long as it has any. The ships find their way, fight and mend by themselves
 * (WarshipExecution and the others): this says which ones go, and where.
 */
export class FleetExecution implements Execution {
  private active = true;
  private mg: Game;
  private shownStatus = "";

  constructor(private owner: Player) {}

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  /** Whether it runs the missions of `player`. */
  commands(player: Player): boolean {
    return this.active && this.owner === player;
  }

  tick(ticks: number): void {
    const { mg, owner } = this;
    if ((ticks + owner.smallID()) % CHECK_INTERVAL !== 0) return;
    if (owner.fleetMissions.length > 0) {
      manMissions(mg, owner);
      for (const mission of [...owner.fleetMissions]) this.run(mission, ticks);
    }
    this.publish();
    if (owner.fleetMissions.length === 0) this.active = false;
  }

  private run(mission: FleetMission, ticks: number): void {
    const { mg, owner } = this;
    const { target } = mission;
    const crew = crewOf(owner, mission);
    if (crew.length === 0) {
      if (
        mission.order === "send" ||
        shipsWanted(mission) === 0 ||
        mission.order === "land" ||
        ticks - mission.stageAt >= EMPTY_TICKS
      ) {
        this.end(mission);
        return;
      }
    } else if (mission.stage !== "sailing") {
      mission.stageAt = mission.order === "land" ? mission.stageAt : ticks;
    }
    if (target !== null && !this.isStillAgainst(mission, target)) {
      if (mission.order === "support") {
        this.tell("events_display.fleet_war_over", target);
      }
      this.end(mission);
      return;
    }
    const isTurn = (ticks + mission.id * CHECK_INTERVAL) % PLACE_INTERVAL < 10;
    switch (mission.order) {
      case "support":
        if (isTurn) this.follow(mission, target!, crew);
        this.holdOff(mission, crew, ticks);
        break;
      case "land":
        this.land(mission, target!, crew, ticks, isTurn);
        this.holdOff(mission, crew, ticks);
        break;
      case "hold":
        collectTolls(mg, owner, mission, crew, ticks);
        break;
      case "hunt":
        if (mission.prey !== null && !this.runAfter(mission)) return;
        break;
      case "send":
        break;
    }
    if (!owner.fleetMissions.includes(mission)) return;
    if (
      mission.stage === "sailing" &&
      !this.isHoldingOff(mission) &&
      this.areThere(mission, crew)
    ) {
      this.enter(mission, "there", ticks);
    }
    sendCrew(mg, owner, mission);
  }

  /** Whether the country it is against still is one to fight. */
  private isStillAgainst(mission: FleetMission, target: Player): boolean {
    if (!target.isAlive()) return false;
    return mission.order === "land"
      ? this.owner.canAttackPlayer(target)
      : areFoesAtSea(this.mg, this.owner, target);
  }

  private areThere(mission: FleetMission, crew: readonly Unit[]): boolean {
    return crew.some(
      (s) =>
        isFit(s) &&
        this.mg.euclideanDistSquared(s.tile(), mission.place) <=
          THERE_RANGE * THERE_RANGE,
    );
  }

  private enter(mission: FleetMission, stage: FleetStage, ticks: number): void {
    mission.stage = stage;
    mission.stageAt = ticks;
  }

  /** The army's fleet: always off where it fights. */
  private follow(
    mission: FleetMission,
    target: Player,
    crew: readonly Unit[],
  ): void {
    const { mg, owner } = this;
    const lead = crew.find((s) => s.type() !== UnitType.Submarine) ?? crew[0];
    if (lead === undefined) return;
    const sea = mg.getWaterComponent(lead.tile());
    const place = supportPlace(mg, mission, owner, target, sea);
    if (place !== null) this.gatherAt(mission, place);
    sendSubmarines(mg, owner, mission, target, crew);
  }

  /** Its ships are to be at `place`, now or once they needn't hold off. */
  private gatherAt(mission: FleetMission, place: TileRef): void {
    if (mission.holdsOff !== undefined) mission.holdsOff.goal = place;
    if (!this.isHoldingOff(mission)) moveMission(mission, place);
  }

  private isHoldingOff({ holdsOff }: FleetMission): boolean {
    return (
      holdsOff !== undefined &&
      (holdsOff.until === null || this.mg.ticks() < holdsOff.until)
    );
  }

  /**
   * A submarine is on its way to silence a gun: its ships wait for that out of
   * the gun's reach, SIEGE_WAIT_TICKS at the most, unless some of them already
   * are under it. Then they go on.
   */
  private holdOff(
    mission: FleetMission,
    crew: readonly Unit[],
    ticks: number,
  ): void {
    const { mg } = this;
    const guns = gunsBeingSilenced(mg, mission);
    const { holdsOff } = mission;
    if (guns.length === 0) {
      if (holdsOff === undefined) return;
      mission.holdsOff = undefined;
      moveMission(mission, holdsOff.goal);
      return;
    }
    if (holdsOff === undefined) {
      const ships = crew.filter(
        (s) => s.type() !== UnitType.Submarine && isFit(s),
      );
      if (ships.length === 0) return;
      const goal = mission.place;
      if (!isUnderGuns(mg, guns, goal)) return;
      if (ships.some((s) => isUnderGuns(mg, guns, s.tile()))) return;
      const place = waterClearOf(mg, guns, ships[0].tile(), goal);
      if (place === null) return;
      mission.holdsOff = { goal, until: null };
      moveMission(mission, place);
      return;
    }
    if (holdsOff.until === null) {
      if (this.areThere(mission, crew)) {
        holdsOff.until = ticks + SIEGE_WAIT_TICKS;
      }
    } else if (ticks >= holdsOff.until) {
      moveMission(mission, holdsOff.goal);
    }
  }

  /**
   * A landing: the fleet goes first and silences the guns of the beach. The
   * boats, much slower, leave so as to come up behind it, and wait out of
   * reach until the guns have fallen silent (TransportShipExecution).
   */
  private land(
    mission: FleetMission,
    target: Player,
    crew: readonly Unit[],
    ticks: number,
    isTurn: boolean,
  ): void {
    const { mg, owner } = this;
    const guns = crew.filter((s) => s.type() !== UnitType.Submarine);
    if (isTurn) sendSubmarines(mg, owner, mission, target, crew);
    if (mission.stage === "boats") {
      if (ticks - mission.stageAt < BOATS_LAUNCH_TICKS) return;
      const isAshore = mission.beaches.some((b) => mg.owner(b) === owner);
      if (!isAshore && this.boatsAtSea(mission)) return;
      this.becomeSupport(mission, target, ticks);
      return;
    }
    const covering = gunsCovering(mg, target, mission.tile);
    if (isTurn) {
      const lead = guns[0] ?? crew[0];
      const sea = lead === undefined ? null : mg.getWaterComponent(lead.tile());
      const place = landingPlace(
        mg,
        mission.tile,
        covering,
        sea,
        mission.holdsOff?.goal ?? mission.place,
      );
      if (place !== null) this.gatherAt(mission, place);
    }
    if (mission.beaches.length === 0) {
      if (mission.muster === undefined) this.muster(mission, ticks);
      const leaves = Math.max(mission.departs, mission.muster?.by ?? 0);
      if (ticks >= leaves && !this.wouldWaitUnderGuns(mission)) {
        if (!this.launch(mission, target, ticks)) return;
      }
    }
    const isCovered = guns.some(
      (s) =>
        isFit(s) &&
        mg.euclideanDistSquared(s.tile(), mission.tile) <=
          BARGE_COVER_RANGE * BARGE_COVER_RANGE,
    );
    if (mission.stage !== "silencing") {
      if (!isCovered) return;
      // The first shell opens the war, if there is none.
      mg.wars().hostile(owner, target, ticks);
      this.enter(mission, "silencing", ticks);
    }
    if (covering.length === 0 && isCovered && mission.beaches.length > 0) {
      this.enter(mission, "boats", ticks);
      return;
    }
    if (ticks - mission.stageAt < LANDING_PATIENCE_TICKS) return;
    this.tell("events_display.landing_guns_hold", target, mission.tile);
    this.becomeSupport(mission, target, ticks);
  }

  /** The boats have so short a way that they would be in the reach of the guns
   *  that the ships are holding off from. */
  private wouldWaitUnderGuns(mission: FleetMission): boolean {
    const { mg, owner } = this;
    if (!this.isHoldingOff(mission)) return false;
    const from =
      mission.muster?.from ??
      bestShoreDeploymentSource(mg, owner, mission.tile);
    return (
      from !== null && isUnderGuns(mg, gunsBeingSilenced(mg, mission), from)
    );
  }

  /**
   * The soldiers walk to our coast, so as to be there when the boats leave:
   * nobody appears aboard out of nowhere.
   */
  private muster(mission: FleetMission, ticks: number): void {
    const { mg, owner } = this;
    const field = armyField(mg);
    if (field === null || ticks < mission.departs - BOAT_WAIT) return;
    const nearest = bestShoreDeploymentSource(mg, owner, mission.tile);
    if (nearest === null) return;
    const troops = owner.troops() * mission.share;
    const from = launchShore(mg, owner, mission.tile, nearest, troops, true);
    field.orderMuster(owner, from, troops);
    mission.muster = { from, by: ticks + BOAT_WAIT };
  }

  /** The boats leave, if they can, with those who are on the coast. False once
   *  there is nobody to land. */
  private launch(
    mission: FleetMission,
    target: Player,
    ticks: number,
  ): boolean {
    const { mg, owner } = this;
    const beaches = landingBeaches(mg, owner, mission.tile);
    if (beaches.length === 0) return true;
    const from = mission.muster?.from ?? null;
    let troops = owner.troops() * mission.share;
    if (from !== null) {
      const there = armyField(mg)?.restNear(owner, from, BOARD_RADIUS);
      troops = Math.min(troops, there ?? troops);
    }
    const each = Math.floor(troops / beaches.length);
    if (each < 1) {
      this.tell("events_display.boat_no_troops_free", target, mission.tile);
      this.becomeSupport(mission, target, ticks);
      return false;
    }
    for (const beach of beaches) {
      mg.addExecution(
        new TransportShipExecution(
          owner,
          beach,
          each,
          false,
          from,
          true,
          false,
          mission.id,
        ),
      );
    }
    mission.beaches = beaches;
    return true;
  }

  private boatsAtSea(mission: FleetMission): boolean {
    return this.owner
      .units(UnitType.TransportShip)
      .some(
        (b) =>
          !b.transportShipState().isRetreating &&
          mission.beaches.includes(b.targetTile() ?? -1),
      );
  }

  private becomeSupport(
    mission: FleetMission,
    target: Player,
    ticks: number,
  ): void {
    this.dismiss(mission);
    mission.order = "support";
    mission.beaches = [];
    this.enter(mission, "there", ticks);
    if (!areFoesAtSea(this.mg, this.owner, target)) this.end(mission);
  }

  /** After one enemy ship. False once it is over. */
  private runAfter(mission: FleetMission): boolean {
    const { mg, owner } = this;
    const prey = mg.unit(mission.prey!);
    if (
      prey === undefined ||
      !prey.isActive() ||
      !owner.canAttackPlayer(prey.owner(), true)
    ) {
      this.end(mission);
      return false;
    }
    // A submarine that dives is looked for where it was last seen.
    if (prey.type() === UnitType.Submarine && !prey.isTargetable()) return true;
    const place = prey.tile();
    if (mg.euclideanDistSquared(place, mission.place) > 15 * 15) {
      moveMission(mission, place);
    }
    return true;
  }

  /** Those left on the coast are the guard's again. */
  private dismiss(mission: FleetMission): void {
    if (mission.muster === undefined) return;
    armyField(this.mg)?.dismiss(this.owner, mission.muster.from);
    delete mission.muster;
  }

  private end(mission: FleetMission): void {
    const { mg, owner } = this;
    this.dismiss(mission);
    owner.fleetMissions = owner.fleetMissions.filter((m) => m !== mission);
    for (const ship of crewOf(owner, mission)) release(mg, ship);
  }

  private tell(message: string, other: Player, tile?: TileRef): void {
    if (this.owner.type() !== PlayerType.Human) return;
    this.mg.displayMessage(
      message,
      MessageType.ATTACK_REQUEST,
      this.owner.id(),
      undefined,
      { name: other.displayName() },
      undefined,
      other.id(),
      tile,
    );
  }

  /** What the owner's own screen shows of its missions. */
  private publish(): void {
    const { mg, owner } = this;
    if (owner.type() !== PlayerType.Human) return;
    const status = owner.fleetMissions.map((m): FleetMissionStatus => {
      const crew = crewOf(owner, m);
      return {
        id: m.id,
        order: m.order,
        tile: m.passage === null ? m.tile : passageTiles(mg)[m.passage]!,
        place: m.place,
        target: m.target?.smallID() ?? 0,
        wanted: [...m.wanted],
        ships: crew.map((s) => s.id()),
        mending: crew.filter((s) => !isFit(s)).length,
        stage: this.isHoldingOff(m) ? "waiting" : m.stage,
        holding: (m.raids ?? [])
          .map((r) => r.building)
          .filter((id) => mg.unit(id)?.heldBy() === owner),
        gold: m.gold,
      };
    });
    const now = JSON.stringify(status);
    if (now === this.shownStatus) return;
    this.shownStatus = now;
    owner.setFleet(status.length === 0 ? null : status);
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return FleetSnapshot.write({
      active: this.active,
      owner: w.player(this.owner),
    });
  }

  restoreSnapshot(s: FleetState, r: SnapshotReader): void {
    this.mg = r.game;
    this.active = s.active;
    this.owner = r.player(s.owner);
    // Told again at its next look.
    this.shownStatus = "";
  }
}

const FleetStateSchema = z.object({
  active: z.boolean(),
  owner: zPlayerRef(),
});
type FleetState = z.infer<typeof FleetStateSchema>;

export const FleetSnapshot = execSnapshotType({
  name: "Fleet",
  version: 1,
  schema: FleetStateSchema,
  cls: () => FleetExecution,
});
