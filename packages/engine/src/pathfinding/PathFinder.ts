import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { Game, Player } from "../game/Game";
import { TrainStation } from "../game/TrainStation";
import { AStarRail } from "./algorithms/AStar.Rail";
import { AStarWater } from "./algorithms/AStar.Water";
import { AirPathFinder } from "./PathFinder.Air";
import {
  ParabolaOptions,
  ParabolaUniversalPathFinder,
} from "./PathFinder.Parabola";
import { StationPathFinder } from "./PathFinder.Station";
import { PathFinderBuilder } from "./PathFinderBuilder";
import { PathFinderStepper, StepperConfig } from "./PathFinderStepper";
import { avoidTollZones } from "./TollDetour";
import { ComponentCheckTransformer } from "./transformers/ComponentCheckTransformer";
import { MiniMapTransformer } from "./transformers/MiniMapTransformer";
import { OpenWaterTransformer } from "./transformers/OpenWaterTransformer";
import { ShoreCoercingTransformer } from "./transformers/ShoreCoercingTransformer";
import { SmoothingWaterTransformer } from "./transformers/SmoothingWaterTransformer";
import {
  PathFinder,
  PathResult,
  PathStatus,
  SteppingPathFinder,
} from "./types";

/**
 * Pathfinders that work with GameMap - usable in both simulation and UI layers
 */
export class UniversalPathFinding {
  static Parabola(
    gameMap: GameMap,
    options?: ParabolaOptions,
  ): ParabolaUniversalPathFinder {
    return new ParabolaUniversalPathFinder(gameMap, options);
  }
}

// Shared water-pathfinder chain cache. The transformer chain wraps the
// already-shared AStarWaterHierarchical (owned by WaterManager) and holds the
// only large per-ship allocation we had — SmoothingWaterTransformer's bounded
// A* scratch. Sharing the chain across all callers cuts ~500 KB per ship.
// Single-threaded worker + stamp-based scratch invalidation makes sharing safe.
const _waterChainCache = new WeakMap<
  Game,
  {
    version: number;
    chain: PathFinder<TileRef>;
    memo: WaterPathMemo;
    /** SovNation: routes through the ice, once a ship that breaks it asks. */
    ice?: PathFinder<TileRef>;
  }
>();

/** @param ice - as if nothing was frozen, for ships that break the ice. */
function buildWaterChain(game: Game, ice = false): PathFinder<TileRef> {
  const hpa = ice ? game.summerWaterHPA() : game.miniWaterHPA();
  const graphNow = () =>
    ice ? game.summerWaterGraph() : game.miniWaterGraph();
  const graph = graphNow();
  // SovNation: the seas as they are today, ice included. The ice comes and
  // goes under this chain's feet: nothing in it keeps answers.
  const seas = ice ? game.map() : game.seaMap();
  const miniSeas = ice ? game.miniMap() : game.seaMiniMap();

  if (!hpa || !graph || graph.nodeCount < 100) {
    const simple = new AStarWater(miniSeas);
    return PathFinderBuilder.create(simple)
      .wrap((pf) => new ShoreCoercingTransformer(pf, miniSeas))
      .wrap((pf) => new MiniMapTransformer(pf, seas, miniSeas))
      .wrap((pf) => new OpenWaterTransformer(pf, seas))
      .build();
  }

  const componentCheckFn = (t: TileRef) => graphNow()!.getComponentId(t);
  return PathFinderBuilder.create(hpa)
    .wrap((pf) => new ComponentCheckTransformer(pf, componentCheckFn))
    .wrap((pf) => new SmoothingWaterTransformer(pf, miniSeas))
    .wrap((pf) => new ShoreCoercingTransformer(pf, miniSeas))
    .wrap((pf) => new MiniMapTransformer(pf, seas, miniSeas))
    .wrap((pf) => new OpenWaterTransformer(pf, seas))
    .build();
}

