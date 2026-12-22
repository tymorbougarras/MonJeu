import { EventBus } from "@sovnation/shared/EventBus";
import { BattleNameController } from "../../../src/client/controllers/BattleNameController";
import type { MapTitle } from "../../../src/client/render/gl/passes/WorldTextPass";
import type { MemorialVisual } from "../../../src/client/render/types";
import type { Battle } from "../../../src/client/story/BattleWatch";
import type { BattleMoment } from "../../../src/client/story/Chronicle";
import type { Chronicler } from "../../../src/client/story/Chronicler";
import { keepChronicler } from "../../../src/client/story/Recorder";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
} from "../../../src/client/story/StoryEvents";
import { onTheMap } from "../../../src/client/story/Words";
import type { TransformHandler } from "../../../src/client/TransformHandler";
import type { GameView } from "../../../src/client/view/GameView";

vi.mock("../../../src/client/Translate", async (load) => ({
  ...(await load<object>()),
  getCurrentLanguage: () => "fr",
}));

const odessa = { key: "Odesa", fr: "Odessa", x: 0, y: 0, sea: false };

function scene() {
  const names: { x: number; y: number; name: string }[] = [];
  const buildings = new Set<string>();
  const sea = (x: number) => x >= 80;
  const game = {
    playerViews: () =>
      names.map(({ x, y, name }) => ({
        isAlive: () => true,
        displayName: () => name,
        nameLocation: () => ({ x, y, size: 40 }),
      })),
    inSpawnPhase: () => false,
    isValidCoord: (x: number, y: number) => x >= 0 && y >= 0 && x < 100,
    ref: (x: number, y: number) => y * 100 + x,
    isLand: (tile: number) => !sea(tile % 100),
    isShore: (tile: number) => tile % 100 === 79,
    nearbyUnits: (tile: number) =>
      buildings.has(`${tile % 100},${Math.floor(tile / 100)}`) ? [1] : [],
  } as unknown as GameView;
  const stones: { x: number; y: number; sea: boolean }[] = [];
  keepChronicler(game, { stones: () => stones } as unknown as Chronicler);
  const titles: MapTitle[] = [];
  const told: MemorialVisual[][] = [];
  const bus = new EventBus();
  const controller = new BattleNameController(
    game,
    bus,
    { onGlobe: () => false, scale: 2 } as TransformHandler,
    {
      showTitle: (t) => titles.push(t),
      setMemorials: (s) => told.push([...s]),
    },
  );
  controller.init();
  const name = (mine: boolean, nth = 1) =>
    bus.emit(
      new BattleNamedEvent({ x: 50, y: 50 } as Battle, odessa, nth, mine),
    );
  const over = (x: number, y: number, isAtSea = false) => {
    stones.push({ x, y, sea: isAtSea });
    bus.emit(new BattleRememberedEvent({ x, y } as BattleMoment, true));
  };
  return { names, buildings, stones, titles, told, controller, name, over };
}

describe("BattleNameController", () => {
  it("writes the name in the map's letters, the player's own larger", () => {
    const { titles, name } = scene();
    name(true);
    name(false, 2);
    const [mine, theirs] = titles;
    expect([mine.small, mine.great]).toEqual(["BATAILLE D'", "ODESSA"]);
    expect(theirs.small).toBe("DEUXIÈME BATAILLE D'");
    expect(theirs.px).toBeLessThan(mine.px);
    expect(theirs.seconds).toBeLessThan(mine.seconds);
    expect(theirs.color).toEqual([1, 1, 1]);
    expect(onTheMap("L’Œuf – 2")).toBe("L'ŒUF - 2");
  });

  it("keeps off the name of a country", () => {
    const { titles, names, name } = scene();
    name(true);
    names.push({ x: 50, y: 50 + titles[0].lift / 2, name: "Ukraine" });
    name(true);
    expect(titles[1].lift).not.toBe(titles[0].lift);
  });

  it("puts a stone on free land, once, and leaves it there", () => {
    const { told, buildings, over } = scene();
    buildings.add("50,50");
    over(50, 50);
    expect(told).toHaveLength(1);
    const [stone] = told[0];
    expect(stone.fresh).toBe(true);
    expect([stone.x, stone.y]).not.toEqual([50, 50]);
    expect(Math.hypot(stone.x - 50, stone.y - 50)).toBeLessThan(3);
    // A town that grows there doesn't push it away.
    buildings.add(`${stone.x},${stone.y}`);
    over(20, 20);
    expect(told[1][0]).toBe(stone);
    expect(told[1]).toHaveLength(2);
  });

  it("remembers a battle at sea on the coast, or not at all", () => {
    const { told, over } = scene();
    over(95, 50, true);
    expect(told[0][0].x).toBe(78);
    over(95, 80);
    expect(told[1]).toHaveLength(1);
  });

  it("brings back the stones of a save, already standing", () => {
    const { told, stones, controller } = scene();
    stones.push({ x: 50, y: 50, sea: false });
    controller.tick();
    controller.tick();
    expect(told).toEqual([[{ x: 50, y: 50, fresh: false }]]);
  });
});
