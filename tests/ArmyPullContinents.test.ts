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
 * SovNation key G across an ocean, on the real map: as any boat, the troops
 * only sail there under an aircraft carrier. Me in West Africa, "them" in
 * Brazil; then me in Tunisia, them in Sardinia, across a sea.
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

const FREETOWN: [number, number] = [1790, 950];
const RECIFE: [number, number] = [1515, 1140];
const SARDINIA: [number, number] = [2028, 590];
const TUNIS: [number, number] = [2030, 650];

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

describe("key G across an ocean", () => {
  /** Me around `home`, them around `abroad`. */
  async function start(home: [number, number], abroad: [number, number]) {
    game = await setup(WORLD, { gameMap: GameMapType.World4000 }, [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ]);
    me = game.player("me_id");
    them = game.player("them_id");
    land(me, ...home, 14);
    me.setSpawnTile(game.ref(...home));
    land(them, ...abroad, 9);
    them.setSpawnTile(game.ref(...abroad));
    me.addTroops(1_000_000);
    them.addTroops(1_000_000);
    game.addExecution(new ArmyFieldExecution());
    executeTicks(game, 20);
  }

  test("no carrier: the player is told, and no boat leaves", async () => {
    await start(FREETOWN, RECIFE);
    const there = game.ref(...RECIFE);
    hold(me.spawnTile()!, "grab");
    run(30);
    hold(there, "aim");
    const held = run(3)[2].held!;
    expect(held.barred).toBe(true);
    expect(held.boat).toBe(false);
    expect(held.strike).toBe(-1);
    const troops = me.troops();
    hold(there, "drop");
    const told = run(120);
    expect(told.filter((u) => u.sent !== null).map((u) => u.sent)).toEqual([
      { tile: there, strike: -1, boat: false },
    ]);
    expect(told[told.length - 1].done).toBe(true);
    expect(boats()).toBe(0);
    // They wait on the coast, nobody is lost.
    expect(me.troops()).toBeGreaterThanOrEqual(troops);
    expect(armyField(game)!.field(me).total()).toBeCloseTo(me.troops(), 0);
  });

  test("under a carrier: they sail", async () => {
    await start(FREETOWN, RECIFE);
    const at = game.ref(1560, 1160);
    expect(game.isWater(at)).toBe(true);
    me.buildUnit(UnitType.AircraftCarrier, at, { patrolTile: at });
    const there = game.ref(...RECIFE);
    hold(me.spawnTile()!, "grab");
    run(30);
    hold(there, "aim");
    const held = run(3)[2].held!;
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

  test("across a sea: they sail, carrier or not", async () => {
    await start(TUNIS, SARDINIA);
    const there = game.ref(...SARDINIA);
    expect(game.owner(there)).toBe(them);
    hold(me.spawnTile()!, "grab");
    run(30);
    hold(there, "aim");
    const held = run(3)[2].held!;
    expect(held.barred).toBe(false);
    expect(held.boat).toBe(true);
  });
});
