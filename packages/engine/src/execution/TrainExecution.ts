import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { TrainType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  MotionPlanRecord,
  trainRoom,
} from "@sovnation/engine-lib/game/MotionPlans";
import {
  zInt,
  zPlayerRef,
  zRef,
  zTiles,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player, Unit } from "../game/Game";
import { RailNetwork } from "../game/RailNetwork";
import { getOrientedRailroad, OrientedRailroad } from "../game/Railroad";
import { anyRailShut, railShutUntil } from "../game/ShutRails";
import { TrainStation } from "../game/TrainStation";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** The ticks a train takes to stand, at the least: told later that the rails
 *  ahead are shut, it is over them before the water is. */
const BRAKES = 12;
/** Tiles that one train needs, when several wait for the same rails. */
const QUEUE = 20;

/** SovNation: a wait on its way (TrainHoldsPlan). */
interface Hold {
  /** Where in the path the railroad begins that it waits for. */
  gate: number;
  /** Where in the path it stands: there, or behind those that wait there. */
  at: number;
  /** The tick it was told at, and the one it goes on at. */
  from: number;
  until: number;
}

export class TrainExecution implements Execution {
  private active = true;
  private mg: Game | null = null;
  private train: Unit | null = null; // primary unit
  private cars: Unit[] = []; // stored back to front
  private hasCargo: boolean = false;
  private currentTile: number = 0;
  private spacing = 2;
  private usedTiles: TileRef[] = []; // used for cars behind
  private stations: TrainStation[] = [];
  private currentRailroad: OrientedRailroad | null = null;
  private speed: number = 2;
  private _tradeStopsVisited: number = 0;
  private pathTiles: TileRef[] = [];
  private pathIndex: number = 0;
  /** All the waits it was told of. */
  private holds: Hold[] = [];
  /** When it left, in its plan; null: a train of an older save. */
  private startTick: number | null = null;

  constructor(
    private railNetwork: RailNetwork,
    private player: Player,
    private source: TrainStation,
    private destination: TrainStation,
    private numCars: number,
  ) {}

  public owner(): Player {
    return this.player;
  }

  public tradeStopsVisited(): number {
    return this._tradeStopsVisited;
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    const stations = this.railNetwork.findStationsPath(
      this.source,
      this.destination,
    );
    if (!stations || stations.length <= 1) {
      this.active = false;
      return;
    }

    this.stations = stations;
    // The whole line first: a train that could not leave would stand at its
    // station for ever.
    const segments: OrientedRailroad[] = [];
    for (let i = 0; i + 1 < stations.length; i++) {
      const segment = getOrientedRailroad(stations[i], stations[i + 1]);
      if (segment === null) {
        this.active = false;
        return;
      }
      // Under water or on fire: the next one leaves once it is over.
      if (railShutUntil(mg, segment.getState().railroad) > 0) {
        this.active = false;
        return;
      }
      segments.push(segment);
    }
    this.currentRailroad = segments[0];

    const spawn = this.player.canBuild(UnitType.Train, this.stations[0].tile());
    if (spawn === false) {
      console.warn(`cannot build train`);
      this.active = false;
      return;
    }
    this.train = this.createTrainUnits(spawn);

    const pathTiles: TileRef[] = [];
    for (const segment of segments) pathTiles.push(...segment.getTiles());
    const startTile = this.train.tile();
    if (pathTiles.length === 0 || pathTiles[0] !== startTile) {
      pathTiles.unshift(startTile);
      this.pathIndex = 1;
      this.currentTile = -1;
    }
    this.pathTiles = pathTiles;
    this.startTick = ticks + 1;
    this.mg.recordMotionPlan(this.plan(this.train, this.startTick));
  }

  /** Where the train goes, had it left its first station at `startTick`. */
  private plan(train: Unit, startTick: number): MotionPlanRecord {
    return {
      kind: "train",
      engineUnitId: train.id(),
      carUnitIds: this.cars.map((c) => c.id()),
      planId: 1 + this.holds.length,
      startTick,
      speed: this.speed,
      spacing: this.spacing,
      path: this.pathTiles,
      stops: this.stops(),
      holds: this.waits(),
    };
  }

