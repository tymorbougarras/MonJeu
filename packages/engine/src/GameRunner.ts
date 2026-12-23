import { NationMind } from "@sovnation/engine-api/Cheats";
import {
  EditorCommand,
  EditorCommandSchema,
} from "@sovnation/engine-api/EditorCommands";
import type {
  FleetAsk,
  FleetForecast,
} from "@sovnation/engine-api/game/Fleets";
import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  AllPlayers,
  BuildableUnit,
  ClickForecast,
  ColoredTeams,
  CustomGameMap,
  GameMapSize,
  GameMode,
  GameType,
  GameUpdates,
  HumanDisconnects,
  HumanStatsSnapshot,
  NameViewData,
  GroundForecast,
  PlayerActions,
  PlayerBorderTiles,
  PlayerBuildableUnitType,
  PlayerID,
  PlayerInfo,
  PlayerProfile,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  ErrorUpdate,
  GameUpdateType,
  GameUpdateViewData,
  UnitUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type {
  InfluenceAim,
  InfluenceOrder,
} from "@sovnation/engine-api/game/Influences";
import {
  MapFiles,
  MapManifest,
  MapMetadata,
} from "@sovnation/engine-api/game/MapFiles";
import { ClientID, GameStartInfo, Turn } from "@sovnation/engine-api/Schemas";
import { packUnitUpdates } from "@sovnation/engine-lib/game/PackedUnitUpdates";
import {
  loadTerrainMap,
  TerrainMapData,
} from "@sovnation/engine-lib/game/TerrainMapLoader";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { simpleHash } from "@sovnation/engine-lib/Util";
import { EngineConfig } from "./configuration/EngineConfig";
import { applyEditorCommand } from "./editor/EditorCommands";
import { ArmyFieldExecution } from "./execution/ArmyFieldExecution";
import { nationMind } from "./execution/cheat/CheatMind";
import { structureExecution } from "./execution/ConstructionExecution";
import { DoomsdayClockExecution } from "./execution/DoomsdayClockExecution";
import { Executor } from "./execution/ExecutionManager";
import { forecastFleet } from "./execution/fleet/Forecast";
import { peaceInfo } from "./execution/nation/NationPeace";
import { nationStance } from "./execution/nation/NationStance";
import { PlayerExecution } from "./execution/PlayerExecution";
import { RecomputeRailClusterExecution } from "./execution/RecomputeRailClusterExecution";
import { SeasonExecution } from "./execution/SeasonExecution";
import {
  PlayerHome,
  SpawnTimerExecution,
} from "./execution/SpawnTimerExecution";
import { WarshipExecution } from "./execution/WarshipExecution";
import { WinCheckExecution } from "./execution/WinCheckExecution";
import { WonderExecution } from "./execution/WonderExecution";
import { WorldEventsExecution } from "./execution/WorldEventsExecution";
import { armyField, LOCAL_RADIUS } from "./game/ArmyField";
import { surveyTollWaters } from "./game/CoastalToll";
import { Game, Player } from "./game/Game";
import { createGame } from "./game/GameImpl";
import { clickForecast, groundForecast } from "./game/GroundForecast";
import { humanDisconnects, humanStatsSnapshot } from "./game/HumanStats";
import { aimInfluence } from "./game/influence/Influence";
import { placeName, placeSpawnName } from "./game/NameBoxCalculator";
import { createNationsForGame } from "./game/NationCreation";
import { prepareRailSearches } from "./pathfinding/PathFinder";
import {
  OpenedSnapshot,
  restoreGame,
  snapshotGame,
} from "./snapshot/GameSnapshot";