/**
 * Memo of single-source water paths in front of the shared chain. The chain reads
 * terrain only (nothing in the transformers or the HPA graph looks at owners or
 * units), so a (from, to) query always has the same answer for one graph
 * version — and the memo lives and dies with the chain, which is rebuilt per
 * waterGraphVersion. Trade ships between the same two ports asked the full
 * pipeline again for every voyage. LRU with a byte budget: ~64 % of a
 * 170-minute game's queries hit at this size, and the store stays small enough
 * for the client worker, where the sim also runs. Callers get their own copy.
 */
export class WaterPathMemo implements PathFinder<TileRef> {
  private static readonly DEFAULT_MAX_BYTES = 24_000_000;
  private readonly paths = new Map<number, Uint32Array | null>();
  private liveBytes = 0;
  private waterVersion: number;
  constructor(
    private readonly inner: PathFinder<TileRef>,
    private readonly numTiles: number,
    /** The map's waterVersion() — every live water conversion advances it. */
    private readonly currentWaterVersion: () => number,
    /** Live cache budget; the default fits the client worker. Tests shrink it to reach eviction. */
    private readonly maxBytes: number = WaterPathMemo.DEFAULT_MAX_BYTES,
  ) {
    this.waterVersion = currentWaterVersion();
  }
  /** Observability for tests: entries currently stored. */
  get entryCount(): number {
    return this.paths.size;
  }
  /** Observability for tests: live bytes the stored paths account for. */
  get byteCount(): number {
    return this.liveBytes;
  }
  findPath(from: TileRef | TileRef[], to: TileRef): TileRef[] | null {
    // The throttled waterGraphVersion (which rebuilds the chain and with it
    // this memo) lags an actual conversion by up to 20 ticks, and the
    // component check inside the chain reads state that WaterManager mutates
    // synchronously — so a cached answer (a null especially) could outlive a
    // component merge. Water conversions are rare: drop everything and answer
    // live from the first query after one, exactly as the un-memoised chain
    // would.
    const wv = this.currentWaterVersion();
    if (wv !== this.waterVersion) {
      this.waterVersion = wv;
      this.paths.clear();
      this.liveBytes = 0;
    }
    if (typeof from !== "number") return this.inner.findPath(from, to);
    const key = from * this.numTiles + to;
    const hit = this.paths.get(key);
    if (hit !== undefined) {
      // LRU: re-insert so the hot pairs (near ports are drawn most often) outlive the cold ones
      this.paths.delete(key);
      this.paths.set(key, hit);
      return hit === null ? null : Array.from(hit);
    }
    const path = this.inner.findPath(from, to);
    const stored = path === null ? null : Uint32Array.from(path);
    this.liveBytes += stored === null ? 16 : stored.byteLength;
    this.paths.set(key, stored);
    while (this.liveBytes > this.maxBytes) {
      const oldestKey = this.paths.keys().next().value!;
      const oldest = this.paths.get(oldestKey);
      this.paths.delete(oldestKey);
      this.liveBytes -=
        oldest === null || oldest === undefined ? 16 : oldest.byteLength;
    }
    return path;
  }
}

/**
 * @param memoized - answer through the per-game WaterPathMemo. Opt-in for the
 *   callers whose queries repeat (trade ships: port tile to port tile); a warship
 *   hunting a moving ship asks a new (from, to) every tick and would only flush it.
 */
function sharedWaterChain(game: Game, memoized = false): PathFinder<TileRef> {
  const cached = waterChains(game);
  return memoized ? cached.memo : cached.chain;
}

function sharedIceChain(game: Game): PathFinder<TileRef> {
  const cached = waterChains(game);
  return (cached.ice ??= buildWaterChain(game, true));
}

function waterChains(game: Game) {
  const version = game.waterGraphVersion();
  let cached = _waterChainCache.get(game);
  if (!cached || cached.version !== version) {
    const chain = buildWaterChain(game);
    cached = {
      version,
      chain,
      memo: new WaterPathMemo(
        chain,
        game.map().width() * game.map().height(),
        () => game.map().waterVersion(),
      ),
    };
    _waterChainCache.set(game, cached);
  }
  return cached;
}

/** A way round the ice longer than this against the straight line has a ship
 *  that breaks it look for a way through. */
const LONG_WAY_ROUND = 1.5;
const LONG_WAY_TILES = 100;
/** ...which it takes when that saves a fifth of the time. */
const ICE_WAY_GAIN = 0.8;