  private waits(): number[] {
    return this.holds.flatMap(({ at, from, until }) => [at, from, until]);
  }

  /** How many tiles of its path are behind the engine. */
  private gone(): number {
    return this.pathIndex + this.currentTile;
  }

  /** Looks whether the rails ahead are shut, and plans to wait before them. */
  private lookAhead(ticks: number): void {
    const { mg, stations } = this;
    if (mg === null || this.currentRailroad === null || !anyRailShut(mg)) {
      return;
    }
    const gone = this.gone();
    // Standing before a railroad, it is counted as on it already.
    const stands =
      this.currentTile === 0 && this.holds.some((h) => h.at === gone);
    let gate = this.pathIndex;
    let told = false;
    for (let i = 0; i + 1 < stations.length; i++) {
      const rail = stations[i].getRailroadTo(stations[i + 1]);
      if (rail === null) break;
      if (i > 0 || stands) {
        const until = railShutUntil(mg, rail);
        if (until > ticks && this.hold(gate, until, ticks)) told = true;
      }
      gate += rail.tiles.length;
    }
    if (!told) return;
    mg.recordMotionPlan({
      kind: "holds",
      engineUnitId: this.train!.id(),
      planId: 1 + this.holds.length,
      holds: this.waits(),
    });
  }

  /** Plans to wait before `gate` until that tick. False: nothing new. */
  private hold(gate: number, until: number, ticks: number): boolean {
    const gone = this.gone();
    const mine = this.holds.filter((h) => h.gate === gate);
    if (mine.some((h) => h.until >= until)) return false;
    let at = mine[0]?.at ?? NaN;
    if (mine.length === 0) {
      const queue = this.waitingAt(this.pathTiles[gate], ticks);
      at = Math.max(gate - queue * QUEUE, gone + BRAKES * this.speed);
      if (at > gate) return false;
    }
    // Over by the time it is there.
    if (ticks + (at - gone) / this.speed >= until) return false;
    this.startTick ??= ticks - Math.floor(Math.max(0, gone) / this.speed);
    this.holds.push({ gate, at, from: ticks, until });
    return true;
  }

  /** How many others wait, or will, for the railroad that begins there. */
  private waitingAt(tile: TileRef, ticks: number): number {
    let n = 0;
    for (const e of this.mg!.executions()) {
      if (e === this || !(e instanceof TrainExecution) || !e.active) continue;
      const there = (h: Hold) =>
        h.until > ticks && e.pathTiles[h.gate] === tile && e.gone() <= h.gate;
      if (e.holds.some(there)) n++;
    }
    return n;
  }

  /**
   * Where in pathTiles the railroad it is on begins, unless it is the first,
   * and each one after it; then the end. Those behind it no longer matter.
   */
  private stops(): number[] {
    let at = this.pathIndex;
    const stops: number[] = at > 0 ? [at] : [];
    for (let i = 0; i + 1 < this.stations.length; i++) {
      const rail = getOrientedRailroad(this.stations[i], this.stations[i + 1]);
      if (rail === null) break;
      at += rail.getTiles().length;
      if (at < this.pathTiles.length) stops.push(at);
    }
    stops.push(this.pathTiles.length);
    return stops;
  }

  /**
   * The plan again, for a view that never saw the train leave (a restored
   * game). Null when there is nothing to tell. `ticks`: the tick about to
   * run, before the train's move.
   */
  motionPlanAt(ticks: number): MotionPlanRecord | null {
    if (this.train === null || !this.active || !this.train.isActive()) {
      return null;
    }
    const gone = Math.max(0, this.gone());
    const left =
      this.holds.length > 0 && this.startTick !== null
        ? this.startTick
        : ticks - Math.floor(gone / this.speed);
    return this.plan(this.train, left);
  }

