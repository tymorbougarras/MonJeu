import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { AmbienceController } from "../controllers/AmbienceController";
import { ArmyOrdersController } from "../controllers/ArmyOrdersController";
import { AttackingTroopsController } from "../controllers/AttackingTroopsController";
import { BattleNameController } from "../controllers/BattleNameController";
import { BridgeSoundController } from "../controllers/BridgeSoundController";
import { BuildPreviewController } from "../controllers/BuildPreviewController";
import { BurningGroundController } from "../controllers/BurningGroundController";
import { CalendarSoundController } from "../controllers/CalendarSoundController";
import { FamousShipController } from "../controllers/FamousShipController";
import { FleetMapController } from "../controllers/FleetMapController";
import { FrontHoverController } from "../controllers/FrontHoverController";
import { FrontSoundController } from "../controllers/FrontSoundController";
import { GlobeSoundController } from "../controllers/GlobeSoundController";
import { GrowthArrowController } from "../controllers/GrowthArrowController";
import { GrowthTipController } from "../controllers/GrowthTipController";
import { HandSoundController } from "../controllers/HandSoundController";
import { HoverHighlightController } from "../controllers/HoverHighlightController";
import { HullController } from "../controllers/HullController";
import { IceSoundController } from "../controllers/IceSoundController";
import { InfluenceSoundController } from "../controllers/InfluenceSoundController";
import { LifeSoundController } from "../controllers/LifeSoundController";
import { LiveStatsController } from "../controllers/LiveStatsController";
import { MapLayerController } from "../controllers/MapLayerController";
import { OrderSoundController } from "../controllers/OrderSoundController";
import { PauseSoundController } from "../controllers/PauseSoundController";
import { PurseController } from "../controllers/PurseController";
import { ReachController } from "../controllers/ReachController";
import { SoundEffectController } from "../controllers/SoundEffectController";
import { StoryNewsController } from "../controllers/StoryNewsController";
import { StoryShowController } from "../controllers/StoryShowController";
import { StorySoundController } from "../controllers/StorySoundController";
import { StrikeAimController } from "../controllers/StrikeAimController";
import { StructureHighlightController } from "../controllers/StructureHighlightController";
import { ThunderController } from "../controllers/ThunderController";
import { ViewModeController } from "../controllers/ViewModeController";
import { WarshipSelectionController } from "../controllers/WarshipSelectionController";
import { GameStartingModal } from "../GameStartingModal";
import { migrateLegacyGraphicsSettings } from "../GraphicsPresets";
import { MapRenderer } from "../render/gl";
import { Ear } from "../sound/Ear";
import type { TickStep } from "../TickSteps";
import { TransformHandler } from "../TransformHandler";
import { UIState } from "../UIState";
// The homepage loads it on demand, but the in-game instance (#game-settings)
// is set up below, so it has to be defined by the time a game renders.
import "../UserSettingModal";
import type { UserSettingModal } from "../UserSettingModal";
import { UserSettings } from "../UserSettings";
import { GameView } from "../view";
import { BottomHudTop } from "./BottomHudTop";
import { FrameProfiler } from "./FrameProfiler";
import { ActionableEvents } from "./layers/ActionableEvents";
import { AlertFrame } from "./layers/AlertFrame";
import { AttacksDisplay } from "./layers/AttacksDisplay";
import { ChatDisplay } from "./layers/ChatDisplay";
import { ChatModal } from "./layers/ChatModal";
import { type CheatGame, CheatPanel } from "./layers/CheatPanel";
import { ControlPanel } from "./layers/ControlPanel";
import { EmojiTable } from "./layers/EmojiTable";
import { EventsDisplay } from "./layers/EventsDisplay";
import { FleetPanel } from "./layers/FleetPanel";
import { FrontsPanel } from "./layers/FrontsPanel";
import { GameLeftSidebar } from "./layers/GameLeftSidebar";
import { GameRightSidebar } from "./layers/GameRightSidebar";
import { HeadsUpMessage } from "./layers/HeadsUpMessage";
import { ImmunityTimer } from "./layers/ImmunityTimer";
import { InGamePromo } from "./layers/InGamePromo";
import { MainRadialMenu } from "./layers/MainRadialMenu";
import { MultiTabModal } from "./layers/MultiTabModal";
import { NewLobbyPrompt } from "./layers/NewLobbyPrompt";
import { OnboardingOverlay } from "./layers/OnboardingOverlay";
import { OperationsBoard } from "./layers/OperationsBoard";
import { OperationsPanel } from "./layers/OperationsPanel";
import { PerformanceOverlay } from "./layers/PerformanceOverlay";
import { PlayerInfoOverlay } from "./layers/PlayerInfoOverlay";
import { PlayerPanel } from "./layers/PlayerPanel";
import { ReplayPanel } from "./layers/ReplayPanel";
import { SettingsModal } from "./layers/SettingsModal";
import { SovObjective } from "./layers/SovObjective";
import { SovRanking } from "./layers/SovRanking";
import { SpawnTimer } from "./layers/SpawnTimer";
import { StartCard } from "./layers/StartCard";
import { TopStats } from "./layers/TopStats";
import { TutorialPanel } from "./layers/TutorialPanel";
import { UnitDisplay } from "./layers/UnitDisplay";
import { WinModal } from "./layers/WinModal";
import { loadAllSprites } from "./SpriteLoader";

