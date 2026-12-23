import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  GATHER_WAY_TICKS,
  paceNear,
  SAILORS,
  seaPace,
} from "@sovnation/engine-lib/game/SeaPace";
import { HULLS } from "@sovnation/engine-lib/sea/Hulls";
import {
  zFinite,
  zInt,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { underCoastalGuns } from "../../game/CoastalToll";
import { Game, Unit } from "../../game/Game";
import { SeaTraffic } from "../../game/SeaTraffic";
import type {
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { engages } from "./NavalCombat";
import { hasWaterLineOfSight } from "./WaterLineOfSight";

/** It looks around it this often (ticks). */
const LOOK_TICKS = 10;
/** An enemy ship this close costs it the last of its speed. */
export const ENEMY_CLOSE = 60;
/** Ships this close to each other, bound this close to one spot, sail
 *  together, as long as they are further than that from it. */
export const COMPANY_RANGE = 45;

/** Tiles a tick its place in company goes over to that of its station, and
 *  the tiles the ship it goes by still has to make when it is there. */
const SHIFT = 0.8;
const SHIFTED = 35;
/** Further than this from its place (tiles), it comes back to it by itself. */
const ASTRAY = 60;
/** Tiles of water between a ship and the one it goes by, at the least. */
const BERTH = 4;

/**
 * The pace of a ship on its way somewhere (engine-lib/game/SeaPace.ts): it
 * gathers way, sails faster alone than in company or near an enemy, and slows
 * down before its spot. A ship that fights or patrols does so at its fighting
 * pace, without this.
 */
export class Cruise {
  /** Half tiles per tick, now and at the most. */
  private pace: number;
  private top: number;
  private lookAt = 0;
  /** Its station at its last look: sent elsewhere, it looks again at once. */
  private bound: TileRef | null = null;
  /** The ship it sails in company with, and keeps its place beside. */
  private guide: Unit | null = null;
  /** That place, from her: tiles east and south. */
  private place: [number, number] | null = null;

  constructor(
    private readonly mg: Game,
    private readonly ship: Unit,
  ) {
    this.pace = this.top = seaPace(ship.type()).fight;
  }

  /** How many tiles it sails in this tick, `left` tiles from its spot. */
  tiles(left: number): number {
    const ticks = this.mg.ticks();
    this.lookAround();
    const wanted = paceNear(this.ship.type(), this.top, left);
    if (wanted < this.pace) this.pace = wanted;
    else if (wanted > this.pace && ticks % GATHER_WAY_TICKS === 0) this.pace++;
    return (((ticks + 1) * this.pace) >> 1) - ((ticks * this.pace) >> 1);
  }

  private lookAround(): void {
    const ticks = this.mg.ticks();
    const bound = this.ship.warshipState().patrolTile ?? null;
    if (ticks < this.lookAt && bound === this.bound) return;
    this.bound = bound;
    this.lookAt = ticks + LOOK_TICKS;
    this.top = this.topPace();
  }

  /**
   * In company, the ships move as one: each keeps its place beside the
   * greatest, and turns when she turns. That place becomes little by little
   * the one its station has beside hers. The tile its pilot goes to, or null
   * where it has to find its own way: alone, close to its station, in a strait,
   * or with guns or ice in between.
   */
  inCompany(): { tile: TileRef; guide: Unit } | null {
    this.lookAround();
    const { mg, ship, guide } = this;
    const sea = mg.sea();
    const station = ship.warshipState().patrolTile;
    const hers = guide?.warshipState().patrolTile;
    if (
      guide === null ||
      !guide.isActive() ||
      station === undefined ||
      hers === undefined ||
      !sea.isOnPassage(guide)
    ) {
      this.place = null;
      return null;
    }
    const by = sea.pilotOf(guide);
    const pilot = sea.pilotOf(ship);
    const place = (this.place ??= [
      mg.x(pilot) - mg.x(by),
      mg.y(pilot) - mg.y(by),
    ]);
    const dx = mg.x(station) - mg.x(hers) - place[0];
    const dy = mg.y(station) - mg.y(hers) - place[1];
    const far = Math.sqrt(dx * dx + dy * dy);
    const left = Math.sqrt(mg.euclideanDistSquared(guide.tile(), hers));
    const ticks = Math.max(1, (left - SHIFTED) / HULLS[guide.type()]!.top);
    const k = Math.min(1, Math.max(SHIFT, far / ticks) / Math.max(0.01, far));
    place[0] += dx * k;
    place[1] += dy * k;
    this.standOff(guide, place);
    const x = mg.x(by) + Math.round(place[0]);
    const y = mg.y(by) + Math.round(place[1]);
    if (!mg.isValidCoord(x, y)) return null;
    const tile = mg.ref(x, y);
    if (
      !mg.isWater(tile) ||
      mg.isClosedWater(tile) ||
      mg.isSolidIce(tile) ||
      mg.euclideanDistSquared(ship.tile(), tile) > ASTRAY * ASTRAY ||
      (underCoastalGuns(mg, ship.owner(), tile) &&
        !underCoastalGuns(mg, ship.owner(), ship.tile())) ||
      !hasWaterLineOfSight(mg, ship.tile(), tile)
    ) {
      this.place = null;
      return null;
    }
    this.pace = this.top;
    return { tile, guide };
  }

  /** On its way past her, it goes round her: longer than wide, as she is. */
  private standOff(guide: Unit, place: [number, number]): void {
    const hers = HULLS[guide.type()]!;
    const mine = HULLS[this.ship.type()]!;
    const { cosine, sine } = this.mg.sea().bowOf(guide);
    const long = (hers.length + mine.length) / 2 + BERTH;
    const wide = (hers.width + mine.width) / 2 + BERTH;
    const ahead = (place[0] * cosine + place[1] * sine) / long;
    const across = (place[1] * cosine - place[0] * sine) / wide;
    const d = Math.sqrt(ahead * ahead + across * across);
    if (d >= 1) return;
    const side = d < 0.1 ? (this.ship.id() % 2 === 0 ? 1 : -1) : across / d;
    const on = d < 0.1 ? 0 : (ahead / d) * long;
    place[0] = on * cosine - side * wide * sine;
    place[1] = on * sine + side * wide * cosine;
  }

  /** Tiles a tick, once it has gathered way. */
  speed(): number {
    return this.top / 2;
  }

  /** Whether it goes faster than when it fights. */
  hasWay(): boolean {
    return this.pace > seaPace(this.ship.type()).fight;
  }

  /** It stops, fights, or breaks ice: it has to gather way again. */
  slow(): void {
    this.pace = this.top = seaPace(this.ship.type()).fight;
    this.lookAt = 0;
    this.bound = null;
    this.leave();
  }

  /** It goes its own way. */
  private leave(): void {
    this.guide = null;
    this.place = null;
  }

  private topPace(): number {
    const { mg, ship } = this;
    const owner = ship.owner();
    const own = seaPace(ship.type());
    const station = ship.warshipState().patrolTile;
    let pace = own.alone;
    let guide: Unit | null = null;
    for (const { unit, distSquared } of mg.nearbyUnits(
      ship.tile(),
      ENEMY_CLOSE,
      SAILORS,
    )) {
      if (unit === ship || !unit.isActive()) continue;
      const state = unit.warshipState();
      if (unit.owner() !== owner) {
        if (
          state.state !== "docked" &&
          (unit.type() !== UnitType.Submarine || unit.isTargetable()) &&
          engages(mg, owner, unit)
        ) {
          this.leave();
          return own.company;
        }
        continue;
      }
      if (
        distSquared <= COMPANY_RANGE * COMPANY_RANGE &&
        state.state === "patrolling" &&
        this.sailsAlong(unit.tile(), state.patrolTile, station)
      ) {
        pace = Math.min(pace, own.company, seaPace(unit.type()).company);
        if (SeaTraffic.goesBefore(unit, guide ?? ship)) guide = unit;
      }
    }
    // All of them go by the same ship, however far she is, until she is there.
    if (guide !== null) guide = mg.sea().guideOf(guide) ?? guide;
    else if (this.goesOnWith(this.guide)) guide = this.guide;
    if (guide !== this.guide) this.place = null;
    this.guide = guide;
    return pace;
  }

  /** Whether the ship it keeps its place beside hasn't come there yet. */
  private goesOnWith(guide: Unit | null): boolean {
    if (!guide?.isActive() || !this.mg.sea().isOnPassage(guide)) return false;
    const { state, patrolTile } = guide.warshipState();
    const station = this.ship.warshipState().patrolTile;
    return (
      state === "patrolling" &&
      patrolTile !== undefined &&
      station !== undefined &&
      this.mg.euclideanDistSquared(patrolTile, station) <=
        COMPANY_RANGE * COMPANY_RANGE
    );
  }

  /** Whether a sister ship is on its way to the same place. */
  private sailsAlong(
    from: TileRef,
    to: TileRef | undefined,
    station: TileRef | undefined,
  ): boolean {
    if (to === undefined || station === undefined) return false;
    const near = COMPANY_RANGE * COMPANY_RANGE;
    return (
      this.mg.isValidRef(to) &&
      this.mg.isValidRef(station) &&
      this.mg.euclideanDistSquared(to, station) <= near &&
      this.mg.euclideanDistSquared(from, to) > near
    );
  }

  /** Null at its fighting pace: nothing to remember. */
  state(w: SnapshotWriter): CruiseState | null {
    if (this.lookAt === 0) return null;
    return {
      pace: this.pace,
      top: this.top,
      lookAt: this.lookAt,
      ...(this.bound === null ? {} : { bound: this.bound }),
      ...(this.guide?.isActive()
        ? {
            guide: w.unit(this.guide),
            ...(this.place !== null ? { place: this.place } : {}),
          }
        : {}),
    };
  }

  restore(s: CruiseState | undefined, r: SnapshotReader): this {
    if (s === undefined) return this;
    this.pace = s.pace;
    this.top = s.top;
    this.lookAt = s.lookAt;
    this.bound = s.bound ?? null;
    // Absent when it sails alone, and in older saves.
    this.guide = s.guide === undefined ? null : r.unit(s.guide);
    this.place = s.place === undefined ? null : [s.place[0], s.place[1]];
    return this;
  }
}

export const CruiseStateSchema = z.object({
  pace: zInt(),
  top: zInt(),
  lookAt: zInt(),
  bound: zTile().optional(),
  guide: zRef().optional(),
  place: z.array(zFinite()).length(2).optional(),
});
type CruiseState = z.infer<typeof CruiseStateSchema>;

/** What a ship's snapshot keeps of its pace: nothing when it is at rest. */
export function cruiseState(
  cruise: Cruise | undefined,
  w: SnapshotWriter,
): {
  cruise?: CruiseState;
} {
  const state = cruise?.state(w) ?? null;
  return state === null ? {} : { cruise: state };
}
