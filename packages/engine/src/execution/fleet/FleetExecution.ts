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
import { passageTiles } from "@sovnation/engine-lib/game/Passages";
import {
  BARGE_COVER_RANGE,
  LANDING_PATIENCE_TICKS,
} from "@sovnation/engine-lib/game/SeaRules";
import { zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { FleetMission, shipsWanted } from "../../game/Fleet";
import type { Execution, Game, Player, Unit } from "../../game/Game";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { landingBeaches } from "../strike/LandingExecution";
import { TransportShipExecution } from "../TransportShipExecution";
import { areFoesAtSea } from "../utils/NavalCombat";
import {
  crewOf,
  isFit,
  manMissions,
  moveMission,
  release,
  sendCrew,
} from "./Crew";
import { sendSubmarines } from "./PortRaids";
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
        break;
      case "land":
        this.land(mission, target!, crew, ticks);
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
    if (mission.stage === "sailing" && this.areThere(mission, crew)) {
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
    if (place !== null) moveMission(mission, place);
    sendSubmarines(mg, mission, target, crew);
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
  ): void {
    const { mg, owner } = this;
    const guns = crew.filter((s) => s.type() !== UnitType.Submarine);
    if (mission.stage === "boats") {
      if (ticks - mission.stageAt < BOATS_LAUNCH_TICKS) return;
      const isAshore = mission.beaches.some((b) => mg.owner(b) === owner);
      if (!isAshore && this.boatsAtSea(mission)) return;
      this.becomeSupport(mission, target, ticks);
      return;
    }
    const covering = gunsCovering(mg, target, mission.tile);
    if ((ticks + mission.id * CHECK_INTERVAL) % PLACE_INTERVAL < 10) {
      const lead = guns[0] ?? crew[0];
      const sea = lead === undefined ? null : mg.getWaterComponent(lead.tile());
      const place = landingPlace(
        mg,
        mission.tile,
        covering,
        sea,
        mission.place,
      );
      if (place !== null) moveMission(mission, place);
    }
    if (mission.beaches.length === 0 && ticks >= mission.departs) {
      this.launch(mission);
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

  /** The boats leave, if they can. */
  private launch(mission: FleetMission): void {
    const { mg, owner } = this;
    const beaches = landingBeaches(mg, owner, mission.tile);
    if (beaches.length === 0) return;
    const each = Math.floor((owner.troops() * mission.share) / beaches.length);
    if (each < 1) return;
    for (const beach of beaches) {
      mg.addExecution(
        new TransportShipExecution(
          owner,
          beach,
          each,
          false,
          null,
          true,
          mission.id,
        ),
      );
    }
    mission.beaches = beaches;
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

  private end(mission: FleetMission): void {
    const { mg, owner } = this;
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
        stage: m.stage,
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
