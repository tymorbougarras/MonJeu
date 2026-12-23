import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "./util/Setup";

describe("whom a country shares a border with", () => {
  let game: Game;
  let players: Player[];

  beforeEach(async () => {
    game = await setup(
      "plains",
      {},
      ["a", "b", "c", "d"].map(
        (n) => new PlayerInfo(n, PlayerType.Human, `${n}_client`, `${n}_id`),
      ),
    );
    players = ["a", "b", "c", "d"].map((n) => game.player(`${n}_id`));
    // Four columns of land, side by side.
    players.forEach((p, i) => {
      for (let x = 0; x < 10; x++) {
        for (let y = 0; y < 20; y++) p.conquer(game.ref(10 + i * 10 + x, y));
      }
    });
  });

  test("is the same asked once or of everyone in turn", () => {
    const [a, b, c, d] = players;
    const all = (p: Player) => players.map((o) => p.sharesBorderWith(o));
    // Each time twice: the second answer is the remembered one.
    for (let i = 0; i < 2; i++) {
      expect(all(a)).toEqual([true, true, false, false]);
      expect(all(c)).toEqual(
        [false, true, false, true].map((v, k) => v || k === 2),
      );
    }
    expect(a.sharesBorderWith(game.terraNullius())).toBe(true);
    expect(b.sharesBorderWith(d)).toBe(false);
  });

  test("follows the land as it changes hands", () => {
    const [a, b, c] = players;
    expect([a.sharesBorderWith(b), a.sharesBorderWith(c)]).toEqual([
      true,
      false,
    ]);
    // `c` reaches `a` through `b`.
    for (let x = 20; x < 30; x++) c.conquer(game.ref(x, 5));
    expect([a.sharesBorderWith(b), a.sharesBorderWith(c)]).toEqual([
      true,
      true,
    ]);
    for (let y = 0; y < 20; y++) c.conquer(game.ref(20, y));
    expect([a.sharesBorderWith(b), a.sharesBorderWith(c)]).toEqual([
      false,
      true,
    ]);
  });

  test("each country's border is its tiles beside someone else's", () => {
    const random = new PseudoRandom(9);
    for (let turn = 0; turn < 400; turn++) {
      const t = game.ref(random.nextInt(8, 54), random.nextInt(0, 24));
      const owner = game.owner(t);
      if (random.chance(4) && owner.isPlayer()) {
        (owner as Player).relinquish(t);
      } else if (game.isLand(t)) {
        // Now and then its own.
        random.randElement(players).conquer(t);
      }
      if (turn % 20 !== 0) continue;
      for (const p of players) {
        const border = [...p.tiles()].filter((o) => game.map().isBorder(o));
        expect(new Set(p.borderTiles())).toEqual(new Set(border));
      }
    }
  });
});
