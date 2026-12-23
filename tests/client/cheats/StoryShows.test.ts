import { EventBus } from "@sovnation/shared/EventBus";
import type { CheatDesk } from "../../../src/client/cheats/CheatDesk";
import { playStory } from "../../../src/client/cheats/StoryShows";
import { BattleRememberedEvent } from "../../../src/client/story/StoryEvents";

describe("the story in the test panel", () => {
  it("sets a stone with its sound, and no news of it", () => {
    const eventBus = new EventBus();
    const order: string[] = [];
    eventBus.on(BattleRememberedEvent, ({ battle, mine }) => {
      expect(battle).toMatchObject({ x: 12, y: 8, place: null });
      expect(mine).toBe(true);
      // Those of the game are set as it is said: this one comes after.
      order.push("said");
    });
    const setMemorials = vi.fn(() => void order.push("set"));
    playStory("stone", {
      game: { isValidCoord: () => true, ref: () => 1 },
      place: {
        camera: { screenToWorldCoordinates: () => ({ x: 12, y: 8 }) },
        view: { setMemorials },
        eventBus,
      },
      me: () => ({ smallID: () => 1 }),
      countries: () => [{ smallID: () => 2, isAlive: () => true }],
    } as unknown as CheatDesk);
    expect(order).toEqual(["said", "set"]);
    expect(setMemorials).toHaveBeenCalledWith([{ x: 12, y: 8, fresh: true }]);
  });
});
