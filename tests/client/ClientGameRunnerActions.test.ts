import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { ISLET_BOATS, MAX_BOATS } from "@sovnation/engine-lib/game/Balance";
import { ALL_SHORES } from "@sovnation/engine-lib/game/Continents";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ClientGameRunner's left-click handling: spawn intents during the spawn
// phase, the lazy myPlayer lookup, attack intents, and the auto-boat
// distance limit. Heavy renderer/audio/worker modules are mocked at import.

vi.mock("../../src/client/ClientEnv", () => ({
  ClientEnv: { gitCommit: () => "test-commit" },
}));
vi.mock("../../src/client/Auth", () => ({
  getPlayToken: async () => "8f1d2c3e-4b5a-4c6d-8e7f-90a1b2c3d4e5",
}));
vi.mock("../../src/client/LocalServer", () => ({
  LocalServer: class {},
}));
vi.mock("../../src/client/InGameModal", () => ({
  showInGameAlert: vi.fn(async () => {}),
  showInGameConfirm: vi.fn(async () => false),
}));
vi.mock("../../src/client/Utils", async (original) => {
  const real = await original<typeof import("../../src/client/Utils")>();
  return {
    ...real,
    showToast: vi.fn(real.showToast),
    reloadForUpdate: vi.fn(),
    createCanvas: () => document.createElement("canvas"),
    homeHref: () => "/",
    exitGame: vi.fn(() => {
      window.location.href = "/";
    }),
  };
});
vi.mock("../../src/client/TerrainMapFileLoader", () => ({
  terrainMapFileLoader: {},
  loadCachedTerrainMap: vi.fn(async () => ({}) as never),
}));
vi.mock("../../src/client/hud/GameRenderer", () => ({
  createRenderer: vi.fn(),
}));
vi.mock("../../src/client/hud/layers/lib/GoldRateTracker", () => ({
  goldRateTracker: { resetAll: vi.fn() },
}));
vi.mock("../../src/client/theme/ThemeProvider", () => ({
  themeProvider: { reset: vi.fn(), setRoster: vi.fn() },
}));
vi.mock("../../src/client/sound/SoundManager", () => ({
  SoundManager: class {},
}));
vi.mock("../../src/client/render/gl", () => ({
  GLUnavailableError: class extends Error {},
  MapRenderer: class {},
  applyGraphicsOverrides: vi.fn(),
  createRenderSettings: vi.fn(() => ({})),
  deepAssign: vi.fn(),
  preloadAtlasData: vi.fn(async () => {}),
  renderDpr: () => 1,
  showGLGate: vi.fn(),
  trackGLInit: vi.fn(),
}));
vi.mock("../../src/client/WebGLFrameBuilder", () => ({
  WebGLFrameBuilder: class {},
}));
vi.mock("../../src/client/controllers/MapLayerController", () => ({
  MapLayerController: class {},
}));
vi.mock("../../src/client/view", () => ({
  GameView: class {},
  PlayerView: class {},
}));
vi.mock("../../src/client/WorkerClient", () => ({
  WorkerClient: class {},
}));

import {
  ClientGameRunner,
  LobbyConfig,
} from "../../src/client/ClientGameRunner";
import {
  ArmyHoldEvent,
  AutoUpgradeEvent,
  DoBoatAttackEvent,
  DoBreakAllianceEvent,
  DoRequestAllianceEvent,
  DoRetaliateAttackEvent,
  DoTargetPlayerEvent,
  MouseMoveEvent,
  MouseUpEvent,
  SeaClickEvent,
} from "../../src/client/InputHandler";
import {
  SendAllianceRequestIntentEvent,
  SendArmyIntentEvent,
  SendAttackIntentEvent,
  SendBoatAttackIntentEvent,
  SendSpawnIntentEvent,
  SendTargetPlayerIntentEvent,
} from "../../src/client/Transport";
import { showToast } from "../../src/client/Utils";

const startedRunners: ClientGameRunner[] = [];

const TILE = 77 as TileRef;
const CLICK = { x: 10, y: 20 };