// Shared rail-pathfinder chain cache. AStarRail's scratch is four typed
// arrays the size of the minimap, and the rail network asks for a path per
// candidate connection: a factory preview alone may ask 32 times per hovered
// tile. One engine per game serves them all. It needs no version key: the
// rail adapter reads the minimap live and caches only its dimensions, and
// water changes edit the minimap in place. (Its component labels key on the
// minimap's terrainVersion() themselves.) Stamp-based scratch invalidation
// and the single-threaded worker make sharing safe, as for the water chain.
const _railChainCache = new WeakMap<Game, PathFinder<TileRef>>();

function sharedRailChain(game: Game): PathFinder<TileRef> {
  return _railChainCache.get(game) ?? prepareRailSearches(game);
}

/**
 * Makes the engine of the rail searches while the game loads, rather than in
 * the middle of it, the tick a first city is joined to a factory.
 */
export function prepareRailSearches(game: Game): PathFinder<TileRef> {
  const miniMap = game.miniMap();
  const search = new AStarRail(miniMap);
  search.prepare();
  const chain = PathFinderBuilder.create(search)
    .wrap((pf) => new MiniMapTransformer(pf, game.map(), miniMap))
    .build();
  _railChainCache.set(game, chain);
  return chain;
}

/**
 * Pathfinders that require Game - simulation layer only
 */
export class PathFinding {
  static Water(game: Game): SteppingPathFinder<TileRef> {
    return new PathFinderStepper(
      sharedWaterChain(game),
      waterStepperConfig(game),
    );
  }

  static WaterSimple(game: Game): SteppingPathFinder<TileRef> {
    // Kept for backwards compatibility; shared chain auto-selects simple vs
    // hierarchical based on graph availability.
    return PathFinding.Water(game);
  }

  static Rail(game: Game): SteppingPathFinder<TileRef> {
    return new PathFinderStepper(
      sharedRailChain(game),
      tileStepperConfig(game),
    );
  }

  static Stations(game: Game): SteppingPathFinder<TrainStation> {
    const pf = new StationPathFinder(game);

    return PathFinderBuilder.create(pf).buildWithStepper({
      equals: (a, b) => a.id === b.id,
      distance: (a, b) => game.manhattanDist(a.tile(), b.tile()),
    });
  }

  static Air(game: Game): SteppingPathFinder<TileRef> {
    const pf = new AirPathFinder(game);

    return PathFinderBuilder.create(pf).buildWithStepper({
      equals: (a, b) => a === b,
    });
  }
}

/**
 * SovNation: the route of a ship that an older save left where an island is
 * drawn now: off it by the shortest way, then on as any other.
 */
function offTheIsle(
  game: Game,
  chain: PathFinder<TileRef>,
  from: TileRef,
  to: TileRef,
): TileRef[] | null {
  const cameFrom = new Map<TileRef, TileRef>([[from, from]]);
  let shore: TileRef | null = null;
  for (const tile of cameFrom.keys()) {
    if (!game.isDrawnIsle(tile)) {
      shore = tile;
      break;
    }
    game.forEachNeighbor(tile, (next) => {
      if (!cameFrom.has(next) && game.isWater(next)) cameFrom.set(next, tile);
    });
  }
  const route = shore === null ? null : chain.findPath(shore, to);
  if (route === null) return null;
  const off: TileRef[] = [];
  for (let at = shore!; at !== from; at = cameFrom.get(at)!) off.push(at);
  off.push(from);
  return [...off.reverse(), ...route.slice(route[0] === shore ? 1 : 0)];
}

/** What the captain of a ship on its way to `to` decided about the storms. */
export interface RouteWeather {
  to: TileRef;
  /** The last one it knows of (its id). */
  storm: number;
  /** Which of its paths that was for (PathFinderStepper.followed). */
  follows: number;
  /** Where it lies until one has passed, and until when; null: nowhere. */
  wait: { at: TileRef; until: number } | null;
}