export function createRenderer(
  inputEl: HTMLElement,
  game: GameView,
  eventBus: EventBus,
  playerRole: string | null,
  view: MapRenderer,
  mapLayerController?: MapLayerController,
  visibleAt?: number,
  cheatGame?: CheatGame,
): GameRenderer {
  const transformHandler = new TransformHandler(game, eventBus, inputEl);
  const ear = new Ear(transformHandler, game);
  const userSettings = new UserSettings();

  const uiState: UIState = {
    attackRatio: 20,
    ghostStructure: null,
    rocketDirectionUp: true,
    upgradeMultiplier: 1,
  };

  //hide when the game renders
  const startingModal = document.querySelector(
    "game-starting-modal",
  ) as GameStartingModal;
  startingModal.hide();

  // TODO maybe append this to document instead of querying for them?
  const emojiTable = document.querySelector("emoji-table") as EmojiTable;
  if (!emojiTable || !(emojiTable instanceof EmojiTable)) {
    console.error("EmojiTable element not found in the DOM");
  }
  emojiTable.transformHandler = transformHandler;
  emojiTable.game = game;
  emojiTable.initEventBus(eventBus);

  const gameLeftSidebar = document.querySelector(
    "game-left-sidebar",
  ) as GameLeftSidebar;
  if (!gameLeftSidebar || !(gameLeftSidebar instanceof GameLeftSidebar)) {
    console.error("GameLeftSidebar element not found in the DOM");
  }
  gameLeftSidebar.game = game;
  gameLeftSidebar.eventBus = eventBus;

  const controlPanel = document.querySelector("control-panel") as ControlPanel;
  if (!(controlPanel instanceof ControlPanel)) {
    console.error("ControlPanel element not found in the DOM");
  }
  controlPanel.eventBus = eventBus;
  controlPanel.uiState = uiState;
  controlPanel.game = game;

  // SovNation: the top bar's troops and gold (wide screens).
  const topStats = document.querySelector("sov-top-stats") as TopStats;
  if (!(topStats instanceof TopStats)) {
    console.error("top stats not found");
  }
  topStats.eventBus = eventBus;
  topStats.game = game;

  // SovNation: the goal button, top centre (wide screens).
  const objective = document.querySelector("sov-objective") as SovObjective;
  if (!(objective instanceof SovObjective)) {
    console.error("objective not found");
  }
  objective.game = game;
  objective.eventBus = eventBus;

  // SovNation: the ranking, bottom right (wide screens).
  const ranking = document.querySelector("sov-ranking") as SovRanking;
  if (!(ranking instanceof SovRanking)) {
    console.error("ranking not found");
  }
  ranking.game = game;
  ranking.eventBus = eventBus;
  ranking.uiState = uiState;

  const eventsDisplay = document.querySelector(
    "events-display",
  ) as EventsDisplay;
  if (!(eventsDisplay instanceof EventsDisplay)) {
    console.error("events display not found");
  }
  eventsDisplay.eventBus = eventBus;
  eventsDisplay.game = game;
  eventsDisplay.uiState = uiState;

  const actionableEvents = document.querySelector(
    "actionable-events",
  ) as ActionableEvents;
  if (!(actionableEvents instanceof ActionableEvents)) {
    console.error("actionable events not found");
  }
  actionableEvents.eventBus = eventBus;
  actionableEvents.game = game;
  actionableEvents.uiState = uiState;

  const attacksDisplay = document.querySelector(
    "attacks-display",
  ) as AttacksDisplay;
  if (!(attacksDisplay instanceof AttacksDisplay)) {
    console.error("attacks display not found");
  }
  attacksDisplay.eventBus = eventBus;
  attacksDisplay.game = game;
  attacksDisplay.uiState = uiState;

  // SovNation: the Operations panel (right) and the Fronts list (left).
  const operationsPanel = document.querySelector(
    "operations-panel",
  ) as OperationsPanel;
  if (!(operationsPanel instanceof OperationsPanel)) {
    console.error("operations panel not found");
  }
  operationsPanel.eventBus = eventBus;
  operationsPanel.game = game;
  operationsPanel.uiState = uiState;
  const operationsBoard = document.querySelector(
    "operations-board",
  ) as OperationsBoard;
  if (!(operationsBoard instanceof OperationsBoard)) {
    console.error("operations board not found");
  }
  operationsBoard.eventBus = eventBus;
  operationsBoard.game = game;
  operationsBoard.uiState = uiState;
  const frontsPanel = document.querySelector("fronts-panel") as FrontsPanel;
  if (!(frontsPanel instanceof FrontsPanel)) {
    console.error("fronts panel not found");
  }
  frontsPanel.eventBus = eventBus;
  frontsPanel.game = game;
  const fleetPanel = document.querySelector("fleet-panel") as FleetPanel;
  if (!(fleetPanel instanceof FleetPanel)) {
    console.error("fleet panel not found");
  }
  fleetPanel.eventBus = eventBus;
  fleetPanel.game = game;
  fleetPanel.uiState = uiState;
  // SovNation: the solo cheat panel (typed cheat code).
  const cheatPanel = document.querySelector("cheat-panel") as CheatPanel;
  if (!(cheatPanel instanceof CheatPanel)) {
    console.error("cheat panel not found");
  }
  cheatPanel.eventBus = eventBus;
  cheatPanel.game = game;
  cheatPanel.transformHandler = transformHandler;
  cheatPanel.uiState = uiState;
  cheatPanel.view = view;
  cheatPanel.cheatGame = cheatGame ?? null;

  const chatDisplay = document.querySelector("chat-display") as ChatDisplay;
  if (!(chatDisplay instanceof ChatDisplay)) {
    console.error("chat display not found");
  }
  chatDisplay.eventBus = eventBus;
  chatDisplay.game = game;

  const playerInfo = document.querySelector(
    "player-info-overlay",
  ) as PlayerInfoOverlay;
  if (!(playerInfo instanceof PlayerInfoOverlay)) {
    console.error("player info overlay not found");
  }
  playerInfo.eventBus = eventBus;
  playerInfo.transform = transformHandler;
  playerInfo.game = game;
  playerInfo.view = view;
  playerInfo.uiState = uiState;

  const winModal = document.querySelector("win-modal") as WinModal;
  if (!(winModal instanceof WinModal)) {
    console.error("win modal not found");
  }
  winModal.eventBus = eventBus;
  winModal.game = game;

  const newLobbyPrompt = document.querySelector(
    "new-lobby-prompt",
  ) as NewLobbyPrompt;
  if (!(newLobbyPrompt instanceof NewLobbyPrompt)) {
    console.error("new lobby prompt not found");
  }
  newLobbyPrompt.eventBus = eventBus;
  newLobbyPrompt.game = game;

  const replayPanel = document.querySelector("replay-panel") as ReplayPanel;
  if (!(replayPanel instanceof ReplayPanel)) {
    console.error("replay panel not found");
  }
  replayPanel.eventBus = eventBus;
  replayPanel.game = game;

  const gameRightSidebar = document.querySelector(
    "game-right-sidebar",
  ) as GameRightSidebar;
  if (!(gameRightSidebar instanceof GameRightSidebar)) {
    console.error("Game Right bar not found");
  }
  gameRightSidebar.game = game;
  gameRightSidebar.eventBus = eventBus;

  const settingsModal = document.querySelector(
    "settings-modal",
  ) as SettingsModal;
  if (!(settingsModal instanceof SettingsModal)) {
    console.error("settings modal not found");
  }
  settingsModal.eventBus = eventBus;
  settingsModal.gameConfig = game.config().gameConfig();
  settingsModal.mapNationCount = game.mapNationCount();
  settingsModal.game = game;
  settingsModal.visibleAt = visibleAt;

  // The in-game settings instance needs the bus so the Audio sliders reach
  // SoundManager, which caches its volumes at construction, and UIState so the
  // attack ratio slider shows the session value the HUD slider may have set.
  // It also owns the advanced graphics options now, so it takes this game's
  // map layers and the two renderer callbacks they apply through — the rest of
  // those options reach the renderer through the settings-changed event
  // ClientGameRunner listens for.
  const gameSettingsModal = document.getElementById(
    "game-settings",
  ) as UserSettingModal | null;
  if (gameSettingsModal === null) {
    console.warn("In-game settings modal (#game-settings) not found");
  } else {
    gameSettingsModal.uiState = uiState;
    gameSettingsModal.mapLayers = game.layers();
    gameSettingsModal.onLayerVisibilityChange = (layerId, visible) => {
      view.setLayerVisible(layerId, visible);
    };
    gameSettingsModal.onLayerAlphaChange = (layerId, alpha) => {
      view.setLayerAlpha(layerId, alpha);
    };
  }

  // Ran from the graphics modal's init() before that modal was folded into the
  // settings modal's Graphics tab. Still game start, so a player who tuned
  // their graphics before presets existed keeps that snapshot whether or not
  // they ever open settings.
  migrateLegacyGraphicsSettings(userSettings);

  const unitDisplay = document.querySelector("unit-display") as UnitDisplay;
  if (!(unitDisplay instanceof UnitDisplay)) {
    console.error("unit display not found");
  }
  unitDisplay.game = game;
  unitDisplay.eventBus = eventBus;
  unitDisplay.uiState = uiState;

  const playerPanel = document.querySelector("player-panel") as PlayerPanel;
  if (!(playerPanel instanceof PlayerPanel)) {
    console.error("player panel not found");
  }
  playerPanel.g = game;
  playerPanel.transformHandler = transformHandler;
  playerPanel.initEventBus(eventBus);
  playerPanel.emojiTable = emojiTable;
  playerPanel.uiState = uiState;

  playerPanel.setRole(playerRole);

  const chatModal = document.querySelector("chat-modal") as ChatModal;
  if (!(chatModal instanceof ChatModal)) {
    console.error("chat modal not found");
  }
  chatModal.g = game;
  chatModal.transformHandler = transformHandler;
  chatModal.initEventBus(eventBus);

  const multiTabModal = document.querySelector(
    "multi-tab-modal",
  ) as MultiTabModal;
  if (!(multiTabModal instanceof MultiTabModal)) {
    console.error("multi-tab modal not found");
  }
  multiTabModal.game = game;

  const headsUpMessage = document.querySelector(
    "heads-up-message",
  ) as HeadsUpMessage;
  if (!(headsUpMessage instanceof HeadsUpMessage)) {
    console.error("heads-up message not found");
  }
  headsUpMessage.game = game;
  headsUpMessage.eventBus = eventBus;

  const performanceOverlay = document.querySelector(
    "performance-overlay",
  ) as PerformanceOverlay;
  if (!(performanceOverlay instanceof PerformanceOverlay)) {
    console.error("performance overlay not found");
  }
  performanceOverlay.eventBus = eventBus;
  performanceOverlay.userSettings = userSettings;

  const alertFrame = document.querySelector("alert-frame") as AlertFrame;
  if (!(alertFrame instanceof AlertFrame)) {
    console.error("alert frame not found");
  }
  alertFrame.game = game;
  alertFrame.transformHandler = transformHandler;
  alertFrame.eventBus = eventBus;

  const spawnTimer = document.querySelector("spawn-timer") as SpawnTimer;
  if (!(spawnTimer instanceof SpawnTimer)) {
    console.error("spawn timer not found");
  }
  spawnTimer.game = game;
  spawnTimer.eventBus = eventBus;
  spawnTimer.transformHandler = transformHandler;

  const immunityTimer = document.querySelector(
    "immunity-timer",
  ) as ImmunityTimer;
  if (!(immunityTimer instanceof ImmunityTimer)) {
    console.error("immunity timer not found");
  }
  immunityTimer.game = game;
  immunityTimer.eventBus = eventBus;

  const inGamePromo = document.querySelector("in-game-promo") as InGamePromo;
  if (!(inGamePromo instanceof InGamePromo)) {
    console.error("in-game promo not found");
  }
  inGamePromo.game = game;

  const tutorialPanel = document.querySelector(
    "tutorial-panel",
  ) as TutorialPanel;
  if (!(tutorialPanel instanceof TutorialPanel)) {
    console.error("tutorial panel not found");
  }
  tutorialPanel.game = game;
  tutorialPanel.eventBus = eventBus;
  tutorialPanel.userSettings = userSettings;
  tutorialPanel.uiState = uiState;

  const startCard = document.querySelector("start-card") as StartCard;
  if (!(startCard instanceof StartCard)) {
    console.error("start card not found");
  }
  startCard.game = game;
  startCard.eventBus = eventBus;

  const onboardingOverlay = document.querySelector(
    "onboarding-overlay",
  ) as OnboardingOverlay;
  if (!(onboardingOverlay instanceof OnboardingOverlay)) {
    console.error("onboarding overlay not found");
  }
  onboardingOverlay.game = game;
  onboardingOverlay.eventBus = eventBus;
  onboardingOverlay.transformHandler = transformHandler;
  onboardingOverlay.uiState = uiState;

  const ambience = new AmbienceController(game, ear, view);
  const layers: Controller[] = [
    new WarshipSelectionController(
      game,
      eventBus,
      transformHandler,
      view,
      uiState,
    ),
    new BuildPreviewController(
      game,
      eventBus,
      uiState,
      transformHandler,
      view,
      userSettings,
    ),
    new HoverHighlightController(game, eventBus, transformHandler, view),
    new FrontHoverController(game, eventBus, transformHandler, view, uiState),
    new StrikeAimController(game, eventBus, transformHandler, view, uiState),
    new BattleNameController(game, eventBus, transformHandler, view),
    new FamousShipController(game, eventBus, transformHandler, view),
    new StoryNewsController(game, eventBus),
    new StoryShowController(game, eventBus, view),
    new ReachController(game, eventBus, transformHandler, view, uiState),
    new FleetMapController(game, eventBus, transformHandler, view),
    new GrowthArrowController(game, eventBus, transformHandler, view, uiState),
    new GrowthTipController(game, eventBus, uiState),
    new HullController(game, eventBus, transformHandler, view),
    new LiveStatsController(game, eventBus),
    new PurseController(game, eventBus),
    new StructureHighlightController(eventBus, view),
    new ViewModeController(eventBus, view),
    new AttackingTroopsController(game, eventBus, userSettings, view),
    new ArmyOrdersController(game, eventBus, view, uiState, ear),
    // Before all that makes a sound of what happens in a tick.
    new PauseSoundController(game, eventBus),
    new SoundEffectController(game, eventBus, ear),
    new OrderSoundController(game, eventBus, ear),
    new FrontSoundController(game, eventBus, ear),
    new BurningGroundController(game, eventBus, ear),
    new BridgeSoundController(game, eventBus, ear),
    new IceSoundController(game, eventBus, ear),
    new InfluenceSoundController(game, eventBus, ear),
    new StorySoundController(game, eventBus, ear),
    new HandSoundController(eventBus),
    new CalendarSoundController(game),
    ambience,
    new LifeSoundController(game, ear, view, () => ambience.isDark()),
    new ThunderController(view, ear, game),
    new GlobeSoundController(eventBus, transformHandler),
    ...(mapLayerController ? [mapLayerController] : []),
    eventsDisplay,
    actionableEvents,
    attacksDisplay,
    operationsPanel,
    operationsBoard,
    frontsPanel,
    fleetPanel,
    cheatPanel,
    chatDisplay,
    new MainRadialMenu(eventBus, game, transformHandler, uiState, playerPanel),
    spawnTimer,
    immunityTimer,
    gameLeftSidebar,
    unitDisplay,
    gameRightSidebar,
    controlPanel,
    topStats,
    objective,
    ranking,
    playerInfo,
    new BottomHudTop(),
    winModal,
    newLobbyPrompt,
    replayPanel,
    settingsModal,
    playerPanel,
    headsUpMessage,
    multiTabModal,
    inGamePromo,
    tutorialPanel,
    startCard,
    onboardingOverlay,
    alertFrame,
    performanceOverlay,
  ];

  const singletonLayers = new Set<Controller>([
    eventsDisplay,
    actionableEvents,
    attacksDisplay,
    operationsPanel,
    operationsBoard,
    frontsPanel,
    fleetPanel,
    cheatPanel,
    chatDisplay,
    spawnTimer,
    immunityTimer,
    gameLeftSidebar,
    unitDisplay,
    gameRightSidebar,
    controlPanel,
    topStats,
    playerInfo,
    winModal,
    newLobbyPrompt,
    replayPanel,
    settingsModal,
    playerPanel,
    headsUpMessage,
    multiTabModal,
    inGamePromo,
    tutorialPanel,
    startCard,
    onboardingOverlay,
    alertFrame,
    performanceOverlay,
  ]);

  return new GameRenderer(
    transformHandler,
    uiState,
    layers,
    performanceOverlay,
    singletonLayers,
  );
}

