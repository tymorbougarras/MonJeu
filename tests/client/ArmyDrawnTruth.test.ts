import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyPullUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { soldiersOf } from "@sovnation/engine-lib/game/ArmyShade";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import { CELL } from "@sovnation/engine/game/ArmyField";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { ArmyPlaces } from "../../src/client/render/gl/passes/ArmyPlaces";
import { setup } from "../util/Setup";
import { UseRealAttackLogic } from "../util/TestConfig";

/**
 * The soldiers drawn are those the engine counts: the shades of those who
 * stand and the dots of those who walk, added up, make the army; under the
 * cursor and on their way there, the number of G's gauge. A country alone on
 * plains: no border shade, read with the cells around, comes in.
 */
let game: Game;
let me: Player;
let places: ArmyPlaces;
let held: ArmyPullUpdate["held"];

/** Runs `n` ticks, drawn as the client does. */
function run(n: number, each: (told: boolean) => void = () => {}) {
  for (let i = 0; i < n; i++) {
    const u = game.executeNextTick();
    let told = false;
    for (const step of u[GameUpdateType.ArmyField]) {
      places.step(step.tick, step.stepTicks, step, step.walkers);
      told = true;
    }
    for (const pull of u[GameUpdateType.ArmyPull]) {
      held = pull.held;
      if (pull.army === null) continue;
      places.between(pull.tick, pull.owner, pull.army, pull.army.walkers);
      told = true;
    }
    each(told);
  }
}

/** Who is drawn standing within `reach` cells of a tile, and all who walk. */
function drawn(x = 0, y = 0, reach = Infinity) {
  const full = places.fullOfWalkers();
  let stand = 0;
  let walk = 0;
  for (let k = 0; k < places.standing.length; k += 2) {
    if (places.standing[k] !== me.smallID()) continue;
    walk += ((places.walking[k] & 255) / 255) * full;
    const cell = k >> 2;
    const far = Math.max(
      Math.abs((cell % places.cw) - Math.floor(x / CELL)),
      Math.abs(Math.floor(cell / places.cw) - Math.floor(y / CELL)),
    );
    if (far > reach) continue;
    stand += soldiersOf(places.standing[k + 1] & 255) * CELL * CELL;
  }
  return { stand, walk };
}

const there = () =>
  me.troops() + me.outgoingAttacks().reduce((n, a) => n + a.troops(), 0);

/** How far off a cell's shade may be: half a step of it (ArmyShade). */
const HALF_STEP = 0.045;

/** The army drawn, against the army there is. */
function whole(told: boolean) {
  if (!told) return;
  const { stand, walk } = drawn();
  expect(Math.abs((stand + walk) / there() - 1)).toBeLessThan(HALF_STEP);
}

const press = (x: number, y: number, hold: "grab" | "aim" | "drop") =>
  game.addExecution(new ArmyExecution(me, game.ref(x, y), 0, hold));

beforeEach(async () => {
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true },
    [new PlayerInfo("me", PlayerType.Human, null, "me_id")],
    undefined,
    UseRealAttackLogic,
  );
  me = game.player("me_id");
  for (let x = 24; x < 120; x++) {
    for (let y = 24; y < 120; y++) me.conquer(game.ref(x, y));
  }
  me.setSpawnTile(game.ref(28, 28));
  me.addTroops(2_000_000);
  places = new ArmyPlaces(game.width(), game.height(), CELL);
  game.addExecution(new ArmyFieldExecution());
  run(20);
});

test("before, during and after G and H, with an attack under way, nobody is hidden or drawn twice", () => {
  run(5, whole);
  press(76, 76, "grab");
  run(20, whole);
  game.addExecution(
    new AttackExecution(300_000, me, null, null, true, game.ref(24, 70)),
  );
  run(20, whole);
  press(44, 100, "aim");
  run(12, whole);
  press(44, 100, "drop");
  run(40, whole);
  game.addExecution(new BorderGarrisonExecution(me, me.troops()));
  run(80, whole);
});

test("the number under the cursor is that of the soldiers drawn there and on their way", () => {
  press(76, 76, "grab");
  let least = Infinity;
  run(50, (told) => {
    if (!told || held === null || held.troops < 100_000) return;
    // The guard is on the borders, four cells away and more: only the crowd
    // stands around the cursor, and only it walks.
    const { stand, walk } = drawn(76, 76, 3);
    const seen = stand + walk;
    expect(Math.abs(seen / held.troops - 1)).toBeLessThan(HALF_STEP);
    least = Math.min(least, stand / seen);
  });
  // Walking at first, they stand there in the end.
  expect(least).toBeLessThan(0.3);
  const { stand, walk } = drawn(76, 76, 3);
  expect(stand).toBeGreaterThan(walk);
});
