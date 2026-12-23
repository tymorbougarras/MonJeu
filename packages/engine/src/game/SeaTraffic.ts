import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  HULL_PARTS,
  type ShipHull,
} from "@sovnation/engine-api/game/GameUpdates";
import { cosTurn, PI } from "@sovnation/engine-lib/DetMath";
import { Helm, HelmStateSchema } from "@sovnation/engine-lib/sea/Helm";
import { FLEET, HULLS } from "@sovnation/engine-lib/sea/Hulls";
import { type Bars, SeaLanes } from "@sovnation/engine-lib/sea/SeaLanes";
import { zInt, zRef, zTile } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { SnapshotReader, SnapshotWriter } from "../snapshot/SnapshotContext";
import { underCoastalGuns } from "./CoastalToll";
import type { Game, Unit } from "./Game";

/**
 * SovNation: the ships of the fleets on the water. Each has a pilot, that its
 * orders and its fights send from tile to tile, and a hull that follows: it
 * turns in a curve, gathers way, and touches no other. A ship is where its hull
 * is, for its guns and those of the others as well as on the screen. Its pilot
 * never gets far ahead: it waits for it.
 */

/** A pilot this far ahead waits for the hull: tiles, and that many more for
 *  each tile a tick of a ship at full speed. */
const LEASH = 9;
const LEASH_WAY = 3;
/** A hull this close to its pilot's place is there (tiles). */
const THERE = 3;
/** Others in its way, so many of its lengths off will do. */
const ALONGSIDE = 1.6;
/** Radians a hull turns by, and tiles it moves, that are worth telling. */
const TELLS_TURN = 0.01;
const TELLS_MOVE = 0.05;

/** What the screens are told of a hull: rounded down, it stays on its tile. */
function told({ x, y, heading }: Helm): ShipHull {
  return {
    x: Math.floor(x * HULL_PARTS.x) / HULL_PARTS.x,
    y: Math.floor(y * HULL_PARTS.y) / HULL_PARTS.y,
    heading: Math.round(heading * HULL_PARTS.heading) / HULL_PARTS.heading,
  };
}

/** Past this turn of the bow towards its way (radians) a pilot left behind by
 *  a ship that comes about goes on from her bow, this far ahead (tiles). */
const COMES_ABOUT = 1.6;
const OFF_ITS_WAY = 0.5;
const OFF_THE_BOW = 12;
/** Not twice in so many ticks: its way is looked for again. */
const RESEATS = 15;

/** How a ship goes to the tile its pilot is on. */
export interface Under {
  /** On its way somewhere: others may keep their place beside it. */
  passage?: boolean;
  /** The ship it keeps its own place beside. */
  guide?: Unit | null;
}

interface Sailor {
  ship: Unit;
  helm: Helm;
  pilot: TileRef;
  /** Where the hull was put last: anywhere else, somebody else moved it. */
  at: TileRef;
  waits: boolean;
  onPassage: boolean;
  guide: Unit | null;
  reseatAt: number;
}

/** Ships in each other's way are looked for this often (ticks)... */
const SWAPS = 10;
/** ...this far around, and swap their posts to spare that many tiles. */
const SWAP_RANGE = 40;
const SWAP_GAIN = 10;

const TURN = 2 * PI;

const RANK = new Map<UnitType, number>(FLEET.map((type, i) => [type, i]));

export class SeaTraffic {
  private readonly lanes = new SeaLanes();
  /** The greatest first, then the oldest. */
  private crews: Sailor[] = [];
  private readonly byShip = new Map<Unit, Sailor>();

  constructor(private readonly mg: Game) {
    this.lanes.setShores((x, y) => !this.isSea(x, y));
  }

  /** The greater first, then the older: who goes before the other. */
  static goesBefore(a: Unit, b: Unit): boolean {
    const mine = RANK.get(a.type())!;
    const theirs = RANK.get(b.type())!;
    return mine < theirs || (mine === theirs && a.id() < b.id());
  }

  private isSea(x: number, y: number): boolean {
    const { mg } = this;
    if (!mg.isValidCoord(x, y)) return false;
    const tile = mg.ref(x, y);
    return mg.isWater(tile) && !mg.isSolidIce(tile);
  }

  /** Where the pilot of this ship is: where its way goes on from. */
  pilotOf(ship: Unit): TileRef {
    const crew = this.byShip.get(ship);
    if (crew === undefined || crew.at !== ship.tile()) return ship.tile();
    return crew.pilot;
  }

  /** Whether the hull follows closely enough for the pilot to go on. */
  isClose(ship: Unit): boolean {
    const crew = this.byShip.get(ship);
    if (crew === undefined || crew.at !== ship.tile()) return true;
    const { hull } = crew.helm;
    const leash = LEASH + LEASH_WAY * hull.top;
    crew.waits = this.gap(crew) > leash * leash;
    return !crew.waits;
  }

  /** Which way it heads: a vector of length 1. */
  bowOf(ship: Unit): { cosine: number; sine: number } {
    return this.byShip.get(ship)?.helm ?? { cosine: 1, sine: 0 };
  }