export async function createGameRunner(
  gameStart: GameStartInfo,
  clientID: ClientID | undefined,
  map: MapFiles,
  callBack: (gu: GameUpdateViewData | ErrorUpdate) => void,
  // The scenario editor's engine never ticks, so it gets none of the
  // executions init() adds.
  editor = false,
): Promise<GameRunner> {
  const config = new EngineConfig(gameStart.config, false, gameStart.listed);
  const gameMap = await loadGameMap(gameStart.config, map);
  const random = new PseudoRandom(simpleHash(gameStart.gameID));

  const humans = gameStart.players.map((p) => {
    return new PlayerInfo(
      p.username,
      PlayerType.Human,
      p.clientID,
      random.nextID(),
      p.isLobbyCreator ?? false,
      p.clanTag,
      p.friends ?? [],
      p.teamIndex ?? null,
    );
  });

  const nations = createNationsForGame(
    gameStart,
    gameMap.nations,
    gameMap.additionalNations,
    humans.length,
    random,
  );

  const game: Game = createGame(
    humans,
    nations,
    gameMap.gameMap,
    gameMap.miniGameMap,
    config,
    gameMap.teamGameSpawnAreas,
  );

  const gr = new GameRunner(
    game,
    new Executor(
      game,
      gameStart.gameID,
      clientID,
      gameStart.tribes?.map((t) => t.name),
    ),
    callBack,
    editor ? map.manifest : null,
  );
  if (!editor) {
    gr.init(playerHomes(gameStart, humans, gameMap));
    prepareRailSearches(game);
  }
  return gr;
}

/** Where the country of each human who plays one stands on the map. */
function playerHomes(
  gameStart: GameStartInfo,
  humans: readonly PlayerInfo[],
  { gameMap, nations, teamGameSpawnAreas }: TerrainMapData,
): PlayerHome[] {
  // There, each team has its own side of the map.
  if (teamGameSpawnAreas !== undefined) return [];
  return gameStart.players.flatMap((p, i) => {
    if (!p.nation) return [];
    const at = nations.find((n) => n.flag === p.nation)?.coordinates;
    return at !== undefined && gameMap.isValidCoord(at[0], at[1])
      ? [{ player: humans[i].id, tile: gameMap.ref(at[0], at[1]) }]
      : [];
  });
}

/**
 * The game's maps, from its map's files (which the game takes over). A stock
 * map must get its own files; a Custom map's files came with the game start,
 * so any are accepted (a snapshot still checks them against its own hash).
 */
function loadGameMap(
  config: Pick<GameStartInfo["config"], "gameMap" | "gameMapSize">,
  map: MapFiles,
) {
  if (
    (config.gameMap !== CustomGameMap && map.map !== config.gameMap) ||
    map.mapSize !== config.gameMapSize
  ) {
    throw new Error(
      `the game is on ${config.gameMap} (${config.gameMapSize}), ` +
        `the files passed are ${map.map} (${map.mapSize})`,
    );
  }
  return loadTerrainMap(map);
}

/**
 * Rebuilds a runner from a snapshot (see snapshot/README.md). The game resumes
 * at the snapshot's tick: the first turn added afterwards is the turn for
 * that tick. Only runtime details (game id, listing) come from `gameStart`;
 * the config, players and all state come from the snapshot. A scenario start
 * also takes its game type from `gameStart`: the bundle's snapshot is always
 * singleplayer, and a lobby's game is not.
 */
export async function createGameRunnerFromSnapshot(
  gameStart: GameStartInfo,
  snapshot: Uint8Array | OpenedSnapshot,
  clientID: ClientID | undefined,
  map: MapFiles,
  callBack: (gu: GameUpdateViewData | ErrorUpdate) => void,
): Promise<GameRunner> {
  const opened =
    snapshot instanceof OpenedSnapshot
      ? snapshot
      : new OpenedSnapshot(snapshot);
  const gameMap = await loadGameMap(opened.gameConfig, map);
  const game = restoreGame(opened, {
    config: (gc) =>
      new EngineConfig(
        gameStart.scenario !== undefined
          ? { ...gc, gameType: gameStart.config.gameType }
          : gc,
        false,
        gameStart.listed,
      ),
    gameMap: gameMap.gameMap,
    miniGameMap: gameMap.miniGameMap,
    teamGameSpawnAreas: gameMap.teamGameSpawnAreas,
  });
  if (gameStart.scenario !== undefined) {
    assignScenarioNations(game, gameStart);
  }
  // No init(): the snapshot already holds every execution init() adds, but
  // for the wonders, the seasons and their weather in a game saved before
  // they existed.
  if (
    game.config().wonders() &&
    !game.executions().some((e) => e instanceof WonderExecution)
  ) {
    game.addExecution(new WonderExecution());
  }
  if (
    game.config().seasons() &&
    !game.executions().some((e) => e instanceof SeasonExecution)
  ) {
    game.addExecution(new SeasonExecution());
  }
  if (
    game.config().seasons() &&
    !game.executions().some((e) => e instanceof WorldEventsExecution)
  ) {
    game.addExecution(new WorldEventsExecution(simpleHash(gameStart.gameID)));
  }
  prepareRailSearches(game);
  return new GameRunner(
    game,
    new Executor(
      game,
      gameStart.gameID,
      clientID,
      gameStart.tribes?.map((t) => t.name),
    ),
    callBack,
  );
}

