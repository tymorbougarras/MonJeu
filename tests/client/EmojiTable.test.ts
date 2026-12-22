import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, expect, it, vi } from "vitest";
import { EmojiTable } from "../../src/client/hud/layers/EmojiTable";
import { ShowEmojiMenuEvent } from "../../src/client/InputHandler";
import { showToast } from "../../src/client/Utils";

vi.mock("../../src/client/Utils", async (original) => ({
  ...(await original<typeof import("../../src/client/Utils")>()),
  translateText: (key: string) => key,
  showToast: vi.fn(),
}));

afterEach(() => vi.mocked(showToast).mockClear());

/** The emoji key pressed over a country of this kind. */
function press(type: PlayerType) {
  const table = new EmojiTable();
  const owner = { type: () => type };
  table.transformHandler = {
    screenToWorldCoordinates: () => ({ x: 1, y: 1 }),
  } as never;
  table.game = {
    isValidCoord: () => true,
    ref: () => 1,
    hasOwner: () => true,
    owner: () => owner,
    myPlayer: () => null,
  } as never;
  const bus = new EventBus();
  table.initEventBus(bus);
  bus.emit(new ShowEmojiMenuEvent(5, 5));
  return table.isVisible;
}

/** SovNation: emojis are for people; the key says so over a nation. */
it("tells that a nation reads no emoji", () => {
  expect(press(PlayerType.Nation)).toBe(false);
  expect(vi.mocked(showToast).mock.calls[0][0]).toBe("refusal.ai_no_messages");
});

it("opens over another person, without a word", () => {
  expect(press(PlayerType.Human)).toBe(true);
  expect(showToast).not.toHaveBeenCalled();
});