// Runner around fully mocked collaborators; started so clicks are handled.
function makeRunner(overrides: {
  inSpawnPhase?: boolean;
  hasOwner?: boolean;
  playerByClientID?: () => unknown;
  actions?: Record<string, unknown>;
  boatDistSquared?: number;
  boatsAtSea?: number;
  onGlobe?: boolean;
  /** Who else plays: another person by default. */
  others?: unknown[];
}) {
  const eventBus = new EventBus();
  const myPlayer = {
    actions: vi.fn(async () => overrides.actions ?? {}),
    troops: () => 100,
    isAlive: () => true,
    gold: () => 100n,
    incomingAttacks: () => [],
    smallID: () => 1,
    units: () => new Array(overrides.boatsAtSea ?? 0).fill({}),
    boatsWaiting: () => [],
    buildables: vi.fn(async () => overrides.actions?.buildableUnits ?? []),
    isFriendly: () => false,
    peaceUntil: () => 0,
    continents: () => ALL_SHORES,
  };
  const gameView = {
    config: () => ({
      isRandomSpawn: () => false,
      isReplay: () => false,
      gameConfig: () => ({ gameType: "Private" }),
      spawnImmunityDuration: () => 0,
      structureMinDist: () => 6,
      unitInfo: () => ({ constructionDuration: 20 }),
    }),
    isImpassable: () => false,
    elapsedGameSeconds: () => 600,
    ticks: () => 6000,
    isCatchingUp: () => false,
    inSpawnPhase: () => overrides.inSpawnPhase ?? false,
    myPlayer: () => null,
    isValidCoord: () => true,
    ref: () => TILE,
    isLand: () => true,
    isWater: () => false,
    hasOwner: () => overrides.hasOwner ?? false,
    owner: () => ({
      id: () => "enemy1",
      isPlayer: () => true,
      smallID: () => 1,
    }),
    // The tile clicked touches both of us (FrontTile has its own tests).
    x: () => 1,
    y: () => 2,
    ownerID: () => 1,
    neighbors4: () => 1,
    playerViews: () => overrides.others ?? [{ type: () => PlayerType.Human }],
    playerByClientID: vi.fn(overrides.playerByClientID ?? (() => myPlayer)),
    euclideanDistSquared: () => overrides.boatDistSquared ?? 0,
  };
  const input = { initialize: vi.fn(), destroy: vi.fn() };
  const transformHandler = {
    screenToWorldCoordinates: vi.fn(() => ({ x: 1, y: 2 })),
    onGlobe: () => overrides.onGlobe ?? false,
    diveOnClick: vi.fn(),
  };
  const runner = new ClientGameRunner(
    { gameID: "game1234" } as LobbyConfig,
    "c0000001",
    eventBus,
    {
      initialize: vi.fn(),
      tick: vi.fn(),
      uiState: { attackRatio: 0.5, ghostStructure: null },
      transformHandler,
    } as never,
    input as never,
    {
      updateCallback: vi.fn(),
      rejoinGame: vi.fn(),
      leaveGame: vi.fn(),
      isLocal: true,
    } as never,
    { start: vi.fn(), sendTurn: vi.fn(), cleanup: vi.fn() } as never,
    gameView as never,
    { playBackgroundMusic: vi.fn(), dispose: vi.fn() } as never,
    { goToPlayer: () => false } as never,
  );
  runner.start();
  startedRunners.push(runner);
  return { runner, eventBus, gameView, myPlayer, input, transformHandler };
}

/** What the player was told, in order. */
const toasts: string[] = [];
window.addEventListener("show-message", (e) =>
  toasts.push((e as CustomEvent).detail.message),
);