/**
 * Hands each scenario nation to its player (docs/ScenarioEditor.md,
 * "Starting a game from a bundle"). Every assignment is checked against the
 * restored game and the start info before any takeover, so a bad start
 * fails whole, and the same way on every client.
 */
function assignScenarioNations(game: Game, gameStart: GameStartInfo): void {
  const assignments = gameStart.scenario!.assignments;
  const players = new Set(gameStart.players.map((p) => p.clientID));
  const nations = new Set<string>();
  const clients = new Set<ClientID>();
  for (const { clientID, nationID } of assignments) {
    const nation = game.hasPlayer(nationID) ? game.player(nationID) : null;
    if (nation === null || nation.type() !== PlayerType.Nation) {
      throw new Error(`scenario: no nation ${nationID}`);
    }
    if (!nation.playable()) {
      throw new Error(`scenario: nation ${nationID} is not playable`);
    }
    if (nations.has(nationID)) {
      throw new Error(`scenario: nation ${nationID} is assigned twice`);
    }
    if (!players.has(clientID)) {
      throw new Error(`scenario: client ${clientID} is not a player`);
    }
    if (clients.has(clientID)) {
      throw new Error(`scenario: client ${clientID} has two nations`);
    }
    nations.add(nationID);
    clients.add(clientID);
  }
  // The spawn phase is over, so a player without a nation has nowhere to be.
  if (clients.size !== players.size) {
    throw new Error("scenario: a player has no nation");
  }
  // Others see the player's own name and clan tag, as in any other game.
  for (const { clientID, nationID } of assignments) {
    const player = gameStart.players.find((p) => p.clientID === clientID)!;
    game.takeoverPlayer(nationID, clientID, {
      name: player.username,
      clanTag: player.clanTag,
      isLobbyCreator: player.isLobbyCreator ?? false,
      friends: player.friends ?? [],
    });
  }
}

export class GameRunner {
  private turns: Turn[] = [];
  private currTurn = 0;
  private isExecuting = false;

  private playerViewData: Record<PlayerID, NameViewData> = {};

  // Name placements are recomputed periodically; a runner that starts
  // mid-game (restored from a snapshot) computes them on its first tick.
  private viewDataStale = true;

  private lastSpawnTiles = new Map<PlayerID, TileRef>();

  constructor(
    public game: Game,
    private execManager: Executor,
    private callBack: (gu: GameUpdateViewData | ErrorUpdate) => void,
    // Scenario editor: the manifest the engine started on, which the
    // exported map files' manifest is based on.
    private editorManifest: MapManifest | null = null,
  ) {}

  /**
   * Works out what the first tick would otherwise have to: worth it while
   * nobody waits for it yet. Nothing changes in the game.
   */
  getReady(): void {
    armyField(this.game)?.ensureLand();
    surveyTollWaters(this.game);
  }

  /**
   * Serializes the simulation at the current tick boundary. Turns that were
   * added but not executed yet are not part of it.
   */
  snapshot(gitCommit?: string): Uint8Array {
    if (this.isExecuting) {
      throw new Error("cannot snapshot while a tick is executing");
    }
    return snapshotGame(this.game, {
      gameID: this.execManager.gameID(),
      gitCommit,
    });
  }

  init(homes: readonly PlayerHome[] = []) {
    if (this.game.config().gameConfig().gameType !== GameType.Singleplayer) {
      this.game.addExecution(
        new SpawnTimerExecution(this.execManager.gameID(), homes),
      );
    }
    if (this.game.config().spawnNations()) {
      this.game.addExecution(...this.execManager.nationExecutions());
    }
    if (this.game.config().isRandomSpawn()) {
      this.game.addExecution(...this.execManager.spawnPlayers());
    }
    if (this.game.config().bots() > 0) {
      this.game.addExecution(
        ...this.execManager.spawnTribes(this.game.config().bots()),
      );
    }
    this.addRunningGameExecutions();
  }

