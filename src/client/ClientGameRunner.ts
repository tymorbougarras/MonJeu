import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  BuildableUnit,
  Cell,
  CustomGameMap,
  GameMapType,
  GameType,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  ErrorUpdate,
  GameUpdateType,
  GameUpdateViewData,
  HashUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { ClientID, GameID } from "@sovnation/engine-api/Schemas";
import { Config } from "@sovnation/engine-lib/configuration/Config";
import { hasPolarClimate } from "@sovnation/engine-lib/game/Climate";
import { riversOf } from "@sovnation/engine-lib/game/Rivers";
import { TerrainMapData } from "@sovnation/engine-lib/game/TerrainMapLoader";
import { findClosestBy } from "@sovnation/engine-lib/Util";
import {
  EventBus,
  type EventConstructor,
  type GameEvent,
} from "@sovnation/shared/EventBus";
import { GameMapLoader } from "@sovnation/shared/GameMapLoader";
import { replacer } from "@sovnation/shared/SharedUtil";
import {
  ClientAnonymize,
  GameRecord,
  GroupTokenEvent,
  LobbyInfoEvent,
  PlayerCosmeticRefs,
  ServerMessage,
  WireGameStartInfo,
} from "@sovnation/shared/WireSchemas";
import { html, render as litRender } from "lit";
import { ClientEnv } from "../client/ClientEnv";
import { exitGame, reloadForUpdate, translateText } from "../client/Utils";
import { rememberAdmitted } from "./AdmittedLobbies";
import { AimPace } from "./ArmyAim";
import type { CheatArrival } from "./cheats/CheatRestart";
import { clearSavedLooks } from "./components/card/SavedLooks";
import {
  frontHoverRadius,
  frontTargetNear,
} from "./controllers/FrontHoverController";
import { MapLayerController } from "./controllers/MapLayerController";
import { cancelPendingResume, setGameInProgress } from "./Cosmetics";
import { CrowdControlController } from "./crowdcontrol/CrowdControlController";
import { crowdControl } from "./crowdcontrol/CrowdControlService";
import { isDesktopShell } from "./DesktopShell";
import { FramePacer } from "./FramePacer";
import { GameHealth } from "./GameHealth";
import { GameMetrics } from "./GameMetrics";
import { gameStats } from "./GameStats";
import { GraphicsMonitor } from "./GraphicsMonitor";
import { invasionTile, withFront } from "./hud/FrontTile";
import { createRenderer, GameRenderer } from "./hud/GameRenderer";
import {
  HUD_BUTTON_MAIN,
  HUD_BUTTON_QUIET,
  hudModalHeader,
} from "./hud/HudModal";
import type { CheatGame } from "./hud/layers/CheatPanel";
import { GameHealthIndicators } from "./hud/layers/GameHealthIndicators";
import { goldRateTracker } from "./hud/layers/lib/GoldRateTracker";
import { OnboardingOverlay } from "./hud/layers/OnboardingOverlay";
import { UnitDisplay } from "./hud/layers/UnitDisplay";
import {
  isInfluence,
  OrderContext,
  placeOrder,
  refusalAction,
} from "./hud/MapOrders";
import { clickedLand, isIslet, reachedOnFoot } from "./hud/Overseas";
import {
  attackRefusal,
  boatsOutRefusal,
  hasOtherPeople,
  Refusal,
  showRefusal,
  upgradeRefusal,
} from "./hud/Refusal";
import { showInGameAlert } from "./InGameModal";
import {
  ArmyHoldEvent,
  AutoUpgradeEvent,
  DoBoatAttackEvent,
  DoBreakAllianceEvent,
  DoRequestAllianceEvent,
  DoRetaliateAttackEvent,
  DoTargetPlayerEvent,
  InputHandler,
  MouseMoveEvent,
  MouseUpEvent,
  SeaClickEvent,
  SpreadArmyEvent,
  TickMetricsEvent,
  RefreshGraphicsEvent,
  ToggleRenderDebugGuiEvent,
} from "./InputHandler";
import { rememberLobbyPublicGameType } from "./LobbyPublicGameType";
import { rememberLobbyRoster } from "./LobbyRosterLevels";
import { MapQualityControl } from "./MapQuality";
import { pagePin } from "./PagePin";
import { Platform } from "./Platform";
import { groupTokenOf, loggableStartMessage } from "./PresenceGroup";
import {
  applyGraphicsOverrides,
  createRenderSettings,
  deepAssign,
  GLUnavailableError,
  MapRenderer,
  preloadAtlasData,
  renderDpr,
  type RenderSettings,
  showGLGate,
  trackGLInit,
} from "./render/gl";
import { ALL_UNIT_TYPES } from "./render/types";
import {
  loadLobbyMap,
  loadLobbyScenario,
  lobbyScenarioErrorKey,
  scenarioStartInfo,
} from "./scenario/LobbyScenario";
import { useScenarioMap } from "./scenario/ScenarioBundle";
import { versionedPathForMismatchedGame } from "./ServerList";
import { audioMixer, initAudioMixer } from "./sound/AudioMixer";
import { SoundManager } from "./sound/SoundManager";
import { keepAwayFromNeighbours } from "./sovnation/HumanColour";
import { PcTest } from "./sovnation/PcTest";
import {
  copyToReturnTo,
  forgetCopy,
  ReturnPoint,
} from "./sovnation/ReturnPoint";
import { SoloGuard } from "./sovnation/SoloGuard";
import { chronicleIn, ravagesIn } from "./story/ChronicleBytes";
import { Chronicler } from "./story/Chronicler";
import { chroniclerOf, keepChronicler, keepRavages } from "./story/Recorder";
import { tabAttention } from "./TabAttention";
import { reportGameError } from "./Telemetry";
import {
  loadCachedTerrainMap,
  terrainMapFileLoader,
} from "./TerrainMapFileLoader";
import { themeProvider } from "./theme/ThemeProvider";
import { type TickStep, TickSteps } from "./TickSteps";
import { GoToPlayerEvent } from "./TransformHandler";
import {
  counterAttackTroops,
  MoveWarshipIntentEvent,
  NewLobbyEvent,
  SendAllianceExtensionIntentEvent,
  SendAllianceRequestIntentEvent,
  SendAirliftIntentEvent,
  SendFleetIntentEvent,
  SendStrikeIntentEvent,
  SendArmyIntentEvent,
  SendAttackIntentEvent,
  SendBoatAttackIntentEvent,
  SendBreakAllianceIntentEvent,
  SendGarrisonIntentEvent,
  SendHashEvent,
  SendSpawnIntentEvent,
  SendTargetPlayerIntentEvent,
  SendUpgradeStructureIntentEvent,
  Transport,
} from "./Transport";
import { armedOrder } from "./UIState";
import {
  GRAPHICS_KEY,
  USER_SETTINGS_CHANGED_EVENT,
  UserSettings,
} from "./UserSettings";
import { type ClickAt, isDouble } from "./utilities/DoubleClick";
import { createCanvas, formatKeyForDisplay, showToast } from "./Utils";
import { GameView, PlayerView } from "./view";
import { WebGLFrameBuilder } from "./WebGLFrameBuilder";
import { WorkerClient } from "./WorkerClient";

/** G held: this far (px) from where it was pressed, the cursor aims. */
const ARMY_AIM_PX = 26;
/** How often the cursor is looked at meanwhile (the map may slide too). */
const ARMY_LOOK_MS = 100;
/** Camera scale the game opens on once the player has spawned. */
const SPAWN_ZOOM = 4.5;

export interface LobbyConfig {
  cosmetics: PlayerCosmeticRefs;
  anonymize?: ClientAnonymize;
  playerName: string;
  playerClanTag: string | null;
  // In-flight clan-tag ownership check; resolves to the tag to submit (null if
  // it failed). Runs parallel to the WS handshake — only the join waits on it.
  clanTagCheck?: Promise<string | null>;
  playerRole: string | null;
  gameID: GameID;
  turnstileToken: string | null;
  // GameStartInfo only exists when playing a singleplayer game.
  gameStartInfo?: WireGameStartInfo;
  // GameRecord exists when replaying an archived game.
  gameRecord?: GameRecord;
  // Set when resuming a saved singleplayer game: the snapshot to restore.
  snapshot?: Uint8Array;
  // Set when resuming a game saved in this browser: the automatic save it
  // goes on writing (sovnation/SoloGuard.ts).
  autosaveID?: string;
  // Set by "Test my PC" (sovnation/PcTest.ts).
  pcTest?: boolean;
  // Set when the solo test panel goes on from another state of a game
  // (cheats/CheatRestart.ts).
  cheatArrival?: CheatArrival;
  // Watch without playing.
  spectator?: boolean;
  // Host only: the play token the lobby was created under, used for the
  // first join so the host joins as the creator (see createLobby).
  creatorToken?: string;
  // Optional fallback to mint a fresh Turnstile token when an initial
  // turnstileToken: null join is rejected for missing/failed Turnstile.
  refreshTurnstileToken?: (signal: AbortSignal) => Promise<string | null>;
  // Notified at most once per joinLobby session when the server admits the
  // player while lobbyConfig.turnstileToken is non-empty.
  onTurnstileTokenAdmitted?: () => void;
}

export interface JoinLobbyResult {
  stop: (force?: boolean) => boolean;
  prestart: Promise<void>;
  join: Promise<void>;
}

