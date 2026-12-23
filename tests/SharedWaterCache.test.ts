import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { Game, Player } from "@sovnation/engine/game/Game";
import { drawnGame } from "./util/RiverMap";

/** The answer for a shore of the ocean. */
const OCEAN = -1;

/** Which waters a country shares with one it can trade with. */
describe("shared waters", () => {
  let game: Game;
  let countries: Player[];

  /** Sea west of column 20, a lake in the middle, land elsewhere. */
  const inLake = (x: number, y: number) =>
    x >= 60 && x < 100 && y >= 30 && y < 60;

  beforeEach(async () => {
    const infos = ["a", "b", "c", "d"].map(
      (id) => new PlayerInfo(id, PlayerType.Nation, null, id),
    );
    game = await drawnGame(160, 96, (x, y) => x < 20 || inLake(x, y), infos);
    const { terrain } = game.map() as unknown as { terrain: Uint8Array };
    game.map().forEachTile((tile) => {
      // No ocean: nothing but a lake.
      if (inLake(game.x(tile), game.y(tile))) terrain[tile] &= ~0x20;
    });
    countries = infos.map(({ id }) => game.player(id));
  });

  function hold(p: Player, x0: number, y0: number, x1: number, y1: number) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) p.conquer(game.ref(x, y));
    }
  }

  function waters(): (number[] | null)[] {
    return countries.map((p) => {
      const found = game.sharedWaterComponents(p);
      return found === null ? null : [...found].sort((a, b) => a - b);
    });
  }

  it("the ocean, a lake with a partner on it, or none", () => {
    const [north, south, coast, inland] = countries;
    hold(north, 60, 25, 70, 29);
    // Its shore is east of the water.
    hold(south, 100, 40, 105, 50);
    hold(coast, 20, 70, 25, 75);
    // Its land stops a tile short of the lake.
    hold(inland, 70, 61, 80, 70);
    const lake = game.getWaterComponent(game.ref(80, 45))!;
    expect(waters()).toEqual([[lake], [lake], [OCEAN], null]);

    // Nobody left to trade with on the lake; one more shore of the ocean.
    north.addEmbargo(south, false);
    hold(inland, 20, 61, 69, 62);
    for (let i = 0; i < 31; i++) game.executeNextTick();
    expect(waters()).toEqual([null, null, [OCEAN], [OCEAN]]);
  });
});