  /** What every running game has, however it started. */
  private addRunningGameExecutions(): void {
    this.game.addExecution(new WinCheckExecution());
    // SovNation living army: where every country's troops stand.
    this.game.addExecution(new ArmyFieldExecution());
    // The weather is part of the seasons (WorldEvents.ts).
    if (this.game.config().worldEvents() || this.game.config().seasons()) {
      this.game.addExecution(
        new WorldEventsExecution(simpleHash(this.execManager.gameID())),
      );
    }
    if (this.game.config().wonders()) {
      this.game.addExecution(new WonderExecution());
    }
    if (this.game.config().seasons()) {
      this.game.addExecution(new SeasonExecution());
    }
    if (this.game.config().doomsdayClockConfig().enabled) {
      this.game.addExecution(new DoomsdayClockExecution());
    }
    if (!this.game.config().isUnitDisabled(UnitType.Factory)) {
      this.game.addExecution(
        new RecomputeRailClusterExecution(this.game.railNetwork()),
      );
    }
  }

  public addTurn(turn: Turn): void {
    this.turns.push(turn);
  }

  public executeNextTick(pendingTurns?: number): boolean {
    if (this.isExecuting) {
      return false;
    }
    if (this.currTurn >= this.turns.length) {
      return false;
    }
    this.isExecuting = true;

    this.game.addExecution(
      ...this.execManager.createExecs(this.turns[this.currTurn]),
    );
    this.currTurn++;

    const wasInSpawnPhase = this.game.inSpawnPhase();
    let updates: GameUpdates;
    let tickExecutionDuration: number;

    try {
      const startTime = performance.now();
      updates = this.game.executeNextTick();
      const endTime = performance.now();
      tickExecutionDuration = endTime - startTime;
    } catch (error: unknown) {
      if (error instanceof Error) {
        console.error("Game tick error:", error.message);
        this.callBack({
          errMsg: error.message,
          stack: error.stack,
        } as ErrorUpdate);
      } else {
        console.error("Game tick error:", error);
      }
      this.isExecuting = false;
      return false;
    }

    this.sendUpdates(
      updates,
      wasInSpawnPhase,
      tickExecutionDuration,
      pendingTurns ?? 0,
    );
    this.isExecuting = false;
    return true;
  }

  /**
   * Scenario editor: applies one command and sends the updates it made,
   * without running a tick. Throws, having changed nothing, if the command
   * is invalid. Returns the map files `export_terrain` writes.
   */
  public applyEditorCommand(command: EditorCommand): MapFiles | undefined {
    const parsed = EditorCommandSchema.parse(command);
    const wasInSpawnPhase = this.game.inSpawnPhase();
    let files: MapFiles | undefined;
    switch (parsed.type) {
      case "export_terrain":
        files = this.exportTerrain();
        break;
      case "finalize":
        this.finalize();
        break;
      default:
        applyEditorCommand(this.game, parsed);
    }
    this.sendUpdates(
      this.game.drainPendingUpdates(),
      wasInSpawnPhase,
      0,
      this.pendingTurns(),
    );
    return files;
  }

  /**
   * Runs the full terrain pass and writes the terrain out as a Custom map's
   * files (docs/ScenarioEditor.md, "Finalising for export"). The water
   * graph is not rebuilt: the files don't hold it, and the engine that
   * loads them builds its own.
   */
  private exportTerrain(): MapFiles {
    if (this.editorManifest === null) {
      throw new Error("only an editor engine exports its terrain");
    }
    if (this.game.config().gameConfig().gameMapSize !== GameMapSize.Normal) {
      throw new Error("only a Normal-size editor engine has map.bin");
    }
    this.game.endTerrainEdit();
    const map = this.game.map();
    const map4x = this.game.miniMap();
    const map16x = this.game.downscaleMiniMap();
    return {
      map: CustomGameMap,
      mapSize: GameMapSize.Normal,
      manifest: {
        ...this.editorManifest,
        map: mapMetadata(map),
        map4x: mapMetadata(map4x),
        map16x: mapMetadata(map16x),
      },
      mapBin: terrainBytes(map),
      map4xBin: terrainBytes(map4x),
      map16xBin: terrainBytes(map16x),
    };
  }

