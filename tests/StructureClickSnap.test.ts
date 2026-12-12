import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

// half_land_half_ocean: land up to x = 7, ocean beyond.
let g: Game;
let p: Player;

beforeEach(async () => {
  g = await setup(
    "half_land_half_ocean",
    { infiniteGold: true, instantBuild: true },
    [new PlayerInfo("p", PlayerType.Human, null, "p_id")],
  );
  p = g.player("p_id");
  for (let x = 0; x <= 7; x++)
    for (let y = 0; y < g.height(); y++) p.conquer(g.ref(x, y));
});

describe("building from a click just off your land", () => {
  test("a port clicked on the water lands on the nearest own shore", () => {
    const spot = p.canBuild(UnitType.Port, g.ref(10, 10));
    expect(spot).not.toBe(false);
    expect(g.isShore(spot as number)).toBe(true);
    expect(g.owner(spot as number)).toBe(p);
  });

  test("a click far out at sea still builds nothing", () => {
    expect(p.canBuild(UnitType.Port, g.ref(g.width() - 1, 10))).toBe(false);
  });
});
