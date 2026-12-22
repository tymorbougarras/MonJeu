import {
  GameMapType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyPullUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/**
 * SovNation key G over another continent, on the real map: as any boat, the
 * troops only sail there under an aircraft carrier. Me in Tunisia, "them" in
 * Sicily.
 */
const WORLD = "../../../resources/maps/world4000";
let game: Game;
let me: Player;
let them: Player;

function land(p: Player, x: number, y: number, r: number) {
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t) && !game.isImpassable(t)) p.conquer(t);
    }
  }
}

const boats = () => me.unitCount(UnitType.TransportShip);

/** Runs `n` ticks; what the client is told of my G. */
function run(n: number): ArmyPullUpdate[] {
  const out: ArmyPullUpdate[] = [];
  for (let i = 0; i < n; i++) {
    out.push(...game.executeNextTick()[GameUpdateType.ArmyPull]);
  }
  return out;
}

const hold = (tile: number, step: "grab" | "aim" | "drop") =>
  game.addExecution(new ArmyExecution(me, tile, 0, step));

describe("key G over another continent", () => {
  beforeEach(async () => {
    game = await setup(WORLD, { gameMap: GameMapType.World4000 }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    land(me, 2030, 650, 14);
    me.setSpawnTile(game.ref(2030, 650));
    land(them, 2086, 614, 9);
    them.setSpawnTile(game.ref(2086, 614));
    me.addTroops(1_000_000);
    them.addTroops(1_000_000);
    game.addExecution(new ArmyFieldExecution());
    executeTicks(game, 20);
  });

  test("no carrier: the player is told, and no boat leaves", () => {
    const there = game.ref(2086, 614);
    hold(me.spawnTile()!, "grab");
    run(30);
    hold(there, "aim");
    const held = run(3).at(-1)!.held!;
    expect(held.barred).toBe(true);
    expect(held.boat).toBe(false);
    expect(held.strike).toBe(-1);
    const troops = me.troops();
    hold(there, "drop");
    const told = run(120);
    expect(told.filter((u) => u.sent !== null).map((u) => u.sent)).toEqual([
      { tile: there, strike: -1, boat: false },
    ]);
    expect(told.at(-1)!.done).toBe(true);
    expect(boats()).toBe(0);
    // They wait on the coast, nobody is lost.
    expect(me.troops()).toBeGreaterThanOrEqual(troops);
    expect(armyField(game)!.field(me).total()).toBeCloseTo(me.troops(), 0);
  });

  test("under a carrier: they sail", () => {
    const at = game.ref(2070, 640);
    expect(game.isWater(at)).toBe(true);
    me.buildUnit(UnitType.AircraftCarrier, at, { patrolTile: at });
    const there = game.ref(2086, 614);
    hold(me.spawnTile()!, "grab");
    run(30);
    hold(there, "aim");
    const held = run(3).at(-1)!.held!;
    expect(held.barred).toBe(false);
    expect(held.boat).toBe(true);
    hold(there, "drop");
    let sailed = false;
    for (let i = 0; i < 300 && !sailed; i++) {
      run(1);
      sailed = boats() > 0;
    }
    expect(sailed).toBe(true);
  });
});