  /**
   * Scenario editor: makes the game a running one with every nation
   * AI-run, ready to snapshot (docs/ScenarioEditor.md, "Finalising for
   * export"). Nothing ticks between this and the snapshot.
   */
  private finalize(): void {
    if (!this.game.inSpawnPhase()) {
      throw new Error("the game is already finalized");
    }
    // In a team game every nation is on one of the players' teams; in any
    // other, on none.
    const teamGame = this.game.config().gameConfig().gameMode === GameMode.Team;
    const teams = this.game.teams().filter((t) => t !== ColoredTeams.Bot);
    for (const nation of this.game.nations()) {
      const team = this.game.player(nation.playerInfo.id).team();
      if (teamGame ? team === null || !teams.includes(team) : team !== null) {
        throw new Error(
          `${nation.playerInfo.id} is on team ${team}, not one of the game's`,
        );
      }
    }
    // In the order a new game adds them: init()'s, then each spawn's, then
    // each structure's and warship's as it's built. Every nation gets its
    // AI, whatever the config's nations setting: they are the author's. One
    // with no land is dead and stops on its first tick.
    this.game.addExecution(...this.execManager.nationExecutions());
    this.addRunningGameExecutions();
    for (const nation of this.game.nations()) {
      const player = this.game.player(nation.playerInfo.id);
      // A nation the author gave land has spawned, as SpawnExecution
      // spawns one: a spawn tile and its player execution.
      let spawnTile: TileRef | undefined;
      for (const tile of player.tiles()) {
        if (spawnTile === undefined || tile < spawnTile) spawnTile = tile;
      }
      // One with no land is dead, and the dead have no allies or units
      // (see PlayerExecution's removeOnDeath); its only units are warships,
      // as a structure stands on its nation's land.
      if (spawnTile === undefined) {
        player.removeAllAlliances();
        for (const warship of player.units(UnitType.Warship)) {
          warship.delete(false);
        }
        continue;
      }
      player.setSpawnTile(spawnTile);
      this.game.stats().recordSpawnTile(player, spawnTile);
      this.game.addExecution(new PlayerExecution(player));
    }
    for (const structure of this.game.units(Structures.types)) {
      this.game.addExecution(structureExecution(structure));
    }
    // And every warship the one it gets when built, patrolling around its
    // tile.
    for (const warship of this.game.units(UnitType.Warship)) {
      this.game.addExecution(new WarshipExecution(warship));
    }
    this.game.endSpawnPhase();
  }

  /** Builds the update for the host from the game's pending updates. */
  private sendUpdates(
    updates: GameUpdates,
    wasInSpawnPhase: boolean,
    tickExecutionDuration: number,
    pendingTurns: number,
  ): void {
    // Track whether placements were recomputed this tick — the record is
    // only attached to the update when it could have changed, so the main
    // thread doesn't structured-clone an identical ~all-players record on
    // every other tick.
    let viewDataChanged = false;
    if (this.game.inSpawnPhase()) {
      for (const p of this.game.allPlayers()) {
        const spawnTile = p.spawnTile();
        if (spawnTile === undefined) continue;
        if (this.lastSpawnTiles.get(p.id()) !== spawnTile) {
          this.lastSpawnTiles.set(p.id(), spawnTile);
          this.playerViewData[p.id()] = placeSpawnName(this.game, p);
          viewDataChanged = true;
        }
      }
    }

    const spawnJustEnded = wasInSpawnPhase && !this.game.inSpawnPhase();
    if (
      spawnJustEnded ||
      (!this.game.inSpawnPhase() && this.lastSpawnTiles.size > 0)
    ) {
      this.lastSpawnTiles.clear();
    }
    if (
      spawnJustEnded ||
      (!this.game.inSpawnPhase() &&
        (this.viewDataStale ||
          this.game.ticks() < 3 ||
          this.game.ticks() % 30 === 0))
    ) {
      this.viewDataStale = false;
      this.playerViewData = {};
      for (const p of this.game.players()) {
        this.playerViewData[p.id()] = placeName(this.game, p);
      }
      viewDataChanged = true;
    }

    const packedTileUpdates = this.game.drainPackedTileUpdates();
    const packedMotionPlans = this.game.drainPackedMotionPlans();
    const packedPlayerUpdates = this.game.drainPackedPlayerUpdates();
    const packedAttackUpdates = this.game.drainPackedAttackUpdates();
    const nukeImpactTiles = this.game.drainNukeImpacts();
    const packedNukeImpacts =
      nukeImpactTiles.length > 0 ? new Uint32Array(nukeImpactTiles) : undefined;

    let packedUnitUpdates: Float64Array | undefined;
    let packedMissileTimers: Uint32Array | undefined;

    const unitUpdates = updates[GameUpdateType.Unit] as UnitUpdate[];
    if (unitUpdates && unitUpdates.length > 0) {
      const packed = packUnitUpdates(unitUpdates);
      packedUnitUpdates = packed.packedUnitUpdates;
      if (packed.packedMissileTimers.length > 0) {
        packedMissileTimers = packed.packedMissileTimers;
      }
      // Clear the original array so it's not structured-cloned
      updates[GameUpdateType.Unit] = [];
    }

    this.callBack({
      tick: this.game.ticks(),
      packedTileUpdates,
      ...(packedMotionPlans ? { packedMotionPlans } : {}),
      ...(packedPlayerUpdates ? { packedPlayerUpdates } : {}),
      ...(packedAttackUpdates ? { packedAttackUpdates } : {}),
      ...(packedNukeImpacts ? { packedNukeImpacts } : {}),
      ...(packedUnitUpdates ? { packedUnitUpdates } : {}),
      ...(packedMissileTimers ? { packedMissileTimers } : {}),
      updates: updates,
      // A copy: hosts hold several ticks' updates before reading them, and
      // the record changes in place on later ticks.
      ...(viewDataChanged
        ? { playerNameViewData: { ...this.playerViewData } }
        : {}),
      tickExecutionDuration: tickExecutionDuration,
      pendingTurns: pendingTurns,
    });
  }

