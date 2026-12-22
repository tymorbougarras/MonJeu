import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type WonderUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import {
  WONDER_HOLD_TICKS,
  wonderGoldPermille,
  WONDERS,
  wonderTiles,
} from "@sovnation/engine-lib/game/Wonders";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { WonderExecution } from "@sovnation/engine/execution/WonderExecution";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { readFileSync } from "fs";
import path from "path";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import { executeTicks } from "./util/utils";

/** Wonders, on big_plains (200×200, all land) played as the Earth map. */
let game: Game;
let me: Player;
let other: Player;

async function start(gameMap = GameMapType.World4000): Promise<void> {
  game = await setup("big_plains", { gameMap, donateGold: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("other", PlayerType.Nation, null, "other_id"),
    new PlayerInfo("tribe", PlayerType.Bot, null, "tribe_id"),
  ]);
  me = game.player("me_id");
  other = game.player("other_id");
  me.conquer(game.ref(0, 199));
  other.conquer(game.ref(199, 199));
  game.addExecution(new WonderExecution());
}

const tile = (i: number) => wonderTiles(game.map())[i]!;

/** Runs `n` ticks and returns what was said about the wonders. */
function run(n: number): WonderUpdate[] {
  const said: WonderUpdate[] = [];
  for (let i = 0; i < n; i++) {
    said.push(...game.executeNextTick()[GameUpdateType.Wonder]);
  }
  return said;
}

/** What `p` ends up with after earning `gold`, with the wonders paid. */
function earn(p: Player, gold: bigint): bigint {
  run(10);
  const before = p.gold();
  p.addGold(gold);
  run(10);
  return p.gold() - before;
}

describe("wonders", () => {
  beforeEach(() => start());

  test("stand on real land, each at its own place", () => {
    const bin = readFileSync(
      path.join(__dirname, "../resources/maps/world4000/map.bin"),
    );
    for (const { key, x, y } of WONDERS) {
      expect((bin[y * 4120 + x] & 0x80) !== 0, key).toBe(true);
    }
    expect(new Set(WONDERS.map((w) => w.key)).size).toBe(13);
  });

  test("exist on the Earth map only", async () => {
    expect(game.config().wonders()).toBe(true);
    await start(GameMapType.Asia);
    me.conquer(tile(0));
    expect(run(WONDER_HOLD_TICKS + 20)).toEqual([]);
    expect(earn(me, 10_000n)).toBe(10_000n);
  });

  test("everyone is told where they stand when the game starts", () => {
    const said = run(2);
    expect(said.map((u) => u.wonder)).toEqual(WONDERS.map((_, i) => i));
    expect(said.every((u) => u.owner === 0 && !u.held)).toBe(true);
  });

  test("one pays two percent, two minutes after its land is taken", () => {
    run(5);
    me.conquer(tile(4));
    const taken = run(20);
    expect(taken).toHaveLength(1);
    expect(taken[0]).toMatchObject({
      wonder: 4,
      owner: me.smallID(),
      before: 0,
      held: false,
    });
    expect(earn(me, 10_000n)).toBe(10_000n);
    const held = run(WONDER_HOLD_TICKS);
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ wonder: 4, held: true });
    expect(earn(me, 10_000n)).toBe(10_200n);
  });

  test("only three count: six percent at most", () => {
    for (let i = 0; i < 5; i++) me.conquer(tile(i));
    run(WONDER_HOLD_TICKS + 20);
    expect(earn(me, 10_000n)).toBe(10_600n);
    expect([0, 1, 2, 3, 13].map(wonderGoldPermille)).toEqual([
      0, 20, 40, 60, 60,
    ]);
  });

  test("stops paying when its land is lost, and the clock starts over", () => {
    me.conquer(tile(0));
    run(WONDER_HOLD_TICKS + 20);
    other.conquer(tile(0));
    const said = run(10);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({
      owner: other.smallID(),
      before: me.smallID(),
      held: false,
    });
    expect(earn(me, 10_000n)).toBe(10_000n);
    expect(earn(other, 10_000n)).toBe(10_000n);
    // A nation of the computer gets it the same way.
    run(WONDER_HOLD_TICKS);
    expect(earn(other, 10_000n)).toBe(10_200n);
  });

  test("a tribe holds none", () => {
    game.player("tribe_id").conquer(tile(2));
    run(WONDER_HOLD_TICKS + 20);
    expect(earn(game.player("tribe_id"), 10_000n)).toBe(10_000n);
  });

  test("pays on what is earned, not on gifts", () => {
    me.conquer(tile(0));
    run(WONDER_HOLD_TICKS + 20);
    other.addGold(10_000n);
    const before = me.gold();
    expect(other.donateGold(me, 10_000n)).toBe(true);
    run(10);
    expect(me.gold() - before).toBe(10_000n);
  });

  test("a saved game goes on the same, half way through the two minutes", async () => {
    game.addExecution(new PlayerExecution(me), new PlayerExecution(other));
    me.conquer(tile(0));
    me.conquer(tile(1));
    executeTicks(game, WONDER_HOLD_TICKS + 20);
    other.conquer(tile(1));
    executeTicks(game, 605);
    await expectSnapshotRoundTrip(game, "big_plains", 700);
  });
});
