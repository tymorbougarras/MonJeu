import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import {
  clickedLand,
  isIslet,
  reachedOnFoot,
} from "../../src/client/hud/Overseas";
import { setup } from "../util/Setup";

let game: Game;
let me: Player;
let them: Player;

/**
 * Plains, 100 by 100, with the sea east of x = 60. I hold the west, they hold
 * the rest of the mainland and two islands: a small one off the coast (70 to
 * 73) and a big one (76 to 99, 24 by 50).
 */
beforeEach(async () => {
  game = await setup("plains", {}, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Nation, null, "them_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  for (let x = 0; x < 100; x++) {
    for (let y = 0; y < 100; y++) {
      const t = game.ref(x, y);
      const islet = x >= 70 && x < 74 && y >= 10 && y < 14;
      const island = x >= 76 && y < 50;
      if (x < 60 || islet || island) (x < 30 ? me : them).conquer(t);
      else game.setWater(t);
    }
  }
});

const at = (x: number, y: number): TileRef => game.ref(x, y);

describe("land clicked overseas", () => {
  test("the mainland is reached on foot, an island is not", () => {
    expect(me.canAttack(at(71, 11))).toBe(true); // they border me elsewhere
    expect(reachedOnFoot(game, me.smallID(), at(50, 90))).toBe(true);
    expect(reachedOnFoot(game, me.smallID(), at(71, 11))).toBe(false);
    expect(reachedOnFoot(game, me.smallID(), at(90, 40))).toBe(false);
  });

  test("a bridgehead of mine or a bridge makes it reachable", () => {
    me.conquer(at(70, 10));
    expect(reachedOnFoot(game, me.smallID(), at(73, 13))).toBe(true);
    const mine = at(29, 0);
    const far = at(76, 20);
    expect(reachedOnFoot(game, me.smallID(), at(90, 40))).toBe(false);
    game.map().setCrossings(
      new Map([
        [mine, [far]],
        [far, [mine]],
      ]),
    );
    expect(reachedOnFoot(game, me.smallID(), at(90, 40))).toBe(true);
  });

  test("small islands are told from countries", () => {
    expect(isIslet(game, at(71, 11))).toBe(true);
    expect(isIslet(game, at(90, 40))).toBe(false);
    expect(isIslet(game, at(50, 50))).toBe(false);
  });
});

describe("a click on the water", () => {
  const clicked = (x: number, y: number, scale: number) =>
    clickedLand(game, me.smallID(), at(x, y), scale);

  test("right beside a small island means its nearest shore", () => {
    expect(clicked(68, 11, 4)).toBe(at(70, 11));
    expect(clicked(71, 16, 4)).toBe(at(71, 13));
  });

  test("further away, beside a country or beside my own land, it is the sea", () => {
    expect(clicked(65, 11, 4)).toBe(at(65, 11));
    // From close up the reach is a few pixels too, not a few tiles.
    expect(clicked(68, 11, 20)).toBe(at(68, 11));
    expect(clicked(61, 80, 4)).toBe(at(61, 80));
    expect(clicked(80, 51, 4)).toBe(at(80, 51));
    for (let y = 10; y < 14; y++) {
      for (let x = 70; x < 74; x++) me.conquer(at(x, y));
    }
    expect(clicked(68, 11, 4)).toBe(at(68, 11));
  });

  test("land stays the land clicked", () => {
    expect(clicked(71, 11, 4)).toBe(at(71, 11));
    expect(clicked(10, 10, 4)).toBe(at(10, 10));
  });
});
