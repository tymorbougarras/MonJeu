import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_TICKS,
  LEVY_HOME_TICKS,
  LEVY_POUR_TICKS,
  LEVY_SHARE,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Player } from "@sovnation/engine/game/Game";
import { expectSameAfterSave, linesOf, world, World } from "./InfluenceSetup";

/** SovNation: "Mobilisation générale", a whole people under arms. */

const { Human } = PlayerType;
const LONG = INFLUENCE_TICKS.mobilization;

let w: World;
let me: Player;
let them: Player;
let twin: Player;

const at = (x: number, y: number) => w.game.ref(x, y);

beforeEach(async () => {
  w = await world(
    [
      ["me", Human, 80],
      ["them", Human, 40],
      ["twin", Human, 80],
    ],
    { alive: true, troops: 400_000 },
  );
  [me, them, twin] = w.players;
  for (const [p, x] of [
    [me, 20],
    [twin, 140],
  ] as const) {
    p.buildUnit(UnitType.City, at(x, 60), {});
    p.buildUnit(UnitType.City, at(x + 20, 140), {});
  }
});

test("soldiers leave the towns, fight a minute, and go home", () => {
  const aim = w.aim(me, "mobilization");
  const config = w.game.config();
  expect(aim.size).toBeCloseTo(
    (config.maxTroops(me) - config.maxTroopsWithoutCities(me)) * LEVY_SHARE,
    -1,
  );
  w.order(me, "mobilization");
  w.run(LEVY_POUR_TICKS + 10);
  // The twin did the same but for the levy: that is the only difference.
  const more = me.troops() - twin.troops();
  expect(more / aim.size).toBeGreaterThan(0.95);
  expect(more / aim.size).toBeLessThan(1.1);
  expect(me.levied()).toBeCloseTo(aim.size, -2);
  w.run(LONG);
  expect(me.levied()).toBe(null);
  const left = (me.troops() - twin.troops()) / aim.size;
  expect(Math.abs(left)).toBeLessThan(0.12);
  expect(linesOf(w, me)).toContain("mobilization_over");
});

test("nobody works meanwhile: no gold comes in", () => {
  w.order(me, "mobilization");
  const before = me.gold();
  w.run(100);
  expect(me.gold()).toBe(before);
  w.run(LONG);
  expect(me.gold()).toBeGreaterThan(before);
});

test("the levy shares the losses: those who fell don't come home", () => {
  w.order(me, "mobilization");
  w.run(LEVY_POUR_TICKS + 10);
  const levied = me.levied()!;
  w.run(LONG - LEVY_POUR_TICKS - LEVY_HOME_TICKS - 20);
  expect(me.levied()).toBe(levied);
  me.removeTroops(me.troops() / 2);
  w.run(LEVY_HOME_TICKS / 2);
  // Half of them fell with half of the army, some are home already.
  expect(me.levied()).toBeLessThan(levied * 0.7);
  expect(me.levied()).toBeGreaterThan(levied * 0.2);
});

test("no town, nobody to call up; and not twice in a row", () => {
  expect(w.aim(them, "mobilization").block).toBe("no_city");
  w.order(me, "mobilization");
  expect(w.aim(me, "mobilization").block).toBe("running");
  w.run(LONG + 1);
  expect(w.aim(me, "mobilization").block).toBe("sheltered");
});

test("a save in the middle of it goes on the same", async () => {
  w.order(me, "mobilization");
  w.run(60);
  await expectSameAfterSave(w, LONG);
});
