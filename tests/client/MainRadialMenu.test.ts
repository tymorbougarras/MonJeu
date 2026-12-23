import { PlayerActions } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { describe, expect, test, vi } from "vitest";

// What the wheel holds has its own tests (Wheel.test.ts).
vi.mock("../../src/client/hud/layers/RadialMenuElements", async (original) => ({
  ...(await original<
    typeof import("../../src/client/hud/layers/RadialMenuElements")
  >()),
  buildWheel: () => ({}),
}));

import { MainRadialMenu } from "../../src/client/hud/layers/MainRadialMenu";
import { CloseRadialMenuEvent } from "../../src/client/hud/layers/RadialMenu";
import {
  CloseViewEvent,
  ContextMenuEvent,
  ShowBuildMenuEvent,
} from "../../src/client/InputHandler";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const playerActions: PlayerActions = {
  canAttack: false,
  buildableUnits: [],
  canSendEmojiAllPlayers: false,
};

function makeMenu(nextActions: () => Promise<PlayerActions>) {
  const eventBus = new EventBus();
  const myPlayer = { actions: vi.fn(() => nextActions()) };
  const game = {
    isValidCoord: () => true,
    isLand: () => true,
    inSpawnPhase: () => true,
    ref: () => 1,
    isSpectator: () => false,
    myPlayer: () => myPlayer,
    owner: () => ({ isPlayer: () => false }),
  };
  const menu = new MainRadialMenu(
    eventBus,
    game as any,
    { screenToWorldCoordinates: () => ({ x: 1, y: 1 }), scale: 1 } as any,
    { ghostStructure: null } as any,
    {} as any,
  );
  const radialMenu = {
    init: vi.fn(),
    setModel: vi.fn(),
    isMenuVisible: vi.fn(() => true),
    showRadialMenu: vi.fn(),
    openSubMenu: vi.fn((id: string) => id === "bomb"),
  };
  (menu as any).radialMenu = radialMenu;
  menu.init();
  return { eventBus, radialMenu, menu, myPlayer };
}

describe("MainRadialMenu build key", () => {
  test("the build key and a click open the wheel on what can be built there", async () => {
    const { eventBus, radialMenu } = makeMenu(async () => playerActions);

    eventBus.emit(new ShowBuildMenuEvent(100, 120));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(radialMenu.showRadialMenu).toHaveBeenCalledWith(100, 120);
    // Nothing to build on someone else's land: the bombs instead.
    expect(radialMenu.openSubMenu.mock.calls).toEqual([["build"], ["bomb"]]);
  });

  test("a plain opening stays on the first ring", async () => {
    const { eventBus, radialMenu } = makeMenu(async () => playerActions);

    eventBus.emit(new ContextMenuEvent(100, 120));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(radialMenu.showRadialMenu).toHaveBeenCalledWith(100, 120);
    expect(radialMenu.openSubMenu).not.toHaveBeenCalled();
  });
});

describe("MainRadialMenu while the wheel is open", () => {
  test("reads the spot again at each tick, until it closes", async () => {
    const { eventBus, radialMenu, menu, myPlayer } = makeMenu(
      async () => playerActions,
    );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    eventBus.emit(new ContextMenuEvent(100, 100));
    await settle();
    expect(radialMenu.setModel).toHaveBeenCalledTimes(1);
    void menu.tick();
    await settle();
    expect(myPlayer.actions).toHaveBeenCalledTimes(2);
    expect(radialMenu.setModel).toHaveBeenCalledTimes(2);

    // Closed while the answer was on its way: nothing is redrawn.
    void menu.tick();
    eventBus.emit(new CloseRadialMenuEvent());
    await settle();
    expect(radialMenu.setModel).toHaveBeenCalledTimes(2);
    radialMenu.isMenuVisible.mockReturnValue(false);
    void menu.tick();
    expect(myPlayer.actions).toHaveBeenCalledTimes(3);
  });
});

describe("MainRadialMenu pending actions", () => {
  test("does not reopen by itself after slow-loading myPlayer.actions when eg. a quick-build selection closed it", async () => {
    const pending = deferred<PlayerActions>();
    const { eventBus, radialMenu } = makeMenu(() => pending.promise);

    eventBus.emit(new ContextMenuEvent(100, 100));
    eventBus.emit(new CloseViewEvent());
    pending.resolve(playerActions);
    await pending.promise;
    await Promise.resolve();

    expect(radialMenu.showRadialMenu).not.toHaveBeenCalled();
  });

  test("does not reopen by itself after the radial menu was dismissed", async () => {
    const pending = deferred<PlayerActions>();
    const { eventBus, radialMenu } = makeMenu(() => pending.promise);

    eventBus.emit(new ContextMenuEvent(100, 100));
    eventBus.emit(new CloseRadialMenuEvent());
    pending.resolve(playerActions);
    await pending.promise;
    await Promise.resolve();

    expect(radialMenu.showRadialMenu).not.toHaveBeenCalled();
  });

  test("still opens the next time after a menu was dismissed", async () => {
    const first = deferred<PlayerActions>();
    const second = deferred<PlayerActions>();
    const pending = [first, second];
    const { eventBus, radialMenu } = makeMenu(
      () => pending.shift()?.promise ?? Promise.resolve(playerActions),
    );

    eventBus.emit(new ContextMenuEvent(100, 100));
    eventBus.emit(new CloseRadialMenuEvent());
    first.resolve(playerActions);
    await first.promise;
    await Promise.resolve();
    expect(radialMenu.showRadialMenu).not.toHaveBeenCalled();

    eventBus.emit(new ContextMenuEvent(120, 120));
    second.resolve(playerActions);
    await second.promise;
    await Promise.resolve();

    expect(radialMenu.showRadialMenu).toHaveBeenCalledTimes(1);
  });
});