  public pendingTurns(): number {
    return Math.max(0, this.turns.length - this.currTurn);
  }

  public playerBuildables(
    playerID: PlayerID,
    x?: number,
    y?: number,
    units?: readonly PlayerBuildableUnitType[],
    includeBuildPreview = false,
  ): BuildableUnit[] {
    const player = this.game.player(playerID);
    const tile =
      x !== undefined && y !== undefined ? this.game.ref(x, y) : null;
    return player.buildableUnits(tile, units, includeBuildPreview);
  }

  public playerActions(
    playerID: PlayerID,
    x?: number,
    y?: number,
    units?: readonly PlayerBuildableUnitType[] | null,
  ): PlayerActions {
    const player = this.game.player(playerID);
    const tile =
      x !== undefined && y !== undefined ? this.game.ref(x, y) : null;
    const actions = {
      canAttack: tile !== null && player.canAttack(tile),
      buildableUnits: units === null ? [] : player.buildableUnits(tile, units),
      canSendEmojiAllPlayers: player.canSendEmoji(AllPlayers),
      canEmbargoAll: player.canEmbargoAll(),
    } as PlayerActions;

    if (tile !== null && this.game.hasOwner(tile)) {
      const other = this.game.owner(tile) as Player;
      actions.interaction = {
        sharedBorder: player.sharesBorderWith(other),
        canSendEmoji: player.canSendEmoji(other),
        canTarget: player.canTarget(other),
        canSendAllianceRequest: player.canSendAllianceRequest(other),
        canBreakAlliance: player.isAlliedWith(other),
        canDonateGold: player.canDonateGold(other),
        canDonateTroops: player.canDonateTroops(other),
        donationWait: player.donationWait(other),
        canEmbargo: !player.hasEmbargoAgainst(other),
        allianceInfo: player.allianceInfo(other) ?? undefined,
        peace: peaceInfo(this.game, player, other),
      };
    }

    return actions;
  }

  public playerProfile(playerID: number): PlayerProfile {
    const player = this.game.playerBySmallID(playerID);
    if (!player.isPlayer()) {
      throw new Error(`player with id ${playerID} not found`);
    }
    const stance = nationStance(this.game, player)?.view();
    const profile = player.playerProfile();
    return stance === undefined ? profile : { ...profile, stance };
  }

  /** What a country has and thinks, for the solo test panel only. */
  public nationMind(playerID: number): NationMind {
    if (this.game.config().gameConfig().gameType !== GameType.Singleplayer) {
      throw new Error("only a solo game shows what nations think");
    }
    const player = this.game.playerBySmallID(playerID);
    if (!player.isPlayer()) {
      throw new Error(`player with id ${playerID} not found`);
    }
    return nationMind(this.game, player);
  }

