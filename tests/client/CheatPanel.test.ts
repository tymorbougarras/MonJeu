import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { CHEAT_CODE, CheatPanel } from "../../src/client/hud/layers/CheatPanel";
import { AttackRatioEvent } from "../../src/client/InputHandler";
import { SendCheatIntentEvent } from "../../src/client/Transport";

/** SovNation's solo cheat code: typed in game, it opens the cheat panel. */
function makePanel(gameType: GameType) {
  const eventBus = new EventBus();
  const applySoloCheat = vi.fn();
  const panel = document.createElement("cheat-panel") as CheatPanel;
  panel.eventBus = eventBus;
  panel.game = {
    config: () => ({ gameConfig: () => ({ gameType }), applySoloCheat }),
  } as any;
  document.body.appendChild(panel);
  const cleanup = panel.init() as () => void;
  return { panel, eventBus, applySoloCheat, cleanup };
}

function type(text: string): KeyboardEvent[] {
  const events: KeyboardEvent[] = [];
  for (const ch of text) {
    const down = new KeyboardEvent("keydown", {
      key: ch,
      code: `Key${ch.toUpperCase()}`,
      cancelable: true,
    });
    window.dispatchEvent(down);
    events.push(down);
    window.dispatchEvent(
      new KeyboardEvent("keyup", {
        key: ch,
        code: `Key${ch.toUpperCase()}`,
        cancelable: true,
      }),
    );
  }
  return events;
}

afterEach(() => {
  document.body.innerHTML = "";
});

test("typing the code in a solo game opens the panel", async () => {
  const { panel, cleanup } = makePanel(GameType.Singleplayer);
  type(CHEAT_CODE);
  await panel.updateComplete;
  expect(panel.querySelectorAll("button[data-cheat]")).toHaveLength(4);
  cleanup();
});

test("the code does nothing in a game with friends", async () => {
  const { panel, cleanup } = makePanel(GameType.Private);
  type(CHEAT_CODE);
  await panel.updateComplete;
  expect(panel.querySelector("button[data-cheat]")).toBeNull();
  cleanup();
});

test("from its second letter on, the code stops reaching the hotkeys", () => {
  const { cleanup } = makePanel(GameType.Singleplayer);
  const events = type(CHEAT_CODE);
  expect(events[0].defaultPrevented).toBe(false);
  expect(events.slice(1).every((e) => e.defaultPrevented)).toBe(true);
  // A typo starts over: nothing swallowed.
  expect(type("tx").some((e) => e.defaultPrevented)).toBe(false);
  cleanup();
});

test("what the first letter's hotkey changed is undone", () => {
  const { eventBus, cleanup } = makePanel(GameType.Singleplayer);
  const ratios: number[] = [];
  eventBus.on(AttackRatioEvent, (e) => ratios.push(e.attackRatio));
  type("t");
  eventBus.emit(new AttackRatioEvent(-10)); // T lowers the attack ratio
  type(CHEAT_CODE.slice(1));
  expect(ratios).toEqual([-10, 10]);
  cleanup();
});

test("a cheat button applies the cheat and sends it to the engine", async () => {
  const { panel, eventBus, applySoloCheat, cleanup } = makePanel(
    GameType.Singleplayer,
  );
  const sent: string[] = [];
  eventBus.on(SendCheatIntentEvent, (e) => sent.push(e.cheat));
  type(CHEAT_CODE);
  await panel.updateComplete;
  panel.querySelector<HTMLButtonElement>('button[data-cheat="gold"]')!.click();
  panel
    .querySelector<HTMLButtonElement>('button[data-cheat="unlock"]')!
    .click();
  expect(sent).toEqual(["gold", "unlock"]);
  expect(applySoloCheat.mock.calls.map((c) => c[0])).toEqual([
    "gold",
    "unlock",
  ]);
  cleanup();
});
