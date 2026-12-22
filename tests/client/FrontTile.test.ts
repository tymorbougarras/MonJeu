import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import type { AttackUpdate } from "@sovnation/engine-api/game/GameUpdates";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { invasionTile, withFront } from "../../src/client/hud/FrontTile";
import type { GameView, PlayerView } from "../../src/client/view";
import { setup } from "../util/Setup";

let game: Game;
let me: Player;
let them: Player;

/** I hold a band on the west, they hold all the rest, 170 tiles deep. */
beforeEach(async () => {
  game = await setup("big_plains", {}, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Nation, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  for (let x = 0; x < 200; x++) {
    for (let y = 20; y < 180; y++) {
      (x < 30 ? me : them).conquer(game.ref(x, y));
    }
  }
});

describe("the front of a click", () => {
  const front = (tile: TileRef, target: Player | null = them) =>
    new Promise<[number, number]>((done) =>
      withFront(
        game as unknown as GameView,
        {
          smallID: () => me.smallID(),
          borderTiles: async () => ({ borderTiles: me.borderTiles() }),
        } as unknown as PlayerView,
        target as unknown as PlayerView | null,
        tile,
        (t) => done([game.x(t), game.y(t)]),
      ),
    );

  test("near the border it is the click, deep inside the border nearest it", async () => {
    expect(await front(game.ref(60, 90))).toEqual([60, 90]);
    expect(await front(game.ref(180, 150))).toEqual([29, 150]);
    expect(await front(game.ref(180, 40))).toEqual([29, 40]);
  });

  test("the wilderness, pressed deep, is still taken all around", async () => {
    expect(await front(game.ref(180, 150), null)).toEqual([180, 150]);
  });
});

describe("the place of an invasion", () => {
  const attack = { attackerID: 2, id: "a1" } as AttackUpdate;
  const where = (positions: { x: number; y: number }[]) =>
    invasionTile(
      {
        ref: (x: number, y: number) => game.ref(x, y),
        playerBySmallID: () => ({
          attackClusteredPositions: async (id: string) => [{ id, positions }],
        }),
      } as unknown as GameView,
      attack,
    );

  test("is where most of it stands, or unknown", async () => {
    expect(
      await where([
        { x: 12, y: 30 },
        { x: 90, y: 1 },
      ]),
    ).toBe(game.ref(12, 30));
    expect(await where([])).toBeNull();

    vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = { playerBySmallID: () => undefined } as unknown as GameView;
    expect(await invasionTile(broken, attack)).toBeNull();
  });
});
