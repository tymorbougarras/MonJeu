import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { ARMY_TILES_PER_TICK } from "@sovnation/engine/execution/ArmyExecution";
import {
  BorderGarrisonExecution,
  borderPosts,
} from "@sovnation/engine/execution/BorderGarrisonExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/** plains 100×100: me x∈[20,60) y∈[20,60); the enemy east of x = 60. */
let game: Game;
let me: Player;
let enemy: Player;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

beforeEach(async () => {
  game = await setup("plains", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
  ]);
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  rect(me, 20, 20, 60, 60);
  rect(enemy, 60, 20, 80, 60);
  me.addTroops(100_000);
  for (let i = 0; i < 20; i++) game.executeNextTick();
});

describe("hold the borders", () => {
  test("posts go on the border with the enemy, spread out", () => {
    const posts = borderPosts(game, me, 50_000);
    expect(posts.length).toBeGreaterThan(0);
    for (const t of posts) expect(game.x(t)).toBe(59);
    if (posts.length > 1) {
      const ys = posts.map((t) => game.y(t)).sort((a, b) => a - b);
      expect(ys[ys.length - 1] - ys[0]).toBeGreaterThan(20);
    }
  });

  test("the order's troops march to the border and station there, none created", () => {
    const pool = me.troops();
    game.addExecution(new BorderGarrisonExecution(me, 20_000));
    for (let i = 0; i < Math.ceil(60 / ARMY_TILES_PER_TICK); i++) {
      game.executeNextTick();
    }
    const armies = me.units(UnitType.Army);
    expect(armies.length).toBeGreaterThan(0);
    const inArmies = armies.reduce((s, a) => s + a.troops(), 0);
    expect(inArmies).toBeLessThanOrEqual(20_000);
    expect(inArmies).toBeGreaterThan(19_000);
    for (const a of armies) {
      expect(game.x(a.tile())).toBeGreaterThanOrEqual(55);
      expect(a.targetTile()).toBeUndefined();
    }
    expect(me.troops() + inArmies).toBeLessThanOrEqual(
      Math.max(pool, game.config().maxTroops(me)) + 1,
    );
  });

  test("a country with no neighbour guards its wild edge", () => {
    rect(me, 60, 20, 80, 60); // swallow the enemy's land
    const posts = borderPosts(game, me, 50_000);
    expect(posts.length).toBeGreaterThan(1);
  });
});