export function joinLobby(
  eventBus: EventBus,
  lobbyConfig: LobbyConfig,
): JoinLobbyResult {
  // Joining a game stops a resume waiting to open the Store.
  cancelPendingResume();
  // Mutable clientID state — assigned by server (multiplayer) or derived from gameStartInfo (singleplayer)
  let clientID: ClientID | undefined;

  let resolvePrestart: () => void;
  let resolveJoin: () => void;
  const prestartPromise = new Promise<void>((r) => (resolvePrestart = r));
  const joinPromise = new Promise<void>((r) => (resolveJoin = r));

  console.log(`joining lobby: gameID: ${lobbyConfig.gameID}`);

  const userSettings: UserSettings = new UserSettings();
  themeProvider.reset(); // fresh colour allocators for this game
  goldRateTracker.resetAll(); // drop samples from a previous in-page game

  const transport = new Transport(lobbyConfig, eventBus);

  let currentGameRunner: ClientGameRunner | null = null;
  // Set once this lobby has been left, so a load that was still pending
  // doesn't start a runner for it.
  let lobbyStopped = false;
  // Set once the game starts prestarting. Main only asks for the "starting"
  // tab flash from that point, so a handle that never got here has nothing to
  // release (e.g. a join that was superseded while it waited for its token).
  let prestarted = false;
  let turnstileTokenAdmittedNotified = false;
  const notifyTurnstileTokenAdmitted = () => {
    if (
      !turnstileTokenAdmittedNotified &&
      typeof lobbyConfig.turnstileToken === "string" &&
      lobbyConfig.turnstileToken.length > 0
    ) {
      turnstileTokenAdmittedNotified = true;
      lobbyConfig.onTurnstileTokenAdmitted?.();
    }
  };

  const onconnect = async () => {
    // Drop the tag if the ownership check failed; the server re-checks anyway.
    if (lobbyConfig.clanTagCheck !== undefined) {
      lobbyConfig.playerClanTag = await lobbyConfig.clanTagCheck;
    }
    if (lobbyStopped) return;
    // Always send join - server will detect reconnection via persistentID
    console.log(`Joining game lobby ${lobbyConfig.gameID}`);
    void transport.joinGame();
  };
  // Only begin a terrain preload once the same map has been stable across
  // this many consecutive lobby_info broadcasts (one per second). A host
  // clicking through map selections changes the config every broadcast, so
  // debouncing avoids downloading (and permanently caching) a map that was
  // only shown transiently.
  const MAP_PRELOAD_DEBOUNCE_STREAK = 3;
  // In-flight terrain loads keyed by `map:mapSize`, so re-requesting a map
  // that began loading earlier (even after another map superseded it) reuses
  // the original promise instead of starting a duplicate download/parse while
  // the first one is still running.
  const terrainLoads = new Map<string, Promise<TerrainMapData>>();
  // The load the authoritative start gate consumes (createClientGame) — always
  // the most recent request; dedup makes it the map that actually starts.
  let terrainLoad: Promise<TerrainMapData> | null = null;
  // Map key (map:mapSize) most recently seen in lobby_info and how many
  // consecutive broadcasts it has held. The preload is only triggered once
  // the streak reaches the debounce threshold.
  let pendingPreloadKey: string | null = null;
  let pendingPreloadStreak = 0;
  const requestTerrainLoad = (
    map: Parameters<typeof loadCachedTerrainMap>[0],
    mapSize: Parameters<typeof loadCachedTerrainMap>[1],
  ): Promise<TerrainMapData> => {
    const key = `${map}:${mapSize}`;
    const existing = terrainLoads.get(key);
    if (existing !== undefined) {
      terrainLoad = existing;
      return existing;
    }
    const load = loadCachedTerrainMap(map, mapSize);
    terrainLoads.set(key, load);
    terrainLoad = load;
    void load.catch((e) => {
      // Clear a failed load so the authoritative start gate can retry.
      if (terrainLoads.get(key) === load) {
        terrainLoads.delete(key);
      }
      if (terrainLoad === load) {
        terrainLoad = null;
      }
      // If this map is the one the debounce points at, reset its streak so a
      // persistent failure doesn't re-trigger (and warn-spam) on every
      // subsequent lobby_info broadcast; a transient blip just re-accumulates.
      if (pendingPreloadKey === key) {
        pendingPreloadKey = null;
        pendingPreloadStreak = 0;
      }
      console.warn(
        `lobby: terrain preload failed for "${key}"; will retry at game start`,
        e,
      );
    });
    return load;
  };

  const onmessage = (message: ServerMessage) => {
    // Before the per-type handling below: the token rides two different
    // messages and the listener does not care which one delivered it.
    const groupToken = groupTokenOf(message);
    if (groupToken !== undefined) {
      eventBus.emit(new GroupTokenEvent(groupToken));
    }
    if (message.type === "lobby_info") {
      // Server tells us our assigned clientID
      clientID = message.myClientID;
      rememberAdmitted(message.lobby.gameID);
      notifyTurnstileTokenAdmitted();
      eventBus.emit(
        new LobbyInfoEvent(
          message.lobby,
          message.myClientID,
          message.myFriends ?? [],
          message.clanOverflowBlocked === true,
        ),
      );
      // Kept past game start for the in-game level badges.
      rememberLobbyRoster(
        message.lobby.gameID,
        message.lobby.clients,
        message.myClientID,
      );
      // Kept past game start for the win screen's FFA rating check.
      rememberLobbyPublicGameType(
        message.lobby.gameID,
        message.lobby.publicGameType,
      );
      // Preload the map while still in the lobby so game start can reuse the
      // cached result instead of blocking on the download in the short
      // prestart->start window. The preload is debounced: it only fires once
      // the same map has held across several broadcasts, so a host clicking
      // through map selections doesn't trigger a download (which would be
      // permanently cached) for each transient pick. requestTerrainLoad
      // deduplicates in-flight loads, and prestart still re-validates the
      // authoritative map.
      const gameConfig = message.lobby.gameConfig;
      const scenario = message.lobby.scenario;
      if (scenario !== undefined) {
        // A scenario lobby's map comes with its bundle: download that now,
        // so the start doesn't wait on it. The start retries a failure and
        // reports it.
        loadLobbyScenario(scenario).catch((e) =>
          console.warn("lobby: scenario download failed", e),
        );
      }
      if (gameConfig?.customMap !== undefined) {
        // A custom-map lobby's likewise.
        loadLobbyMap(gameConfig.customMap).catch((e) =>
          console.warn("lobby: custom map download failed", e),
        );
      }
      if (gameConfig === undefined || gameConfig.gameMap === CustomGameMap) {
        // No config in this broadcast — reset the debounce so a stale key /
        // streak can't prematurely trigger a preload on a later matching one.
        pendingPreloadKey = null;
        pendingPreloadStreak = 0;
      } else {
        const key = `${gameConfig.gameMap}:${gameConfig.gameMapSize}`;
        if (pendingPreloadKey === key) {
          pendingPreloadStreak++;
        } else {
          pendingPreloadKey = key;
          pendingPreloadStreak = 1;
        }
        if (pendingPreloadStreak >= MAP_PRELOAD_DEBOUNCE_STREAK) {
          void requestTerrainLoad(gameConfig.gameMap, gameConfig.gameMapSize);
        }
      }
      return;
    }
    if (message.type === "prestart") {
      console.log(
        `lobby: game prestarting: ${JSON.stringify(message, replacer)}`,
      );
      // A Custom map comes with a scenario's or a custom map's bundle,
      // loaded at start.
      if (message.gameMap !== CustomGameMap) {
        void requestTerrainLoad(message.gameMap, message.gameMapSize);
      }
      prestarted = true;
      resolvePrestart();
    }
    if (message.type === "start") {
      // Trigger prestart for singleplayer games
      prestarted = true;
      resolvePrestart();
      // Everything in the start message EXCEPT the group token. This log is
      // the whole message verbatim and players paste it into bug reports;
      // the token is the one field in it that must not travel that way.
      console.log(
        `lobby: game started: ${JSON.stringify(
          loggableStartMessage(message),
          replacer,
          2,
        )}`,
      );
      // Server tells us our assigned clientID (also sent on start for late joins)
      clientID = message.myClientID;
      rememberAdmitted(lobbyConfig.gameID);
      notifyTurnstileTokenAdmitted();
      resolveJoin();
      // For multiplayer games, GameStartInfo is not known until game starts.
      lobbyConfig.gameStartInfo = message.gameStartInfo;
      // A scenario lobby's game restores the scenario's snapshot, from the
      // bundle the lobby downloaded. A singleplayer scenario brings its own.
      // (A start without gameStartInfo fails in createClientGame.)
      const scenario =
        lobbyConfig.snapshot === undefined
          ? lobbyConfig.gameStartInfo?.scenario
          : undefined;
      // A custom-map lobby's game, or a replay of a custom-map game, plays on
      // the map version its config names. A singleplayer game's was loaded
      // when it was picked.
      const customMap =
        lobbyConfig.snapshot === undefined &&
        scenario === undefined &&
        (lobbyConfig.gameRecord !== undefined ||
          lobbyConfig.gameStartInfo?.config.gameType !== GameType.Singleplayer)
          ? lobbyConfig.gameStartInfo?.config.customMap
          : undefined;
      let scenarioFailed = false;
      let customMapFailed = false;
      const scenarioSnapshot =
        scenario === undefined
          ? customMap === undefined
            ? Promise.resolve(undefined)
            : loadLobbyMap(customMap, true).then(
                (bundle) => {
                  // As for a scenario, below.
                  if (lobbyStopped) throw new Error("lobby left");
                  useScenarioMap(bundle);
                  return undefined;
                },
                (e: unknown) => {
                  customMapFailed = true;
                  throw e;
                },
              )
          : loadLobbyScenario(scenario, true).then(
              ({ bundle, gameConfig }) => {
                // Left while it downloaded: the map slot may be a newer
                // game's by now. The catch below ignores a stopped lobby.
                if (lobbyStopped) throw new Error("lobby left");
                useScenarioMap(bundle);
                lobbyConfig.gameStartInfo = scenarioStartInfo(
                  message.gameStartInfo,
                  gameConfig,
                );
                return bundle.snapshot;
              },
              (e: unknown) => {
                scenarioFailed = true;
                throw e;
              },
            );
      const startClientID = clientID;
      scenarioSnapshot
        .then((snapshot) =>
          createClientGame(
            lobbyConfig,
            startClientID,
            eventBus,
            transport,
            userSettings,
            // A lobby map preloaded before the scenario or custom map was
            // picked isn't it.
            scenario === undefined && customMap === undefined
              ? terrainLoad
              : null,
            terrainMapFileLoader,
            () => lobbyStopped,
            snapshot,
          ),
        )
        .then((r) => {
          if (lobbyStopped) {
            // The lobby was left while this was loading. Dispose the runner
            // without starting it, and leave the tab flash alone: it may
            // belong to a newer lobby by now.
            r?.stop(false);
            return;
          }
          if (!r) return;
          currentGameRunner = r;
          r.start();
        })
        .catch((e) => {
          if (lobbyStopped) return;
          console.error("error creating client game", e);

          currentGameRunner = null;
          // The game never started, so stop the "starting" tab flash, unless
          // the lobby was already left and the flash may be a newer lobby's.
          if (!lobbyStopped) tabAttention.release();

          const startingModal = document.querySelector(
            "game-starting-modal",
          ) as HTMLElement;
          if (startingModal) {
            startingModal.classList.add("hidden");
          }
          // No GPU-accelerated WebGL2: gate with an actionable message rather
          // than the generic crash modal (the game would crawl at ~1fps).
          if (e instanceof GLUnavailableError) {
            showGLGate(e.glStatus);
            return;
          }
          if (scenarioFailed || customMapFailed) {
            showErrorModal(
              lobbyScenarioErrorKey(e),
              String(e),
              lobbyConfig.gameID,
              clientID,
              // The game can't run, so the dialog stays and offers Exit.
              false,
              false,
              scenarioFailed
                ? "scenario_picker.error.start_failed"
                : "custom_maps.start_failed",
            );
            return;
          }
          showErrorModal(
            e.message,
            e.stack,
            lobbyConfig.gameID,
            clientID,
            true,
            false,
            "error_modal.connection_error",
          );
        });
    }
    if (message.type === "error") {
      if (message.error === "full-lobby" || message.error === "game-started") {
        document.dispatchEvent(
          new CustomEvent("leave-lobby", {
            detail: { lobby: lobbyConfig.gameID, cause: message.error },
            bubbles: true,
            composed: true,
          }),
        );
      } else if (message.error === "kick_reason.host_left") {
        void showInGameAlert(translateText("kick_reason.host_left")).then(
          () => {
            document.dispatchEvent(
              new CustomEvent("leave-lobby", {
                detail: { lobby: lobbyConfig.gameID, cause: "host-left" },
                bubbles: true,
                composed: true,
              }),
            );
          },
        );
      } else if (message.error === "kick_reason.match_cancelled") {
        // A matched player never connected and the server cancelled the game
        // pre-start. Tear down the dead lobby, then put the matchmaking
        // modal — still open on "waiting for game" (it only closes at
        // prestart) — straight back into the queue so the players who did
        // connect don't have to requeue by hand. A non-blocking toast
        // explains why; an alert here would keep them out of the queue
        // until dismissed.
        document.dispatchEvent(
          new CustomEvent("leave-lobby", {
            detail: { lobby: lobbyConfig.gameID, cause: "match-cancelled" },
            bubbles: true,
            composed: true,
          }),
        );
        document.dispatchEvent(new CustomEvent("matchmaking-requeue"));
        window.dispatchEvent(
          new CustomEvent("show-message", {
            detail: {
              message: translateText("kick_reason.match_cancelled"),
              color: "red",
              duration: 5000,
            },
          }),
        );
      } else if (message.error === "version_mismatch") {
        console.info(
          `version mismatch: bundle ${ClientEnv.gitCommit()}, server ${message.gitCommit}`,
        );
        // The game's server runs a different build than this bundle. On the
        // desktop the shell updates its local overlay itself, so just say
        // what's happening and let its update bar take it from there.
        //
        // On the web, in order: this host's own `/v/<commit>/` page, which
        // keeps the loaded document and the Turnstile token; else the
        // game's host, whose shell serves the matching bundle (and map);
        // else this tab is simply stale (left open across a deploy), so
        // reload. See docs/MultiServer.md (OPE-471).
        if (isDesktopShell()) {
          void showInGameAlert(translateText("update_available.desktop"));
        } else {
          const versioned = versionedPathForMismatchedGame(
            lobbyConfig.gameID,
            message.gitCommit,
          );
          const r = ClientEnv.resolveGame(lobbyConfig.gameID);
          if (versioned !== null) {
            window.location.href = versioned;
          } else if (r.kind === "cross") {
            window.location.href = `https://${r.host}/game/${lobbyConfig.gameID}${window.location.search}`;
          } else if (pagePin() !== null) {
            // A pinned `/v/<commit>/` page must not reload. The pin comes
            // from PagePin (captured at boot), not from the live pathname:
            // updateJoinUrlForShare has already rewritten the address bar to
            // the version-free share URL by the time any mismatch can
            // arrive, and reading it here would take the branch below.
            // reloadForUpdate
            // strips the pin — right for an ordinary stale tab, fatal here:
            // it lands on `latest`, whose handleUrl sees this same game on
            // this same older server and pins the page straight back, one
            // lap per click. Nothing this page can fetch is the build it
            // needs (that is what a mismatch on a pinned page MEANS: the
            // version's page is not being served), so say so and stop.
            void showInGameAlert(translateText("update_available.message"));
          } else {
            void showInGameAlert(
              translateText("update_available.message"),
            ).then(() => {
              reloadForUpdate();
            });
          }
        }
      } else {
        showErrorModal(
          message.error,
          message.message,
          lobbyConfig.gameID,
          clientID,
          true,
          false,
          "error_modal.connection_error",
        );
      }
    }
  };
  transport.connect(onconnect, onmessage);
  return {
    stop: (force: boolean = false) => {
      if (!force && currentGameRunner?.shouldPreventWindowClose()) {
        console.log("Player is active, prevent leaving game");
        return false;
      }
      console.log("leaving game");
      lobbyStopped = true;
      if (currentGameRunner) {
        currentGameRunner.stop();
        currentGameRunner = null;
      } else {
        // No runner yet to release the flash. Only release if this lobby got
        // as far as asking for one; a handle that never prestarted has none.
        if (prestarted) tabAttention.release();
        transport.leaveGame();
      }
      return true;
    },
    prestart: prestartPromise,
    join: joinPromise,
  };
}