  /** Whether the hull has come to where its pilot is, or as near to it as the
   *  ships that lie there already let it. */
  isThere(ship: Unit): boolean {
    const crew = this.byShip.get(ship);
    if (crew === undefined) return true;
    const { helm } = crew;
    const near = helm.isLying ? helm.hull.length * ALONGSIDE : THERE;
    return this.gap(crew) <= near * near;
  }

  /** Whether the ship is within `far` tiles of `tile`, or lies as near as it
   *  can get. */
  hasCome(ship: Unit, tile: TileRef, far: number): boolean {
    const { mg } = this;
    if (mg.euclideanDistSquared(this.pilotOf(ship), tile) > far * far) {
      return false;
    }
    return (
      mg.euclideanDistSquared(ship.tile(), tile) <= far * far ||
      this.isThere(ship)
    );
  }

  private gap({ helm, pilot }: Sailor): number {
    const dx = this.mg.x(pilot) - helm.x;
    const dy = this.mg.y(pilot) - helm.y;
    return dx * dx + dy * dy;
  }

  /** Whether this ship is on its way somewhere, for others to go with. */
  isOnPassage(ship: Unit): boolean {
    return this.byShip.get(ship)?.onPassage ?? false;
  }

  /** The ship this one keeps its place beside, if any. */
  guideOf(ship: Unit): Unit | null {
    const guide = this.byShip.get(ship)?.guide ?? null;
    return guide?.isActive() ? guide : null;
  }

  /** The pilot goes on to `tile`, and the ship after it. */
  sail(ship: Unit, tile: TileRef, under: Under = {}): void {
    let crew = this.byShip.get(ship);
    if (crew === undefined) {
      if (tile === ship.tile()) return;
      crew = this.enlist(ship);
    } else if (crew.at !== ship.tile()) {
      this.settle(crew);
    }
    crew.pilot = tile;
    crew.onPassage = under.passage ?? false;
    crew.guide = under.guide ?? null;
  }

  /** It holds still, as soon as it has lost its way. */
  hold(ship: Unit): void {
    const crew = this.byShip.get(ship);
    if (crew === undefined) return;
    crew.pilot = ship.tile();
    crew.onPassage = false;
    crew.guide = null;
  }

  private enlist(ship: Unit): Sailor {
    const helm = new Helm(HULLS[ship.type()]!, this.lanes);
    const crew = {
      ship,
      helm,
      pilot: ship.tile(),
      at: ship.tile(),
      waits: false,
      onPassage: false,
      guide: null,
      reseatAt: 0,
    };
    this.settle(crew);
    this.byShip.set(ship, crew);
    const i = this.crews.findIndex((other) =>
      SeaTraffic.goesBefore(ship, other.ship),
    );
    this.crews.splice(i < 0 ? this.crews.length : i, 0, crew);
    return crew;
  }

  /** It is there, and was nowhere else. */
  private settle(crew: Sailor): void {
    const tile = crew.ship.tile();
    crew.helm.rest(this.mg.x(tile), this.mg.y(tile));
    crew.at = crew.pilot = tile;
  }

  /** Every hull follows its pilot, once a tick. */
  tick(): void {
    const { mg } = this;
    const tick = mg.ticks();
    this.strikeOffTheLost();
    if (tick % SWAPS === 0) this.swapPosts();
    for (const crew of this.crews) crew.helm.bars = this.barsOf(crew);
    for (const crew of this.crews) {
      const { ship, helm } = crew;
      if (crew.at !== ship.tile()) this.settle(crew);
      if (crew.waits && crew.onPassage) this.reseat(crew, tick);
      const guide = crew.guide === null ? null : this.byShip.get(crew.guide);
      helm.leader = guide?.helm ?? null;
      const { x, y, heading } = helm;
      helm.steer(mg.x(crew.pilot), mg.y(crew.pilot), tick, crew.waits);
      crew.waits = false;
      const tile = mg.ref(Math.round(helm.x), Math.round(helm.y));
      const moves = tile !== crew.at && mg.isWater(tile);
      if (
        !moves &&
        Math.abs(helm.x - x) + Math.abs(helm.y - y) < TELLS_MOVE &&
        Math.abs(helm.heading - heading) < TELLS_TURN
      ) {
        continue;
      }
      ship.setHull(told(helm));
      if (moves) {
        crew.at = tile;
        ship.move(tile);
      } else {
        ship.touch();
      }
    }
  }

