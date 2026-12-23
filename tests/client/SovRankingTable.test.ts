import { GameMode, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { colord } from "colord";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlayerStats } from "../../src/client/hud/layers/PlayerStats";
import "../../src/client/hud/layers/SovRanking";
import type { SovRanking } from "../../src/client/hud/layers/SovRanking";
import { AlternateViewEvent } from "../../src/client/InputHandler";
import type { GameView } from "../../src/client/view";

vi.mock("../../src/client/hud/Influence", async (real) => ({
  ...(await real<typeof import("../../src/client/hud/Influence")>()),
  influenceStatus: () => ({ state: "locked" }),
}));

/**
 * SovNation: on a wide screen the full leaderboard is the third page of the
 * ranking card: every country, the columns of one's choice, the relief view.
 */
let card: SovRanking;
let bus: EventBus;

function country(id: number, tiles: number) {
  return {
    id: () => `p${id}`,
    smallID: () => id,
    type: () => (id === 1 ? PlayerType.Human : PlayerType.Nation),
    displayName: () => `Country ${id}`,
    isAlive: () => true,
    isPlayer: () => true,
    numTilesOwned: () => tiles,
    territoryColor: () => colord("#c81428"),
    nameLocation: () => undefined,
    influence: () => null,
    bounty: () => 0,
    isOnSameTeam: () => false,
    team: () => null,
    gold: () => 0n,
    troops: () => 100,
    cosmetics: {},
  };
}

beforeEach(async () => {
  // What its rows hold is its own tests' business.
  vi.spyOn(PlayerStats.prototype, "buildRows" as never).mockReturnValue(
    [] as never,
  );
  const players = [900, 700, 500, 300, 100].map((t, i) => country(i + 1, t));
  bus = new EventBus();
  card = document.createElement("sov-ranking") as SovRanking;
  card.eventBus = bus;
  card.game = {
    inSpawnPhase: () => false,
    ticks: () => 100,
    numLandTiles: () => 5000,
    numTilesWithFallout: () => 0,
    myPlayer: () => players[0],
    playerViews: () => players,
    config: () => ({
      gameConfig: () => ({ gameMode: GameMode.FFA }),
      influences: () => false,
    }),
  } as unknown as GameView;
  document.body.appendChild(card);
  card.init();
  card.tick();
  await card.updateComplete;
});

afterEach(() => {
  card.remove();
  vi.restoreAllMocks();
});

const buttons = (within: string) => [
  ...card.querySelectorAll<HTMLButtonElement>(`${within} button`),
];

async function openTable() {
  card["setOpen"](true);
  await card.updateComplete;
  buttons(".sov-rank-pages")[2].click();
  await card.updateComplete;
}

test("the third page is the whole leaderboard, kept up to date once a second", async () => {
  expect(card.querySelector("player-stats")).toBeNull();
  await openTable();
  const table = card.querySelector("player-stats")!;
  expect(table).toMatchObject({ game: card.game, visible: true });
  expect(card.querySelector(".sov-rank-list")).toBeNull();
  const refresh = vi
    .spyOn(table as never, "refresh" as never)
    .mockImplementation((() => {}) as never);
  let now = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  card.tick();
  now += 300;
  card.tick();
  expect(refresh).toHaveBeenCalledTimes(1);
  now += 800;
  card.tick();
  expect(refresh).toHaveBeenCalledTimes(2);

  // Folded, nothing is worked out any more.
  card["setOpen"](false);
  await card.updateComplete;
  expect(card.querySelector("player-stats")).toBeNull();
});

test("its buttons open the columns and turn the relief view on and off", async () => {
  await openTable();
  const [columns, relief] = buttons(".sov-rank-tools");
  const picker = card.querySelector("column-picker")!;
  const open = vi.spyOn(picker as never, "openFrom" as never);
  columns.click();
  expect(open).toHaveBeenCalledWith(columns);

  const views: boolean[] = [];
  bus.on(AlternateViewEvent, (e) => views.push(e.alternateView));
  relief.click();
  await card.updateComplete;
  expect(relief.getAttribute("aria-pressed")).toBe("true");
  relief.click();
  expect(views).toEqual([true, false]);
});