const flushPromises = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  startedRunners.splice(0).forEach((runner) => runner.stop());
  toasts.length = 0;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("left click", () => {
  it("emits a spawn intent when clicking unowned land during the spawn phase", () => {
    const { eventBus } = makeRunner({ inSpawnPhase: true });
    const spawns: SendSpawnIntentEvent[] = [];
    eventBus.on(SendSpawnIntentEvent, (e) => spawns.push(e));

    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));

    expect(spawns).toHaveLength(1);
    expect(spawns[0].tile).toBe(TILE);
  });

  it("says why nobody can start at sea or on a country's land", () => {
    const { eventBus, gameView, myPlayer } = makeRunner({
      inSpawnPhase: true,
      hasOwner: true,
    });
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    gameView.isLand = () => false;
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    expect(toasts).toEqual(["refusal.start_taken", "refusal.start_sea"]);

    // A click on the place already chosen asks for nothing.
    gameView.isLand = () => true;
    const mine = { ...myPlayer, id: () => "me", isPlayer: () => true };
    gameView.owner = () => mine;
    gameView.playerByClientID.mockReturnValue(mine);
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    expect(toasts).toHaveLength(2);
  });

  it("lazily resolves myPlayer by clientID and emits an attack intent", async () => {
    const { eventBus, gameView } = makeRunner({
      hasOwner: true,
      actions: { canAttack: true, buildableUnits: [] },
    });
    const attacks: SendAttackIntentEvent[] = [];
    eventBus.on(SendAttackIntentEvent, (e) => attacks.push(e));

    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();

    expect(gameView.playerByClientID).toHaveBeenCalledWith("c0000001");
    expect(attacks).toHaveLength(1);
    expect(attacks[0].targetID).toBe("enemy1");
    expect(attacks[0].troops).toBe(50); // 100 troops * 0.5 attack ratio
  });

  it("the second click of a double click on an Influence attacks nobody", async () => {
    const { runner, eventBus, gameView } = makeRunner({
      hasOwner: true,
      actions: { canAttack: true, buildableUnits: [] },
    });
    const attacks: SendAttackIntentEvent[] = [];
    eventBus.on(SendAttackIntentEvent, (e) => attacks.push(e));
    const ui = runner["renderer"].uiState;
    const enemy = gameView.owner;
    const now = vi.spyOn(performance, "now").mockReturnValue(1_000);

    ui.strikeArmed = "bounty";
    gameView.owner = () => ({ isPlayer: () => false }) as never;
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    // Given: the hand is free when the second click comes.
    ui.strikeArmed = null;
    gameView.owner = enemy;
    now.mockReturnValue(1_150);
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();
    expect(attacks).toHaveLength(0);

    now.mockReturnValue(2_500);
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();
    expect(attacks).toHaveLength(1);
  });

  it("dives on the place clicked from space, and orders nothing", async () => {
    const { eventBus, transformHandler } = makeRunner({
      hasOwner: true,
      onGlobe: true,
      actions: { canAttack: true, buildableUnits: [] },
    });
    const attacks: SendAttackIntentEvent[] = [];
    eventBus.on(SendAttackIntentEvent, (e) => attacks.push(e));

    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();

    expect(transformHandler.diveOnClick).toHaveBeenCalledWith(CLICK.x, CLICK.y);
    expect(attacks).toHaveLength(0);
  });

  it("a click of someone who only watches asks for nothing", async () => {
    const { eventBus, myPlayer } = makeRunner({
      hasOwner: true,
      actions: { canAttack: false, buildableUnits: [] },
    });
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();
    expect(toasts).toHaveLength(1);
    toasts.length = 0;
    myPlayer.isAlive = () => false;
    myPlayer.troops = () => 0;
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();
    expect(toasts).toEqual([]);
  });

  it("no key sends a boat or an army from space", async () => {
    const { eventBus } = makeRunner({
      hasOwner: true,
      onGlobe: true,
      actions: {
        buildableUnits: [
          { type: UnitType.TransportShip, canBuild: 5 as TileRef },
        ],
      },
    });
    const orders: unknown[] = [];
    eventBus.on(SendBoatAttackIntentEvent, (e) => orders.push(e));
    eventBus.on(SendArmyIntentEvent, (e) => orders.push(e));

    eventBus.emit(new MouseMoveEvent(CLICK.x, CLICK.y));
    eventBus.emit(new DoBoatAttackEvent());
    eventBus.emit(new ArmyHoldEvent(true));
    eventBus.emit(new ArmyHoldEvent(false));
    await flushPromises();

    expect(orders).toEqual([]);
  });

  it("does nothing when the player is not in the view yet", async () => {
    const { eventBus, gameView } = makeRunner({
      hasOwner: true,
      playerByClientID: () => null,
    });
    const attacks: SendAttackIntentEvent[] = [];
    eventBus.on(SendAttackIntentEvent, (e) => attacks.push(e));
    const boats: SendBoatAttackIntentEvent[] = [];
    eventBus.on(SendBoatAttackIntentEvent, (e) => boats.push(e));

    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();

    // The lazy-lookup branch was reached and returned early: no intent of
    // either kind went out.
    expect(gameView.playerByClientID).toHaveBeenCalledWith("c0000001");
    expect(attacks).toHaveLength(0);
    expect(boats).toHaveLength(0);
  });
});