  /**
   * Two sister ships sent off together, each in the other's way: they swap
   * their posts when it makes both ways shorter.
   */
  private swapPosts(): void {
    const { mg } = this;
    for (const { ship, helm } of this.crews) {
      if (!helm.isHeldUp) continue;
      const mine = ship.warshipState();
      if (mine.state !== "patrolling" || mine.patrolTile === undefined)
        continue;
      const here = ship.tile();
      let best = -SWAP_GAIN * SWAP_GAIN;
      let sister: Unit | null = null;
      for (const { unit } of mg.nearbyUnits(here, SWAP_RANGE, ship.type())) {
        if (unit === ship || unit.owner() !== ship.owner()) continue;
        const { state, patrolTile } = unit.warshipState();
        if (
          state !== "patrolling" ||
          patrolTile === undefined ||
          unit.missionId() !== ship.missionId() ||
          unit.orderedAt() !== ship.orderedAt()
        ) {
          continue;
        }
        const more =
          mg.euclideanDistSquared(here, patrolTile) +
          mg.euclideanDistSquared(unit.tile(), mine.patrolTile) -
          mg.euclideanDistSquared(here, mine.patrolTile) -
          mg.euclideanDistSquared(unit.tile(), patrolTile);
        if (more < best || (more === best && sister === null)) {
          best = more;
          sister = unit;
        }
      }
      if (sister === null) continue;
      const { patrolTile } = sister.warshipState();
      for (const [who, post] of [
        [ship, patrolTile],
        [sister, mine.patrolTile],
      ] as const) {
        who.updateWarshipState({ patrolTile: post });
        who.setTargetTile(undefined);
      }
    }
  }

  /** The guns its pilot keeps clear of: its hull doesn't swing under them. */
  private barsOf({ ship, pilot, at }: Sailor): Bars | null {
    const { mg } = this;
    const owner = ship.owner();
    const isUnder = (tile: TileRef) => underCoastalGuns(mg, owner, tile);
    if (isUnder(pilot) || isUnder(at)) return null;
    return (x, y) => {
      const [tx, ty] = [Math.round(x), Math.round(y)];
      return mg.isValidCoord(tx, ty) && isUnder(mg.ref(tx, ty));
    };
  }

  /**
   * A ship sent back the way it came is far off its old way once it has come
   * about: rather than back to it, the pilot goes on from its bow.
   */
  private reseat(crew: Sailor, tick: number): void {
    const { mg } = this;
    const { helm, pilot } = crew;
    if (crew.guide !== null || tick < crew.reseatAt) return;
    const dx = mg.x(pilot) - helm.x;
    const dy = mg.y(pilot) - helm.y;
    const far = Math.sqrt(dx * dx + dy * dy);
    const ahead = (dx * helm.cosine + dy * helm.sine) / far;
    if (
      ahead < cosTurn(COMES_ABOUT / TURN) ||
      ahead > cosTurn(OFF_ITS_WAY / TURN)
    )
      return;
    // Between its bow and its pilot.
    const bx = helm.cosine + dx / far;
    const by = helm.sine + dy / far;
    const k = OFF_THE_BOW / Math.sqrt(bx * bx + by * by);
    const x = helm.x + bx * k;
    const y = helm.y + by * k;
    if (!this.lanes.isWater(x, y)) return;
    if (!this.lanes.isClear(helm.x, helm.y, x, y)) return;
    crew.pilot = mg.ref(Math.round(x), Math.round(y));
    crew.reseatAt = tick + RESEATS;
  }

  private strikeOffTheLost(): void {
    if (this.crews.every(({ ship }) => ship.isActive())) return;
    this.crews = this.crews.filter(({ ship, helm }) => {
      if (ship.isActive()) return true;
      helm.isGone = true;
      this.lanes.forget(helm);
      this.byShip.delete(ship);
      return false;
    });
  }

  snapshot(w: SnapshotWriter): SeaTrafficState {
    const crews = this.crews.filter(({ ship }) => ship.isActive());
    const ids = new Map(crews.map(({ helm, ship }) => [helm, ship.id()]));
    return crews.map(({ ship, helm, pilot, onPassage, guide, reseatAt }) => ({
      ship: w.unit(ship),
      pilot,
      onPassage,
      guide: guide?.isActive() ? w.unit(guide) : null,
      reseatAt,
      helm: helm.state((other) => ids.get(other) ?? null),
    }));
  }

  /** `ticks`: how many the game has run, one more than the last it was in. */
  restore(state: SeaTrafficState, r: SnapshotReader, ticks: number): void {
    const helms = new Map<number, Helm>();
    this.crews = state.map(({ ship: ref, guide, helm: _, ...known }) => {
      const ship = r.unit(ref);
      const helm = new Helm(HULLS[ship.type()]!, this.lanes);
      const crew: Sailor = {
        ...known,
        ship,
        helm,
        at: ship.tile(),
        waits: false,
        guide: guide === null ? null : r.unit(guide),
      };
      this.byShip.set(ship, crew);
      helms.set(ship.id(), helm);
      return crew;
    });
    state.forEach(({ helm }, i) => {
      const crew = this.crews[i];
      crew.helm.restore(helm, (id) => helms.get(id) ?? null);
      // The others steer by who follows whom, before it is their turn.
      crew.helm.leader = helms.get(crew.guide?.id() ?? -1) ?? null;
      crew.ship.setHull(told(crew.helm));
      this.lanes.add(crew.helm, ticks - 1);
    });
  }
}

export const SeaTrafficStateSchema = z.array(
  z.object({
    ship: zRef(),
    pilot: zTile(),
    onPassage: z.boolean(),
    guide: zRef().nullable(),
    reseatAt: zInt(),
    helm: HelmStateSchema,
  }),
);
type SeaTrafficState = z.infer<typeof SeaTrafficStateSchema>;