/** What the solo test panel needs of a game it can work on, else undefined. */
function cheatGame(
  lobby: LobbyConfig,
  clientID: ClientID | undefined,
): CheatGame | undefined {
  const start = lobby.gameStartInfo;
  if (
    start?.config.gameType !== GameType.Singleplayer ||
    clientID === undefined ||
    lobby.gameRecord !== undefined ||
    lobby.pcTest === true
  ) {
    return undefined;
  }
  return {
    start,
    clientID,
    autosaveID: lobby.autosaveID ?? lobby.gameID,
    arrival: lobby.cheatArrival,
  };
}

// Build the WebGL view + its glCanvas. Must run before createRenderer so the
// controllers can be wired directly to the view.
function createWebGLView(
  terrainMap: TerrainMapData,
  config: Config,
  settings: RenderSettings,
): {
  view: MapRenderer;
  glCanvas: HTMLCanvasElement;
  cachedWebGLFrameCallback: { current: FrameRequestCallback | null };
} {
  const gameMap = terrainMap.gameMap;
  const mapWidth = gameMap.width();
  const mapHeight = gameMap.height();

  // Provider, not a buffer: per-tile terrain bytes are map-sized (8 MB on
  // the giant map), so consumers regenerate them on demand (initial bake,
  // context restore, theme change) instead of anyone retaining a copy.
  // gameMap is updated live by water-nuke conversions, so a regenerated
  // array always reflects them.
  const terrainSource = (): Uint8Array => {
    const terrainBytes = new Uint8Array(mapWidth * mapHeight);
    const first = gameMap.ref(0, 0);
    // Row by row: V8 never settles on how to run one loop over a whole map.
    const readRow = (from: number) => {
      const end = from + mapWidth;
      for (let tile = from; tile < end; tile++) {
        terrainBytes[tile] = gameMap.terrainByte(first + tile);
      }
    };
    for (let y = 0; y < mapHeight; y++) readRow(y * mapWidth);
    return terrainBytes;
  };

  const glCanvas = createCanvas();
  glCanvas.id = "webgl-debug-canvas";
  glCanvas.style.pointerEvents = "none";
  document.body.insertBefore(glCanvas, document.body.firstChild);

  // Capture the WebGL renderer's animation-frame callback rather than letting
  // it run its own RAF loop. Two independent RAF loops race: when the user
  // pans, the WebGL renderer can draw with one-frame-stale camera state
  // because its RAF fires before canvas2D's RAF (which would have synced the
  // camera). Driving WebGL's draw synchronously from canvas2D's onPreRender
  // hook locks them to the same frame.
  const cachedWebGLFrameCallback: { current: FrameRequestCallback | null } = {
    current: null,
  };
  const captureRaf = (cb: FrameRequestCallback): number => {
    cachedWebGLFrameCallback.current = cb;
    return 0;
  };
  const captureCaf = (_id: number): void => {
    cachedWebGLFrameCallback.current = null;
  };

  const palette = new Float32Array(4096 * 2 * 4);
  // Log the GPU init result on every session so we can size the real % of
  // users on software/missing WebGL2. MapRenderer constructs the GL context;
  // a non-accelerated context throws GLUnavailableError (handled by the
  // game-start catch, which shows the gate).
  let view: MapRenderer;
  try {
    view = new MapRenderer(
      glCanvas,
      {
        mapWidth,
        mapHeight,
        unitTypes: [...ALL_UNIT_TYPES],
        players: [],
        // Pre-allocate NamePass textures for 1024 players. We add players
        // dynamically via view.addPlayers() as they come in from the
        // simulation; NamePass grows its textures if a game has more.
        maxPlayers: 1024,
      },
      terrainSource,
      palette,
      config,
      settings,
      captureRaf,
      captureCaf,
    );
  } catch (e) {
    if (e instanceof GLUnavailableError) {
      trackGLInit({
        status: e.glStatus,
        renderer: e.renderer,
        statusMessage: e.statusMessage,
      });
    }
    // The renderer never took ownership of the canvas, so remove it here —
    // otherwise it lingers in the DOM holding a (possibly software) GL context.
    glCanvas.remove();
    throw e;
  }
  // Fingerprint-capped context (#4357): the game runs, but the map may render
  // with black areas. Warn with fix instructions; the player can continue.
  if (view.glLimited) {
    trackGLInit({
      status: "limited",
      renderer: view.glLimited.renderer,
      maxTextureSize: view.glLimited.maxTextureSize,
    });
    showGLGate("limited");
  } else {
    trackGLInit({
      status: "ok",
      renderer: view.gpu?.renderer ?? "",
      maxTextureSize: view.gpu?.maxTextureSize,
    });
  }

  (window as unknown as { __webglView?: unknown }).__webglView = view;

  return { view, glCanvas, cachedWebGLFrameCallback };
}

function mountWebGLFrameLoop(
  view: MapRenderer,
  cachedWebGLFrameCallback: { current: FrameRequestCallback | null },
  transformHandler: import("./TransformHandler").TransformHandler,
  gameView: GameView,
  eventBus: EventBus,
  onFrame: (nowMs: number) => void,
  afterFrame: () => void,
): { builder: WebGLFrameBuilder; stopFrameLoop: () => void } {
  const syncCamera = (): void => {
    const dpr = renderDpr();
    const globe = transformHandler.globePose();
    const flat = globe?.flat ?? transformHandler.flatCamera();
    view.setCameraState(flat.x, flat.y, flat.zoom * dpr);
    view.setGlobe(
      globe && {
        ...globe,
        scale: globe.scale * dpr,
        x: globe.x * dpr,
        y: globe.y * dpr,
      },
    );
    // Invoke the WebGL renderer's frame callback synchronously, with the just-
    // updated camera state. The callback re-arms itself via captureRaf, so
    // we'll get a fresh callback ready for the next canvas2D frame.
    const cb = cachedWebGLFrameCallback.current;
    cachedWebGLFrameCallback.current = null;
    cb?.(performance.now());
  };

  // Move-target chevrons: when the player issues a warship move, show the
  // animated chevron pass at the target tile. The renderer needs the target's
  // tile x/y and the warship's owner smallID (so the chevrons use the right
  // color).
  eventBus.on(MoveWarshipIntentEvent, (e) => {
    const tile = e.tile;
    const tx = gameView.x(tile);
    const ty = gameView.y(tile);
    // Resolve owner via the first unit in the move set.
    const firstUnit = gameView.unit(e.unitIds[0]);
    if (firstUnit === undefined) return;
    view.showMoveIndicator(tx, ty, firstUnit.owner().smallID());
  });
  // SovNation: the same chevrons where an airlift is headed, so the order
  // shows where it goes at once. (Key G's troops show it themselves.)
  const showOrderTarget = (tile: number) => {
    const me = gameView.myPlayer();
    if (me === null || !gameView.isValidRef(tile)) return;
    view.showMoveIndicator(gameView.x(tile), gameView.y(tile), me.smallID());
  };
  eventBus.on(SendAirliftIntentEvent, (e) => showOrderTarget(e.tile));
  eventBus.on(SendStrikeIntentEvent, (e) => showOrderTarget(e.intent.tile));
  eventBus.on(SendFleetIntentEvent, ({ intent }) => {
    if (intent.type === "fleet_order") showOrderTarget(intent.tile);
    if (intent.type !== "sink_ship") return;
    const prey = gameView.unit(intent.unitID);
    if (prey !== undefined) showOrderTarget(prey.tile());
  });

  // Self-driving RAF: syncCamera reads the latest camera state from
  // TransformHandler, pushes it to WebGL, and synchronously invokes the
  // renderer's captured frame callback (which draws). One RAF = one
  // synchronized camera-update + WebGL render.
  let rafId: number | null = null;
  const settings = new UserSettings();
  const pacer = new FramePacer(() => settings.unlockedFps());
  const driveFrame = (nowMs: number): void => {
    const due = pacer.due(nowMs);
    gameStats.screen(nowMs);
    if (due) {
      const from = performance.now();
      onFrame(nowMs);
      syncCamera();
      gameStats.drawn(nowMs, performance.now() - from);
    }
    rafId = requestAnimationFrame(driveFrame);
    if (due) afterFrame();
  };
  rafId = requestAnimationFrame(driveFrame);

  // Tear down the per-frame loop so a stopped game stops driving WebGL and
  // releases the view for disposal. Left running, the RAF keeps the WebGL
  // context referenced (and alive) forever — each new game would then stack
  // another context until the browser's limit is hit.
  const stopFrameLoop = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const builder = new WebGLFrameBuilder(view);

  // When context is lost and restored, WebGL loses all textures and geometry.
  view.onContextRestored = () => builder.restoreContext(gameView);

  return { builder, stopFrameLoop };
}