  tick(ticks: number): void {
    if (this.train === null) {
      throw new Error("Not initialized");
    }

    if (!this.train.isActive()) {
      this.deleteTrain();
      return;
    }

    this.reconcileCurrentRailroadSplit();

    if (!this.activeSourceOrDestination()) {
      this.deleteTrain();
      return;
    }

    this.lookAhead(ticks);
    const { speed } = this;
    const room =
      this.holds.length === 0
        ? speed
        : trainRoom(this.waits(), this.gone(), speed, ticks + 1);
    if (room === 0) return;
    const tile = this.getNextTile(room);
    if (tile) {
      this.updateCarsPositions(tile);
    } else {
      this.targetReached();
      this.deleteTrain();
    }
  }

  loadCargo() {
    if (this.hasCargo || this.train === null) {
      return;
    }
    this.hasCargo = true;
    // Starts at 1: don't load tail engine
    for (let i = 1; i < this.cars.length; i++) {
      this.cars[i].setLoaded(true);
    }
  }

  private targetReached() {
    if (this.train === null) {
      return;
    }
    this.train.setReachedTarget();
    this.cars.forEach((car: Unit) => {
      car.setReachedTarget();
    });
  }

  private createTrainUnits(tile: TileRef): Unit {
    const train = this.player.buildUnit(UnitType.Train, tile, {
      targetUnit: this.destination.unit,
      trainType: TrainType.Engine,
    });
    // Tail is also an engine, just for cosmetics
    this.cars.push(
      this.player.buildUnit(UnitType.Train, tile, {
        targetUnit: this.destination.unit,
        trainType: TrainType.TailEngine,
      }),
    );
    for (let i = 0; i < this.numCars; i++) {
      this.cars.push(
        this.player.buildUnit(UnitType.Train, tile, {
          trainType: TrainType.Carriage,
          loaded: this.hasCargo,
        }),
      );
    }
    return train;
  }

  private deleteTrain() {
    this.active = false;
    if (this.train?.isActive()) {
      this.train.delete(false);
    }
    for (const car of this.cars) {
      if (car.isActive()) {
        car.delete(false);
      }
    }
  }

  private activeSourceOrDestination(): boolean {
    return (
      this.stations.length > 1 &&
      this.stations[1].isActive() &&
      this.stations[0].isActive()
    );
  }

  /**
   * Save the tiles the train go through so the cars can reuse them
   * Don't simply save the tiles the engine uses, otherwise the spacing will be dictated by the train speed
   */
  private saveTraversedTiles(from: number, speed: number) {
    if (!this.currentRailroad) {
      return;
    }
    let tileToSave: number = from;
    for (
      let i = 0;
      i < speed && tileToSave < this.currentRailroad.getTiles().length;
      i++
    ) {
      const tile =
        tileToSave < 0
          ? this.pathTiles[tileToSave + this.pathIndex]
          : this.currentRailroad.getTiles()[tileToSave];
      this.saveTile(tile);
      tileToSave = tileToSave + 1;
    }
  }

  private saveTile(tile: TileRef) {
    this.usedTiles.push(tile);
    if (this.usedTiles.length > this.cars.length * this.spacing + 3) {
      this.usedTiles.shift();
    }
  }

  private updateCarsPositions(newTile: TileRef) {
    if (this.cars.length > 0) {
      for (let i = this.cars.length - 1; i >= 0; --i) {
        const carTileIndex = (i + 1) * this.spacing + 2;
        // A car can be destroyed on its own (a nuke) while the engine runs on.
        if (this.usedTiles.length > carTileIndex && this.cars[i].isActive()) {
          this.cars[i].move(this.usedTiles[carTileIndex]);
        }
      }
    }
    if (this.train !== null) {
      this.train.move(newTile);
    }
  }

  private nextStation(): boolean {
    if (this.stations.length > 2) {
      this.pathIndex += this.currentRailroad?.getTiles().length ?? 0;
      this.stations.shift();
      const railRoad =
        getOrientedRailroad(this.stations[0], this.stations[1]) ??
        this.resolveSplitRailroad();
      if (railRoad) {
        this.currentRailroad = railRoad;
        return true;
      }
    }
    return false;
  }

