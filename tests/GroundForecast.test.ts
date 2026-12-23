/**
 * The forecast the corner card shows must be what the attack really costs,
 * and asking for it must leave the game untouched: players who point at
 * different things still play the same game.
 */
import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type GroundForecast,
  PlayerInfo,
  PlayerType,
  TerrainType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type LossesUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  DEFENSE_POST_LOSS_MULT,
  DEFENSE_POST_SLOW_MULT,
} from "@sovnation/engine-lib/game/Balance";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { EngineConfig } from "@sovnation/engine/configuration/EngineConfig";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { groundForecast } from "@sovnation/engine/game/GroundForecast";
import { rageAt } from "./util/Events";
import { setup } from "./util/Setup";

let game: Game;
let me: Player;
let foe: Player;

/** Three countries in a row: mine, my enemy's, and one behind it. */
async function plain(): Promise<void> {
  const info = (id: string) => new PlayerInfo(id, PlayerType.Human, null, id);
  game = await setup(
    "big_plains",
    { instantBuild: true, infiniteGold: true },
    [info("me"), info("foe"), info("far")],
    undefined,
    // The real rules: TestConfig fights with flat numbers.
    EngineConfig,
  );
  me = game.player("me");
  foe = game.player("foe");
  const owners = [me, foe, game.player("far")];
  for (let y = 20; y < 80; y++) {
    for (let x = 20; x < 140; x++) {
      owners[Math.floor((x - 20) / 40)].conquer(game.ref(x, y));
    }
  }
  me.addTroops(400_000);
  foe.addTroops(200_000);
  game.addExecution(new ArmyFieldExecution());
  // The opening truce goes by, and the armies take their places.
  const truce = game.config().spawnImmunityDuration();
  for (let i = 0; i <= truce; i++) game.executeNextTick();
}

const at = (x: number, y: number): TileRef => game.ref(x, y);

describe("groundForecast", () => {
  beforeEach(plain);

  test("says when the sand closes the whole border, not a part of it", () => {
    const front = at(60, 50);
    const shut = () => groundForecast(game, me, front, 60_000)!.shut;
    expect(shut()).toBe(null);
    const part = rageAt(game, WorldEventKind.Sandstorm, front, 10);
    expect(shut()).toBe(null);
    part.radius = 60;
    expect(groundForecast(game, me, front, 60_000)).toMatchObject({
      open: false,
      shut: "sandstorm",
    });
  });

  test("says what the attack then costs both sides, tile for tile", () => {
    const front = at(60, 50);
    const troops = 60_000;
    const said = groundForecast(game, me, front, troops)!;
    expect(said.open).toBe(true);
    expect(said.loss).toBeGreaterThan(0);

    // What it says of each tile the attack may take first.
    const row: TileRef[] = [];
    for (let y = 20; y < 80; y++) row.push(at(60, y), at(61, y), at(62, y));
    const says = row.map((t) => groundForecast(game, me, t, troops)!);
    game.addExecution(
      new AttackExecution(troops, me, foe.id(), null, true, front),
    );
    // The first blow: the army closes up on its border right after it.
    let blow: LossesUpdate | undefined;
    for (let i = 0; i < 10 && blow === undefined; i++) {
      blow = game.executeNextTick()[GameUpdateType.Losses][0] as LossesUpdate;
    }
    const won = says.filter((_, i) => game.owner(row[i]) === me);
    const taken = won.length;
    expect(taken).toBeGreaterThan(3);
    const sum = (of: (f: GroundForecast) => number) =>
      won.reduce((n, f) => n + of(f), 0);
    // Within a seventh: the army goes on moving between the two looks.
    const near = (got: number, told: number) =>
      expect(Math.abs(got / told - 1)).toBeLessThan(1 / 7);
    near(
      blow!.lost,
      sum((f) => f.loss),
    );
    near(
      blow!.killed,
      sum((f) => f.kill),
    );
    // A front that goes forward a tile takes one for each of its own.
    const wide = me.outgoingAttacks()[0].borderSize();
    expect(taken / (said.pace / 10) / wide).toBeGreaterThan(0.7);
    expect(taken / (said.pace / 10) / wide).toBeLessThan(1.4);
  });

  test("names what makes a place hard, with the rules' own numbers", () => {
    expect(game.terrainType(at(65, 50))).toBe(TerrainType.Plains);
    expect(groundForecast(game, me, at(65, 50), 1000)!.hardships).toEqual([]);
    const bare = groundForecast(game, me, at(65, 50), 1000)!;
    foe.buildUnit(UnitType.DefensePost, at(66, 50), {});
    const held = groundForecast(game, me, at(65, 50), 1000)!;
    expect(held.hardships).toEqual([
      {
        what: "post",
        loss: DEFENSE_POST_LOSS_MULT,
        slow: DEFENSE_POST_SLOW_MULT,
      },
    ]);
    expect(held.loss / bare.loss).toBeCloseTo(DEFENSE_POST_LOSS_MULT);
    expect(bare.pace / held.pace).toBeCloseTo(DEFENSE_POST_SLOW_MULT);
    // At home too: what holds the place against whoever comes.
    expect(groundForecast(game, foe, at(65, 50), 1000)).toMatchObject({
      open: false,
      loss: 0,
      hardships: [{ what: "post" }],
    });
  });

  test("says when no attack gets there by land", () => {
    expect(groundForecast(game, me, at(110, 50), 1000)!.open).toBe(false);
    expect(groundForecast(game, foe, at(110, 50), 1000)!.open).toBe(true);
  });

  test("leaves no trace in what the next tick works with", () => {
    const field = armyField(game)!;
    const spot = at(61, 50);
    // What the tick would find at first sight, once troops have left.
    groundForecast(game, me, spot, 1000);
    const before = field.densityNow(foe, spot);
    field.take(foe, spot, 100_000, 3);
    expect(field.localDensity(foe, spot)).toBeLessThan(before);
  });
});