describe("auto boat", () => {
  const boatActions = {
    canAttack: false,
    buildableUnits: [{ type: UnitType.TransportShip, canBuild: 5 as TileRef }],
  };

  it("boat-attacks land within the distance limit", async () => {
    const { eventBus } = makeRunner({
      hasOwner: true,
      actions: boatActions,
      boatDistSquared: 99 * 99,
    });
    const boats: SendBoatAttackIntentEvent[] = [];
    eventBus.on(SendBoatAttackIntentEvent, (e) => boats.push(e));

    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();

    expect(boats).toHaveLength(1);
    expect(boats[0].dst).toBe(TILE);
    expect(boats[0].troops).toBe(50);
  });

  it("does not boat-attack past the distance limit", async () => {
    const { eventBus } = makeRunner({
      hasOwner: true,
      actions: boatActions,
      boatDistSquared: 100 * 100,
    });
    const boats: SendBoatAttackIntentEvent[] = [];
    eventBus.on(SendBoatAttackIntentEvent, (e) => boats.push(e));

    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();

    expect(boats).toHaveLength(0);
    // The key would: it isn't out of reach.
    expect(toasts).toEqual(["refusal.click_far"]);
  });

  it("says that every boat is at sea, for a click and for the key", async () => {
    const { eventBus } = makeRunner({
      hasOwner: true,
      actions: {
        canAttack: false,
        buildableUnits: [{ type: UnitType.TransportShip, canBuild: false }],
      },
      // This map is a tile or two of land: a small island.
      boatsAtSea: MAX_BOATS + ISLET_BOATS,
    });

    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();
    eventBus.emit(new MouseMoveEvent(CLICK.x, CLICK.y));
    eventBus.emit(new DoBoatAttackEvent());
    await flushPromises();

    expect(toasts).toEqual([
      "events_display.no_boats_available",
      "events_display.no_boats_available",
    ]);
  });
});

describe("an island of a country that borders us elsewhere", () => {
  /** An island of two tiles, 77 and 78, in the sea; my land is elsewhere. */
  const island = (over: Parameters<typeof makeRunner>[0]) => {
    const made = makeRunner({ hasOwner: true, ...over });
    const land = [77, 78];
    Object.assign(made.gameView, {
      ownerID: (t: number) => (land.includes(t) ? 2 : 0),
      isLand: (t: number) => land.includes(t),
      crossings: () => [],
      neighbors4: (t: number, out: number[]) => {
        out[0] = t - 1;
        out[1] = t + 1;
        return 2;
      },
    });
    const attacks: SendAttackIntentEvent[] = [];
    const boats: SendBoatAttackIntentEvent[] = [];
    made.eventBus.on(SendAttackIntentEvent, (e) => attacks.push(e));
    made.eventBus.on(SendBoatAttackIntentEvent, (e) => boats.push(e));
    return { ...made, attacks, boats };
  };
  const boat = (canBuild: TileRef | false) => ({
    canAttack: true,
    buildableUnits: [{ type: UnitType.TransportShip, canBuild }],
  });

  it("gets a boat, not an attack on its other border", async () => {
    const { eventBus, attacks, boats } = island({ actions: boat(5) });
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();
    expect(attacks).toHaveLength(0);
    expect(boats.map((b) => b.dst)).toEqual([TILE]);
  });

  it("says why no boat can go there", async () => {
    const { eventBus, attacks, boats } = island({
      actions: boat(false),
      // A small island has boats of its own.
      boatsAtSea: MAX_BOATS + ISLET_BOATS,
    });
    eventBus.emit(new MouseUpEvent(CLICK.x, CLICK.y));
    await flushPromises();
    expect(attacks).toHaveLength(0);
    expect(boats).toHaveLength(0);
    expect(toasts).toEqual(["events_display.no_boats_available"]);
  });

  it("is what a click on the water right beside it means", async () => {
    const { eventBus, gameView, transformHandler, boats } = island({
      actions: boat(5),
    });
    Object.assign(gameView, {
      ref: (x: number) => x,
      x: (t: number) => t,
      y: () => 0,
      isValidCoord: (_x: number, y: number) => y === 0,
    });
    Object.assign(transformHandler, { scale: 5 });
    eventBus.emit(new SeaClickEvent(90 as TileRef));
    await flushPromises();
    expect(boats).toHaveLength(0);
    eventBus.emit(new SeaClickEvent(80 as TileRef));
    await flushPromises();
    expect(boats.map((b) => b.dst)).toEqual([78]);
  });
});