export function isClientGameSpectator(
  lobbyConfig: Pick<LobbyConfig, "gameRecord" | "gameStartInfo" | "spectator">,
  clientID: ClientID | undefined,
): boolean {
  if (
    lobbyConfig.gameRecord === undefined &&
    clientID !== undefined &&
    lobbyConfig.gameStartInfo !== undefined
  ) {
    return !lobbyConfig.gameStartInfo.players.some(
      (p) => p.clientID === clientID,
    );
  }
  return lobbyConfig.spectator === true;
}

async function createClientGame(
  lobbyConfig: LobbyConfig,
  clientID: ClientID | undefined,
  eventBus: EventBus,
  transport: Transport,
  userSettings: UserSettings,
  terrainLoad: Promise<TerrainMapData> | null,
  mapLoader: GameMapLoader,
  isStopped?: () => boolean,
  // A scenario lobby's snapshot: restored like a save, but not one.
  scenarioSnapshot?: Uint8Array,
): Promise<ClientGameRunner | undefined> {
  if (lobbyConfig.gameStartInfo === undefined) {
    throw new Error("missing gameStartInfo");
  }
  const config = new Config(
    lobbyConfig.gameStartInfo.config,
    lobbyConfig.gameRecord !== undefined,
    lobbyConfig.gameStartInfo.listed,
    isClientGameSpectator(lobbyConfig, clientID),
  );
  let gameMap: TerrainMapData;

  if (terrainLoad) {
    gameMap = await terrainLoad;
  } else {
    gameMap = await loadCachedTerrainMap(
      lobbyConfig.gameStartInfo.config.gameMap,
      lobbyConfig.gameStartInfo.config.gameMapSize,
    );
  }
  if (isStopped?.()) return;
  // Kick off the font-atlas fetch so it overlaps with worker init; the
  // render passes need it parsed before createWebGLView runs.
  const atlasDataLoad = preloadAtlasData();
  const gameStartInfo = lobbyConfig.gameStartInfo;
  // Everyone's colours, now that the players are known.
  themeProvider.setRoster(gameStartInfo.players);
  // Coming back to a game with friends: from this browser's copy of it.
  let copy =
    lobbyConfig.gameRecord === undefined && scenarioSnapshot === undefined
      ? await copyToReturnTo(gameStartInfo)
      : undefined;
  // Resolve render settings (defaults + user overrides) up front so the
  // renderer is built with the final values — no construct-with-defaults,
  // re-apply-overrides dance, and texture-baking passes (terrain) get the
  // right colors on the first build.
  const resolveRenderSettings = (): RenderSettings => {
    const settings = createRenderSettings();
    applyGraphicsOverrides(settings, userSettings.graphicsOverrides());
    return settings;
  };
  let worker = new WorkerClient(
    gameStartInfo,
    clientID,
    copy ?? lobbyConfig.snapshot ?? scenarioSnapshot,
  );
  let drawn: ReturnType<typeof createWebGLView> | undefined;
  const abandon = () => {
    void atlasDataLoad.catch(() => {});
    worker.cleanup();
    drawn?.view.dispose();
    drawn?.glCanvas.remove();
  };
  try {
    const { ready } = await worker.open();
    await atlasDataLoad;
    if (isStopped?.()) {
      abandon();
      return;
    }
    // While the engine opens the game, the page gets its drawing of the map
    // ready. The rivers are read off the map first: craters are none.
    if (hasPolarClimate(gameStartInfo.config.gameMap)) {
      riversOf(gameMap.gameMap);
    }
    drawn = createWebGLView(gameMap, config, resolveRenderSettings());
    try {
      await ready;
    } catch (e) {
      if (copy === undefined || isStopped?.()) throw e;
      console.warn("the copy of the game can't be used, replaying it all", e);
      copy = undefined;
      void forgetCopy();
      worker.cleanup();
      worker = new WorkerClient(gameStartInfo, clientID);
      await worker.initialize();
    }
  } catch (e) {
    abandon();
    throw e;
  }
  if (isStopped?.()) {
    abandon();
    return;
  }
  const gameView = new GameView(
    worker,
    config,
    gameMap,
    clientID,
    lobbyConfig.playerName,
    lobbyConfig.playerClanTag,
    lobbyConfig.gameStartInfo.gameID,
    lobbyConfig.gameStartInfo.players,
    lobbyConfig.snapshot !== undefined,
    scenarioSnapshot !== undefined,
  );
  // The story of the game (named battles, the film, the front page), taken up
  // where a save left it. Only the Earth has places to name.
  if (
    lobbyConfig.gameStartInfo.config.gameMap === GameMapType.World4000 &&
    lobbyConfig.gameStartInfo.config.tutorial !== true &&
    !config.isReplay() &&
    lobbyConfig.pcTest !== true
  ) {
    const save = copy ?? lobbyConfig.snapshot;
    keepChronicler(
      gameView,
      new Chronicler(gameView, eventBus, save ? chronicleIn(save) : null),
    );
  }

  // Transparent fullscreen overlay used purely as the pointer-event /
  // bounding-rect target for InputHandler + TransformHandler. The actual
  // map drawing happens on the WebGL canvas created in createWebGLView.
  const inputOverlay = document.createElement("div");
  inputOverlay.id = "game-input-overlay";
  inputOverlay.style.position = "fixed";
  inputOverlay.style.left = "0";
  inputOverlay.style.top = "0";
  inputOverlay.style.width = "100%";
  inputOverlay.style.height = "100%";
  inputOverlay.style.touchAction = "none";
  document.body.appendChild(inputOverlay);

  // Main.ts creates the mixer on page load; fall back for entry points that
  // start a game without it (tests, embedded shells).
  const soundManager = new SoundManager(
    eventBus,
    audioMixer() ?? initAudioMixer(userSettings),
  );
  try {
    const { view, glCanvas, cachedWebGLFrameCallback } = drawn;
    // What war had done to the houses when the game was saved.
    const begun = copy ?? lobbyConfig.snapshot;
    const ravages = begun ? ravagesIn(begun) : null;
    if (ravages !== null) view.ravages.read(ravages);
    // Everything was read in it: from here on it only tells that this game
    // was resumed, so its ten megabytes can go.
    if (lobbyConfig.snapshot) lobbyConfig.snapshot = new Uint8Array(0);
    keepRavages(gameView, view.ravages);

    const graphicsMonitor = new GraphicsMonitor(view, {
      gameID: lobbyConfig.gameID,
      map: String(lobbyConfig.gameStartInfo.config.gameMap),
      players: () => gameView.playerViews().length,
      tick: () => gameView.ticks(),
    });
    graphicsMonitor.start();

    const graphicsListenerAbort = new AbortController();

    const mapLayerController = new MapLayerController(
      view,
      gameMap,
      userSettings,
      lobbyConfig.gameStartInfo.config.gameMap,
      lobbyConfig.gameStartInfo.config.gameMapSize,
      mapLoader,
      graphicsListenerAbort.signal,
    );

    // Re-resolve names drawn on the map when the anonymous-names setting toggles
    // so they switch live, like the leaderboard.
    globalThis.addEventListener(
      `${USER_SETTINGS_CHANGED_EVENT}:settings.anonymousNames`,
      () => {
        webglBuilder.refreshNames(gameView);
        gameView.invalidateTeamClanTags();
      },
      { signal: graphicsListenerAbort.signal },
    );

    // Re-resolve settings and copy them onto the renderer's live object in
    // place (passes hold a reference to it, so they pick the change up).
    const regenerateRenderSettings = (): void => {
      deepAssign(view.getSettings(), resolveRenderSettings());
    };
    // Rebuild the GPU-derived graphics state that the per-frame passes don't
    // pick up from the live settings object on their own.
    const refreshDerivedGraphics = (): void => {
      // Terrain is baked into a GPU texture rather than read per-frame, so a
      // terrain-color override (e.g. ocean) needs an explicit texture rebuild.
      view.rebuildTerrain();
      // A graphics override can switch the active theme (e.g. colorblind mode),
      // so re-theme existing players and re-upload the palette to recolor their
      // territory fills/borders live.
      gameView.refreshPlayerColors();
      webglBuilder.refreshPalette(gameView);
    };
    // Re-apply render settings, then re-theme and recolor players, on a
    // graphics-override change (covers a theme switch such as colorblind mode).
    // Flag opacity is a render setting, not visibility, so it's left out.
    const cosmeticVisibilityKey = (): string =>
      JSON.stringify({
        ...userSettings.graphicsOverrides().cosmetics,
        flagOpacity: undefined,
      });
    let cosmeticVisibility = cosmeticVisibilityKey();
    const onGraphicsChanged = (): void => {
      regenerateRenderSettings();
      refreshDerivedGraphics();
      // Re-resolving every player's cosmetics is heavier than the rest, so
      // only do it when the cosmetics visibility itself changed.
      const nextCosmeticVisibility = cosmeticVisibilityKey();
      if (nextCosmeticVisibility !== cosmeticVisibility) {
        cosmeticVisibility = nextCosmeticVisibility;
        webglBuilder.refreshCosmetics(gameView);
      }
    };
    // No initial regenerate or terrain rebuild needed — the renderer was
    // constructed with the resolved settings above, so the terrain texture
    // already bakes any saved ocean-color override.
    globalThis.addEventListener(
      `${USER_SETTINGS_CHANGED_EVENT}:${GRAPHICS_KEY}`,
      onGraphicsChanged,
      { signal: graphicsListenerAbort.signal },
    );

    // A map that shows wrong is drawn again from nothing.
    eventBus.on(RefreshGraphicsEvent, () => {
      if (view.refresh()) {
        showToast(translateText("sovnation.hud.map_redrawn"), "green");
      }
    });

    // Loaded on demand so lil-gui and the debug GUI stay out of the main bundle.
    // Two folders: "Effect Editor" and "Render Settings".
    let debugGui: { open(): void; destroy(): void } | null = null;
    let debugGuiLoading = false;
    eventBus.on(ToggleRenderDebugGuiEvent, () => {
      if (debugGui === null) {
        if (debugGuiLoading) return;
        debugGuiLoading = true;
        void import("./render/gl/debug/index")
          .then(({ createDebugGui }) => {
            debugGui = createDebugGui(
              view.getSettings(),
              {
                setOverride: (effectType, attrs) =>
                  webglBuilder.setEffectOverride(effectType, attrs),
              },
              resolveRenderSettings,
              refreshDerivedGraphics,
            );
            debugGui.open();
          })
          .finally(() => {
            debugGuiLoading = false;
          });
      } else {
        debugGui.destroy();
        debugGui = null;
      }
    });

    const gameRenderer = createRenderer(
      inputOverlay,
      gameView,
      eventBus,
      lobbyConfig.playerRole,
      view,
      mapLayerController,
      lobbyConfig.gameStartInfo.visibleAt,
      cheatGame(lobbyConfig, clientID),
    );

    // The one map that is the whole Earth can be seen from space.
    if (hasPolarClimate(lobbyConfig.gameStartInfo.config.gameMap)) {
      gameRenderer.transformHandler.enableGlobe();
      view.prepareGlobe();
    }

    const metrics = new GameMetrics(lobbyConfig.gameID, clientID);
    metrics.gpuMB = () => graphicsMonitor.gpuMB();
    const health = new GameHealth();
    const mapQuality = new MapQualityControl(view);
    health.lightening = (nowMs) => mapQuality.canLighten(nowMs);
    const pcTest =
      lobbyConfig.pcTest === true
        ? new PcTest({
            eventBus,
            camera: gameRenderer.transformHandler,
            quality: () => mapQuality.current,
            renderer: () => view.gpu?.renderer ?? "",
          })
        : null;
    pcTest?.start();
    gameStats.play({
      quality: () => mapQuality.current,
      unlocked: () => userSettings.unlockedFps(),
      gpuMs: () => view.gpu?.clock.read() ?? null,
    });
    const tickSteps = new TickSteps();
    const { builder: webglBuilder, stopFrameLoop } = mountWebGLFrameLoop(
      view,
      cachedWebGLFrameCallback,
      gameRenderer.transformHandler,
      gameView,
      eventBus,
      (nowMs) => {
        metrics.recordFrame(nowMs);
        health.recordFrame(nowMs);
        graphicsMonitor.onFrame();
        mapQuality.frame(nowMs);
        pcTest?.frame(nowMs);
        // What is about to be placed or ordered needs the flat map.
        const { uiState, transformHandler } = gameRenderer;
        if (
          transformHandler.onGlobe() &&
          (uiState.ghostStructure !== null || armedOrder(uiState) !== null)
        ) {
          transformHandler.leaveGlobe();
        }
      },
      () => {
        const from = performance.now();
        tickSteps.next();
        gameStats.worked(from, performance.now() - from);
      },
    );

    // Releases all WebGL/DOM resources this game created. Without it, stopping
    // a game (e.g. joining another without a page reload) leaks the WebGL
    // context, canvas and input overlay — a few games and mobile browsers hit
    // their WebGL context limit. Idempotent: stop() may be called more than once.
    let rendererDisposed = false;
    const disposeRenderer = (): void => {
      if (rendererDisposed) return;
      rendererDisposed = true;
      graphicsMonitor.stop();
      mapQuality.stop();
      pcTest?.stop();
      gameStats.play(null);
      gameRenderer.dispose();
      stopFrameLoop();
      view.dispose();
      glCanvas.remove();
      inputOverlay.remove();
    };

    console.log(
      `creating private game got difficulty: ${lobbyConfig.gameStartInfo.config.difficulty}`,
    );

    const inputHandler = new InputHandler(
      gameView,
      gameRenderer.uiState,
      inputOverlay,
      eventBus,
    );
    const unitDisplay = document.querySelector(
      "unit-display",
    ) as UnitDisplay | null;
    if (unitDisplay) {
      unitDisplay.inputHandler = inputHandler;
    }
    const onboardingOverlay = document.querySelector(
      "onboarding-overlay",
    ) as OnboardingOverlay | null;
    if (onboardingOverlay) {
      onboardingOverlay.inputHandler = inputHandler;
    }

    return new ClientGameRunner(
      lobbyConfig,
      clientID,
      eventBus,
      gameRenderer,
      inputHandler,
      transport,
      worker,
      gameView,
      soundManager,
      userSettings,
      webglBuilder,
      graphicsListenerAbort,
      disposeRenderer,
      metrics,
      health,
      new CrowdControlController(
        crowdControl(),
        gameView,
        eventBus,
        gameRenderer.transformHandler,
        glCanvas,
        () => transport.acceptsIntents(),
      ),
      copy === undefined ? 0 : worker.turnsPlayed(),
      tickSteps,
    );
  } catch (err) {
    soundManager.dispose();
    throw err;
  }
}