/**
 * Water pathfinder that auto-rebuilds when the water graph changes.
 * Wraps a per-ship stepper around the shared water chain on Game; tracks
 * waterGraphVersion to stagger when each ship invalidates its cached path.
 */
export class WaterPathFinder implements SteppingPathFinder<TileRef> {
  private stepper: PathFinderStepper<TileRef>;
  private _waterGraphVersion: number;
  private _rebuilt = false;
  // SovNation: whose ship asks, while a query that skirts foreign coastal
  // batteries' zones runs (TollDetour). Null between queries.
  private tollAvoider: Player | null = null;
  /** SovNation: how much slower than open water the ship that asks goes
   *  through ice, while a query runs. Null: it breaks none. */
  private icePace: number | null = null;
  /** Whether the route it follows was planned through ice. */
  private throughIce = false;
  /** SovNation: the storms that the route it follows reckons with. */
  private weather: RouteWeather | null = null;

  // Stagger support: spread pathfinder rebuilds over multiple ticks so all
  // ships don't re-run A* simultaneously after a water-nuke.
  private _staggerCountdown: number;
  private _pendingVersion: number = -1;

  /**
   * @param stagger - How many ticks to wait before rebuilding when the water
   *   graph changes.  0 = immediate (default).  Pass a value spread across
   *   [0, STAGGER_SPREAD) to distribute rebuilds over time.
   */
  constructor(
    private game: Game,
    private _stagger: number = 0,
    private readonly _memoized: boolean = false,
  ) {
    this.stepper = this.makeStepper();
    this._waterGraphVersion = game.waterGraphVersion();
    this._staggerCountdown = 0;
  }

  private makeStepper(): PathFinderStepper<TileRef> {
    return new PathFinderStepper(
      this.detouring(sharedWaterChain(this.game, this._memoized)),
      {
        ...waterStepperConfig(this.game),
        blocked: (tile) =>
          this.throughIce
            ? this.game.isDryBed(tile) || this.game.isDrawnIsle(tile)
            : this.game.isClosedWater(tile),
      },
    );
  }

  /**
   * The way through the ice of a ship that breaks it, if there is no other or
   * if it takes much less time than `open`, the way round.
   */
  private wayThroughIce(
    from: TileRef | TileRef[],
    to: TileRef,
    open: TileRef[] | null,
    pace: number,
  ): TileRef[] | null {
    const game = this.game;
    if (game.summerWaterGraph() === null) return null;
    if (open !== null) {
      const straight =
        typeof from === "number" ? game.manhattanDist(from, to) : 0;
      if (open.length <= straight * LONG_WAY_ROUND + LONG_WAY_TILES) {
        return null;
      }
    }
    const path = sharedIceChain(game).findPath(from, to);
    // It breaks the ice; it doesn't sail over a river bed.
    if (
      path === null ||
      path.some((t) => game.isDryBed(t) || game.isDrawnIsle(t))
    ) {
      return null;
    }
    if (open === null) return path;
    let ice = 0;
    for (const tile of path) if (game.isClosedWater(tile)) ice++;
    const time = path.length + ice * (pace - 1);
    return time < open.length * ICE_WAY_GAIN ? path : null;
  }

  private detouring(chain: PathFinder<TileRef>): PathFinder<TileRef> {
    return {
      findPath: (from, to) => {
        const path =
          typeof from === "number" && this.game.isDrawnIsle(from)
            ? offTheIsle(this.game, chain, from, to)
            : chain.findPath(from, to);
        this.throughIce = false;
        if (this.icePace !== null) {
          const ice = this.wayThroughIce(from, to, path, this.icePace);
          if (ice !== null) {
            this.throughIce = true;
            return ice;
          }
        }
        const owner = this.tollAvoider;
        if (path === null || owner === null) return path;
        return avoidTollZones(this.game, path, owner);
      },
    };
  }

  /** Spread to use when auto-staggering ship pathfinders */
  static readonly STAGGER_SPREAD = 50;

  /**
   * True if the pathfinder was rebuilt since the last call to `rebuilt`, or
   * left its route for another round the ice. Resets on read.
   */
  get rebuilt(): boolean {
    this.ensureFresh();
    const v = this._rebuilt;
    this._rebuilt = false;
    return v;
  }