/** A tick of the interface is spread over as many frames. */
const TICK_PARTS = 3;

export class GameRenderer {
  private layerTickState = new Map<Controller, { lastTickAtMs: number }>();
  private layerDisposers = new Map<Controller, () => void>();

  constructor(
    public transformHandler: TransformHandler,
    public uiState: UIState,
    private layers: Controller[],
    private performanceOverlay: PerformanceOverlay,
    private singletonLayers: ReadonlySet<Controller> = new Set(),
  ) {}

  private canvasSizeObserver: ResizeObserver | null = null;

  private onResize = () => {
    this.transformHandler.updateCanvasBoundingRect();
  };

  initialize() {
    loadAllSprites().catch((err) =>
      console.warn("Failed to preload sprites:", err),
    );

    this.layerDisposers.clear();
    for (const l of this.layers) {
      const disposer = l.init?.();
      if (typeof disposer === "function") {
        this.layerDisposers.set(l, disposer);
      }
    }

    window.addEventListener("resize", this.onResize);
    this.canvasSizeObserver = this.transformHandler.observeCanvasSize();

    //show whole map on startup
    this.transformHandler.centerAll(0.9);
  }

  dispose() {
    window.removeEventListener("resize", this.onResize);
    this.canvasSizeObserver?.disconnect();
    this.canvasSizeObserver = null;
    for (const layer of this.layers) {
      try {
        if (this.layerDisposers.has(layer)) {
          const disposer = this.layerDisposers.get(layer)!;
          this.layerDisposers.delete(layer);
          disposer();
        } else if (this.singletonLayers.has(layer)) {
          continue;
        } else {
          layer.dispose?.();
        }
      } catch (e) {
        console.error("Failed to dispose HUD layer:", e);
      }
    }
  }