export class ClientGameRunner {
  private myPlayer: PlayerView | null = null;
  /** The last click that gave an Influence. */
  private influenceClick: ClickAt | null = null;
  private isActive = false;
  private hasStarted = false;
  private isStopped = false;

  // True from a (re)join request until the server's start message answers it.
  // Live turns that land in that window arrive ahead of turnsSeen and are
  // dropped; the start message replays them, so dropping them is expected.
  private awaitingStart = true;
  private lastMousePosition: { x: number; y: number } | null = null;

  private lastMessageTime: number = 0;
  private connectionCheckTimeout: ReturnType<typeof setTimeout> | null = null;
  private connectionCheckInterval: NodeJS.Timeout | null = null;
  private goToPlayerTimeout: NodeJS.Timeout | null = null;
  private eventUnsubscribers: Array<() => void> = [];

  private lastTickReceiveTime: number = 0;
  private currentTickDelay: number | undefined = undefined;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private healthPaused = false;
  private healthIndicators: GameHealthIndicators | null = null;

  // SovNation: saves a solo game as it goes, and pauses it in a hidden tab.
  private soloGuard: SoloGuard | null = null;
  private readonly story = chroniclerOf(this.gameView);
  // SovNation: the way back into a game with friends after an F5.
  private returnPoint: ReturnPoint | null = null;

  // SovNation: once, right after you spawn, your colour moves away from
  // your neighbours' (sovnation/HumanColour.ts).
  private recoloredOnSpawn = false;
  private recolorAwayFromNeighbours(): void {
    if (this.recoloredOnSpawn) return;
    const me = this.gameView.myPlayer();
    if (me === null || !me.hasSpawned() || this.gameView.inSpawnPhase()) {
      return;
    }
    this.recoloredOnSpawn = true;
    if (keepAwayFromNeighbours(this.gameView, me)) {
      this.webglBuilder?.refreshPalette(this.gameView);
    }
  }

  // Once the game is on, the view goes to the player's country. After a tick
  // rather than on a turn: a resumed game opens paused, with no turn to come.
  private hasGoneToPlayer = false;
  private goToMyCountryOnce(placed = !this.gameView.inSpawnPhase()): void {
    if (this.hasGoneToPlayer || !placed) return;
    // The test panel puts the view back where it was (CheatPanel.arrive).
    if (this.lobby.cheatArrival?.camera) return;
    const me = this.gameView.myPlayer();
    if (!me?.nameLocation() || !this.userSettings.goToPlayer()) return;
    this.hasGoneToPlayer = true;
    // Close enough to find yourself, wide enough to see the land to take and
    // who stands around (8 filled the screen with a corner of your own
    // country after a minute).
    this.eventBus.emit(new GoToPlayerEvent(me, SPAWN_ZOOM));
  }

  private updateHealth = (): void => {
    const status = this.health.update(performance.now(), {
      catchingUp:
        !this.gameView.config().isReplay() && this.gameView.isCatchingUp(),
      paused: this.healthPaused,
      hidden: document.hidden,
      networkEnabled:
        !this.transport.isLocal && !this.gameView.config().isReplay(),
      active: this.isActive && !this.awaitingStart,
    });
    const indicators = this.healthIndicators;
    if (
      indicators &&
      (indicators.status.highLatency !== status.highLatency ||
        indicators.status.connectionUnstable !== status.connectionUnstable ||
        indicators.status.performance !== status.performance)
    )
      indicators.status = { ...status };
  };

  constructor(
    private lobby: LobbyConfig,
    private clientID: ClientID | undefined,
    private eventBus: EventBus,
    private renderer: GameRenderer,
    private input: InputHandler,
    private transport: Transport,
    private worker: WorkerClient,
    private gameView: GameView,
    private soundManager: SoundManager,
    private userSettings: UserSettings,
    private webglBuilder: WebGLFrameBuilder | null = null,
    private graphicsListenerAbort: AbortController | null = null,
    private disposeRenderer: (() => void) | null = null,
    private metrics: GameMetrics | null = null,
    private health: GameHealth = new GameHealth(),
    private crowdControl: CrowdControlController | null = null,
    /** The turns the engine already has: those of this browser's copy. */
    private turnsSeen = 0,
    /** Spreads what a tick shows over the frames; null: all at once. */
    private readonly tickSteps: TickSteps | null = null,
  ) {
    this.lastMessageTime = Date.now();
  }

  /**
   * Determines whether window closing should be prevented.
   *
   * Used to show a confirmation dialog when the user attempts to close
   * the window or navigate away during an active game session.
   *
   * @returns {boolean} `true` if the window close should be prevented
   * (when the player is alive in the game), `false` otherwise
   * (when the player is not alive or doesn't exist)
   */
  public shouldPreventWindowClose(): boolean {
    // Show confirmation dialog if player is alive in the game
    return !!this.myPlayer?.isAlive();
  }

  private onBus<T extends GameEvent>(
    eventType: EventConstructor<T>,
    handler: (event: T) => void,
  ): void {
    this.eventBus.on(eventType, handler);
    this.eventUnsubscribers.push(() => this.eventBus.off(eventType, handler));
  }

