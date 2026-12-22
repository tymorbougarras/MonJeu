import { type CheatRefusal } from "@sovnation/engine-api/Cheats";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type CheatUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { BRIDGE_SPAN } from "@sovnation/engine-lib/game/BridgeRules";
import { CheatOrderExecution } from "@sovnation/engine/execution/cheat/CheatOrderExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { bridges } from "@sovnation/engine/game/Bridges";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { riverGame } from "./util/RiverMap";

/**
 * SovNation: the test panel sets military bridges down. A river whose water
 * starts at x = 100: `me` holds the west but its last 40 rows, `ann` the east.
 */
const AT = 100;
const ROWS_HELD = 56;
let game: Game;
let me: Player;
let ann: Player;

async function start(river: number): Promise<void> {
  game = await riverGame({ river }, [
    new PlayerInfo("me", PlayerType.Human, "me_client", "me_id"),
    new PlayerInfo("ann", PlayerType.Nation, null, "ann_id"),
  ]);
  me = game.player("me_id");
  ann = game.player("ann_id");
  for (let y = 0; y < game.height(); y++) {
    for (let x = 0; x < game.width(); x++) {
      const t = game.ref(x, y);
      if (!game.isLand(t)) continue;
      if (x >= AT + river) ann.conquer(t);
      else if (x < AT && y < ROWS_HELD) me.conquer(t);
    }
  }
  for (const p of [me, ann]) {
    p.addTroops(50_000);
    game.addExecution(new PlayerExecution(p));
  }
  me.setSpawnTile(game.ref(30, 20));
  ann.setSpawnTile(game.ref(170, 20));
  game.executeNextTick();
}

function place(x: number, y: number, player: Player = me): CheatRefusal | null {
  game.addExecution(
    new CheatOrderExecution(
      me,
      {
        do: "place",
        player: player.id(),
        unit: UnitType.MilitaryBridge,
        tile: game.ref(x, y),
        level: 1,
        count: 1,
      },
      "bridgegame",
    ),
  );
  game.executeNextTick();
  const updates = game.executeNextTick()[GameUpdateType.Cheat] as CheatUpdate[];
  expect(updates).toHaveLength(1);
  return updates[0].refusal;
}

function run(ticks: number): void {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

const bridgesOf = (p: Player) => p.units(UnitType.MilitaryBridge);

describe("a bridge set down by the test panel", () => {
  it("is finished and open at once, for free", async () => {
    await start(6);
    const gold = me.gold();
    expect(place(AT - 6, 30)).toBeNull();
    run(3);
    const [bridge] = bridgesOf(me);
    expect(bridge.isUnderConstruction()).toBe(false);
    expect(game.owner(bridge.tile())).toBe(me);
    expect(bridges(game).of(bridge.id())).not.toBeNull();
    expect(me.gold()).toBeGreaterThanOrEqual(gold);
  });

  it("goes for any country, from its own side", async () => {
    await start(6);
    expect(place(AT - 4, 30, ann)).toBeNull();
    const [bridge] = bridgesOf(ann);
    expect(game.owner(bridge.tile())).toBe(ann);
    expect(bridgesOf(me)).toHaveLength(0);
  });

  it("gives the country a bank where it has none, on that side only", async () => {
    await start(4);
    const before = ann.numTilesOwned();
    // Free land in the south-west, far from what is mine.
    expect(place(AT - 3, 85)).toBeNull();
    const [bridge] = bridgesOf(me);
    expect(game.x(bridge.tile())).toBeLessThan(AT);
    expect(game.owner(bridge.tile())).toBe(me);
    expect(ann.numTilesOwned()).toBe(before);
    run(30);
    expect(game.owner(bridge.tile())).toBe(me);
    expect(bridges(game).of(bridge.id())).not.toBeNull();
  });

  it("is refused where nothing is near enough across", async () => {
    await start(BRIDGE_SPAN + 6);
    const before = me.numTilesOwned();
    expect(place(AT - 2, 30)).toBe("no_crossing");
    expect(place(AT - 2, 85)).toBe("no_crossing");
    expect(place(30, 85)).toBe("no_crossing");
    expect(me.numTilesOwned()).toBe(before);
    expect(bridgesOf(me)).toHaveLength(0);
  });

  it("leads to nobody one is at peace with", async () => {
    await start(6);
    game.wars().sign(me, ann, game.ticks(), game.ticks() + 1000);
    expect(game.wars().atPeace(me, ann)).toBe(true);
    const before = me.numTilesOwned();
    expect(place(AT - 6, 30)).toBe("at_peace");
    expect(me.numTilesOwned()).toBe(before);
  });
});