describe("middle click", () => {
  const building = (type: UnitType, distSquared: number, over = {}) => ({
    distSquared,
    unit: {
      type: () => type,
      isUnderConstruction: () => false,
      isConverting: () => false,
      ...over,
    },
  });

  it("says why the building clicked gets no level more", async () => {
    const { eventBus, gameView, myPlayer } = makeRunner({
      hasOwner: true,
      actions: {
        buildableUnits: [
          { type: UnitType.City, canUpgrade: false, cost: 125_000n },
        ],
      },
    });
    let near: ReturnType<typeof building>[] = [];
    Object.assign(gameView, {
      units: () => [],
      nearbyUnits: () =>
        near.map((n) => ({
          ...n,
          unit: { owner: () => myPlayer, ...n.unit },
        })),
    });
    const click = async (...units: typeof near) => {
      near = units;
      eventBus.emit(new AutoUpgradeEvent(CLICK.x, CLICK.y));
      await flushPromises();
    };

    await click();
    await click(building(UnitType.DefensePost, 9), building(UnitType.City, 1));
    await click(building(UnitType.DefensePost, 1), building(UnitType.City, 9));
    await click(
      building(UnitType.City, 1, {
        isUnderConstruction: () => true,
        createdAt: () => 5990,
      }),
    );
    await click(
      building(UnitType.City, 1, {
        isUnderConstruction: () => true,
        isConverting: () => true,
        secondsOff: () => 12,
      }),
    );
    expect(toasts).toEqual([
      "refusal.upgrade_where",
      "refusal.gold",
      "refusal.no_levels",
      "refusal.being_built",
      "refusal.building_off",
    ]);
  });
});

it("Shift+R says that nobody is attacking", () => {
  const { eventBus } = makeRunner({});
  eventBus.emit(new DoRetaliateAttackEvent());
  expect(toasts).toEqual(["refusal.no_attacker"]);
});

describe("stop() (OPE-411)", () => {
  it("calls input.destroy()", () => {
    const { runner, input } = makeRunner({});

    runner.stop();

    expect(input.destroy).toHaveBeenCalledTimes(1);
  });

  it("tolerates a second stop()", () => {
    const { runner, input } = makeRunner({});

    runner.stop();
    runner.stop();

    expect(input.destroy).toHaveBeenCalledTimes(2);
  });
});