  public start() {
    if (this.hasStarted || this.isActive || this.isStopped) return;
    this.hasStarted = true;
    // A resume waiting for a top-up's Plutonium never opens the Store now.
    setGameInProgress(true);

    console.log("starting client game");

    this.isActive = true;
    this.lastMessageTime = Date.now();
    this.metrics?.start();
    this.health.reset(performance.now());
    this.healthPaused = false;
    this.healthIndicators = new GameHealthIndicators();
    document.body.append(this.healthIndicators);
    this.healthTimer = setInterval(this.updateHealth, 250);
    document.addEventListener("visibilitychange", this.updateHealth);
    this.updateHealth();
    this.connectionCheckTimeout = setTimeout(() => {
      this.connectionCheckTimeout = null;
      this.connectionCheckInterval = setInterval(
        () => this.onConnectionCheck(),
        1000,
      );
    }, 20000);

    this.onBus(MouseUpEvent, (e) => this.inputEvent(e));
    this.onBus(SeaClickEvent, (e) => this.seaClick(e.tile));
    this.onBus(MouseMoveEvent, (e) => this.onMouseMove(e));
    this.onBus(AutoUpgradeEvent, (e) => this.autoUpgradeEvent(e));
    this.onBus(DoBoatAttackEvent, (e) => this.doBoatAttackUnderCursor(e));
    this.onBus(ArmyHoldEvent, (e) => this.onArmyHold(e.down, e.cancelled));
    this.onBus(SpreadArmyEvent, () => this.spreadArmy());
    this.onBus(DoRetaliateAttackEvent, () =>
      this.doRetaliateAttackMostRecent(),
    );
    this.onBus(DoRequestAllianceEvent, (e) =>
      this.doRequestAllianceUnderCursor(e),
    );
    this.onBus(DoBreakAllianceEvent, (e) => this.doBreakAllianceUnderCursor(e));
    this.onBus(DoTargetPlayerEvent, (e) => this.doTargetPlayerUnderCursor(e));

    const config = this.gameView.config();
    if (
      config.gameConfig().gameType === GameType.Singleplayer &&
      !config.isReplay() &&
      this.lobby.pcTest !== true
    ) {
      this.soloGuard = new SoloGuard(
        this.gameView,
        this.eventBus,
        this.lobby.autosaveID ?? this.lobby.gameID,
      );
      this.soloGuard.start();
    }
    if (!this.transport.isLocal && !config.isReplay()) {
      this.returnPoint = new ReturnPoint(this.gameView, this.lobby.gameID);
    }

    this.renderer.initialize();
    // After it: a saved game opens paused, and its music waits.
    this.soundManager.playBackgroundMusic();
    this.input.initialize();
    this.crowdControl?.start();
    this.worker.start((gu: GameUpdateViewData | ErrorUpdate) => {
      if (this.lobby.gameStartInfo === undefined) {
        throw new Error("missing gameStartInfo");
      }
      if ("errMsg" in gu) {
        showErrorModal(
          gu.errMsg,
          gu.stack ?? "missing",
          this.lobby.gameStartInfo.gameID,
          this.clientID,
        );
        console.error(gu.stack);
        this.stop();
        return;
      }
      const from = performance.now();
      this.transport.turnComplete();
      gu.updates[GameUpdateType.Hash].forEach((hu: HashUpdate) => {
        this.eventBus.emit(new SendHashEvent(hu.tick, hu.hash));
      });
      this.tickSteps?.finish();
      this.gameView.update(gu);
      this.recolorAwayFromNeighbours();
      this.goToMyCountryOnce();
      const pauseUpdates = gu.updates[GameUpdateType.GamePaused];
      if (pauseUpdates?.length) {
        this.healthPaused = pauseUpdates[pauseUpdates.length - 1].paused;
      }
      this.updateHealth();
      const show: TickStep[] = [
        ...(this.webglBuilder?.steps(this.gameView) ?? []),
        ["story", () => this.story?.tell()],
        ...this.renderer.tickSteps(),
      ];
      if (this.tickSteps === null) for (const [, run] of show) run();
      else this.tickSteps.plan(show);
      this.soloGuard?.update();
      this.returnPoint?.update();
      this.updateTabAttention();
      if (gu.tickExecutionDuration !== undefined) {
        this.metrics?.recordTickExecution(gu.tickExecutionDuration);
      }

      // Emit tick metrics event for performance overlay
      this.eventBus.emit(
        new TickMetricsEvent(gu.tickExecutionDuration, this.currentTickDelay),
      );

      // Reset tick delay for next measurement
      this.currentTickDelay = undefined;
      gameStats.tick(from);
      gameStats.worked(from, performance.now() - from);
    });

    const onconnect = () => {
      console.log("Connected to game server!");
      this.awaitingStart = true;
      this.updateHealth();
      void this.transport.rejoinGame(this.turnsSeen);
    };

    const onmessage = (message: ServerMessage) => {
      this.lastMessageTime = Date.now();
      if (message.type === "start") {
        console.log("starting game! in client game runner");
        this.awaitingStart = false;
        this.health.recordTurn(performance.now());
        this.updateHealth();

        if (this.gameView.config().isRandomSpawn()) {
          const goToPlayer = () => {
            const myPlayer = this.gameView.myPlayer();

            if (this.gameView.inSpawnPhase() && !myPlayer?.hasSpawned()) {
              this.goToPlayerTimeout = setTimeout(goToPlayer, 1000);
              return;
            }

            if (!myPlayer) {
              return;
            }

            if (!this.gameView.inSpawnPhase() && !myPlayer.hasSpawned()) {
              showErrorModal(
                "spawn_failed",
                translateText("error_modal.spawn_failed.description"),
                this.lobby.gameID,
                this.clientID,
                true,
                false,
                "error_modal.spawn_failed.title",
              );
              return;
            }

            // The game chose the place: no need to wait for the others.
            this.goToMyCountryOnce(true);
          };

          goToPlayer();
        }

        for (const turn of message.turns) {
          if (turn.turnNumber < this.turnsSeen) {
            continue;
          }
          while (turn.turnNumber - 1 > this.turnsSeen) {
            this.worker.sendTurn({
              turnNumber: this.turnsSeen,
              intents: [],
            });
            this.turnsSeen++;
          }
          this.worker.sendTurn(turn);
          this.turnsSeen++;
        }
      }
      if (message.type === "desync") {
        void this.returnPoint?.forget();
        if (this.lobby.gameStartInfo === undefined) {
          throw new Error("missing gameStartInfo");
        }
        showErrorModal(
          `desync from server: ${JSON.stringify(message)}`,
          "",
          this.lobby.gameStartInfo.gameID,
          this.clientID,
          true,
          false,
          "error_modal.desync_notice",
        );
      }
      if (message.type === "error") {
        showErrorModal(
          message.error,
          message.message,
          this.lobby.gameID,
          this.clientID,
          true,
          false,
          "error_modal.connection_error",
        );
      }
      if (message.type === "pong") {
        const now = performance.now();
        const roundTrip = Math.floor(now) - message.sentAt;
        this.metrics?.recordRoundTrip(roundTrip);
        this.updateHealth();
        this.health.recordRoundTrip(roundTrip, now);
        this.updateHealth();
      }
      if (message.type === "new_lobby") {
        // The host reused this private lobby: surface the successor id so the
        // group can hop over. NewLobbyPrompt navigates the host and prompts
        // everyone else.
        this.eventBus.emit(new NewLobbyEvent(message.gameID));
      }
      if (message.type === "turn") {
        this.health.recordTurn(performance.now());
        // Track when we receive the turn to calculate delay
        const now = Date.now();
        if (this.lastTickReceiveTime > 0) {
          // Calculate delay between receiving turn messages
          this.currentTickDelay = now - this.lastTickReceiveTime;
          // Only the wire is worth measuring; a local game paces itself.
          if (!this.transport.isLocal) {
            this.metrics?.recordTickInterval(this.currentTickDelay);
          }
        }
        this.lastTickReceiveTime = now;

        if (this.turnsSeen !== message.turn.turnNumber) {
          // Expected while the start message is still on its way (every
          // multiplayer game start hits this); an error once it has arrived.
          (this.awaitingStart ? console.debug : console.error)(
            `got wrong turn have turns ${this.turnsSeen}, received turn ${message.turn.turnNumber}`,
          );
        } else {
          this.worker.sendTurn(
            // Filter out pause intents in replays
            this.gameView.config().isReplay()
              ? {
                  ...message.turn,
                  intents: message.turn.intents.filter(
                    (i) => i.type !== "toggle_pause",
                  ),
                }
              : message.turn,
          );
          this.turnsSeen++;
        }
      }
    };
    this.transport.updateCallback(onconnect, onmessage);
    console.log("sending join game");
    // Rejoin game from the first turn we don't have, so we don't miss any.
    void this.transport.rejoinGame(this.turnsSeen);
  }

  // Flash the tab while the player still has to pick a spawn and has switched
  // to another tab; the flashing ends once they spawn or the phase is over.
  private updateTabAttention(): void {
    const config = this.gameView.config();
    const canPickSpawn =
      this.gameView.inSpawnPhase() &&
      !config.isRandomSpawn() &&
      !config.isReplay() &&
      !config.isIntentionalSpectator();
    if (!canPickSpawn) {
      tabAttention.release();
      return;
    }
    const me = this.gameView.myPlayer();
    // Before the player shows up in the view, leave any "starting" flash alone.
    if (me === null) return;
    if (me.hasSpawned()) {
      tabAttention.release();
    } else {
      tabAttention.request("spawn");
    }
  }

  // releaseTabAttention is false when disposing a runner for a lobby that was
  // already left: its flash (if any) isn't this runner's to clear anymore.
  public stop(releaseTabAttention: boolean = true) {
    this.isStopped = true;
    if (releaseTabAttention) {
      tabAttention.release();
      // Looks saved from the player panel belong to this game. A runner
      // disposed for a lobby already left skips this: a newer game may be
      // running by now.
      clearSavedLooks();
      setGameInProgress(false);
    }
    if (this.healthTimer !== null) clearInterval(this.healthTimer);
    this.healthTimer = null;
    if (this.connectionCheckTimeout !== null) {
      clearTimeout(this.connectionCheckTimeout);
      this.connectionCheckTimeout = null;
    }
    for (const unsub of this.eventUnsubscribers) {
      unsub();
    }
    this.eventUnsubscribers = [];
    document.removeEventListener("visibilitychange", this.updateHealth);
    this.soloGuard?.stop();
    this.soloGuard = null;
    this.returnPoint?.stop();
    this.returnPoint = null;
    this.healthIndicators?.remove();
    this.healthIndicators = null;
    this.health.reset(performance.now());
    this.soundManager.dispose();
    this.graphicsListenerAbort?.abort();
    // Detach the input handler's window/canvas listeners and its EventBus
    // subscription. Nothing else ever did, and the bus is created once per
    // page, so a handler from a finished game kept translating keys into
    // events that the next game receives, and joining another game without a
    // page reload stacked a second live handler on top. Idempotent, like the
    // disposals around it.
    this.input.destroy();
    this.crowdControl?.stop();
    this.tickSteps?.clear();
    this.disposeRenderer?.();
    // Terminate the worker even if the runner never started (a lobby left while
    // it was loading), otherwise nothing else would ever stop it. Idempotent.
    this.worker.cleanup();
    if (!this.isActive) return;

    this.isActive = false;
    this.metrics?.stop();
    this.transport.leaveGame();
    if (this.connectionCheckInterval) {
      clearInterval(this.connectionCheckInterval);
      this.connectionCheckInterval = null;
    }
    if (this.goToPlayerTimeout) {
      clearTimeout(this.goToPlayerTimeout);
      this.goToPlayerTimeout = null;
    }
  }

  private inputEvent(event: MouseUpEvent) {
    if (!this.isActive || this.renderer.uiState.ghostStructure !== null) {
      return;
    }
    // From space, a click is for going there, not for giving orders.
    if (this.renderer.transformHandler.onGlobe()) {
      this.renderer.transformHandler.diveOnClick(event.x, event.y);
      return;
    }
    const cell = this.renderer.transformHandler.screenToWorldCoordinates(
      event.x,
      event.y,
    );
    if (!this.gameView.isValidCoord(cell.x, cell.y)) {
      return;
    }
    console.log(`clicked cell ${cell}`);
    const tile = this.gameView.ref(cell.x, cell.y);
    if (
      this.gameView.isLand(tile) &&
      !this.gameView.hasOwner(tile) &&
      this.gameView.inSpawnPhase() &&
      !this.gameView.config().isRandomSpawn()
    ) {
      this.eventBus.emit(new SendSpawnIntentEvent(tile));
      return;
    }
    if (this.gameView.inSpawnPhase()) {
      this.refuseStart(tile);
      return;
    }
    if (this.myPlayer === null) {
      if (!this.clientID) return;
      const myPlayer = this.gameView.playerByClientID(this.clientID);
      if (myPlayer === null) return;
      this.myPlayer = myPlayer;
    }
    // SovNation: the second click of a double click that gave an Influence:
    // with nothing in hand any more, it would attack.
    const at = { time: performance.now(), x: event.x, y: event.y };
    if (this.influenceClick !== null && isDouble(this.influenceClick, at)) {
      return;
    }
    // SovNation: an order of the Operations board waits for its spot.
    const order = armedOrder(this.renderer.uiState);
    if (order !== null && order !== "march") {
      this.influenceClick = isInfluence(order) ? at : null;
      placeOrder(this.orderContext(this.myPlayer), order, tile);
      return;
    }
    // SovNation: a press on our own land near a border attacks the stretch
    // lit under the cursor (FrontHoverController), from our side.
    if (this.gameView.owner(tile) === this.myPlayer) {
      const target = frontTargetNear(
        this.gameView,
        this.myPlayer,
        tile,
        frontHoverRadius(this.renderer.transformHandler.scale),
        (this.renderer.uiState.buildCategory ?? null) !== null,
      );
      if (target !== null) {
        this.eventBus.emit(
          new SendAttackIntentEvent(
            this.gameView.playerBySmallID(target).id(),
            this.myPlayer.troops() * this.renderer.uiState.attackRatio,
            tile,
          ),
        );
        return;
      }
    }
    this.goFor(tile);
  }

  /**
   * SovNation: a click on the water right beside a small island means the
   * island: it is a few pixels wide, and nothing answered beside it.
   */
  private seaClick(tile: TileRef): void {
    if (!this.isActive || this.gameView.inSpawnPhase()) return;
    if (this.clientID) {
      this.myPlayer ??= this.gameView.playerByClientID(this.clientID);
    }
    const me = this.myPlayer;
    if (me === null) return;
    const scale = this.renderer.transformHandler.scale;
    const land = clickedLand(this.gameView, me.smallID(), tile, scale);
    if (land !== tile) this.goFor(land);
  }