  private ensureFresh(): void {
    const v = this.game.waterGraphVersion();
    if (v === this._waterGraphVersion) return;

    // New graph version detected — start or continue the stagger countdown.
    if (this._pendingVersion !== v) {
      this._pendingVersion = v;
      this._staggerCountdown = this._stagger;
    }

    if (this._staggerCountdown > 0) {
      this._staggerCountdown--;
      return; // Keep using old stepper (and its cached path) for now
    }

    // Countdown complete — swap to a fresh stepper around the (now-current)
    // shared chain. Dropping the old stepper invalidates the cached path,
    // which forces an A* re-run on the next call against the new graph.
    this._waterGraphVersion = v;
    this.stepper = this.makeStepper();
    this.weather = null;
    this._rebuilt = true;
  }

  // ---- SovNation: storms (execution/utils/Storms.ts) -----------------------

  private weatherNow(to: TileRef): RouteWeather | null {
    const { weather } = this;
    if (weather === null || weather.to !== to) return null;
    return weather.follows === this.stepper.followed ? weather : null;
  }

  /** The last storm that the route to `to` reckons with (its id), or -1. */
  lastStorm(to: TileRef): number {
    return this.weatherNow(to)?.storm ?? -1;
  }

  /** What is left of the route next() follows, `from` included: not a copy.
   *  Null when there is none yet. */
  routeAhead(from: TileRef, to: TileRef): ArrayLike<TileRef> | null {
    this.ensureFresh();
    return this.stepper.ahead(from, to);
  }

  /**
   * The storms up to `storm` were looked at: the ship keeps its route, or
   * takes `route`, from where it is; on its way, it may lie at a tile until
   * the worst is over.
   */
  weatherStorms(
    to: TileRef,
    storm: number,
    how: { route?: Uint32Array; wait?: { at: TileRef; until: number } } = {},
  ): void {
    if (how.route !== undefined) {
      this.stepper.follow(how.route);
      this._rebuilt = true;
    }
    const follows = this.stepper.followed;
    this.weather = { to, storm, follows, wait: how.wait ?? null };
  }

  /** Whether next() has the ship lie where it is, for a storm to pass. */
  waitsForStorm(from: TileRef, to: TileRef): boolean {
    const wait = this.weatherNow(to)?.wait ?? null;
    return wait !== null && wait.at === from && this.game.ticks() < wait.until;
  }

  /**
   * @param avoidTollsOf - SovNation: the ship's owner, for a ship that keeps
   *   clear of foreign coastal batteries when the detour is short
   *   (pathfinding/TollDetour.ts). A route already planned keeps its course.
   *   Leave it out for a chase, which goes straight.
   * @param icePace - SovNation: for a ship that breaks the ice: how many times
   *   slower it goes there. It goes through where there is no other way, or
   *   where that is much quicker. Null for one that must keep to open water.
   */
  next(
    from: TileRef,
    to: TileRef,
    dist?: number,
    avoidTollsOf: Player | null = null,
    icePace: number | null = null,
  ): PathResult<TileRef> {
    this.ensureFresh();
    if (icePace === null && this.throughIce) this.invalidate();
    if (this.weather !== null && this.waitsForStorm(from, to)) {
      return { status: PathStatus.NEXT, node: from };
    }
    const result = this.asking(avoidTollsOf, icePace, () =>
      this.stepper.next(from, to, dist),
    );
    if (this.stepper.turned) {
      this.stepper.turned = false;
      this._rebuilt = true;
    }
    return result;
  }

  /**
   * SovNation: plans the route that next() will follow and gives it, for a
   * ship that tells its route before it leaves. A query of its own could
   * differ by then: what the owner knows of the coastal batteries changes.
   */
  setOut(
    from: TileRef,
    to: TileRef,
    avoidTollsOf: Player | null = null,
  ): TileRef[] {
    this.ensureFresh();
    this.throughIce = false;
    return (
      this.asking(avoidTollsOf, null, () => this.stepper.setOut(from, to)) ?? [
        from,
      ]
    );
  }