  private resolveSplitRailroad(): OrientedRailroad | null {
    const [station0, station1] = this.stations;
    const path = this.railNetwork.findStationsPath(station0, station1);
    if (!path || path.length <= 2) return null;
    let cursor = this.pathIndex;
    for (let i = 0; i < path.length - 1; i++) {
      const segment = getOrientedRailroad(path[i], path[i + 1]);
      if (!segment) return null;
      for (const tile of segment.getTiles()) {
        if (this.pathTiles[cursor++] !== tile) {
          return null;
        }
      }
    }
    this.stations.splice(0, 2, ...path);
    return getOrientedRailroad(this.stations[0], this.stations[1]);
  }

  /**
   * Reconcile a split of the railroad currently occupied by the train. The
   * client keeps following the original motion plan, so only replacement
   * segments whose concatenated tiles exactly match that plan are accepted.
   */
  private reconcileCurrentRailroadSplit(): void {
    if (this.currentRailroad === null || this.stations.length < 2) return;

    const [station0, station1] = this.stations;
    if (station0.getRailroadTo(station1) !== null) return;

    const path = this.railNetwork.findStationsPath(station0, station1);
    if (!path || path.length <= 2) return;

    const segments: OrientedRailroad[] = [];
    let cursor = this.pathIndex;
    for (let i = 0; i < path.length - 1; i++) {
      const segment = getOrientedRailroad(path[i], path[i + 1]);
      if (!segment) return;
      segments.push(segment);
      for (const tile of segment.getTiles()) {
        if (this.pathTiles[cursor++] !== tile) return;
      }
    }

    const oldTiles = this.currentRailroad.getTiles();
    if (cursor !== this.pathIndex + oldTiles.length) return;

    // Drop replacement stations whose stop boundary is already behind the
    // engine. A station exactly at the engine remains so stationReached() can
    // process it normally and award gold once.
    let activeSegment = 0;
    let segmentStart = 0;
    let boundary = 0;
    for (let i = 0; i < segments.length - 1; i++) {
      boundary += segments[i].getTiles().length;
      const stopIndex = this.stopIndexAtBoundary(
        path[i + 1],
        oldTiles,
        boundary,
      );
      if (this.currentTile <= stopIndex) break;
      activeSegment = i + 1;
      segmentStart = boundary;
    }

    this.pathIndex += segmentStart;
    this.currentTile -= segmentStart;
    this.currentRailroad = segments[activeSegment];
    this.stations.splice(0, 2, ...path.slice(activeSegment));
  }

  /**
   * Railroad segments can meet on either side of the station building tile.
   * Pick the adjacent rail tile closest to the station to determine the exact
   * engine position at which that stop is reached.
   */
  private stopIndexAtBoundary(
    station: TrainStation,
    tiles: readonly TileRef[],
    boundary: number,
  ): number {
    if (this.mg === null) throw new Error("Not initialized");

    const before = boundary - 1;
    const after = boundary;
    const stationX = this.mg.x(station.tile());
    const stationY = this.mg.y(station.tile());
    const distanceSquared = (index: number) => {
      const dx = this.mg!.x(tiles[index]) - stationX;
      const dy = this.mg!.y(tiles[index]) - stationY;
      return dx * dx + dy * dy;
    };

    return distanceSquared(before) <= distanceSquared(after) ? before : after;
  }

  private canTradeWithDestination() {
    return (
      this.stations.length > 1 && this.stations[1].tradeAvailable(this.player)
    );
  }

  /** `speed`: how many tiles further on. */
  private getNextTile(speed: number): TileRef | null {
    if (this.currentRailroad === null || !this.canTradeWithDestination()) {
      return null;
    }
    this.saveTraversedTiles(this.currentTile, speed);
    this.currentTile = this.currentTile + speed;
    const leftOver = this.currentTile - this.currentRailroad.getTiles().length;
    if (leftOver >= 0) {
      // Station reached, pick the next station
      this.stationReached();
      if (!this.nextStation()) {
        return null; // Destination reached (or no valid connection)
      }
      this.currentTile = leftOver;
      this.saveTraversedTiles(0, leftOver);
    }
    return this.currentRailroad.getTiles()[this.currentTile];
  }