describe("player actions from keybinds and panel buttons", () => {
  const PANEL_TILE = 5 as TileRef;
  let enemyType = PlayerType.Human;
  const enemy = {
    id: () => "enemy1",
    isPlayer: () => true,
    type: () => enemyType,
  };
  beforeEach(() => {
    enemyType = PlayerType.Human;
    vi.mocked(showToast).mockClear();
  });

  function setup(overrides: Parameters<typeof makeRunner>[0]) {
    const made = makeRunner(overrides);
    made.gameView.owner = (() => enemy) as never;
    return made;
  }

  it("targets the player under the cursor (the N key)", async () => {
    const { eventBus, myPlayer } = setup({
      actions: { interaction: { canTarget: true } },
    });
    const targets: SendTargetPlayerIntentEvent[] = [];
    eventBus.on(SendTargetPlayerIntentEvent, (e) => targets.push(e));

    eventBus.emit(new MouseMoveEvent(CLICK.x, CLICK.y));
    eventBus.emit(new DoTargetPlayerEvent());
    await flushPromises();

    expect(myPlayer.actions).toHaveBeenCalledWith(TILE);
    expect(targets.map((e) => e.targetID)).toEqual(["enemy1"]);
  });

  it("acts on a panel button's own tile, without needing the cursor", async () => {
    const { eventBus, myPlayer } = setup({
      actions: { interaction: { canTarget: true } },
    });
    const targets: SendTargetPlayerIntentEvent[] = [];
    eventBus.on(SendTargetPlayerIntentEvent, (e) => targets.push(e));

    eventBus.emit(new DoTargetPlayerEvent(PANEL_TILE));
    await flushPromises();

    expect(myPlayer.actions).toHaveBeenCalledWith(PANEL_TILE);
    expect(targets).toHaveLength(1);
  });

  it("doesn't target when the game says it can't", async () => {
    const { eventBus } = setup({
      actions: { interaction: { canTarget: false } },
    });
    const targets: SendTargetPlayerIntentEvent[] = [];
    eventBus.on(SendTargetPlayerIntentEvent, (e) => targets.push(e));

    eventBus.emit(new DoTargetPlayerEvent(PANEL_TILE));
    await flushPromises();

    expect(targets).toHaveLength(0);
  });

  it("says that targeting is of no use when nobody else plays", async () => {
    const { eventBus, myPlayer } = setup({
      actions: { interaction: { canTarget: true } },
      others: [{ type: () => PlayerType.Nation }],
    });
    const targets: SendTargetPlayerIntentEvent[] = [];
    eventBus.on(SendTargetPlayerIntentEvent, (e) => targets.push(e));

    eventBus.emit(new DoTargetPlayerEvent(PANEL_TILE));
    await flushPromises();

    expect(myPlayer.actions).not.toHaveBeenCalled();
    expect(targets).toHaveLength(0);
    expect(showToast).toHaveBeenCalledExactlyOnceWith(
      "refusal.target_alone",
      "red",
      expect.anything(),
      undefined,
    );
  });

  it("requests an alliance with the panel's player", async () => {
    const { eventBus, myPlayer } = setup({
      actions: { interaction: { canSendAllianceRequest: true } },
    });
    const requests: SendAllianceRequestIntentEvent[] = [];
    eventBus.on(SendAllianceRequestIntentEvent, (e) => requests.push(e));

    eventBus.emit(new DoRequestAllianceEvent(PANEL_TILE));
    await flushPromises();

    expect(myPlayer.actions).toHaveBeenCalledWith(PANEL_TILE);
    expect(requests).toHaveLength(1);
    expect(requests[0].recipient).toBe(enemy);
  });

  it("says that a country run by the AI signs no alliance", async () => {
    enemyType = PlayerType.Nation;
    const { eventBus, myPlayer } = setup({});

    eventBus.emit(new DoRequestAllianceEvent(PANEL_TILE));
    eventBus.emit(new DoBreakAllianceEvent(PANEL_TILE));
    await flushPromises();

    expect(myPlayer.actions).not.toHaveBeenCalled();
    expect(vi.mocked(showToast).mock.calls.map((c) => c[0])).toEqual([
      "refusal.ai_not_a_player",
      "refusal.ai_not_a_player",
    ]);
  });

  it("drops a panel action once its tile has changed hands", async () => {
    const { eventBus, myPlayer } = setup({
      actions: { interaction: { canTarget: true } },
    });
    const targets: SendTargetPlayerIntentEvent[] = [];
    eventBus.on(SendTargetPlayerIntentEvent, (e) => targets.push(e));

    // The panel showed someone else; enemy1 owns the tile now.
    eventBus.emit(new DoTargetPlayerEvent(PANEL_TILE, "someone-else"));
    await flushPromises();

    expect(myPlayer.actions).not.toHaveBeenCalled();
    expect(targets).toHaveLength(0);
  });

  it("ignores panel actions during the spawn phase", async () => {
    const { eventBus, myPlayer } = setup({ inSpawnPhase: true });

    eventBus.emit(new DoTargetPlayerEvent(PANEL_TILE));
    await flushPromises();

    expect(myPlayer.actions).not.toHaveBeenCalled();
  });
});
