import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { PauseSoundController } from "../../../src/client/controllers/PauseSoundController";
import { GameStillEvent } from "../../../src/client/sound/Sounds";
import { PauseGameIntentEvent } from "../../../src/client/Transport";
import type { GameView } from "../../../src/client/view";

describe("PauseSoundController", () => {
  let eventBus: EventBus;
  let controller: PauseSoundController;
  let said: string[];
  let saved: boolean;
  let catchingUp: boolean;
  let updates: object;

  const open = () => {
    controller = new PauseSoundController(
      {
        resumedFromSave: () => saved,
        isCatchingUp: () => catchingUp,
        updatesSinceLastTick: () => updates,
      } as unknown as GameView,
      eventBus,
    );
    controller.init();
  };
  const ask = (paused: boolean) =>
    eventBus.emit(new PauseGameIntentEvent(paused));
  /** A tick of the game, with what it says of the pause. */
  const tick = (...paused: boolean[]) => {
    updates = {
      [GameUpdateType.GamePaused]: paused.map((paused) => ({ paused })),
    };
    controller.tick();
  };

  beforeEach(() => {
    eventBus = new EventBus();
    said = [];
    saved = catchingUp = false;
    updates = {};
    eventBus.on(GameStillEvent, ({ still, settled }) =>
      said.push(`${still ? "still" : "on"}${settled ? "" : "?"}`),
    );
  });

  afterEach(() => controller.dispose());

  it("says it at once when it is asked for here", () => {
    open();
    ask(true);
    expect(said).toEqual(["still?"]);
    tick();
    tick(true);
    expect(said).toEqual(["still?", "still"]);
    ask(false);
    tick(false);
    expect(said).toEqual(["still?", "still", "on?"]);
  });

  it("follows the host of a private game", () => {
    open();
    tick();
    tick(true);
    expect(said).toEqual(["still"]);
    tick(false);
    expect(said).toEqual(["still", "on"]);
  });

  it("opens a saved game in silence", () => {
    saved = true;
    open();
    expect(said).toEqual(["still?"]);
    tick(true);
    ask(false);
    tick(false);
    expect(said).toEqual(["still?", "still", "on?"]);
  });

  it("stays silent while the test panel lets a paused game live", () => {
    open();
    ask(true);
    tick(true);
    for (let i = 0; i < 100; i++) tick();
    expect(said).toEqual(["still?", "still"]);
  });

  it("goes by the last word of a tick, and says nothing of nothing", () => {
    open();
    tick(true, false);
    tick(false);
    expect(said).toEqual([]);
  });

  it("gives up on a pause that never comes", () => {
    open();
    ask(true);
    catchingUp = true;
    for (let i = 0; i < 100; i++) tick();
    expect(said).toEqual(["still?"]);
    catchingUp = false;
    for (let i = 0; i < 40; i++) tick();
    expect(said).toEqual(["still?", "on"]);
    for (let i = 0; i < 40; i++) tick();
    expect(said).toHaveLength(2);
  });

  it("stops listening once the game is left", () => {
    open();
    controller.dispose();
    ask(true);
    expect(said).toEqual([]);
  });
});