  /** Sends my soldiers to the land at `tile`: on foot, or else by boat. */
  private goFor(tile: TileRef): void {
    const me = this.myPlayer;
    if (me === null) return;
    me.actions(tile, [UnitType.TransportShip])
      .then((actions) => {
        const boat = this.canAutoBoat(actions.buildableUnits, tile);
        if (actions.canAttack && !this.wantsBoat(tile, boat)) {
          const owner = this.gameView.owner(tile);
          withFront(
            this.gameView,
            this.myPlayer!,
            owner.isPlayer() ? (owner as PlayerView) : null,
            tile,
            // SovNation: the attack opens on the side that was clicked.
            (front) =>
              this.eventBus.emit(
                new SendAttackIntentEvent(
                  owner.id(),
                  this.myPlayer!.troops() * this.renderer.uiState.attackRatio,
                  front,
                ),
              ),
          );
        } else if (boat) {
          this.sendBoatAttackIntent(tile);
        } else {
          this.refuseAttack(
            tile,
            this.clickBoatRefusal(actions.buildableUnits, tile),
          );
        }
      })
      .catch((error) => {
        console.warn("Failed to check boat attack actions:", error);
      });
  }

  /**
   * Whether the land clicked is overseas although its owner borders us: an
   * attack would open on that border, not here. A boat goes, or we say why
   * none can to a small island; a big country is attacked where we touch it.
   */
  private wantsBoat(tile: TileRef, boat: boolean): boolean {
    const me = this.myPlayer;
    return (
      me !== null &&
      this.gameView.hasOwner(tile) &&
      !reachedOnFoot(this.gameView, me.smallID(), tile) &&
      (boat || isIslet(this.gameView, tile))
    );
  }

  /** Choosing a start: why nobody settles at `tile`. */
  private refuseStart(tile: TileRef): void {
    const config = this.gameView.config();
    if (!this.clientID || config.isReplay() || config.isRandomSpawn()) return;
    if (!this.gameView.isLand(tile)) {
      showRefusal({ key: "start_sea" });
      return;
    }
    const owner = this.gameView.owner(tile);
    const me = this.gameView.playerByClientID(this.clientID);
    if (owner.isPlayer() && owner !== me) showRefusal({ key: "start_taken" });
  }

  private autoUpgradeEvent(event: AutoUpgradeEvent) {
    // From space no building shows: none is upgraded blindly.
    if (!this.isActive || this.renderer.transformHandler.onGlobe()) {
      return;
    }

    const cell = this.renderer.transformHandler.screenToWorldCoordinates(
      event.x,
      event.y,
    );
    if (!this.gameView.isValidCoord(cell.x, cell.y)) {
      return;
    }

    const tile = this.gameView.ref(cell.x, cell.y);

    if (this.myPlayer === null) {
      if (!this.clientID) return;
      const myPlayer = this.gameView.playerByClientID(this.clientID);
      if (myPlayer === null) return;
      this.myPlayer = myPlayer;
    }

    if (this.gameView.inSpawnPhase()) {
      return;
    }

    this.findAndUpgradeNearestBuilding(tile);
  }

  private findAndUpgradeNearestBuilding(clickedTile: TileRef) {
    this.myPlayer!.actions(clickedTile, Structures.types)
      .then((actions) => {
        const upgradeUnits: {
          unitId: number;
          unitType: UnitType;
          distance: number;
        }[] = [];

        for (const bu of actions.buildableUnits) {
          if (bu.canUpgrade !== false) {
            const existingUnit = this.gameView
              .units()
              .find((unit) => unit.id() === bu.canUpgrade);
            if (existingUnit) {
              const distance = this.gameView.manhattanDist(
                clickedTile,
                existingUnit.tile(),
              );

              upgradeUnits.push({
                unitId: bu.canUpgrade,
                unitType: bu.type,
                distance: distance,
              });
            }
          }
        }

        if (upgradeUnits.length === 0) {
          this.refuseUpgrade(clickedTile, actions.buildableUnits);
          return;
        }

        // Upgrade the closest affordable building. But if there's an unaffordable
        // building (any type) that's closer to clickedTile than the best candidate,
        // do nothing — the player clicked on that unaffordable building intending
        // to upgrade it, and we must not spend their gold on a different building.
        const bestUpgrade = findClosestBy(upgradeUnits, (u) => u.distance);
        if (!bestUpgrade) {
          return;
        }

        // Check if any unaffordable building is closer than bestUpgrade
        for (const bu of actions.buildableUnits) {
          if (bu.canUpgrade === false && bu.type !== bestUpgrade.unitType) {
            const myPlayerID = this.myPlayer!.id();
            const closestOfType = this.gameView
              .nearbyUnits(
                clickedTile,
                this.gameView.config().structureMinDist(),
                bu.type,
              )
              .filter(({ unit }) => unit.owner().id() === myPlayerID)
              .sort((a, b) => a.distSquared - b.distSquared)[0];

            if (closestOfType) {
              const dist = this.gameView.manhattanDist(
                clickedTile,
                closestOfType.unit.tile(),
              );
              if (dist <= bestUpgrade.distance) {
                // An unaffordable building of type bu.type is at least as close
                // as bestUpgrade — player clicked on it, not on bestUpgrade.
                this.refuseUpgrade(clickedTile, actions.buildableUnits);
                return;
              }
            }
          }
        }

        this.eventBus.emit(
          new SendUpgradeStructureIntentEvent(
            bestUpgrade.unitId,
            bestUpgrade.unitType,
          ),
        );
      })
      .catch((error) => {
        console.warn("Failed to check structure upgrade actions:", error);
      });
  }

  /** Says why the building clicked gets no level more. */
  private refuseUpgrade(tile: TileRef, buildables: BuildableUnit[]): void {
    const me = this.me();
    if (me === null) return;
    const reach = this.gameView.config().structureMinDist();
    const building = findClosestBy(
      this.gameView
        .nearbyUnits(tile, reach, Structures.types, undefined, true)
        .filter(({ unit }) => unit.owner() === me),
      ({ distSquared }) => distSquared,
    )?.unit;
    const sale = buildables.find((b) => b.type === building?.type());
    const refusal =
      building === undefined
        ? null
        : upgradeRefusal(this.gameView, me, building, sale?.cost ?? 0n);
    showRefusal(refusal ?? { key: "upgrade_where" });
  }

  private doBoatAttackUnderCursor(e: DoBoatAttackEvent): void {
    const tile = this.actionTile(e.tile);
    if (tile === null) {
      return;
    }

    if (this.myPlayer === null) {
      if (!this.clientID) return;
      const myPlayer = this.gameView.playerByClientID(this.clientID);
      if (myPlayer === null) return;
      this.myPlayer = myPlayer;
    }

    this.myPlayer
      .buildables(tile, [UnitType.TransportShip])
      .then((buildables) => {
        if (this.canBoatAttack(buildables) !== false) {
          this.sendBoatAttackIntent(tile);
        } else {
          this.refuseAttack(
            tile,
            boatsOutRefusal(this.gameView, this.myPlayer!, tile) ?? {
              key: "no_boat",
            },
          );
        }
      })
      .catch((error) => {
        console.warn("Failed to check boat attack actions:", error);
      });
  }

  /** G held down: the troops come to the cursor (see onArmyHold). */
  private armyHold: {
    /** Where it was pressed, and where the troops were last sent. */
    start: TileRef;
    tile: TileRef;
    /** The cursor left the spot: those absorbed follow it. */
    aiming: boolean;
    timer: ReturnType<typeof setInterval>;
  } | null = null;

  private me(): PlayerView | null {
    if (this.myPlayer === null) {
      if (!this.clientID) return null;
      this.myPlayer = this.gameView.playerByClientID(this.clientID);
    }
    return this.myPlayer !== null && this.myPlayer.isAlive()
      ? this.myPlayer
      : null;
  }

  private aimPace: AimPace | null = null;

  /** H moves the whole army (the slider is for attacks only). */
  private armyTroops(me: PlayerView): number {
    return Math.floor(me.troops());
  }

  /**
   * SovNation key G (the engine's ArmyPull). Pressed: the troops flow to the
   * cursor, more and more of them. Moved away: those absorbed follow it. Let
   * go: they run to the spot, or attack whoever holds it. `cancelled` (Esc):
   * they go back home.
   */
  private onArmyHold(down: boolean, cancelled = false): void {
    if (down) {
      if (this.armyHold !== null) return;
      if (!this.isActive || this.gameView.inSpawnPhase()) return;
      const tile = this.getTileUnderCursor();
      if (tile === null || this.me() === null) return;
      this.eventBus.emit(new SendArmyIntentEvent(0, tile, "grab"));
      this.armyHold = {
        start: tile,
        tile,
        aiming: false,
        timer: setInterval(() => this.followCursor(), ARMY_LOOK_MS),
      };
      this.renderer.uiState.armyHold = true;
      document.body.classList.add("sov-army-hold");
      return;
    }
    const h = this.endArmyHold();
    if (h === null || this.me() === null) return;
    if (cancelled) {
      this.eventBus.emit(new SendArmyIntentEvent(0, h.tile, "cancel"));
      return;
    }
    // Let go off the map, or where it was pressed: no new spot.
    const under = this.getTileUnderCursor();
    const tile =
      under !== null && (h.aiming || this.leftSpot(h.start)) ? under : h.tile;
    this.eventBus.emit(new SendArmyIntentEvent(0, tile, "drop"));
  }

  private endArmyHold() {
    const h = this.armyHold;
    if (h === null) return null;
    clearInterval(h.timer);
    this.armyHold = null;
    this.renderer.uiState.armyHold = false;
    document.body.classList.remove("sov-army-hold");
    return h;
  }

  /** Whether the cursor is plainly away from `tile` on screen. */
  private leftSpot(tile: TileRef): boolean {
    const at = this.lastMousePosition;
    if (at === null) return false;
    const s = this.renderer.transformHandler.worldToScreenCoordinates(
      new Cell(this.gameView.x(tile) + 0.5, this.gameView.y(tile) + 0.5),
    );
    const slack = Math.max(
      ARMY_AIM_PX,
      this.renderer.transformHandler.scale * 0.75,
    );
    return Math.hypot(at.x - s.x, at.y - s.y) > slack;
  }

  /** G held: once the cursor leaves the spot, the troops follow it. */
  private followCursor(): void {
    const h = this.armyHold;
    if (h === null) return;
    if (this.me() === null) {
      this.eventBus.emit(new ArmyHoldEvent(false));
      return;
    }
    const tile = this.getTileUnderCursor();
    if (tile === null || tile === h.tile) return;
    if (!h.aiming && !this.leftSpot(h.start)) return;
    this.aimPace ??= new AimPace(this.transport.isLocal);
    if (!this.aimPace.take(performance.now())) return;
    this.eventBus.emit(new SendArmyIntentEvent(0, tile, "aim"));
    h.tile = tile;
    h.aiming = true;
  }

  /**
   * SovNation key H: the whole army spreads on the borders and meets the
   * attacks under way. It cancels G: a part still grabbed is let go (no
   * more following, no arrow) and runs to the borders with the rest.
   */
  private spreadArmy(): void {
    if (!this.isActive || this.gameView.inSpawnPhase()) return;
    const me = this.me();
    if (me === null) return;
    // The gauge listens for the end of G (armyHold is already cleared, so
    // this sends no drop).
    if (this.endArmyHold() !== null) {
      this.eventBus.emit(new ArmyHoldEvent(false, true));
    }
    this.eventBus.emit(new SendGarrisonIntentEvent(this.armyTroops(me)));
  }