  /**
   * SovNation: a ship at `from` goes back to `to`, where it left from, the way
   * it came. When it can't (it changed course on the way), next() plans.
   */
  turnRound(from: TileRef, to: TileRef): void {
    this.ensureFresh();
    this.stepper.turnRound(from, to);
  }

  /** Runs a one-shot query without changing the path consumed by next(). */
  findPath(
    from: TileRef | TileRef[],
    to: TileRef,
    avoidTollsOf: Player | null = null,
    icePace: number | null = null,
  ): TileRef[] | null {
    this.ensureFresh();
    const throughIce = this.throughIce;
    const path = this.asking(avoidTollsOf, icePace, () =>
      this.stepper.findPath(from, to),
    );
    this.throughIce = throughIce;
    return path;
  }

  private asking<R>(
    owner: Player | null,
    icePace: number | null,
    query: () => R,
  ): R {
    this.tollAvoider = owner;
    this.icePace = icePace;
    try {
      return query();
    } finally {
      this.tollAvoider = null;
      this.icePace = null;
    }
  }

  /**
   * Returns the route following a successful next() call, starting at `from`.
   * If refreshing the water graph replaced the stepper, fall back to the same
   * one-shot query used before traversal paths were reusable.
   */
  pathForTraversal(
    from: TileRef,
    to: TileRef,
    avoidTollsOf: Player | null = null,
  ): TileRef[] | Uint32Array {
    this.ensureFresh();
    const path =
      this.stepper.pathAfterNext() ?? this.findPath(from, to, avoidTollsOf);
    if (path === null || path.length === 0) return [from];
    return path[0] === from ? path : [from, ...path];
  }

  invalidate(): void {
    this.throughIce = false;
    this.stepper.invalidate();
  }

  /** Stagger and traversal progress, for game snapshots. */
  getState() {
    return {
      stagger: this._stagger,
      memoized: this._memoized,
      waterGraphVersion: this._waterGraphVersion,
      rebuilt: this._rebuilt,
      staggerCountdown: this._staggerCountdown,
      pendingVersion: this._pendingVersion,
      ...(this.throughIce ? { throughIce: true } : {}),
      ...this.savedWeather(),
      stepper: this.stepper.getState() as {
        path: Uint32Array | null;
        pathIndex: number;
        lastTo: TileRef | null;
      },
    };
  }

  private savedWeather(): { weather?: Omit<RouteWeather, "follows"> } {
    if (this.weather?.follows !== this.stepper.followed) return {};
    const { to, storm, wait } = this.weather;
    return { weather: { to, storm, wait } };
  }

  /**
   * Rebuilds a pathfinder from getState(). A ship still waiting out its
   * stagger countdown keeps its old path but, unlike in the live game, would
   * route any new query on the current water graph: the stale one is gone.
   */
  static fromState(
    game: Game,
    s: ReturnType<WaterPathFinder["getState"]> & { throughIce?: boolean },
  ): WaterPathFinder {
    const pf = new WaterPathFinder(game, s.stagger, s.memoized);
    pf._waterGraphVersion = s.waterGraphVersion;
    pf._rebuilt = s.rebuilt;
    pf._staggerCountdown = s.staggerCountdown;
    pf._pendingVersion = s.pendingVersion;
    pf.throughIce = s.throughIce ?? false;
    pf.stepper.setState(s.stepper);
    if (s.weather !== undefined) pf.weather = { ...s.weather, follows: 0 };
    return pf;
  }
}

/** SovNation: ships look where they go: the sea may have frozen since. */
function waterStepperConfig(game: Game): StepperConfig<TileRef> {
  return {
    ...tileStepperConfig(game),
    blocked: (tile) => game.isClosedWater(tile),
  };
}

function tileStepperConfig(game: Game): StepperConfig<TileRef> {
  return {
    equals: (a, b) => a === b,
    distance: (a, b) => game.manhattanDist(a, b),
    preCheck: (from, to) =>
      typeof from !== "number" ||
      typeof to !== "number" ||
      !game.isValidRef(from) ||
      !game.isValidRef(to)
        ? { status: PathStatus.NOT_FOUND }
        : null,
  };
}