  private stationReached() {
    if (this.mg === null || this.player === null) {
      throw new Error("Not initialized");
    }
    this.stations[1].onTrainStop(this);
    const stationType = this.stations[1].unit.type();
    if (stationType === UnitType.City || stationType === UnitType.Port) {
      this._tradeStopsVisited++;
    }
    return;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    if (this.railNetwork !== w.game.railNetwork()) {
      throw new Error("TrainExecution: only the game's rail network is stored");
    }
    const rr = this.currentRailroad?.getState() ?? null;
    return TrainExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== null,
      train: w.unitOrNull(this.train),
      cars: this.cars.map((c) => w.unit(c)),
      hasCargo: this.hasCargo,
      currentTile: this.currentTile,
      spacing: this.spacing,
      usedTiles: w.tiles(this.usedTiles),
      stations: this.stations.map((st) => w.station(st)),
      currentRailroad:
        rr === null
          ? null
          : { railroad: w.railroad(rr.railroad), forward: rr.forward },
      speed: this.speed,
      tradeStopsVisited: this._tradeStopsVisited,
      pathTiles: w.tiles(this.pathTiles),
      pathIndex: this.pathIndex,
      player: w.player(this.player),
      source: w.station(this.source),
      destination: w.station(this.destination),
      numCars: this.numCars,
      holds: this.holds.map((h) => ({ ...h })),
      startTick: this.startTick,
    });
  }

  restoreSnapshot(s: TrainExecutionState, r: SnapshotReader): void {
    this.active = s.active;
    this.mg = s.initialized ? r.game : null;
    this.train = r.unitOrNull(s.train);
    this.cars = s.cars.map((i) => r.unit(i));
    this.hasCargo = s.hasCargo;
    this.currentTile = s.currentTile;
    this.spacing = s.spacing;
    this.usedTiles = Array.from(s.usedTiles);
    this.stations = s.stations.map((i) => r.station(i));
    // Railroads are filled before executions, so the constructor can read
    // the railroad's tiles (a forward one shares its array, as when live).
    this.currentRailroad =
      s.currentRailroad === null
        ? null
        : new OrientedRailroad(
            r.railroad(s.currentRailroad.railroad),
            s.currentRailroad.forward,
          );
    this.speed = s.speed;
    this._tradeStopsVisited = s.tradeStopsVisited;
    this.pathTiles = Array.from(s.pathTiles);
    this.pathIndex = s.pathIndex;
    this.railNetwork = r.game.railNetwork();
    this.player = r.player(s.player);
    this.source = r.station(s.source);
    this.destination = r.station(s.destination);
    this.numCars = s.numCars;
    this.holds = s.holds.map((h) => ({ ...h }));
    this.startTick = s.startTick;
  }
}

/** Cars per train (TrainStationExecution's); bounds what a snapshot holds. */
export const TRAIN_CARS = 5;

const TrainExecutionStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  train: zRef().nullable(),
  /** Back to front. */
  cars: z.array(zRef()),
  hasCargo: z.boolean(),
  currentTile: zInt(),
  spacing: zInt(),
  usedTiles: zTiles(),
  stations: z.array(zRef()),
  currentRailroad: z
    .object({ railroad: zRef(), forward: z.boolean() })
    .nullable(),
  speed: zInt(),
  tradeStopsVisited: zInt(),
  pathTiles: zTiles(),
  pathIndex: zInt(),
  player: zPlayerRef(),
  source: zRef(),
  destination: zRef(),
  numCars: zInt().min(0).max(TRAIN_CARS),
  holds: z.array(
    z.object({ gate: zInt(), at: zInt(), from: zInt(), until: zInt() }),
  ),
  startTick: zInt().nullable(),
});
type TrainExecutionState = z.infer<typeof TrainExecutionStateSchema>;

export const TrainExecutionSnapshot = execSnapshotType({
  name: "Train",
  version: 2,
  schema: TrainExecutionStateSchema,
  // v2: the waits of a train before rails that a flood or a fire cuts.
  migrations: { 1: (d) => ({ ...d, holds: [], startTick: null }) },
  cls: () => TrainExecution,
});