  public humanDisconnects(): HumanDisconnects {
    return humanDisconnects(this.game);
  }
  public humanStats(): HumanStatsSnapshot {
    return humanStatsSnapshot(this.game);
  }

  public playerBorderTiles(playerID: PlayerID): PlayerBorderTiles {
    const player = this.game.player(playerID);
    if (!player.isPlayer()) {
      throw new Error(`player with id ${playerID} not found`);
    }
    return {
      // Copy into a plain Set: this result crosses the worker boundary via
      // structured clone, which TileSet does not survive.
      borderTiles: new Set(player.borderTiles()),
    } as PlayerBorderTiles;
  }

  public attackClusteredPositions(
    playerID: number,
    attackID?: string,
  ): { id: string; positions: { x: number; y: number }[] }[] {
    const player = this.game.playerBySmallID(playerID);
    if (!player.isPlayer())
      throw new Error(`player with id ${playerID} not found`);
    const all = [...player.outgoingAttacks(), ...player.incomingAttacks()];
    const attacks = attackID ? all.filter((a) => a.id() === attackID) : all;

    return attacks.map((a) => ({
      id: a.id(),
      positions: a.clusteredPositions().map((tile) => ({
        x: this.game.map().x(tile),
        y: this.game.map().y(tile),
      })),
    }));
  }

  public bestTransportShipSpawn(
    playerID: PlayerID,
    targetTile: TileRef,
  ): TileRef | false {
    const player = this.game.player(playerID);
    if (!player.isPlayer()) {
      throw new Error(`player with id ${playerID} not found`);
    }
    return player.bestTransportShipSpawn(targetTile);
  }

  /**
   * SovNation: my soldiers around `tile`, and those of the player across the
   * border who face them, whatever they do there.
   */
  public armyFront(
    playerID: PlayerID,
    targetSmallID: number,
    tile: TileRef,
  ): { mine: number; theirs: number } {
    const field = armyField(this.game);
    if (field === null) return { mine: 0, theirs: 0 };
    const at = field.cellOf(tile);
    const near = (p: Player, r: number) => field.standingNear(p, at, r);
    const other = this.game.playerBySmallID(targetSmallID);
    return {
      mine: near(this.game.player(playerID), LOCAL_RADIUS),
      theirs: other.isPlayer() ? near(other as Player, LOCAL_RADIUS + 1) : 0,
    };
  }

  /** SovNation: what a click at `tile` would do, sending `troops`. */
  public clickForecast(
    playerID: PlayerID,
    targetSmallID: number,
    tile: TileRef,
    troops: number,
  ): ClickForecast | null {
    const { game } = this;
    if (!game.hasPlayer(playerID) || !game.isValidRef(tile)) return null;
    const player = game.player(playerID);
    return clickForecast(game, player, targetSmallID, tile, troops);
  }

  /** SovNation: what an attack with `troops` would cost on `tile`. */
  public groundForecast(
    playerID: PlayerID,
    tile: TileRef,
    troops: number,
  ): GroundForecast | null {
    if (!this.game.hasPlayer(playerID) || !this.game.isValidRef(tile)) {
      return null;
    }
    return groundForecast(this.game, this.game.player(playerID), tile, troops);
  }

  /** SovNation: what each of these orders to the fleet would do now. */
  public fleetForecasts(
    playerID: PlayerID,
    asks: readonly FleetAsk[],
  ): FleetForecast[] {
    const player = this.game.player(playerID);
    return asks.map((ask) => forecastFleet(this.game, player, ask));
  }

  /** SovNation: what each Influence order would do, and cost, now. */
  public influenceAims(
    playerID: PlayerID,
    orders: readonly InfluenceOrder[],
  ): InfluenceAim[] {
    const player = this.game.player(playerID);
    return orders.map((order) => aimInfluence(this.game, player, order));
  }
}

function mapMetadata(map: GameMap): MapMetadata {
  return {
    width: map.width(),
    height: map.height(),
    num_land_tiles: map.numLandTiles(),
  };
}

/** A copy of the map's terrain bytes: the game keeps the map. */
function terrainBytes(map: GameMap): Uint8Array {
  const bytes = new Uint8Array(map.width() * map.height());
  for (let t = 0; t < bytes.length; t++) bytes[t] = map.terrainByte(t);
  return bytes;
}
