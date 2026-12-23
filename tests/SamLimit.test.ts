import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { SAM_LAND_SHARES, samLimit } from "@sovnation/engine-lib/game/Balance";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { samRefusal } from "../src/client/hud/Refusal";
import type { GameView, PlayerView } from "../src/client/view";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/** SovNation: SAM launchers are for one place, two or three for the giants. */
test("one launcher for all, two then three for the biggest", () => {
  const [two, three] = SAM_LAND_SHARES;
  const limit = (share: number) => samLimit(share * 1_000_000, 1_000_000);
  expect([0, two - 0.001, two, three - 0.001, three, 1].map(limit)).toEqual([
    1, 1, 2, 2, 3, 3,
  ]);
});

describe("in a game", () => {
  let game: Game;
  let me: Player;
  let them: Player;
  const { SAMLauncher } = UnitType;

  /** Gives `player` rows of land from `y` on, `share` of the world's in all. */
  function land(player: Player, y: number, share: number) {
    const goal = share * game.numLandTiles();
    for (; player.numTilesOwned() < goal; y++) {
      for (let x = 0; x < game.width(); x++) player.conquer(game.ref(x, y));
    }
  }

  const refusal = () =>
    samRefusal(game as unknown as GameView, me as unknown as PlayerView);

  beforeEach(async () => {
    game = await setup("big_plains", { instantBuild: true }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    for (const p of [me, them]) p.addGold(1_000_000_000n);
  });

  test("its land gives a country the right to each launcher", () => {
    land(me, 0, 0.01);
    const spot = game.ref(20, 0);
    expect(me.canBuild(SAMLauncher, spot)).not.toBe(false);
    expect(refusal()).toBe(null);

    const first = me.buildUnit(SAMLauncher, game.ref(100, 0), {});
    expect(me.samsLeft()).toBe(0);
    expect(me.canBuild(SAMLauncher, spot)).toBe(false);
    expect(refusal()).toEqual({
      key: "sam_limit_next",
      params: { limit: 1, next: 2, percent: SAM_LAND_SHARES[0] * 100 },
    });
    // Its levels can still be bought.
    expect(me.canUpgradeUnit(first)).toBe(true);

    land(me, 0, SAM_LAND_SHARES[1] + 0.01);
    expect(me.samsLeft()).toBe(2);
    me.buildUnit(SAMLauncher, game.ref(20, 0), {});
    me.buildUnit(SAMLauncher, game.ref(150, 0), {});
    expect(me.canBuild(SAMLauncher, game.ref(60, 0))).toBe(false);
    expect(refusal()).toEqual({ key: "sam_limit", params: { limit: 3 } });
  });

  test("a country that shrinks keeps the launchers it has", () => {
    land(me, 0, SAM_LAND_SHARES[0]);
    me.buildUnit(SAMLauncher, game.ref(20, 0), {});
    me.buildUnit(SAMLauncher, game.ref(100, 0), {});
    game.addExecution(new PlayerExecution(me));
    for (let x = 0; x < game.width(); x++) them.conquer(game.ref(x, 1));
    executeTicks(game, 3);
    expect(me.units(SAMLauncher)).toHaveLength(2);
    expect(me.samsLeft()).toBe(0);
  });

  test("a launcher is taken with its land, or blown up when it is one too many", () => {
    land(me, 0, 0.01);
    const taken = me.buildUnit(SAMLauncher, game.ref(20, 0), {});
    game.addExecution(new PlayerExecution(me));
    executeTicks(game, 2);
    them.conquer(taken.tile());
    executeTicks(game, 2);
    expect(taken.owner()).toBe(them);

    const lost = me.buildUnit(SAMLauncher, game.ref(100, 0), {});
    executeTicks(game, 2);
    them.conquer(lost.tile());
    executeTicks(game, 2);
    expect(lost.isActive()).toBe(false);
    expect(them.units(SAMLauncher)).toEqual([taken]);
  });
});