  private doRetaliateAttackMostRecent(): void {
    if (!this.isActive || this.gameView.inSpawnPhase()) {
      return;
    }

    if (this.myPlayer === null) {
      if (!this.clientID) return;
      const myPlayer = this.gameView.playerByClientID(this.clientID);
      if (myPlayer === null) return;
      this.myPlayer = myPlayer;
    }

    const incomingAttacks = this.myPlayer.incomingAttacks().filter((a) => {
      const t = (
        this.gameView.playerBySmallID(a.attackerID) as PlayerView
      ).type();
      return t !== PlayerType.Bot;
    });

    if (incomingAttacks.length === 0) {
      showRefusal({ key: "no_attacker" });
      return;
    }

    const mostRecentAttack = incomingAttacks[incomingAttacks.length - 1];

    const attacker = this.gameView.playerBySmallID(
      mostRecentAttack.attackerID,
    ) as PlayerView;
    if (!attacker) return;

    const counterTroops = counterAttackTroops(
      mostRecentAttack.troops,
      this.renderer.uiState.attackRatio * this.myPlayer.troops(),
    );
    void invasionTile(this.gameView, mostRecentAttack).then((front) =>
      this.eventBus.emit(
        new SendAttackIntentEvent(attacker.id(), counterTroops, front),
      ),
    );
  }

  private doRequestAllianceUnderCursor(e: DoRequestAllianceEvent): void {
    const tile = this.actionTile(e.tile);
    if (tile === null) return;

    if (this.myPlayer === null) {
      if (!this.clientID) return;
      const myPlayer = this.gameView.playerByClientID(this.clientID);
      if (myPlayer === null) return;
      this.myPlayer = myPlayer;
    }

    const myPlayer = this.myPlayer;

    const tileOwner = this.gameView.owner(tile);
    if (!tileOwner.isPlayer()) return;
    if (e.playerID !== undefined && tileOwner.id() !== e.playerID) return;
    const recipient = tileOwner as PlayerView;
    if (recipient !== myPlayer && recipient.type() !== PlayerType.Human) {
      showRefusal({ key: "ai_not_a_player" });
      return;
    }

    myPlayer
      .actions(tile)
      .then((actions) => {
        if (actions.interaction?.canSendAllianceRequest) {
          this.eventBus.emit(
            new SendAllianceRequestIntentEvent(myPlayer, recipient),
          );
        } else if (actions.interaction?.allianceInfo?.canExtend) {
          this.eventBus.emit(new SendAllianceExtensionIntentEvent(recipient));
        }
      })
      .catch((error) => {
        console.warn("Failed to check alliance actions:", error);
      });
  }

  private doBreakAllianceUnderCursor(e: DoBreakAllianceEvent): void {
    const tile = this.actionTile(e.tile);
    if (tile === null) return;

    if (this.myPlayer === null) {
      if (!this.clientID) return;
      const myPlayer = this.gameView.playerByClientID(this.clientID);
      if (myPlayer === null) return;
      this.myPlayer = myPlayer;
    }

    const myPlayer = this.myPlayer;

    const tileOwner = this.gameView.owner(tile);
    if (!tileOwner.isPlayer()) return;
    if (e.playerID !== undefined && tileOwner.id() !== e.playerID) return;
    const recipient = tileOwner as PlayerView;
    if (recipient !== myPlayer && recipient.type() !== PlayerType.Human) {
      showRefusal({ key: "ai_not_a_player" });
      return;
    }

    myPlayer
      .actions(tile)
      .then((actions) => {
        if (actions.interaction?.canBreakAlliance) {
          this.eventBus.emit(
            new SendBreakAllianceIntentEvent(myPlayer, recipient),
          );
        }
      })
      .catch((error) => {
        console.warn("Failed to check alliance actions:", error);
      });
  }

  private doTargetPlayerUnderCursor(e: DoTargetPlayerEvent): void {
    const tile = this.actionTile(e.tile);
    if (tile === null) return;

    if (this.myPlayer === null) {
      if (!this.clientID) return;
      const myPlayer = this.gameView.playerByClientID(this.clientID);
      if (myPlayer === null) return;
      this.myPlayer = myPlayer;
    }

    const tileOwner = this.gameView.owner(tile);
    if (!tileOwner.isPlayer()) return;
    if (e.playerID !== undefined && tileOwner.id() !== e.playerID) return;
    const target = tileOwner as PlayerView;
    if (!hasOtherPeople(this.gameView)) {
      showRefusal({ key: "target_alone" });
      return;
    }

    this.myPlayer
      .actions(tile)
      .then((actions) => {
        if (actions.interaction?.canTarget) {
          this.eventBus.emit(new SendTargetPlayerIntentEvent(target.id()));
        }
      })
      .catch((error) => {
        console.warn("Failed to check target actions:", error);
      });
  }

  // The tile a player action event names (a panel button), or else the one
  // under the cursor (a keybind).
  private actionTile(tile: TileRef | undefined): TileRef | null {
    if (tile === undefined) return this.getTileUnderCursor();
    if (!this.isActive || this.gameView.inSpawnPhase()) return null;
    return tile;
  }

  private getTileUnderCursor(): TileRef | null {
    if (!this.isActive || !this.lastMousePosition) {
      return null;
    }
    if (this.gameView.inSpawnPhase()) {
      return null;
    }
    // From space no key gives an order either (see inputEvent).
    if (this.renderer.transformHandler.onGlobe()) {
      return null;
    }
    const cell = this.renderer.transformHandler.screenToWorldCoordinates(
      this.lastMousePosition.x,
      this.lastMousePosition.y,
    );
    if (!this.gameView.isValidCoord(cell.x, cell.y)) {
      return null;
    }
    return this.gameView.ref(cell.x, cell.y);
  }

  private canBoatAttack(buildables: BuildableUnit[]): false | TileRef {
    const bu = buildables.find((bu) => bu.type === UnitType.TransportShip);
    return bu?.canBuild ?? false;
  }

  private sendBoatAttackIntent(tile: TileRef) {
    if (!this.myPlayer) return;

    this.eventBus.emit(
      new SendBoatAttackIntentEvent(
        tile,
        this.myPlayer.troops() * this.renderer.uiState.attackRatio,
      ),
    );
  }

  /** Says why the click on `tile` attacks nobody, and what would help. */
  private refuseAttack(tile: TileRef, otherwise?: Refusal): void {
    const me = this.myPlayer;
    // Watching after my fall, I order nothing: a click asks for nothing.
    if (me === null || !me.isAlive()) return;
    const refusal = attackRefusal(this.gameView, me, tile);
    const shown =
      otherwise !== undefined &&
      (refusal === null || refusal.key === "out_of_reach")
        ? otherwise
        : refusal;
    showRefusal(
      shown,
      shown && refusalAction(this.orderContext(me), shown, tile),
    );
  }

  /** What keeps a click overseas from sending a boat, when it is no border. */
  private clickBoatRefusal(
    buildables: BuildableUnit[],
    tile: TileRef,
  ): Refusal | undefined {
    const me = this.myPlayer;
    if (me === null || !this.gameView.isLand(tile)) return undefined;
    if (this.gameView.owner(tile) === me) return undefined;
    // Past the reach of a click (canAutoBoat): the key still sends one.
    if (this.canBoatAttack(buildables) !== false) {
      const code = new UserSettings().keybinds(Platform.isMac).boatAttack;
      const key = Platform.hasKeyboard ? formatKeyForDisplay(code) : "";
      return key === ""
        ? { key: "click_far_wheel" }
        : { key: "click_far", params: { key } };
    }
    return boatsOutRefusal(this.gameView, me, tile) ?? undefined;
  }

  private orderContext(me: PlayerView): OrderContext {
    return {
      game: this.gameView,
      me,
      ui: this.renderer.uiState,
      eventBus: this.eventBus,
    };
  }

  private canAutoBoat(buildables: BuildableUnit[], tile: TileRef): boolean {
    if (!this.gameView.isLand(tile)) return false;

    const canBuild = this.canBoatAttack(buildables);
    if (canBuild === false) return false;

    // TODO: honor a global auto-boat enable flag once it exists.
    // if (!this.userSettings.autoBoat()) return false;
    // TODO: honor a global "limit auto-boat to nearby shore" flag once it exists.
    // if (!this.userSettings.autoBoatNearbyOnly()) return true;
    const distanceSquared = this.gameView.euclideanDistSquared(tile, canBuild);
    const limit = 100;
    const limitSquared = limit * limit;
    return distanceSquared < limitSquared;
  }

  private onMouseMove(event: MouseMoveEvent) {
    this.lastMousePosition = { x: event.x, y: event.y };
    if (this.armyHold !== null) this.followCursor();
  }

  private onConnectionCheck() {
    if (this.transport.isLocal) {
      return;
    }
    const now = Date.now();
    const timeSinceLastMessage = now - this.lastMessageTime;
    if (timeSinceLastMessage > 5000) {
      console.log(
        `No message from server for ${timeSinceLastMessage} ms, reconnecting`,
      );
      this.lastMessageTime = now;
      this.transport.reconnect();
    }
  }
}

function showErrorModal(
  error: string,
  message: string | undefined,
  gameID: GameID,
  clientID: ClientID | undefined,
  closable = false,
  showDiscord = true,
  heading = "error_modal.crashed",
) {
  if (document.querySelector("#error-modal")) {
    return;
  }

  reportGameError(error, message, gameID, clientID, heading);

  const translatedError = translateText(error);
  const displayError = translatedError === error ? error : translatedError;

  // The report the player pastes into Discord: shown as-is and copied whole.
  const content = [
    translateText(heading),
    `game id: ${gameID}`,
    `client id: ${clientID}`,
    `Error: ${displayError}`,
    message ? `Message: ${message}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const modal = document.createElement("div");
  modal.id = "error-modal";
  modal.className =
    "fixed inset-0 z-9999 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs";

  const copy = async (e: Event) => {
    const button = e.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(content);
      button.textContent = translateText("common.copied");
    } catch {
      button.textContent = translateText("common.failed_copy");
    }
  };

  litRender(
    html`
      <div
        class="hud-modal flex max-h-[86dvh] w-full max-w-[560px] flex-col overflow-hidden text-white animate-hud-rise motion-reduce:animate-none"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="error-modal-title"
      >
        ${hudModalHeader({
          title: translateText(heading),
          titleId: "error-modal-title",
          onClose: closable ? () => modal.remove() : undefined,
        })}
        <div class="flex min-h-0 flex-col gap-3 p-4">
          ${
            showDiscord
              ? html`<p class="m-0 text-sm text-white/70">
                  ${translateText("error_modal.send_report")}
                </p>`
              : ""
          }
          <pre
            class="m-0 min-h-0 overflow-auto rounded-lg border border-white/10 bg-black/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere text-white/85 select-text"
            .textContent=${content}
          ></pre>
          <div class="flex gap-2">
            ${
              // A dialog that can't be closed covers the HUD, Exit included,
              // so it offers the way out itself.
              closable
                ? ""
                : html`<button
                    type="button"
                    class="${HUD_BUTTON_QUIET} flex-1"
                    @click=${() => exitGame()}
                  >
                    ${translateText("error_modal.exit_game")}
                  </button>`
            }
            <button
              type="button"
              class="${HUD_BUTTON_MAIN} flex-1"
              @click=${copy}
            >
              ${translateText("error_modal.copy_clipboard")}
            </button>
          </div>
        </div>
      </div>
    `,
    modal,
  );

  document.body.appendChild(modal);
}