  tick() {
    for (const [, run] of this.tickSteps()) run();
  }

  /** The same in several parts, in order (TickSteps.ts). */
  tickSteps(): TickStep[] {
    const { layers } = this;
    const took: Record<string, number> = {};
    const size = Math.ceil(layers.length / TICK_PARTS);
    return Array.from({ length: TICK_PARTS }, (_, i) => [
      `panels ${i}`,
      () => {
        this.tickLayers(layers.slice(i * size, (i + 1) * size), took);
        if (i === TICK_PARTS - 1 && FrameProfiler.isEnabled()) {
          this.performanceOverlay.updateTickLayerMetrics(took);
        }
      },
    ]);
  }

  private tickLayers(
    layers: readonly Controller[],
    tickLayerDurations: Record<string, number>,
  ) {
    const nowMs = performance.now();
    const shouldProfileTick = FrameProfiler.isEnabled();

    for (const layer of layers) {
      if (!layer.tick) {
        continue;
      }

      const state = this.layerTickState.get(layer) ?? {
        lastTickAtMs: -Infinity,
      };

      const intervalMs = layer.getTickIntervalMs?.() ?? 0;
      if (intervalMs > 0 && nowMs - state.lastTickAtMs < intervalMs) {
        this.layerTickState.set(layer, state);
        continue;
      }

      state.lastTickAtMs = nowMs;
      this.layerTickState.set(layer, state);

      const tickStart = shouldProfileTick ? performance.now() : 0;
      layer.tick();
      if (shouldProfileTick && tickStart !== 0) {
        const duration = performance.now() - tickStart;
        const label = layer.constructor?.name ?? "UnknownLayer";
        tickLayerDurations[label] = (tickLayerDurations[label] ?? 0) + duration;
      }
    }
  }
}
